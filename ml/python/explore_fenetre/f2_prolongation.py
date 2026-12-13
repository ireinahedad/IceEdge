"""Modèle de prolongation (section 4.4) : un seul régime ou celui du 3 contre 3 ?

Le modèle servi, p_OT = σ(0,295 Δλ − 0,064), est ajusté sur 2008-2021, qui
mélange deux régimes : prolongation à 4 contre 4 jusqu'en 2014-15, puis à
3 contre 3 depuis 2015-16. La part des fusillades parmi les prolongations
passe d'environ 58 % à 35 %. Commentaire du 2026-11-16, test demandé le
2026-12-13.

PROTOCOLE, FIXÉ AVANT TOUT RUN :
  • walk-forward 2018-19 à 2026-27 (début) : pour la saison S, tout est ajusté
    sur les saisons < S ; il faut au moins 3 saisons de 3 contre 3, d'où 2018 ;
  • λ du modèle servi (test et validation par le modèle, entraînement en
    out-of-fold) ; matrice réglementaire du moteur, facteurs sur S-3..S-1 ;
  • métrique qui DÉCIDE : log-loss moneyline sur TOUS les matchs (la
    probabilité de prolongation entre dans le prix de chaque match, section 7) ;
  • ADOPTION si, et seulement si : z apparié <= -2,24 (Bonferroni, 2 variantes)
    ET gain sur >= 7 saisons sur 9 ET log-loss des seules prolongations pas
    significativement dégradée (z < +2).

VARIANTES (contre A)
  A  méthode actuelle : logistique sur Δλ, ajustée sur toutes les saisons < S ;
  R  même logistique, ajustée sur le seul 3 contre 3 (2015 <= saison < S) ;
  P  prolongation et fusillade séparées, sur le 3 contre 3 :
       p = (1 - q) σ(a Δλ + b) + q σ(c Δλ + d), q = part des fusillades ;
  K  constante (part des victoires à domicile en prolongation, 3 contre 3),
     affichée comme repère, non candidate.
Fusillade : match allé en prolongation dont le temps de jeu atteint 65 min
(MoneyPuck, situation « all »).

Sortie : ../../models/prolongation_regimes_report.json (ASCII échappé, utf-8).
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
sys.path.insert(0, str(HERE))
import game_dynamics as GD                      # noqa: E402
import f1_fenetre as F                          # noqa: E402

ML = HERE.parents[1]
REPORT = ML / "models" / "prolongation_regimes_report.json"
SEASONS = list(range(2018, 2027))
Z = 2.24
SHARE = 7


def logit_fit(x, y):
    X = np.column_stack([np.ones_like(x), x])
    w = np.zeros(2)
    for _ in range(100):
        q = 1 / (1 + np.exp(-X @ w))
        g = X.T @ (y - q)
        H = X.T @ (X * (q * (1 - q))[:, None]) + 1e-9 * np.eye(2)
        step = np.linalg.solve(H, g)
        w += step
        if np.abs(step).max() < 1e-10:
            break
    return w


def sig(z):
    return 1 / (1 + np.exp(-z))


def ll(y, p):
    p = np.clip(p, 1e-9, 1 - 1e-9)
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))


def main():
    t0 = time.time()
    X = pd.read_csv(HERE / "lam_new.csv")
    X["season"] = (X["game_id"] // 1_000_000).astype(int)
    X["date"] = pd.to_datetime(X["date"])
    X = X[X["game_id"] // 10_000 % 100 == 2].sort_values(["date", "game_id"]).reset_index(drop=True)
    X["hr"] = X["home_reg_score"].astype(int).clip(0, 13)
    X["ar"] = X["away_reg_score"].astype(int).clip(0, 13)
    mp = pd.read_csv(ML / "data" / "mp_team_games.csv", low_memory=False,
                     usecols=["gameId", "situation", "iceTime", "home_or_away"])
    ice = mp[(mp["situation"] == "all") & (mp["home_or_away"] == "HOME")] \
        .drop_duplicates("gameId").set_index("gameId")["iceTime"]
    X["ice"] = X["game_id"].map(ice)
    X["ot"] = X["went_to_ot"] == 1
    X["so"] = X["ot"] & (X["ice"] >= 3899)
    X["dl"] = X["lam_h"] - X["lam_a"]
    X["y"] = X["home_win"].astype(float)
    print("part des fusillades parmi les prolongations :",
          X[X.ot].groupby("season")["so"].mean().round(3).to_dict())

    goals = pd.read_csv(ML / "data" / "live_goals.csv")
    goals = goals[goals["period"] <= 3]
    cnt = goals.groupby("game_id").size()
    ok = X["season"].isin(set(goals["game_id"] // 1_000_000)) & \
        (X["game_id"].map(cnt).fillna(0).astype(int) == X["hr"] + X["ar"])
    T = X[ok].reset_index(drop=True)
    GL, OH, OA = F.per_game_cells(T, goals)
    lh, la, tseas = T["lam_h"].to_numpy(), T["lam_a"].to_numpy(), T["season"].to_numpy()

    rows = []
    for S in SEASONS:
        d = X[X["season"] == S].reset_index(drop=True)
        c = F.cells_from(np.flatnonzero((tseas >= S - 3) & (tseas < S)), GL, OH, OA, lh, la)
        M = np.stack([GD.regulation_matrix(h, a, c) for h, a in zip(d["lam_h"], d["lam_a"])])
        marg = np.arange(14)[:, None] - np.arange(14)[None, :]
        p_reg = M[:, marg > 0].sum(1)
        p_tie = M[:, marg == 0].sum(1)
        past = X[(X["season"] < S) & X["ot"]]
        new = past[past["season"] >= 2015]
        wA = logit_fit(past["dl"].to_numpy(), past["y"].to_numpy())
        wR = logit_fit(new["dl"].to_numpy(), new["y"].to_numpy())
        q = float(new["so"].mean())
        wO = logit_fit(new.loc[~new.so, "dl"].to_numpy(), new.loc[~new.so, "y"].to_numpy())
        wS = logit_fit(new.loc[new.so, "dl"].to_numpy(), new.loc[new.so, "y"].to_numpy())
        k = float(new["y"].mean())
        dl = d["dl"].to_numpy()
        pot = {"A": sig(wA[0] + wA[1] * dl), "R": sig(wR[0] + wR[1] * dl),
               "P": (1 - q) * sig(wO[0] + wO[1] * dl) + q * sig(wS[0] + wS[1] * dl),
               "K": np.full(len(d), k)}
        for v, p in pot.items():
            pml = p_reg + p_tie * p
            for i in range(len(d)):
                rows.append({"season": S, "v": v, "i": i, "ot": bool(d.at[i, "ot"]),
                             "ml": float(ll(d.at[i, "y"], pml[i])),
                             "otll": float(ll(d.at[i, "y"], p[i])) if d.at[i, "ot"] else np.nan})
        print(f"{S}-{str(S + 1)[2:]} : {len(d)} matchs, {int(d.ot.sum())} prolongations, "
              f"q = {q:.3f}, A = ({wA[1]:.3f}, {wA[0]:.3f}), R = ({wR[1]:.3f}, {wR[0]:.3f}), "
              f"OT ({wO[1]:.3f}, {wO[0]:.3f}), fusillade ({wS[1]:.3f}, {wS[0]:.3f}) "
              f"({time.time() - t0:.0f} s)", flush=True)

    R = pd.DataFrame(rows)
    piv = {m: R.pivot_table(index=["season", "i"], columns="v", values=m) for m in ("ml", "otll")}
    seas = piv["ml"].index.get_level_values(0).to_numpy()
    out = {"protocol": {"walk_forward": "2018-19 a 2026-27 (debut), ajuste sur les saisons < S",
                        "metric": "log-loss moneyline, tous les matchs",
                        "adopt_if": "z <= -2.24 ET >= 7/9 saisons ET log-loss prolongations z < +2",
                        "shootout": "prolongation dont le temps de jeu atteint 65 min (MoneyPuck)"},
           "shootout_share": {int(s): round(float(x), 3) for s, x in
                              X[X.ot].groupby("season")["so"].mean().items()},
           "n_games": int(len(piv["ml"])), "n_ot": int(piv["otll"]["A"].notna().sum()),
           "baseline_A": {"ml": round(float(piv["ml"]["A"].mean()), 6),
                          "otll": round(float(piv["otll"]["A"].mean()), 6)},
           "variants": {}}
    for v in ("R", "P", "K"):
        res = {}
        for m in ("ml", "otll"):
            dd = (piv[m][v] - piv[m]["A"]).dropna()
            se = dd.std(ddof=1) / math.sqrt(len(dd))
            by = dd.groupby(level=0).mean()
            res[m] = {"delta": round(float(dd.mean()), 6), "se": round(float(se), 6),
                      "z": round(float(dd.mean() / se), 2), "seasons_better": int((by < 0).sum()),
                      "n_seasons": int(len(by))}
        verdict = None
        if v in ("R", "P"):
            ok_ = (res["ml"]["z"] <= -Z and res["ml"]["seasons_better"] >= SHARE
                   and res["otll"]["z"] < 2)
            verdict = "ADOPTER" if ok_ else ("PIRE" if res["ml"]["z"] >= Z else "NON TRANCHABLE")
        out["variants"][v] = {**res, "verdict": verdict}
        print(f"{v}: ML {res['ml']['delta']:+.6f} (z {res['ml']['z']:+.2f}, "
              f"{res['ml']['seasons_better']}/{res['ml']['n_seasons']})  prolongations "
              f"{res['otll']['delta']:+.5f} (z {res['otll']['z']:+.2f})  -> {verdict}")
    with open(REPORT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2)
    print(f"OK {REPORT} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
