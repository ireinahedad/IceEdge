"""Étape 3 — qu'est-ce qui change en séries ? Mesuré contre la chaîne SERVIE.

Rien n'est ajusté ni adopté ici : ce script MESURE les écarts qu'une couche de
séries (étape 4) pourrait corriger. Il écrit aussi les prédictions hors
échantillon des matchs de séries, que l'étape 4 relit telles quelles.

Prédictions, sans fuite
-----------------------
Un pli par saison s, entraîné sur la saison régulière des saisons < s : même
appel que `backtest_walkforward.run_served` / `run_correction`, donc même cache
d'hyperparamètres (`fold_params_cache.json`) et mêmes modèles. Ce pli prédit :
  • la saison régulière s, entrée de la couche de correction ;
  • les séries de s − 1, toutes jouées après la fin de son entraînement.
Pour les séries de S, la chaîne de `ml_service` est rejouée :
  modèle de score (pli S + 1) → couche de correction C ajustée sur les saisons
  régulières ≤ S prédites hors échantillon (au moins RECAL_MIN_SEASONS) → λ
  recalés sur la victoire corrigée → total × k de la FIN de la saison régulière
  S (n0 de level_layer.json ; refresh_data ne recalcule k que sur la saison
  régulière, c'est donc le k servi en avril-juin) → p_prolongation du pli.
L'ELO des lignes de séries est figé à la fin de la saison régulière
(build_dataset.add_elo), comme ce que lit le service.

Ce qui n'est PAS rejoué : le moteur `game_dynamics`. Le service s'en sert pour
répartir la même victoire et le même total entre les scores ; ici c'est
Poisson × τ du pli, comme dans tous les backtests. Il touche la forme de la
matrice, donc P(nul après 60'), pas le niveau ni la victoire.

Mesures (descriptives ; le critère d'adoption est celui de l'étape 4)
---------------------------------------------------------------------
  1. niveau de buts réglementaires : observés / λ servis, par saison ;
  2. avantage de la glace : décalage du logit de la victoire domicile et part
     domicile des buts réglementaires — bulle 2019-20 exclue (terrain neutre) ;
  3. prolongation : P(nul après 60') prédit contre observé ; qui gagne la
     prolongation (mort subite à 5 c. 5, sans fusillade) contre le p_ot du
     pli, ajusté sur des prolongations de saison régulière (3 c. 3 et
     fusillade depuis 2015-16) — bulle exclue du second volet ;
  4. état de la série : match 1, match 7, matchs d'élimination, équipe menée
     0-3, rondes. Beaucoup de groupes : un |z| < 2,5 isolé n'y prouve rien.
Le tournoi à la ronde de 2020 (12 matchs, fusillade possible, pas une série)
est exclu des mesures 2 à 4.

    cd ml/python
    python explore_series/s1_ecarts.py              # un pli par saison (long)
    python explore_series/s1_ecarts.py --refit      # ignore le cache de prédictions

Sorties (ml/models/) : series_walkforward_preds.csv, series_folds.json,
series_ecarts_report.json
"""
import argparse
import json
import math
import os
import sys

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
os.chdir(os.path.dirname(HERE))

import backtest_walkforward as BW  # noqa: E402
import train_score as TS  # noqa: E402
from score_model import ScoreDistribution, lambdas_for_home_win, level_k, p_ot_for  # noqa: E402

PO_DATA = "../data/nhl_playoffs_v4.csv"
PREDS = f"{BW.MODELS}/series_walkforward_preds.csv"
FOLDS = f"{BW.MODELS}/series_folds.json"
REPORT = f"{BW.MODELS}/series_ecarts_report.json"
LEVEL = f"{BW.MODELS}/level_layer.json"
NEED = ["home_reg_score", "away_reg_score", "went_to_ot", "total_goals"]
BUBBLE = 2019                    # 2019-20 : séries en terrain neutre (août-sept. 2020)
XCOLS = [f"x_{c}" for c in BW.CORRECTION_FEATURES]


# ── Données ──────────────────────────────────────────────────────────────────

def load() -> tuple[pd.DataFrame, pd.DataFrame]:
    rs = pd.read_csv(BW.DATA, low_memory=False).sort_values("date").reset_index(drop=True)
    rs["season"] = rs["date"].map(BW.season_of)
    po = pd.read_csv(PO_DATA, low_memory=False).sort_values(["date", "game_id"]).reset_index(drop=True)
    # On garde la colonne `season` du squelette : season_of() rangerait la
    # bulle d'août-septembre 2020 dans la saison 2020 au lieu de 2019.
    po["season"] = po["season"].astype(int)
    po["round_robin"] = po["round_robin"].astype(str).str.lower().eq("true")
    return rs, po


# ── Prédictions hors échantillon (un pli par saison) ─────────────────────────

def _tau_out(tau) -> dict | None:
    return None if tau is None else {str(k): float(v) for k, v in tau.items()}


def _tau_in(tau) -> dict | None:
    return None if tau is None else {int(k): float(v) for k, v in tau.items()}


def predict_folds(rs: pd.DataFrame, po: pd.DataFrame, trials: int, use_cache: bool):
    atk, dfn = list(TS.ATK_COLS), list(TS.DEF_COLS)
    feats = TS.stacked_features(atk, dfn)
    base = BW.base_score_params(trials)
    rows, folds = [], {}
    for s in range(int(po["season"].min()) + 1, int(po["season"].max()) + 2):
        prior = rs[rs["season"] < s].dropna(subset=NEED).reset_index(drop=True)
        cur_rs = rs[rs["season"] == s].dropna(subset=NEED).reset_index(drop=True)
        cur_po = po[po["season"] == s - 1].dropna(subset=NEED).reset_index(drop=True)
        if len(prior) < 800 or cur_po.empty:
            continue
        cut_p = int(len(prior) * 0.85)
        params = BW.search_params_fold(prior.iloc[:cut_p].reset_index(drop=True), feats, base,
                                       trials, seed=42, season=s, use_cache=use_cache,
                                       atk=atk, dfn=dfn)
        test = pd.concat([cur_rs.assign(_kind="rs"), cur_po.assign(_kind="po")],
                         ignore_index=True)
        f = BW._served_fold(prior, test, atk, dfn, params)
        # `_served_fold` rend p_ot comme une fermeture ; ses deux paramètres sont
        # gardés pour que l'étape 4 rejoue exactement le même p_ot.
        defaults = f["p_ot_fn"].__defaults__
        assert defaults is not None and len(defaults) == 2, "signature de _served_fold changée"
        ot_w, ot_default = defaults
        folds[s] = {"tau": _tau_out(f["tau"]), "ot_w": ot_w, "ot_default": float(ot_default),
                    "n_prior": int(len(prior))}
        X = BW._correction_X(test, BW.CORRECTION_FEATURES)
        for i, r in test.iterrows():
            lh, la = float(f["lh"][i]), float(f["la"][i])
            pot = f["p_ot_fn"](lh, la)
            d = ScoreDistribution(lh, la, pot, f["tau"])
            row = {"kind": r["_kind"], "fold": s,
                   "season": int(s if r["_kind"] == "rs" else r["season"]),
                   "game_id": int(r["game_id"]), "date": r["date"],
                   "home_team": r["home_team"], "away_team": r["away_team"],
                   "lh": lh, "la": la, "p_ot": pot, "p_tie": d.p_regulation_tie(),
                   "p_raw": d.p_home_win(),
                   "y_home_win": int(r["home_score"] > r["away_score"]),
                   "home_reg": float(r["home_reg_score"]), "away_reg": float(r["away_reg_score"]),
                   "went_to_ot": int(r["went_to_ot"]),
                   "home_score": int(r["home_score"]), "away_score": int(r["away_score"])}
            row.update({c: float(v) for c, v in zip(XCOLS, X[i])})
            if r["_kind"] == "po":
                for c in ("round", "game_number", "round_robin", "neutral_site",
                          "home_series_wins_before", "away_series_wins_before", "last_period"):
                    row[c] = r[c]
            rows.append(row)
        print(f"   pli {s} : {len(prior):>6} matchs d'entraînement → "
              f"{len(cur_rs):>5} SR {s}, {len(cur_po):>3} séries {s - 1}", flush=True)
    P = pd.DataFrame(rows)
    P.to_csv(PREDS, index=False, encoding="utf-8")
    with open(FOLDS, "w", encoding="utf-8") as fh:
        json.dump({str(k): v for k, v in folds.items()}, fh, indent=1)
    return P, folds


def load_preds():
    P = pd.read_csv(PREDS, low_memory=False)
    with open(FOLDS, encoding="utf-8") as fh:
        folds = {int(k): v for k, v in json.load(fh).items()}
    return P, folds


# ── Chaîne servie sur les séries ─────────────────────────────────────────────

def level_n0() -> float | None:
    """n0 du recalage de niveau servi, ou None si le service ne l'applique pas."""
    try:
        with open(LEVEL, encoding="utf-8") as fh:
            lay = json.load(fh)
    except (OSError, ValueError):
        return None
    return float(lay["prior_games"]) if lay.get("verdict") == "ADOPTER" else None


def p_ot_fn_of(fold: dict):
    w, d = fold["ot_w"], float(fold["ot_default"])
    return lambda h, a: p_ot_for(w, h, a, d)


def served_chain(P: pd.DataFrame, folds: dict) -> pd.DataFrame:
    rsP, poP = P[P["kind"] == "rs"], P[P["kind"] == "po"].copy()
    # Relu du CSV, le booléen arrive en texte ; `~` sur une colonne objet
    # rendrait des entiers (−1/−2) au lieu d'inverser le masque.
    poP["round_robin"] = poP["round_robin"].astype(str).str.lower().eq("true")
    n0 = level_n0()
    out = []
    for S in sorted(poP["season"].unique()):
        past = rsP[rsP["season"] <= S]
        if past["season"].nunique() < BW.RECAL_MIN_SEASONS or (S + 1) not in folds:
            continue
        Xtr = past[XCOLS].to_numpy(float)
        mu, sd = np.nanmean(Xtr, axis=0), np.nanstd(Xtr, axis=0)
        sd[sd == 0] = 1.0

        def std(X, mu=mu, sd=sd):
            return np.nan_to_num((X - mu) / sd, nan=0.0)
        b, _ = BW._logistic_offset(past["y_home_win"].to_numpy(float),
                                   np.column_stack([BW._logit(past["p_raw"].to_numpy(float)),
                                                    std(Xtr)]),
                                   np.zeros(len(past)))
        cur = poP[poP["season"] == S].copy()
        Z = np.column_stack([BW._logit(cur["p_raw"].to_numpy(float)), std(cur[XCOLS].to_numpy(float))])
        cur["p_corr"] = 1.0 / (1.0 + np.exp(-(b[0] + Z @ b[1:])))

        rS = rsP[rsP["season"] == S]
        k = 1.0 if n0 is None else level_k((rS["home_reg"] + rS["away_reg"]).sum(),
                                           (rS["lh"] + rS["la"]).sum(), len(rS), n0)
        fold = folds[S + 1]
        tau, pot = _tau_in(fold["tau"]), p_ot_fn_of(fold)
        res = []
        for lh, la, pc in zip(cur["lh"], cur["la"], cur["p_corr"]):
            h2, a2 = lambdas_for_home_win(k * (lh + la), float(pc), pot, tau)
            p2 = pot(h2, a2)
            d = ScoreDistribution(h2, a2, p2, tau)
            res.append((h2, a2, p2, d.p_regulation_tie(), d.p_home_win()))
        cur[["lh_s", "la_s", "p_ot_s", "p_tie_s", "p_ml_s"]] = np.array(res)
        cur["k"] = k
        out.append(cur)
    return pd.concat(out, ignore_index=True)


# ── Statistiques ─────────────────────────────────────────────────────────────

def paired(d) -> dict:
    d = np.asarray(d, float)
    d = d[np.isfinite(d)]
    if len(d) < 2:
        return {"n": int(len(d)), "delta": None, "se": None, "z": None}
    return BW._paired(d)


def ll(y, p):
    p = np.clip(np.asarray(p, float), 1e-7, 1 - 1e-7)
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))


def logit_shift(y, p) -> dict:
    """Décalage δ du logit qui recale p sur y (logistique à offset, sans pente)."""
    y, p = np.asarray(y, float), np.asarray(p, float)
    b, se = BW._logistic_offset(y, np.zeros((len(y), 0)), BW._logit(p))
    return {"n": int(len(y)), "delta_logit": round(float(b[0]), 4), "se": round(float(se[0]), 4),
            "z": round(float(b[0] / se[0]), 2),
            "effet_a_50pct": round(float(1 / (1 + math.exp(-b[0])) - 0.5), 4)}


def by_season(frame: pd.DataFrame, fn) -> dict:
    return {int(s): fn(g) for s, g in frame.groupby("season")}


# ── Mesures ──────────────────────────────────────────────────────────────────

def measure(S: pd.DataFrame, P: pd.DataFrame) -> dict:
    rep: dict = {"n_series": int(len(S)), "saisons": sorted(int(x) for x in S["season"].unique()),
                 "k_par_saison": {int(s): round(float(g["k"].iloc[0]), 4)
                                  for s, g in S.groupby("season")}}
    obs = S["home_reg"] + S["away_reg"]
    lam = S["lh_s"] + S["la_s"]

    # 1. Niveau
    rs = P[(P["kind"] == "rs") & P["season"].isin(S["season"].unique())]
    rep["1_niveau"] = {
        "series_obs_sur_lambda": round(float(obs.sum() / lam.sum()), 4),
        "series_obs_moins_lambda": paired(obs - lam),
        "series_par_saison": by_season(S, lambda g: round(float((g["home_reg"] + g["away_reg"]).sum()
                                                               / (g["lh_s"] + g["la_s"]).sum()), 3)),
        "sr_memes_saisons_obs_sur_lambda_brut": round(float((rs["home_reg"] + rs["away_reg"]).sum()
                                                            / (rs["lh"] + rs["la"]).sum()), 4),
        "bulle_exclue_obs_sur_lambda": round(float(obs[S["season"] != BUBBLE].sum()
                                                   / lam[S["season"] != BUBBLE].sum()), 4),
    }

    # 2. Avantage de la glace (hors bulle, hors tournoi à la ronde)
    H = S[(S["season"] != BUBBLE) & ~S["round_robin"]]
    rep["2_glace"] = {
        "victoire_dom_obs": round(float(H["y_home_win"].mean()), 4),
        "victoire_dom_pred": round(float(H["p_ml_s"].mean()), 4),
        "decalage_logit": logit_shift(H["y_home_win"], H["p_ml_s"]),
        "buts_dom_obs_moins_lambda": paired(H["home_reg"] - H["lh_s"]),
        "buts_ext_obs_moins_lambda": paired(H["away_reg"] - H["la_s"]),
        "par_saison_obs_moins_pred": by_season(H, lambda g: round(float((g["y_home_win"]
                                                                         - g["p_ml_s"]).mean()), 3)),
    }

    # 3. Prolongation
    O = S[~S["round_robin"]]
    rep["3_prolongation"] = {
        "nul_60_obs": round(float(O["went_to_ot"].mean()), 4),
        "nul_60_pred": round(float(O["p_tie_s"].mean()), 4),
        "nul_60_obs_moins_pred": paired(O["went_to_ot"] - O["p_tie_s"]),
        "nul_60_par_saison": by_season(O, lambda g: [round(float(g["went_to_ot"].mean()), 3),
                                                     round(float(g["p_tie_s"].mean()), 3)]),
    }
    OT = O[(O["went_to_ot"] == 1) & (O["season"] != BUBBLE)]
    y = OT["y_home_win"].to_numpy(float)
    p = OT["p_ot_s"].to_numpy(float)
    rs_ot = P[(P["kind"] == "rs") & (P["went_to_ot"] == 1)]
    rep["3_prolongation"]["vainqueur"] = {
        "n": int(len(OT)), "dom_gagne_obs": round(float(y.mean()), 4),
        "p_ot_pred_moyen": round(float(p.mean()), 4), "p_ot_ecart_type": round(float(p.std()), 4),
        "logloss_modele": round(float(ll(y, p).mean()), 5),
        "logloss_constante_0_5": round(float(ll(y, np.full(len(y), 0.5)).mean()), 5),
        "modele_moins_0_5": paired(ll(y, p) - ll(y, np.full(len(y), 0.5))),
        "decalage_logit": logit_shift(y, p),
        "pente_ecart_lambda": _ot_slope(OT),
        "sr_reference": {"n": int(len(rs_ot)),
                         "dom_gagne_obs": round(float(rs_ot["y_home_win"].mean()), 4),
                         "p_ot_pred_moyen": round(float(rs_ot["p_ot"].mean()), 4)},
    }

    # 4. État de la série
    T = S[~S["round_robin"]].copy()
    hw, aw = T["home_series_wins_before"].astype(float), T["away_series_wins_before"].astype(float)
    home_side = T["season"] != BUBBLE
    groups = {
        "match_1": T["game_number"] == 1,
        "match_7": T["game_number"] == 7,
        "elimination_possible": (hw == 3) | (aw == 3),
        "ronde_1": T["round"] == 1, "ronde_2": T["round"] == 2,
        "finales_conf": T["round"] == 3, "finale": T["round"] == 4,
    }
    g4 = {}
    for name, m in groups.items():
        g = T[m]
        gh = g[home_side[m]]
        g4[name] = {"n": int(len(g)),
                    "dom_obs_moins_pred": paired(gh["y_home_win"] - gh["p_ml_s"]),
                    "buts_obs_moins_lambda": paired(g["home_reg"] + g["away_reg"] - g["lh_s"] - g["la_s"]),
                    "nul_60_obs_moins_pred": paired(g["went_to_ot"] - g["p_tie_s"])}
    # Du point de vue de l'équipe qui joue sa survie (une seule équipe à 3 victoires
    # du côté adverse ; le match 7 met les deux équipes dans ce cas et en est exclu).
    for name, cond in {"equipe_au_bord_elimination": lambda own: own < 3,
                       "equipe_menee_0_3": lambda own: own == 0}.items():
        rows = []
        for r, h_, a_ in zip(T.itertuples(index=False), hw, aw):
            if a_ == 3 and h_ < 3 and cond(h_):
                rows.append((r.y_home_win, r.p_ml_s, r.season))
            elif h_ == 3 and a_ < 3 and cond(a_):
                rows.append((1 - r.y_home_win, 1 - r.p_ml_s, r.season))
        if rows:
            yy, pp, _ = map(np.array, zip(*rows))
            g4[name] = {"n": int(len(yy)), "gagne_obs": round(float(yy.mean()), 4),
                        "gagne_pred": round(float(pp.mean()), 4),
                        "obs_moins_pred": paired(yy - pp)}
    rep["4_etat_serie"] = g4
    return rep


def _ot_slope(OT: pd.DataFrame) -> dict:
    """Pente du logit de « le domicile gagne la prolongation » sur λ_dom − λ_ext,
    pour voir si l'écart de force compte autant en mort subite qu'en 3 c. 3."""
    if len(OT) < 30:
        return {}
    y = OT["y_home_win"].to_numpy(float)
    x = (OT["lh_s"] - OT["la_s"]).to_numpy(float)
    b, se = BW._logistic_offset(y, x[:, None], np.zeros(len(y)))
    return {"constante": round(float(b[0]), 4), "pente": round(float(b[1]), 4),
            "z_pente": round(float(b[1] / se[1]), 2)}


def _fmt(r: dict | None) -> str:
    if not r or r.get("delta") is None:
        return "—"
    z = "—" if r.get("z") is None else f"{r['z']:+.2f}"
    return f"{r['delta']:+.4f} (z {z}, n {r['n']})"


def show(rep: dict) -> None:
    print(f"\n{rep['n_series']} matchs de séries, saisons {rep['saisons'][0]}-{rep['saisons'][-1]}")
    n = rep["1_niveau"]
    print("\n1. NIVEAU DES BUTS RÉGLEMENTAIRES (observés / λ servis)")
    print(f"   séries : {n['series_obs_sur_lambda']:.4f}   obs − λ par match {_fmt(n['series_obs_moins_lambda'])}")
    print(f"   hors bulle : {n['bulle_exclue_obs_sur_lambda']:.4f}   "
          f"saison régulière des mêmes saisons (λ bruts) : {n['sr_memes_saisons_obs_sur_lambda_brut']:.4f}")
    print(f"   par saison : {n['series_par_saison']}")
    g = rep["2_glace"]
    print("\n2. AVANTAGE DE LA GLACE (bulle exclue)")
    print(f"   victoire domicile obs {g['victoire_dom_obs']:.4f} / prédite {g['victoire_dom_pred']:.4f} ; "
          f"décalage logit {g['decalage_logit']['delta_logit']:+.4f} (z {g['decalage_logit']['z']:+.2f}, "
          f"{g['decalage_logit']['effet_a_50pct']:+.4f} à 50 %)")
    print(f"   buts dom obs − λ {_fmt(g['buts_dom_obs_moins_lambda'])} ; ext {_fmt(g['buts_ext_obs_moins_lambda'])}")
    o = rep["3_prolongation"]
    v = o["vainqueur"]
    print("\n3. PROLONGATION")
    print(f"   nul après 60' : obs {o['nul_60_obs']:.4f} / prédit {o['nul_60_pred']:.4f}  {_fmt(o['nul_60_obs_moins_pred'])}")
    print(f"   vainqueur ({v['n']} prolongations hors bulle) : domicile gagne {v['dom_gagne_obs']:.4f}, "
          f"p_ot moyen {v['p_ot_pred_moyen']:.4f} (σ {v['p_ot_ecart_type']:.4f})")
    print(f"   log-loss modèle {v['logloss_modele']:.5f} contre 0,5 {v['logloss_constante_0_5']:.5f} : "
          f"{_fmt(v['modele_moins_0_5'])}")
    print(f"   pente sur λ_dom − λ_ext en séries : {v['pente_ecart_lambda']} ; "
          f"référence saison régulière : {v['sr_reference']}")
    print("\n4. ÉTAT DE LA SÉRIE (beaucoup de groupes : |z| < 2,5 isolé = bruit)")
    for k, r in rep["4_etat_serie"].items():
        if "obs_moins_pred" in r:
            print(f"   {k:<28} n {r['n']:>4}  gagne obs {r['gagne_obs']:.3f} / préd {r['gagne_pred']:.3f}  {_fmt(r['obs_moins_pred'])}")
        else:
            print(f"   {k:<28} n {r['n']:>4}  dom {_fmt(r['dom_obs_moins_pred'])}  buts {_fmt(r['buts_obs_moins_lambda'])}  "
                  f"nul60 {_fmt(r['nul_60_obs_moins_pred'])}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--refit", action="store_true", help="refait les plis même si le cache existe")
    ap.add_argument("--search-trials", type=int, default=8,
                    help="même défaut que backtest_walkforward.py (cache partagé)")
    ap.add_argument("--no-param-cache", action="store_true")
    args = ap.parse_args()

    if not os.path.exists(PO_DATA):
        print(f"❌ {PO_DATA} manquant — python fetch_data_v4.py --only spine puis python build_dataset.py")
        sys.exit(1)
    if args.refit or not (os.path.exists(PREDS) and os.path.exists(FOLDS)):
        rs, po = load()
        print(f"Prédictions hors échantillon : {len(rs)} matchs de saison régulière, {len(po)} de séries")
        P, folds = predict_folds(rs, po, args.search_trials, not args.no_param_cache)
    else:
        print(f"Prédictions relues dans {PREDS} (--refit pour refaire les plis)")
        P, folds = load_preds()
    S = served_chain(P, folds)
    rep = measure(S, P)
    show(rep)
    with open(REPORT, "w", encoding="utf-8") as fh:
        json.dump(rep, fh, indent=2, ensure_ascii=False, default=lambda o: o.item() if hasattr(o, "item") else str(o))
    print(f"\nOK {REPORT}")


if __name__ == "__main__":
    main()
