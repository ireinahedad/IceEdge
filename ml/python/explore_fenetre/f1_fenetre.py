"""Fenêtre des facteurs de fin de match : la saison en cours, et des facteurs
à jour ou périmés après un changement de modèle de score.

Les facteurs c(avance, tranche) du moteur (section 4.3) sont ajustés sur les
3 dernières saisons complètes ; la fenêtre n'avance qu'une fois par an. Le
calcul est relancé chaque lundi pour suivre un nouveau modèle de score, car c
est mesuré par rapport aux λ du modèle servi.

PROTOCOLE, FIXÉ AVANT TOUT RUN (celui de explore_score/s6_walkforward_match.py) :
  • walk-forward 2013-2025 : pour la saison S, c n'utilise que des matchs
    antérieurs ; les variantes à fenêtre mobile sont réajustées chaque lundi,
    sur les matchs joués avant ce lundi ;
  • mêmes λ pour toutes les variantes au moment de prédire : ceux du modèle
    servi (test et validation par le modèle, entraînement en out-of-fold) ;
  • ADOPTION d'une fenêtre (B ou C) si, et seulement si : score exact
    Δ < 0 avec z <= -2,24 (Bonferroni, 2 variantes) ET au moins 9 saisons sur
    13 améliorées ET aucun marché servi dégradé (moneyline, puck line −1,5,
    nul après 60 min, plus de 5,5, plus de 6,5 : tous z < +2).
  • D mesure un coût, il n'est pas candidat : ce que l'on perd quand les
    facteurs ne sont pas recalculés après un nouveau modèle de score.

VARIANTES
  A  actuel : saisons S-3..S-1, λ du modèle servi ;
  B  A + les matchs de la saison S déjà joués (réajusté chaque lundi) ;
  C  fenêtre glissante : les matchs des 3 x 365 jours avant le lundi ;
  D  périmé : fenêtre de A, mais c ajusté sur les λ du modèle précédent
     (celui d'avant le 2026-11-01, commit e9d49efa^) ; la prédiction garde
     les λ du modèle servi.

Sortie : ../../models/fenetre_dynamique_report.json (ASCII échappé, utf-8).
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "explore_score"))
import game_dynamics as GD                     # noqa: E402
import harness as H                            # noqa: E402  (per_game, p_ot)

ML = HERE.parents[1]
REPORT = ML / "models" / "fenetre_dynamique_report.json"
SEASONS = list(range(2013, 2026))
Z = 2.24
SERVED = ("moneyline", "PL_dom_-1.5", "nul_60", "over_5.5", "over_6.5")
NL, NB, LC = GD.N_LEADS, GD.N_BUCKETS, GD.LEAD_CLIP


def per_game_cells(games: pd.DataFrame, goals: pd.DataFrame):
    """Par match : buts (NL, NB) et occupation des cases en heures, côté
    domicile et côté visiteur. L'exposition de GD.fit_cells vaut
    λ_dom·occ_dom + λ_ext·occ_ext, donc on la recompose pour tout λ."""
    sec_b = np.searchsorted(np.array(GD.EDGES), np.arange(3600), side="right") - 1
    g = goals[goals["game_id"].isin(games["game_id"])].sort_values(["game_id", "time"])
    by = {k: v for k, v in g.groupby("game_id")}
    n = len(games)
    GL = np.zeros((n, NL, NB)); OH = np.zeros((n, NL, NB)); OA = np.zeros((n, NL, NB))
    for i, gid in enumerate(games["game_id"].to_numpy()):
        lead = np.zeros(3600, dtype=int)
        gg = by.get(gid)
        if gg is not None:
            for t, hs, hb, ab in zip(gg["time"].values, gg["home_scored"].values,
                                     gg["home_before"].values, gg["away_before"].values):
                t = min(int(t), 3599)
                lead[t + 1:] += 1 if hs else -1
                d = (hb - ab) if hs else (ab - hb)
                GL[i, int(np.clip(d, -LC, LC)) + LC, sec_b[t]] += 1
        for occ, sgn in ((OH, 1), (OA, -1)):
            li = np.clip(sgn * lead, -LC, LC) + LC
            np.add.at(occ[i], (li, sec_b), 1 / 3600.0)
    return GL, OH, OA


def cells_from(idx, GL, OH, OA, lh, la):
    """Même formule que GD.fit_cells, sur les matchs `idx`."""
    gl = GL[idx].sum(0)
    expo = np.einsum("i,ijk->jk", lh[idx], OH[idx]) + np.einsum("i,ijk->jk", la[idx], OA[idx])
    col = gl.sum(0) / np.maximum(expo.sum(0), 1e-12)
    p = GD.PRIOR_SECONDS / 3600.0
    c = (gl + p * col[None]) / (expo + p)
    return c * expo.sum() / (expo * c).sum()


def main():
    t0 = time.time()
    new = pd.read_csv(HERE / "lam_new.csv")
    old = pd.read_csv(HERE / "lam_old.csv")
    assert (new["game_id"] == old["game_id"]).all()
    X = new.copy()
    X["lam_h_old"], X["lam_a_old"] = old["lam_h"].to_numpy(), old["lam_a"].to_numpy()
    X["season"] = (X["game_id"] // 1_000_000).astype(int)
    X["date"] = pd.to_datetime(X["date"])
    X = X[X["game_id"] // 10_000 % 100 == 2].sort_values(["date", "game_id"]).reset_index(drop=True)
    X["hr"] = X["home_reg_score"].astype(int).clip(0, H.K - 1)
    X["ar"] = X["away_reg_score"].astype(int).clip(0, H.K - 1)

    goals = pd.read_csv(ML / "data" / "live_goals.csv")
    goals = goals[goals["period"] <= 3]
    cnt = goals.groupby("game_id").size()
    X["ok"] = X["season"].isin(set(goals["game_id"] // 1_000_000)) & \
        (X["game_id"].map(cnt).fillna(0).astype(int) == X["hr"] + X["ar"])
    T = X[X["ok"]].reset_index(drop=True)
    print(f"matchs aux buts horodates coherents : {len(T)} / {len(X)}")
    GL, OH, OA = per_game_cells(T, goals)
    lh, la = T["lam_h"].to_numpy(), T["lam_a"].to_numpy()
    lho, lao = T["lam_h_old"].to_numpy(), T["lam_a_old"].to_numpy()
    tseas, tdate = T["season"].to_numpy(), T["date"].to_numpy()
    print(f"cases par match calculees ({time.time() - t0:.0f} s)")

    # Contrôle : la recomposition rend exactement GD.fit_cells.
    w = np.flatnonzero((tseas >= 2022) & (tseas <= 2024))
    c_ref = GD.fit_cells(T.iloc[w], goals)[0]
    c_mine = cells_from(w, GL, OH, OA, lh, la)
    err = float(np.abs(c_ref - c_mine).max())
    print(f"controle fit_cells : ecart max {err:.2e}")
    if err > 1e-9:
        print("ERREUR : la recomposition ne rend pas fit_cells. Arret.")
        return

    mats = {v: [] for v in "ABCD"}
    track = []                                   # facteur filet désert suivi
    Xs = []
    for S in SEASONS:
        d = X[X["season"] == S].reset_index(drop=True)
        base = np.flatnonzero((tseas >= S - 3) & (tseas < S))
        cA = cells_from(base, GL, OH, OA, lh, la)
        cD = cells_from(base, GL, OH, OA, lho, lao)
        weeks = (d["date"] - pd.to_timedelta(d["date"].dt.weekday, unit="D")).dt.normalize()
        for wk in sorted(weeks.unique()):
            rows = np.flatnonzero(weeks.to_numpy() == wk)
            cur = np.flatnonzero((tseas == S) & (tdate < wk))
            cB = cells_from(np.concatenate([base, cur]), GL, OH, OA, lh, la)
            slide = np.flatnonzero((tdate >= wk - np.timedelta64(3 * 365, "D")) & (tdate < wk))
            cC = cells_from(slide, GL, OH, OA, lh, la)
            track.append({"season": S, "week": str(pd.Timestamp(wk).date()),
                          "n_current": int(len(cur)),
                          **{v: round(float(c[LC - 1, NB - 1]), 4)
                             for v, c in (("A", cA), ("B", cB), ("C", cC), ("D", cD))}})
            for v, c in (("A", cA), ("B", cB), ("C", cC), ("D", cD)):
                for r in rows:
                    mats[v].append((S, r, GD.regulation_matrix(d.at[r, "lam_h"],
                                                              d.at[r, "lam_a"], c)))
        Xs.append(d)
        print(f"{S}-{str(S + 1)[2:]} : {len(d)} matchs ({time.time() - t0:.0f} s)", flush=True)

    XA = pd.concat(Xs, ignore_index=True)
    order = {(S, r): i for i, (S, r) in enumerate(
        [(S, r) for S, d in zip(SEASONS, Xs) for r in range(len(d))])}
    M = {}
    for v, lst in mats.items():
        arr = np.empty((len(XA), H.K, H.K))
        for S, r, m in lst:
            arr[order[(S, r)]] = m
        M[v] = arr
    pg = {v: H.per_game(M[v], XA) for v in M}
    seas = XA["season"].to_numpy()
    out = {"protocol": {"walk_forward": "2013-2025, c reajuste chaque lundi pour B et C",
                        "adopt_if": "score exact z <= -2.24 ET >= 9/13 saisons ET aucun "
                                    "marche servi z >= +2",
                        "D": "cout de facteurs perimes, non candidat",
                        "lambdas": "modele servi (test/val), out-of-fold (train)",
                        "old_model": "score_model.json avant le 2026-11-01 (e9d49efa^)"},
           "n_games": int(len(XA)), "n_games_timed": int(len(T)),
           "lambda_change_mean_abs": round(float(np.mean(np.abs(
               np.concatenate([lh - lho, la - lao])))), 4),
           "baseline_A": {k: round(float(v.mean()), 5) for k, v in pg["A"].items()},
           "variants": {}, "empty_net_factor_weekly": track}
    print(f"\nA (actuel) score exact {out['baseline_A']['score_exact']}")
    for v in "BCD":
        res = {}
        for k in pg["A"]:
            dl = pg[v][k] - pg["A"][k]
            se = dl.std(ddof=1) / math.sqrt(len(dl))
            by = pd.Series(dl).groupby(seas).mean()
            res[k] = {"delta": round(float(dl.mean()), 6), "se": round(float(se), 6),
                      "z": round(float(dl.mean() / se), 2) if se > 0 else 0.0,
                      "seasons_better": int((by < 0).sum())}
        se_ = res["score_exact"]
        verdict = None
        if v in "BC":
            ok = (se_["delta"] < 0 and se_["z"] <= -Z and se_["seasons_better"] >= 9
                  and all(res[k]["z"] < 2 for k in SERVED))
            verdict = "ADOPTER" if ok else "NON TRANCHABLE" if se_["z"] < Z else "PIRE"
        out["variants"][v] = {"metrics": res, "verdict": verdict,
                              "score_exact_by_season": {int(s): round(float(x), 5) for s, x in
                                  pd.Series(pg[v]["score_exact"] - pg["A"]["score_exact"])
                                  .groupby(seas).mean().items()}}
        print(f"{v}: " + "  ".join(f"{k} {r['delta']:+.5f} (z {r['z']:+.2f}, {r['seasons_better']}/13)"
                                    for k, r in res.items() if k in ("score_exact",) + SERVED)
              + f"  -> {verdict}")
    with open(REPORT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2)
    print(f"\nOK {REPORT} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
