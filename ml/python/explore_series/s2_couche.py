"""Étape 4 — la couche de séries tient-elle hors échantillon ?

Relit les prédictions hors échantillon de l'étape 3 (series_walkforward_preds.csv,
series_folds.json : rien n'est réentraîné), rejoue la chaîne servie sur les
séries (s1_ecarts.served_chain), puis pose une couche de NIVEAU par-dessus.

La couche ne touche que le total λ_dom + λ_ext. Le partage est ensuite choisi
pour garder la victoire domicile servie (`lambdas_for_home_win`), comme le
recalage de niveau k : le moneyline servi ne bouge pas d'un millième ; totaux,
puck line et score exact se lisent sur la matrice recalée. Pourquoi seulement
le niveau : l'étape 3 trouve la victoire à domicile, le nul après 60' et le
vainqueur de la prolongation déjà justes en séries (série_ecarts_report.json).

Variantes, fixées avant la mesure (décision d'Ireina, 2026-12-08) :
  A  un multiplicateur m = Σ buts réglementaires observés / Σ λ servis,
     sur les séries des saisons précédentes ;
  B  deux multiplicateurs : matchs où une équipe peut être éliminée (une
     équipe à 3 victoires avant le match, match 7 compris) et autres matchs.
Le tournoi à la ronde de 2020 (pas une série, fusillade possible) est exclu de
l'ajustement et de la note. La bulle 2019-20 est gardée (décision 2026-12-05 :
gardée pour le niveau de buts).

Walk-forward : pour les séries de S, couche ajustée sur les séries des saisons
< S, au moins MIN_PRIOR_SEASONS saisons. Saisons notées : 2014-15 → 2025-26.

CRITÈRE, FIXÉ AVANT LA MESURE (décision d'Ireina, 2026-12-08) :
  métrique  déviance de Poisson des buts réglementaires par équipe (celle de
            measure_level.py), couche − sans couche, par match ;
  ADOPTER   z ≤ −2 apparié par match ET z ≤ −2 par saison, ET gain sur au
            moins 70 % des saisons ;
  contrôle  la log-loss du plus de 5,5 (score final) ne se dégrade pas
            (z < +2), sinon REJETÉE quel que soit le reste ;
  B plutôt que A seulement si B passe ET bat A (B − A : z ≤ −2 par match).
Sinon : NON TRANCHABLE (ou PIRE si z ≥ +2) → pas de couche.

    cd ml/python
    python explore_series/s2_couche.py                 # mesure → series_layer_report.json
    python explore_series/s2_couche.py --write-layer   # + series_layer.json si ADOPTER

`series_layer.json` (servi par ml_service à l'étape 5) est ajusté sur TOUTES
les saisons de séries prédites, comme `correction_layer.json`.
"""
import argparse
import json
import os
import sys

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import s1_ecarts as S1  # noqa: E402  (fixe aussi le dossier courant et sys.path)

import backtest_walkforward as BW  # noqa: E402
from score_model import ScoreDistribution, lambdas_for_home_win  # noqa: E402

REPORT = f"{BW.MODELS}/series_layer_report.json"
LAYER = f"{BW.MODELS}/series_layer.json"
MIN_PRIOR_SEASONS = 3
FIRST_SCORED = 2014
SEASON_SHARE = 0.70
M_MIN, M_MAX = 0.80, 1.20          # au-delà : un problème de données, pas un effet séries
OVER_LINE = 5.5


def elimination_flag(df: pd.DataFrame) -> np.ndarray:
    hw = df["home_series_wins_before"].astype(float)
    aw = df["away_series_wins_before"].astype(float)
    return ((hw == 3) | (aw == 3)).to_numpy()


def ratio(obs, lam) -> float:
    return float(np.clip(np.sum(obs) / np.sum(lam), M_MIN, M_MAX))


def fit(train: pd.DataFrame, variant: str) -> dict:
    obs = (train["home_reg"] + train["away_reg"]).to_numpy(float)
    lam = (train["lh_s"] + train["la_s"]).to_numpy(float)
    if variant == "A":
        return {"m": ratio(obs, lam)}
    e = train["_elim"].to_numpy(bool)
    return {"m_elim": ratio(obs[e], lam[e]), "m_autres": ratio(obs[~e], lam[~e])}


def multipliers(df: pd.DataFrame, params: dict) -> np.ndarray:
    if "m" in params:
        return np.full(len(df), params["m"])
    return np.where(df["_elim"].to_numpy(bool), params["m_elim"], params["m_autres"])


def dev(y, mu):
    y, mu = np.asarray(y, float), np.clip(np.asarray(mu, float), 1e-6, None)
    with np.errstate(divide="ignore", invalid="ignore"):
        return 2.0 * (np.where(y > 0, y * np.log(y / mu), 0.0) - (y - mu))


def score(df: pd.DataFrame, folds: dict, mult: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(déviance par match, log-loss du plus de 5,5) avec le total multiplié par `mult`."""
    devs, lls = [], []
    for r, m in zip(df.itertuples(index=False), mult):
        fold = folds[int(r.season) + 1]
        tau, pot = S1._tau_in(fold["tau"]), S1.p_ot_fn_of(fold)
        if m == 1.0:
            lh, la = r.lh_s, r.la_s
        else:
            lh, la = lambdas_for_home_win(m * (r.lh_s + r.la_s), float(r.p_ml_s), pot, tau)
        d = ScoreDistribution(lh, la, pot(lh, la), tau)
        devs.append((dev(r.home_reg, lh) + dev(r.away_reg, la)) / 2.0)
        y = float(r.home_score + r.away_score > OVER_LINE)
        p = float(np.clip(d.p_over(OVER_LINE), 1e-7, 1 - 1e-7))
        lls.append(-(y * np.log(p) + (1 - y) * np.log(1 - p)))
    return np.array(devs), np.array(lls)


def judge(delta: np.ndarray, seasons: np.ndarray) -> dict:
    pr = BW._paired(delta)
    us = np.unique(seasons)
    means = np.array([delta[seasons == s].mean() for s in us])
    se_s = float(means.std(ddof=1) / np.sqrt(len(us))) if len(us) > 1 else float("nan")
    better = [int(s) for s, m in zip(us, means) if m < 0]
    return {**pr, "z_saisons": round(float(delta.mean()) / se_s, 2) if se_s > 0 else None,
            "saisons_gagnees": better, "part_saisons": round(len(better) / len(us), 3),
            "par_saison": {int(s): round(float(m), 5) for s, m in zip(us, means)}}


def verdict(main: dict, ctrl: dict) -> str:
    if ctrl["z"] is not None and ctrl["z"] >= 2:
        return "REJETÉE (plus de 5,5 dégradé)"
    if (main["z"] is not None and main["z"] <= -2 and main["z_saisons"] is not None
            and main["z_saisons"] <= -2 and main["part_saisons"] >= SEASON_SHARE):
        return "ADOPTER"
    if main["z"] is not None and main["z"] >= 2:
        return "PIRE"
    return "NON TRANCHABLE"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--write-layer", action="store_true",
                    help="écrit series_layer.json si la variante retenue est ADOPTER")
    args = ap.parse_args()
    if not (os.path.exists(S1.PREDS) and os.path.exists(S1.FOLDS)):
        print("❌ Prédictions absentes — lance d'abord : python explore_series/s1_ecarts.py")
        sys.exit(1)

    P, folds = S1.load_preds()
    S = S1.served_chain(P, folds)
    S = S[~S["round_robin"]].reset_index(drop=True)
    S["_elim"] = elimination_flag(S)
    seasons = sorted(int(s) for s in S["season"].unique())
    print(f"{len(S)} matchs de séries servis ({seasons[0]}-{seasons[-1]}), "
          f"dont {int(S['_elim'].sum())} où une équipe peut être éliminée")

    base_dev, base_ll = {}, {}
    res = {v: {"dev": [], "ll": [], "params": {}} for v in ("A", "B")}
    lab = []
    for s in seasons:
        prior = S[S["season"] < s]
        if s < FIRST_SCORED or prior["season"].nunique() < MIN_PRIOR_SEASONS:
            continue
        cur = S[S["season"] == s]
        base_dev[s], base_ll[s] = score(cur, folds, np.ones(len(cur)))
        for v in res:
            prm = fit(prior, v)
            d, ll = score(cur, folds, multipliers(cur, prm))
            res[v]["dev"].append(d - base_dev[s])
            res[v]["ll"].append(ll - base_ll[s])
            res[v]["params"][s] = {k: round(x, 4) for k, x in prm.items()}
        lab.append(np.full(len(cur), s))
        print(f"   {s}-{str(s + 1)[2:]}  {len(cur):>3} matchs  "
              f"A {res['A']['params'][s]}  B {res['B']['params'][s]}", flush=True)
    lab = np.concatenate(lab)

    out = {"protocol": {
        "metrique": "déviance de Poisson des buts réglementaires par équipe, couche − sans couche",
        "adopter_si": "z ≤ −2 par match ET par saison, gain sur ≥ 70 % des saisons ; plus de 5,5 non dégradé (z < +2)",
        "b_plutot_que_a": "B passe ET B − A : z ≤ −2 par match",
        "ajustement": f"séries des saisons < S (au moins {MIN_PRIOR_SEASONS}), saisons notées ≥ {FIRST_SCORED}",
        "exclus": "tournoi à la ronde 2020"}, "variantes": {}}
    print("\nDéviance (couche − sans couche ; négatif = mieux) et contrôle plus de 5,5 :")
    for v in res:
        d, ll = np.concatenate(res[v]["dev"]), np.concatenate(res[v]["ll"])
        main_, ctrl = judge(d, lab), judge(ll, lab)
        out["variantes"][v] = {"deviance": main_, "plus_5_5": ctrl, "verdict": verdict(main_, ctrl),
                               "parametres_par_saison": res[v]["params"]}
        print(f"   {v} : {main_['delta']:+.5f} (z {main_['z']:+.2f} par match, "
              f"{main_['z_saisons']:+.2f} par saison), {len(main_['saisons_gagnees'])}/"
              f"{len(np.unique(lab))} saisons ; plus de 5,5 {ctrl['delta']:+.5f} (z {ctrl['z']:+.2f})"
              f"  → {out['variantes'][v]['verdict']}")
    ba = np.concatenate(res["B"]["dev"]) - np.concatenate(res["A"]["dev"])
    out["b_moins_a"] = judge(ba, lab)
    print(f"   B − A : {out['b_moins_a']['delta']:+.5f} (z {out['b_moins_a']['z']:+.2f} par match)")

    vA, vB = out["variantes"]["A"]["verdict"], out["variantes"]["B"]["verdict"]
    chosen = ("B" if vB == "ADOPTER" and out["b_moins_a"]["z"] is not None and out["b_moins_a"]["z"] <= -2
              else "A" if vA == "ADOPTER" else None)
    out["retenue"] = chosen
    print(f"\nVariante retenue : {chosen or 'aucune — pas de couche de séries'}")

    if chosen:
        final = fit(S, chosen)
        out["couche"] = {"variant": chosen, **{k: round(x, 6) for k, x in final.items()},
                         "n_games": int(len(S)), "seasons": seasons,
                         "measured": {k: out["variantes"][chosen]["deviance"][k]
                                      for k in ("delta", "z", "z_saisons", "part_saisons")}}
        print(f"Couche finale (toutes saisons) : {out['couche']}")
        if args.write_layer:
            with open(LAYER, "w", encoding="utf-8") as fh:
                json.dump({**out["couche"], "verdict": "ADOPTER",
                           "applies_to": "matchs de séries (gameType 3), hors tournoi à la ronde",
                           "elimination_rule": "une équipe à 3 victoires avant le match"},
                          fh, indent=2, ensure_ascii=False)
            print(f"OK {LAYER} (servi par ml_service à l'étape 5)")
    with open(REPORT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2, ensure_ascii=False)
    print(f"OK {REPORT}")


if __name__ == "__main__":
    main()
