"""Couche de séries dans ml_service (étape 5) — tests sans dépendance.

Ce que ce fichier prouve :
  1. Saison régulière : avec ou sans `series_layer.json` actif, et que
     `game_type` soit absent, "regular" ou "preseason", la réponse est
     IDENTIQUE au chiffre près (λ, moneyline, totaux, puck line, paquet).
  2. Match de séries : le total λ_dom + λ_ext est multiplié par m, et
     P(victoire domicile) reste la même (à la tolérance du solveur).
  3. Un fichier invalide est refusé (m = 1) ; le fichier livré est accepté.
  4. Le chargeur est défini AU-DESSUS de son appel (piège du try/except muet).

Lancer depuis ml/python :  python test_series_layer.py
(pytest le lit aussi : python -m pytest test_series_layer.py)
Il charge les vrais modèles de ml/models, comme le service au démarrage.
"""
from __future__ import annotations

import ast
import json
import math
import os

import ml_service as svc
from ml_service import GameBundleRequest, GameFeatures

M = 0.9526
BASE = dict(home_win_pct=0.56, away_win_pct=0.47, home_team="TOR", away_team="MTL")
MARKETS = [("moneyline", None), ("total_goals_over", 5.5), ("total_goals_under", 6.5),
           ("puck_line", -1.5)]


def _ctx(game_type=None, m=1.0):
    svc._series_m = m
    f = GameFeatures(**BASE, **({} if game_type is None else {"game_type": game_type}))
    return svc._game_context(f), f


def _prices(game_type=None, m=1.0):
    svc._series_m = m
    out = {}
    for market, line in MARKETS:
        f = GameFeatures(**BASE, market_type=market, line=line,
                         **({} if game_type is None else {"game_type": game_type}))
        out[(market, line)] = svc.predict_game(f).model_dump()
    return out


def _bundle(game_type=None, m=1.0):
    svc._series_m = m
    feats = dict(BASE, **({} if game_type is None else {"game_type": game_type}))
    req = GameBundleRequest(features=feats, markets=[
        {"id": f"{mk}:{ln}", "market_type": mk, "line": ln} for mk, ln in MARKETS])
    return svc.predict_game_bundle(req).model_dump()


def test_modele_de_score_charge():
    assert svc._xgb_score is not None, "modèle de score absent : rien à tester"


def test_fichier_livre_accepte():
    path = os.path.join(svc.MODELS_DIR, "series_layer.json")
    with open(path, encoding="utf-8") as fh:
        m, why = svc.read_series_layer(json.load(fh))
    assert why is None and abs(m - M) < 1e-12, (m, why)


def test_fichier_invalide_refuse():
    ok = {"variant": "A", "m": M, "verdict": "ADOPTER"}
    assert svc.read_series_layer(ok) == (M, None)
    bad = [
        None, [], "A",
        dict(ok, verdict="NE PAS ADOPTER"), {k: v for k, v in ok.items() if k != "verdict"},
        dict(ok, variant="B"), {k: v for k, v in ok.items() if k != "variant"},
        {k: v for k, v in ok.items() if k != "m"}, dict(ok, m=None), dict(ok, m="0.95"),
        dict(ok, m=True), dict(ok, m=float("nan")), dict(ok, m=float("inf")),
        dict(ok, m=0.79), dict(ok, m=1.21), dict(ok, m=0.0),
    ]
    for layer in bad:
        m, why = svc.read_series_layer(layer)
        assert m == 1.0 and why, (layer, m, why)
    # Bornes incluses.
    assert svc.read_series_layer(dict(ok, m=0.80))[0] == 0.80
    assert svc.read_series_layer(dict(ok, m=1.20))[0] == 1.20


def test_saison_reguliere_identique():
    ref, _ = _ctx(None, m=1.0)
    for gt in (None, "regular", "preseason"):
        ctx, _ = _ctx(gt, m=M)
        a, b = ref["score_dist"], ctx["score_dist"]
        assert (a.lam_home, a.lam_away) == (b.lam_home, b.lam_away), gt
        assert not hasattr(b, "series_m"), gt
    ref_p = _prices(None, m=1.0)
    for gt in (None, "regular", "preseason"):
        assert _prices(gt, m=M) == ref_p, gt
    assert _bundle("regular", m=M) == _bundle(None, m=1.0)


def test_series_total_fois_m_victoire_inchangee():
    reg, _ = _ctx(None, m=M)
    po, _ = _ctx("playoff", m=M)
    a, b = reg["score_dist"], po["score_dist"]
    ratio = (b.lam_home + b.lam_away) / (a.lam_home + a.lam_away)
    assert abs(ratio - M) < 1e-9, ratio
    assert abs(b.p_home_win() - a.p_home_win()) < 1e-6, (a.p_home_win(), b.p_home_win())
    assert b.series_m == M
    assert getattr(b, "level_k", None) == getattr(a, "level_k", None)
    # Le moneyline servi ne bouge pas ; le plus de 5,5 baisse.
    pr, pp = _prices(None, m=M), _prices("playoff", m=M)
    assert pr[("moneyline", None)]["probability"] == pp[("moneyline", None)]["probability"]
    assert abs((pr[("moneyline", None)]["probability_exact"] or 0)
               - (pp[("moneyline", None)]["probability_exact"] or 0)) < 1e-5
    over_r = pr[("total_goals_over", 5.5)]["probability_exact"]
    over_p = pp[("total_goals_over", 5.5)]["probability_exact"]
    assert over_p < over_r, (over_r, over_p)
    # Le paquet renvoie les λ recalés à Node.
    br, bp = _bundle(None, m=M), _bundle("playoff", m=M)
    tot_r = br["lambda_home"] + br["lambda_away"]
    tot_p = bp["lambda_home"] + bp["lambda_away"]
    assert abs(tot_p / tot_r - M) < 1e-3, (tot_r, tot_p)    # λ arrondis à 4 décimales


def test_series_sans_couche_rien_ne_change():
    po, _ = _ctx("playoff", m=1.0)
    reg, _ = _ctx(None, m=1.0)
    assert (po["score_dist"].lam_home, po["score_dist"].lam_away) == \
           (reg["score_dist"].lam_home, reg["score_dist"].lam_away)


def test_game_type_inconnu_refuse_par_le_schema():
    try:
        GameFeatures(**BASE, game_type="allstar")
    except Exception:
        return
    raise AssertionError("game_type hors liste accepté")


def test_chargeur_au_dessus_de_son_appel():
    src = open(svc.__file__, encoding="utf-8").read()
    tree = ast.parse(src)
    defs = {n.name: n.lineno for n in tree.body if isinstance(n, ast.FunctionDef)}
    call = next(n.lineno for n in tree.body
                if isinstance(n, ast.Expr) and isinstance(n.value, ast.Call)
                and getattr(n.value.func, "id", None) == "_load_series_layer")
    for name in ("read_series_layer", "_load_series_layer"):
        assert defs[name] < call, (name, defs[name], call)


if __name__ == "__main__":
    saved = svc._series_m
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    failed = 0
    for t in tests:
        try:
            t()
            print(f"  ok    {t.__name__}")
        except Exception as e:                       # noqa: BLE001
            failed += 1
            print(f"  ÉCHEC {t.__name__} : {type(e).__name__} {e}")
        finally:
            svc._series_m = saved
    print(f"\n{len(tests) - failed}/{len(tests)} tests passés")
    raise SystemExit(1 if failed else 0)
