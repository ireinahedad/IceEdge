"""Peut-on se passer de la couche de correction et de la bissection ?

Commentaire du 2026-11-16 sur la section 4.5, test demandé le 2026-12-13. La
couche répare un défaut de construction : le modèle empilé ne voit jamais
l'écart entre les deux équipes, et son objectif (déviance de Poisson)
récompense le niveau des buts plutôt que leur partage. Deux variantes :

  V1  le modèle de score empilé, avec en plus les écarts de la couche comme
      variables de la ligne (équipe qui attaque − équipe qui défend) :
      dos-à-dos, part des xG à 5 c. 5 court terme, xG de l'alignement,
      star power (l'écart d'ELO y est déjà) ; servi SANS couche ;
  V2  deux modèles au niveau du match : un pour le total des buts
      réglementaires (count:poisson), un pour la victoire (binary:logistic),
      sur les variables des deux lignes du match ; les λ sont recomposés par
      la bissection de `lambdas_for_home_win` (total gardé, victoire = celle
      du modèle de victoire) ; SANS couche.

RÉFÉRENCE : la chaîne servie rejouée en walk-forward strict, comme
`backtest_walkforward.py --correction` : modèle de score (`_eval_v2`, λ
out-of-fold pour τ et la prolongation), puis couche C à 5 variables ajustée sur
les prédictions hors échantillon des saisons < S (au moins 3).

PROTOCOLE, FIXÉ AVANT TOUT RUN :
  • modèles ajustés sur les saisons < S ; saisons évaluées : celles où la
    couche a au moins 3 saisons passées, soit 2015-16 à 2026-27 (début) ;
  • métrique qui DÉCIDE : log-loss moneyline, par match, contre la chaîne ;
  • REMPLACEMENT de la chaîne si, et seulement si : z apparié <= -2,24
    (Bonferroni, 2 variantes) ET gain sur >= 70 % des saisons ET déviance de
    Poisson du total des buts pas significativement dégradée (z < +2) ;
  • la règle de retrait (section 6) s'applique : sans preuve d'un gain, la
    chaîne actuelle reste, même si une variante fait jeu égal.
Hyperparamètres : V1 a sa propre recherche par saison (8 essais, comme la
référence) ; V2 garde les paramètres par défaut du modèle de score avec arrêt
précoce (désavantage assumé, signalé dans le rapport).

Sortie : ../../models/sans_couche_report.json (ASCII échappé, utf-8).
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost as xgb

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import backtest_walkforward as BW            # noqa: E402
import train_score as TS                     # noqa: E402
from score_model import (ScoreDistribution, fit_margin_correction,  # noqa: E402
                         lambdas_for_home_win)

REPORT = HERE.parents[1] / "models" / "sans_couche_report.json"
Z = 2.24
SHARE = 0.70
DIFFS = ["b2b", "ev_xgf_pct_s", "lineup_xg", "star_power"]
NEED = ["home_reg_score", "away_reg_score", "went_to_ot", "total_goals"]


def ll(y, p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))


def dev(y, mu):
    mu = np.clip(mu, 1e-6, None)
    with np.errstate(divide="ignore", invalid="ignore"):
        return 2.0 * (np.where(y > 0, y * np.log(y / mu), 0.0) - (y - mu))


def chain_fold(train_df, test_df, atk, dfn, params):
    """`BW._eval_v2` sans γ, qui rend aussi les λ, τ et la prolongation."""
    feats = TS.stacked_features(atk, dfn)
    cut = int(len(train_df) * 0.85)
    tr, cal = train_df.iloc[:cut].reset_index(drop=True), train_df.iloc[cut:].reset_index(drop=True)
    s_tr, s_cal = TS.stack(tr, atk, dfn), TS.stack(cal, atk, dfn)
    m = xgb.train(params, TS.dm(s_tr, feats), num_boost_round=700,
                  evals=[(TS.dm(s_cal, feats), "cal")], early_stopping_rounds=40,
                  verbose_eval=False)
    ot = train_df[train_df["went_to_ot"] == 1]
    p_ot_home = float((ot["home_score"] > ot["away_score"]).mean())
    lh_tr, la_tr = TS.oof_lambdas(train_df, feats, params, int(m.best_iteration) + 1,
                                  atk_cols=atk, def_cols=dfn)
    tau = fit_margin_correction(
        (train_df["home_reg_score"] - train_df["away_reg_score"]).to_numpy(),
        TS.expected_margin_pmf(lh_tr, la_tr))
    ot_model = TS.fit_ot_model(train_df.reset_index(drop=True), lh_tr, la_tr, p_ot_home)
    s_te = TS.stack(test_df.reset_index(drop=True), atk, dfn)
    lh, la = TS.lambdas_for(m, feats, s_te, len(test_df))
    p_ot = np.broadcast_to(np.asarray(TS.p_ot_series(ot_model, lh, la, p_ot_home), float),
                           (len(lh),))
    p_ml = np.array([ScoreDistribution(h, a, po, tau).p_home_win()
                     for h, a, po in zip(lh, la, p_ot)])

    def p_ot_fn(h, a):
        return float(np.asarray(TS.p_ot_series(ot_model, np.array([h]), np.array([a]),
                                               p_ot_home)).ravel()[0])
    return {"lh": lh, "la": la, "p": p_ml, "tau": tau, "p_ot_fn": p_ot_fn}


def game_matrix(df, atk, dfn):
    """Une ligne par match : les variables des deux lignes empilées, côte à côte."""
    s = TS.stack(df.reset_index(drop=True), atk, dfn)
    feats = [f for f in TS.stacked_features(atk, dfn) if f != "is_home"]
    h = s[s["_side"] == "home"].set_index("_row")[feats].add_prefix("h_")
    a = s[s["_side"] == "away"].set_index("_row")[feats].add_prefix("a_")
    return h.join(a).sort_index()


def v2_fold(train_df, test_df, ref, base_params):
    atk, dfn = list(TS.ATK_COLS), list(TS.DEF_COLS)
    Xtr, Xte = game_matrix(train_df, atk, dfn), game_matrix(test_df, atk, dfn)
    cut = int(len(Xtr) * 0.85)
    tot = (train_df["home_reg_score"] + train_df["away_reg_score"]).to_numpy(float)
    win = train_df["home_win"].to_numpy(float)
    out = {}
    for name, y, obj in (("total", tot, "count:poisson"), ("win", win, "binary:logistic")):
        p = {**base_params, "objective": obj, "seed": 42,
             "eval_metric": "poisson-nloglik" if obj == "count:poisson" else "logloss"}
        d_tr = xgb.DMatrix(Xtr.iloc[:cut].values.astype(np.float32), label=y[:cut],
                           missing=np.nan)
        d_ca = xgb.DMatrix(Xtr.iloc[cut:].values.astype(np.float32), label=y[cut:],
                           missing=np.nan)
        m = xgb.train(p, d_tr, num_boost_round=1500, evals=[(d_ca, "cal")],
                      early_stopping_rounds=40, verbose_eval=False)
        out[name] = m.predict(xgb.DMatrix(Xte.values.astype(np.float32), missing=np.nan),
                              iteration_range=(0, m.best_iteration + 1))
    lh, la = np.empty(len(Xte)), np.empty(len(Xte))
    for i, (t, pw) in enumerate(zip(out["total"], out["win"])):
        lh[i], la[i] = lambdas_for_home_win(float(t), float(pw), ref["p_ot_fn"], ref["tau"])
    return {"lh": lh, "la": la, "p": np.asarray(out["win"], float)}


def paired(d):
    se = float(d.std(ddof=1) / math.sqrt(len(d)))
    return {"n": int(len(d)), "delta": round(float(d.mean()), 6), "se": round(se, 6),
            "z": round(float(d.mean()) / se, 2) if se > 0 else 0.0}


def main():
    t0 = time.time()
    df = pd.read_csv(BW.DATA, low_memory=False)
    df["season"] = df["date"].map(BW.season_of)
    for c in DIFFS:
        df[f"home_{c}d"] = df[f"home_{c}"] - df[f"away_{c}"]
        df[f"away_{c}d"] = df[f"away_{c}"] - df[f"home_{c}"]
    atk0, dfn0 = list(TS.ATK_COLS), list(TS.DEF_COLS)
    atk1 = atk0 + [f"{c}d" for c in DIFFS]
    base = BW.base_score_params(8)
    seasons = [s for s in sorted(df["season"].unique())
               if s >= 2012 and (df["season"] < s).sum() >= 800
               and df.loc[df["season"] == s, "home_reg_score"].notna().sum() >= 50]
    P = {}
    for s in seasons:
        prior = df[df["season"] < s].dropna(subset=NEED).reset_index(drop=True)
        cur = df[df["season"] == s].dropna(subset=NEED).reset_index(drop=True)
        cut = int(len(prior) * 0.85)
        par0 = BW.search_params_fold(prior.iloc[:cut].reset_index(drop=True),
                                     TS.stacked_features(atk0, dfn0), base, 8, seed=42,
                                     season=s, use_cache=True, atk=atk0, dfn=dfn0)
        par1 = BW.search_params_fold(prior.iloc[:cut].reset_index(drop=True),
                                     TS.stacked_features(atk1, dfn0), base, 8, seed=42,
                                     season=s, use_cache=True, atk=atk1, dfn=dfn0)
        ref = chain_fold(prior, cur, atk0, dfn0, par0)
        v1 = chain_fold(prior, cur, atk1, dfn0, par1)
        v2 = v2_fold(prior, cur, ref, {k: v for k, v in base.items()})
        P[s] = {"ref": ref, "v1": v1, "v2": v2, "y": cur["home_win"].to_numpy(float),
                "tot": (cur["home_reg_score"] + cur["away_reg_score"]).to_numpy(float),
                "X": BW._correction_X(cur, BW.CORRECTION_FEATURES)}
        print(f"{s}-{str(s + 1)[2:]} {len(cur):>5}  ML ref {ll(P[s]['y'], ref['p']).mean():.5f}"
              f"  V1 {ll(P[s]['y'], v1['p']).mean():.5f}  V2 {ll(P[s]['y'], v2['p']).mean():.5f}"
              f"  ({time.time() - t0:.0f} s)", flush=True)

    ks = sorted(P)
    acc = {k: [] for k in ("chain", "raw", "v1", "v2", "v1c", "dev_ref", "dev_v1", "dev_v2", "s")}
    for i, s in enumerate(ks):
        past = ks[:i]
        if len(past) < BW.RECAL_MIN_SEASONS:
            continue
        y, Xp = P[s]["y"], {}
        for key in ("ref", "v1"):
            y_tr = np.concatenate([P[x]["y"] for x in past])
            lp_tr = BW._logit(np.concatenate([P[x][key]["p"] for x in past]))
            X_tr = np.concatenate([P[x]["X"] for x in past])
            mu, sd = np.nanmean(X_tr, axis=0), np.nanstd(X_tr, axis=0)
            sd[sd == 0] = 1.0
            Xtr = np.column_stack([lp_tr, np.nan_to_num((X_tr - mu) / sd, nan=0.0)])
            Xte = np.column_stack([BW._logit(P[s][key]["p"]),
                                   np.nan_to_num((P[s]["X"] - mu) / sd, nan=0.0)])
            b, _ = BW._logistic_offset(y_tr, Xtr, np.zeros(len(y_tr)))
            Xp[key] = 1 / (1 + np.exp(-(b[0] + Xte @ b[1:])))
        acc["chain"].append(ll(y, Xp["ref"]))
        acc["v1c"].append(ll(y, Xp["v1"]))
        acc["raw"].append(ll(y, P[s]["ref"]["p"]))
        acc["v1"].append(ll(y, P[s]["v1"]["p"]))
        acc["v2"].append(ll(y, P[s]["v2"]["p"]))
        for key, name in (("ref", "dev_ref"), ("v1", "dev_v1"), ("v2", "dev_v2")):
            acc[name].append(dev(P[s]["tot"], P[s][key]["lh"] + P[s][key]["la"]))
        acc["s"].append(np.full(len(y), s))
    A = {k: np.concatenate(v) for k, v in acc.items()}
    S = A["s"]
    us = np.unique(S)
    out = {"protocol": {
        "reference": "chaine servie : modele de score + couche C (5 variables) walk-forward",
        "metric": "log-loss moneyline par match, contre la chaine",
        "replace_if": "z <= -2.24 ET >= 70% des saisons ET deviance du total z < +2",
        "seasons": [int(x) for x in us],
        "v2_params": "parametres par defaut du modele de score, arret precoce (desavantage assume)"},
        "chain": {"ml": round(float(A["chain"].mean()), 6),
                  "raw_ml": round(float(A["raw"].mean()), 6),
                  "dev_total": round(float(A["dev_ref"].mean()), 6), "n": int(len(S))},
        "variants": {}}
    print(f"\nchaine {out['chain']['ml']}  (modele brut {out['chain']['raw_ml']})")
    for v, ml_key, dev_key, cand in (("V1", "v1", "dev_v1", True), ("V2", "v2", "dev_v2", True),
                                     ("V1_plus_couche", "v1c", "dev_v1", False),
                                     ("brut_sans_couche", "raw", "dev_ref", False)):
        d = A[ml_key] - A["chain"]
        dd = A[dev_key] - A["dev_ref"]
        better = int(sum(d[S == x].mean() < 0 for x in us))
        r = {"moneyline_vs_chain": paired(d), "dev_total_vs_chain": paired(dd),
             "seasons_better": better, "n_seasons": int(len(us)),
             "by_season": {int(x): round(float(d[S == x].mean()), 6) for x in us}}
        if cand:
            ok = (r["moneyline_vs_chain"]["z"] <= -Z and better / len(us) >= SHARE
                  and r["dev_total_vs_chain"]["z"] < 2)
            r["verdict"] = ("REMPLACER" if ok else "PIRE" if r["moneyline_vs_chain"]["z"] >= Z
                            else "NON TRANCHABLE")
        out["variants"][v] = r
        print(f"{v:>17}: ML {r['moneyline_vs_chain']['delta']:+.5f} "
              f"(z {r['moneyline_vs_chain']['z']:+.2f}, {better}/{len(us)})  total "
              f"{r['dev_total_vs_chain']['delta']:+.5f} (z {r['dev_total_vs_chain']['z']:+.2f})"
              f"  {r.get('verdict', '')}")
    with open(REPORT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2)
    print(f"OK {REPORT} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
