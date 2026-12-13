"""Arrêt précoce sur le moneyline et pondération des saisons récentes,
pour le modèle de score (commentaire du 2026-11-16 sur la section 4.2, tests
demandés le 2026-12-13).

La piste : l'arrêt précoce se fait sur la déviance de Poisson, dominée par le
NIVEAU des buts, alors que la victoire dépend de l'ÉCART entre les λ ; et les
λ sont trop resserrés (pente de recalibration 1,20 à 1,28, section 4.5).

PROTOCOLE, FIXÉ AVANT TOUT RUN :
  • walk-forward, saisons >= 2012 avec >= 800 matchs d'historique, mêmes
    saisons et même évaluation que `test_demi_vies.py` (`_recency_eval`) ;
  • mêmes hyperparamètres par fold pour toutes les variantes (cache de
    `search_params_fold`, choisis sur le modèle actuel) ; τ ajusté par variante ;
  • métrique qui DÉCIDE : log-loss moneyline du modèle de score (Poisson x τ,
    avant la couche de correction), par match — c'est ce que la piste vise ;
    puck line, déviance et pente de recalibration affichées ;
  • ADOPTION si, et seulement si : z apparié <= -2,39 (5 % bilatéral, Bonferroni
    pour 3 variantes) ET gain sur >= 70 % des saisons ET puck line pas
    significativement dégradée (z < +2).
  • Une variante adoptée ici n'est servie qu'après une confirmation sur la
    chaîne servie (couche de correction réajustée en walk-forward) : la couche
    peut absorber un gain mesuré sur le modèle brut.

VARIANTES
  ES_ML : arrêt précoce sur la log-loss moneyline dérivée des λ sur la tranche
          d'arrêt (15 % finaux du train) : Poisson indépendant, égalité
          partagée selon la part de victoires à domicile en prolongation du
          train. Même plafond de 700 tours, même patience de 40.
  W_H4, W_H8 : chaque saison d'entraînement pèse 0,5^(âge / H), l'âge en
          saisons depuis la plus récente du fold (levier B de `--recency`,
          déjà mesuré le 2026-09-27, refait sur le jeu de données actuel).
          L'arrêt précoce et τ restent non pondérés.

Sortie : ../models/arret_poids_report.json (ASCII échappé, utf-8).
"""
from __future__ import annotations

import json
import time

import numpy as np
import pandas as pd
import xgboost as xgb
from scipy.stats import poisson

import backtest_walkforward as BW
import train_score as TS
from score_model import ScoreDistribution, fit_margin_correction

REPORT = "../models/arret_poids_report.json"
Z = 2.39
SEASON_SHARE = 0.70
G = np.arange(14)


def p_home_poisson(lh, la, p_ot):
    ph = poisson.pmf(G[None, :], lh[:, None])
    pa = poisson.pmf(G[None, :], la[:, None])
    joint = ph[:, :, None] * pa[:, None, :]
    win = np.tril(np.ones((14, 14)), -1)     # i > j
    p_reg = (joint * win[None]).sum((1, 2))
    tie = np.einsum("nii->n", joint)
    return p_reg + p_ot * tie


def evaluate(train_df, test_df, feats, params, es_ml=False, weight_hl=None):
    cut = int(len(train_df) * 0.85)
    tr_g, cal_g = train_df.iloc[:cut].reset_index(drop=True), \
        train_df.iloc[cut:].reset_index(drop=True)
    s_tr, s_cal = TS.stack(tr_g), TS.stack(cal_g)
    d_tr, d_cal = TS.dm(s_tr, feats), TS.dm(s_cal, feats)
    if weight_hl:
        last = BW.season_of(train_df["date"].iloc[-1])
        age = last - s_tr["date"].map(BW.season_of).to_numpy()
        d_tr.set_weight((0.5 ** (age / weight_hl)).astype(np.float32))
    p = dict(params)
    kw = {}
    if es_ml:
        ot = tr_g[tr_g["went_to_ot"] == 1]
        p_ot = float((ot["home_score"] > ot["away_score"]).mean())
        y_cal = cal_g["home_win"].to_numpy(dtype=float)
        rows = s_cal["_row"].to_numpy()
        home = (s_cal["_side"] == "home").to_numpy()
        n_cal = len(cal_g)

        def ml_logloss(predt, dmat):
            lh, la = np.empty(n_cal), np.empty(n_cal)
            lh[rows[home]] = predt[home]
            la[rows[~home]] = predt[~home]
            q = np.clip(p_home_poisson(lh, la, p_ot), 1e-6, 1 - 1e-6)
            return "ml_logloss", float(-(y_cal * np.log(q)
                                         + (1 - y_cal) * np.log(1 - q)).mean())
        p["disable_default_eval_metric"] = 1
        kw["custom_metric"] = ml_logloss
    m = xgb.train(p, d_tr, num_boost_round=700, evals=[(d_cal, "cal")],
                  early_stopping_rounds=40, verbose_eval=False, **kw)
    n_rounds = int(m.best_iteration) + 1

    s_full = TS.stack(train_df.reset_index(drop=True))
    lam_h_tr, lam_a_tr = TS.lambdas_for(m, feats, s_full, len(train_df))
    tau = fit_margin_correction(
        (train_df["home_reg_score"] - train_df["away_reg_score"]).to_numpy(),
        TS.expected_margin_pmf(lam_h_tr, lam_a_tr))
    s_te = TS.stack(test_df.reset_index(drop=True))
    mu = m.predict(TS.dm(s_te, feats, with_label=False))
    y = s_te["y"].to_numpy(dtype=float)
    mu_c = np.clip(mu, 1e-6, None)
    with np.errstate(divide="ignore", invalid="ignore"):
        dev_row = 2.0 * (np.where(y > 0, y * np.log(y / mu_c), 0.0) - (y - mu_c))
    n = len(test_df)
    rows, sides = s_te["_row"].to_numpy(), s_te["_side"].to_numpy()
    lam_h, lam_a, dev = np.full(n, np.nan), np.full(n, np.nan), np.zeros(n)
    lam_h[rows[sides == "home"]] = mu[sides == "home"]
    lam_a[rows[sides == "away"]] = mu[sides == "away"]
    np.add.at(dev, rows, dev_row)
    dists = [ScoreDistribution(h, a, tau=tau) for h, a in zip(lam_h, lam_a)]

    def ll(yv, q):
        q = np.clip(q, 1e-6, 1 - 1e-6)
        return -(yv * np.log(q) + (1 - yv) * np.log(1 - q))
    margin = (test_df["home_score"] - test_df["away_score"]).to_numpy(dtype=float)
    p_hc = np.array([d.p_home_cover_minus_15() for d in dists])
    p_ac = 1.0 - np.array([d.p_home_cover_plus_15() for d in dists])
    pl = 0.5 * (ll((margin >= 2).astype(float), p_hc)
                + ll((margin <= -2).astype(float), p_ac))
    p_ml = np.array([d.p_home_win() for d in dists])
    ml = ll(test_df["home_win"].to_numpy(dtype=float), p_ml)
    return {"pl": pl, "ml": ml, "dev": dev / 2.0, "p": p_ml,
            "y": test_df["home_win"].to_numpy(dtype=float), "rounds": n_rounds}


def slope(p, y):
    """Pente de la recalibration logistique y ~ a + b logit(p) (Newton)."""
    x = np.log(p / (1 - p))
    X = np.column_stack([np.ones_like(x), x])
    w = np.array([0.0, 1.0])
    for _ in range(50):
        q = 1 / (1 + np.exp(-X @ w))
        g = X.T @ (y - q)
        H = X.T @ (X * (q * (1 - q))[:, None])
        step = np.linalg.solve(H, g)
        w = w + step
        if np.abs(step).max() < 1e-10:
            break
    return float(w[1])


def paired(delta):
    se = float(delta.std(ddof=1) / np.sqrt(len(delta)))
    return {"n": len(delta), "delta": round(float(delta.mean()), 6),
            "se": round(se, 6), "z": round(float(delta.mean()) / se, 2)}


def main():
    t0 = time.time()
    df = pd.read_csv(BW.DATA, low_memory=False)
    df["season"] = df["date"].map(BW.season_of)
    seasons = [s for s in sorted(df["season"].unique())
               if s >= 2012 and (df["season"] < s).sum() >= 800
               and df.loc[df["season"] == s, "home_reg_score"].notna().sum() >= 50]
    need = ["home_reg_score", "away_reg_score", "went_to_ot", "total_goals"]
    feats = TS.stacked_features()
    base = BW.base_score_params(8)
    variants = [("actuel", {}), ("ES_ML", {"es_ml": True}),
                ("W_H4", {"weight_hl": 4}), ("W_H8", {"weight_hl": 8})]
    per = {v: {k: [] for k in ("pl", "ml", "dev", "p", "y", "season")}
           for v, _ in variants}
    rounds = {v: [] for v, _ in variants}
    for s in seasons:
        tr = df[df["season"] < s].dropna(subset=need).reset_index(drop=True)
        te = df[df["season"] == s].dropna(subset=need).reset_index(drop=True)
        cut = int(len(tr) * 0.85)
        params = BW.search_params_fold(tr.iloc[:cut].reset_index(drop=True), feats,
                                       base, 8, seed=42, season=s, use_cache=True)
        line = []
        for name, kw in variants:
            r = evaluate(tr, te, feats, params, **kw)
            for k in ("pl", "ml", "dev", "p", "y"):
                per[name][k].append(r[k])
            per[name]["season"].append(np.full(len(te), s))
            rounds[name].append(r["rounds"])
            line.append(f"{r['ml'].mean():.5f}/{r['rounds']}")
        print(f"{s}-{str(s + 1)[2:]} {len(te):>5} " + " ".join(line)
              + f"  ({time.time() - t0:.0f} s)", flush=True)

    cat = {v: {k: np.concatenate(x) for k, x in d.items()} for v, d in per.items()}
    ref = cat["actuel"]
    n_seas = len(seasons)
    out = {"protocol": {
        "metric": "log-loss moneyline du modele de score (Poisson x tau, avant la "
                  "couche de correction), par match",
        "adopt_if": f"z <= -{Z} ET gain sur >= 70% des saisons ET puck line z < +2",
        "then": "confirmation sur la chaine servie avant toute mise en service",
        "seasons": [int(s) for s in seasons],
        "params": "hyperparametres par fold du modele actuel (cache), communs"},
        "baseline": {"ll_moneyline": round(float(ref["ml"].mean()), 6),
                     "ll_puckline": round(float(ref["pl"].mean()), 6),
                     "deviance": round(float(ref["dev"].mean()), 6),
                     "slope": round(slope(ref["p"], ref["y"]), 3),
                     "median_rounds": int(np.median(rounds["actuel"])),
                     "n_games": int(len(ref["ml"]))},
        "variants": {}}
    print(f"\nactuel : pente {out['baseline']['slope']}, "
          f"tours medians {out['baseline']['median_rounds']}")
    print(f"{'variante':>8} {'dML':>9} {'z':>6} {'saisons+':>8} {'dPL':>9} "
          f"{'z PL':>6} {'dDEV':>9} {'pente':>6} {'tours':>5}  verdict")
    for name, _ in variants[1:]:
        v = cat[name]
        dml, dpl, ddev = v["ml"] - ref["ml"], v["pl"] - ref["pl"], v["dev"] - ref["dev"]
        better = [int(s) for s in seasons if dml[ref["season"] == s].mean() < 0]
        p_ml, p_pl, p_dev = paired(dml), paired(dpl), paired(ddev)
        share = len(better) / n_seas
        adopt = p_ml["z"] <= -Z and share >= SEASON_SHARE and p_pl["z"] < 2
        verdict = "ADOPTER" if adopt else ("PIRE" if p_ml["z"] >= Z
                                           else "NON TRANCHABLE")
        sl = slope(v["p"], v["y"])
        out["variants"][name] = {
            "moneyline": p_ml, "puckline": p_pl, "deviance": p_dev,
            "slope": round(sl, 3), "median_rounds": int(np.median(rounds[name])),
            "seasons_better": better, "share_seasons_better": round(share, 3),
            "verdict": verdict,
            "by_season": [{"season": int(s),
                           "d_moneyline": round(float(dml[ref["season"] == s].mean()), 6),
                           "d_puckline": round(float(dpl[ref["season"] == s].mean()), 6)}
                          for s in seasons]}
        print(f"{name:>8} {p_ml['delta']:>+9.5f} {p_ml['z']:>+6.2f} "
              f"{len(better):>3}/{n_seas:<4} {p_pl['delta']:>+9.5f} {p_pl['z']:>+6.2f} "
              f"{p_dev['delta']:>+9.5f} {sl:>6.3f} {int(np.median(rounds[name])):>5}  "
              f"{verdict}")
    with open(REPORT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2)
    print(f"\nOK {REPORT} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
