"""Trois références manquantes à la section 6 : ouverture, logistique, ELO réestimé.

Question posée le 2026-11-16 (commentaire « Baselines » de la section 6) :
  1. La cote d'OUVERTURE. Le modèle bat-il l'ouverture en log-loss ? C'est elle
     qui donne son sens à la CLV.
  2. Une RÉGRESSION LOGISTIQUE sur les mêmes variables que le modèle de score :
     ce que XGBoost et la matrice de scores apportent vraiment.
  3. Un ELO dont K et l'avantage de la glace sont RÉESTIMÉS sur nos données,
     plutôt que les paramètres de FiveThirtyEight.
Plus une lecture relative : quelle part de l'écart « probabilité constante →
clôture » le modèle comble-t-il ?

Échantillon : walk-forward, chaîne servie (matchs cotés, saisons dont la couche
de correction est hors échantillon), comme m9_bootstrap_jours.py. Chaque
référence est elle aussi walk-forward : pour la saison S, ajustée sur les
seules saisons < S. Tests appariés par match, z par saison à côté, z par blocs
de journées. Écart NÉGATIF = le premier nommé fait mieux.

Aucune règle d'adoption : ce sont des références, rien n'est servi ici.
Attention, ouverture : le modèle « complet » connaît le gardien et l'alignement
réels, inconnus à l'ouverture. La comparaison équitable est le modèle « matin »
(sans ces 7 variables, out/pml_matin_*.npz, modèle brut sans couche).

    python explore_marche/m10_references.py   # -> ml/models/references_report.json
"""
import glob, json, os, sys
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import m1_melange as M1                       # noqa: E402  (chdir vers ml/python)
from m1_melange import BW, ll, fit_logistic, apply_logistic, season_stats  # noqa: E402
from bootstrap_blocs import block_bootstrap   # noqa: E402

REPORT = f"{BW.MODELS}/references_report.json"
DATA = "../data/nhl_games_v4.csv"
BASE = ["xgf60_s", "xgf60_l", "ev_xgf60_s", "ev_xgf_pct_s", "ev_xgf_pct_l", "gf_s", "finishing_s",
        "star_power", "stars_out_weight", "pp_xgf60_s", "rest_days", "b2b", "lineup_xg", "lineup_pts",
        "xga60_s", "xga60_l", "ev_xga60_s", "ga_s", "pk_xga60_s", "goalie_gsax60", "goalie_svpct",
        "goalie_backup"]
K_GRID = [4, 6, 8, 10, 12, 15, 20]
HFA_GRID = [0, 15, 30, 45, 60]
CARRY_GRID = [0.5, 0.7, 0.85]          # part de l'écart à 1500 gardée d'une saison à l'autre


def key(df):
    return (df["date"].astype(str) + "|" + df["home_team"].astype(str) + "|" + df["away_team"].astype(str)).to_numpy()


def ridge_logistic(y, X, lam=1.0, iters=30):
    X1 = np.column_stack([np.ones(len(X)), X])
    b = np.zeros(X1.shape[1])
    R = lam * np.eye(X1.shape[1]); R[0, 0] = 0
    for _ in range(iters):
        p = 1 / (1 + np.exp(-(X1 @ b)))
        g = X1.T @ (p - y) + R @ b
        H = (X1 * (p * (1 - p))[:, None]).T @ X1 + R
        step = np.linalg.solve(H, g)
        b -= step
        if np.abs(step).max() < 1e-8:
            break
    return b


def elo_run(df, K, hfa, carry):
    """ELO sur tous les matchs dans l'ordre ; renvoie p(domicile) AVANT chaque match."""
    r, last = {}, {}
    p = np.empty(len(df))
    for i, (h, a, s, w) in enumerate(zip(df.home_team.values, df.away_team.values,
                                         df.season.values, df.home_win.values)):
        for t in (h, a):
            if t not in r:
                r[t], last[t] = 1500.0, s
            elif last[t] != s:
                r[t], last[t] = 1500 + carry * (r[t] - 1500), s
        e = 1 / (1 + 10 ** (-(r[h] + hfa - r[a]) / 400))
        p[i] = e
        r[h] += K * (w - e)
        r[a] -= K * (w - e)
    return p


def main():
    # ── Prédictions servies (même calcul que m9) ────────────────────────────
    P = {}
    for f in sorted(glob.glob(os.path.join(M1.OUT, "oos_*.npz"))):
        d = np.load(f, allow_pickle=True)
        P[int(os.path.basename(f)[4:8])] = {k: d[k] for k in d.files}
    ks = sorted(P)
    served = {}
    for i, s in enumerate(ks):
        past = ks[:i]
        if len(past) < M1.MIN_PAST:
            continue
        y_tr = np.concatenate([P[x]["y"] for x in past])
        lp_tr = BW._logit(np.concatenate([P[x]["p"] for x in past]))
        X_tr = np.concatenate([P[x]["X"] for x in past])
        mu, sd = np.nanmean(X_tr, axis=0), np.nanstd(X_tr, axis=0)
        sd[sd == 0] = 1.0
        std = lambda X: np.nan_to_num((X - mu) / sd, nan=0.0)
        b = fit_logistic(y_tr, np.column_stack([lp_tr, std(X_tr)]))
        served[s] = apply_logistic(b, np.column_stack([BW._logit(P[s]["p"]), std(P[s]["X"])]))
    E = pd.concat([pd.DataFrame({"key": P[s]["keys"].astype(str), "season": s, "y": P[s]["y"],
                                 "p_servi": served[s], "p_brut": P[s]["p"], "p_close": P[s]["pk"]})
                   for s in sorted(served)], ignore_index=True)
    E = E[np.isfinite(E.p_close)].reset_index(drop=True)
    print(f"   chaîne servie : {len(E)} matchs cotés, saisons {E.season.min()}-{E.season.max()}")

    # Modèle « matin » (sans gardien ni alignement), brut, pour l'ouverture.
    M = []
    for f in sorted(glob.glob(os.path.join(M1.OUT, "pml_matin_*.npz"))):
        d = np.load(f, allow_pickle=True)
        M.append(pd.DataFrame({"key": d["keys"].astype(str), "p_matin": d["p"]}))
    E = E.merge(pd.concat(M).drop_duplicates("key"), on="key", how="left")

    # ── Jeu de données : ouverture, variables, résultats ───────────────────
    G = pd.read_csv(DATA, low_memory=False)
    G = G[G.home_win.notna()].copy()
    G["season"] = G["date"].map(BW.season_of)
    G = G.sort_values(["date", "game_id"], kind="mergesort").reset_index(drop=True)
    G["key"] = key(G)

    # ELO tel quel (paramètres de FiveThirtyEight, colonne du jeu de données)
    # et ELO réestimé : pour la saison S, (K, avantage, report) choisis sur les saisons < S.
    grid = [(K, h, c) for K in K_GRID for h in HFA_GRID for c in CARRY_GRID]
    print(f"   ELO : {len(grid)} réglages …", flush=True)
    yG = G.home_win.values.astype(float)
    PE = {g: elo_run(G, *g) for g in grid}
    LL = {g: ll(yG, PE[g]) for g in grid}
    p_elo_re, chosen = np.full(len(G), np.nan), {}
    burn = G.season.min() + 1
    for s in sorted(G.season.unique()):
        tr = (G.season.values < s) & (G.season.values >= burn)
        if tr.sum() < 2000:
            continue
        g = min(grid, key=lambda g: LL[g][tr].mean())
        chosen[int(s)] = {"K": g[0], "avantage": g[1], "report": g[2]}
        m = G.season.values == s
        p_elo_re[m] = PE[g][m]
    G["p_elo_re"], G["p_elo_538"] = p_elo_re, G["elo_expected"]

    # Régression logistique sur les variables du modèle de score, walk-forward.
    cols = [f"{side}_{c}" for side in ("home", "away") for c in BASE if f"{side}_{c}" in G.columns] + ["elo_diff"]
    p_log = np.full(len(G), np.nan)
    for s in sorted(E.season.unique()):
        tr, te = G.season.values < s, G.season.values == s
        Xtr, Xte = G.loc[tr, cols].to_numpy(float), G.loc[te, cols].to_numpy(float)
        mu, sd = np.nanmean(Xtr, 0), np.nanstd(Xtr, 0)
        sd[sd == 0] = 1
        Xtr, Xte = np.nan_to_num((Xtr - mu) / sd), np.nan_to_num((Xte - mu) / sd)
        b = ridge_logistic(yG[tr], Xtr)
        p_log[te] = 1 / (1 + np.exp(-(b[0] + Xte @ b[1:])))
    G["p_logistique"] = p_log
    print(f"   logistique : {len(cols)} variables", flush=True)

    E = E.merge(G[["key", "date", "home_win", "market_home_p_open", "p_elo_538", "p_elo_re", "p_logistique"]],
                on="key", how="left")
    assert E.date.notna().all(), "clés sans match dans le jeu de données"
    assert (E.home_win.values == E.y.values).all(), "y du cache ≠ home_win"
    E = E.rename(columns={"market_home_p_open": "p_open"})
    # Constante : taux de victoire à domicile des saisons passées.
    E["p_const"] = E.season.map({s: G.loc[G.season < s, "home_win"].mean() for s in E.season.unique()})

    out = {"question": "références manquantes de la section 6 : ouverture, logistique, ELO réestimé",
           "echantillon": "walk-forward, chaîne servie, matchs cotés",
           "signe": "écart NÉGATIF = le premier nommé fait mieux",
           "elo_reglages_choisis": chosen, "logistique_variables": cols,
           "log_loss": {}, "tests": {}}
    for c in ("p_servi", "p_brut", "p_matin", "p_close", "p_open", "p_logistique", "p_elo_re", "p_elo_538", "p_const"):
        m = E[c].notna()
        out["log_loss"][c] = {"n": int(m.sum()), "log_loss": round(float(ll(E.y[m], E[c][m]).mean()), 5)}
    pairs = [("servi", "p_servi", "p_open"), ("matin", "p_matin", "p_open"), ("ouverture", "p_open", "p_close"),
             ("servi", "p_servi", "p_logistique"), ("logistique", "p_logistique", "p_elo_re"),
             ("elo_reestime", "p_elo_re", "p_elo_538"), ("servi", "p_servi", "p_elo_re"),
             ("servi", "p_servi", "p_close")]
    print("\n   comparaison                      n      écart     z match  z jour  z saison  saisons mieux")
    for name, a, b in pairs:
        m = E[a].notna() & E[b].notna()
        y = E.y[m].to_numpy(float)
        d = ll(y, E[a][m].to_numpy()) - ll(y, E[b][m].to_numpy())
        st = season_stats(d, E.season[m].to_numpy())
        day = block_bootstrap(d, E.date[m].to_numpy(), "day")
        k = f"{a[2:]}_vs_{b[2:]}"
        out["tests"][k] = {"n": st["n"], "delta": st["delta"], "z_match": st["z"], "z_jour": day["z_bloc"],
                           "z_saison": st["z_seasons"], "saisons": f"{len(st['seasons_better'])}/{st['n_seasons']}",
                           "periode": f"{int(E.season[m].min())}-{int(E.season[m].max())}"}
        print(f"   {k:<30} {st['n']:>6} {st['delta']:+.5f}  {st['z']:+6.2f}  {day['z_bloc']:+6.2f}  "
              f"{st['z_seasons']:+6.2f}    {len(st['seasons_better'])}/{st['n_seasons']}", flush=True)
    # Part de l'écart constante → clôture comblée par chaque prédiction (mêmes matchs).
    m = E[["p_servi", "p_close", "p_const"]].notna().all(1)
    lc, lk = ll(E.y[m], E.p_const[m]).mean(), ll(E.y[m], E.p_close[m]).mean()
    out["part_ecart_comblee"] = {c[2:]: round(float((lc - ll(E.y[m], E[c][m]).mean()) / (lc - lk)), 3)
                                 for c in ("p_servi", "p_brut", "p_logistique", "p_elo_re", "p_elo_538", "p_open")
                                 if E[c][m].notna().all()}
    print(f"\n   part de l'écart constante → clôture comblée : {out['part_ecart_comblee']}")
    print(f"   ELO réglages choisis (dernière saison) : {chosen[max(chosen)]}")
    BW._dump_json_atomic(out, REPORT)
    print(f"OK {REPORT}")


if __name__ == "__main__":
    main()
