"""
calibration.py — courbes de calibration du modèle joueur SERVI, en walk-forward.

    python explore_players/calibration.py    # écrit ../models/player_calibration_report.json

Répond au commentaire de la section 5.6 du document technique : le tableau des
gains et la log-vraisemblance absolue ne disent pas si une probabilité affichée
de 30 % arrive 30 % du temps. On mesure ici, pour les marchés servis les plus
courants, la probabilité prévue contre la fréquence observée.

Prédictions hors échantillon, chaîne servie (comme level_wf.py) :
  - μ : politique d'entraînement servie par stat (figé à 2021-22 ou réentraîné
    chaque été), variables servies de player_report.json (déploiement récent et
    tentatives compris) ; chaque saison de test prédite avec ce qu'on savait avant ;
  - recalage de niveau dans la saison pour les stats adoptées (mises en échec,
    tirs bloqués), causal, n0 de player_level_report.json ;
  - loi servie : Poisson (buts, passes, points, points en AN), binomiale
    négative k = 20 (tirs), 12 (tirs bloqués), par profil de cadence pour les
    mises en échec (player_dispersion_report.json).
Test : 2023-24 → 2025-26. Classes de 5 points de probabilité.

Pour chaque marché : par classe n, prévu moyen, observé, erreur-type binomiale,
z ; l'ECE (écart absolu pondéré) et l'ECE attendue par pur hasard si le modèle
était parfaitement calibré (200 tirages de Bernoulli aux probabilités prévues).
Rien n'est adopté ici : c'est une mesure, sans règle de décision.
"""
from __future__ import annotations
import json, os, sys, time
import numpy as np
import pandas as pd
import xgboost as xgb
from scipy.stats import nbinom, poisson

HERE = os.path.dirname(os.path.abspath(__file__))
PY = os.path.dirname(HERE)
sys.path.insert(0, PY)
sys.path.insert(0, HERE)
import train_player as TP                    # noqa: E402
import retrain as RT                         # noqa: E402
from retrain import BASE, TEST, causal_k     # noqa: E402
import lineup as LU                          # noqa: E402

MODELS = TP.MODELS_DIR
OUT = os.path.join(HERE, "out")
# (stat, seuil n : marché « n ou plus »)
MARKETS = [("goals", 1), ("assists", 1), ("points", 1), ("ppPoints", 1),
           ("shots", 2), ("shots", 3), ("shots", 4), ("hits", 2), ("blocks", 2)]
EDGES = np.round(np.arange(0, 1.0001, 0.05), 2)
SIMS = 200


def ensure_caches():
    os.makedirs(OUT, exist_ok=True)
    df = RT.frame()                                           # écrit retrain_frame.pkl si absent
    lf = os.path.join(OUT, "lineup_feats.pkl")
    if not os.path.exists(lf):
        print("   construction de lineup_feats.pkl …", flush=True)
        LU.lineup_features(df).to_pickle(lf)


def p_ge(n, mu, k):
    if k >= 1e4:
        return poisson.sf(n - 1, mu)
    return nbinom.sf(n - 1, k, k / (k + mu))


def main():
    t0 = time.time()
    ensure_caches()
    import attempts as AT                    # noqa: E402  (lit les caches ci-dessus)
    df = AT.frame()
    # Le cadre reconstruit contient déjà les variables de déploiement récent : une seule copie.
    df = df.loc[:, ~df.columns.duplicated()]
    # Même chose pour les tentatives : si le cadre les a déjà, la jointure d'attempts.py
    # les suffixe en _x / _y. On garde la version du cadre (_x), complétée par l'autre.
    for c in [c for c in df.columns if c.endswith("_x") and c[:-2] + "_y" in df.columns]:
        b = c[:-2]
        if b not in df.columns:
            df[b] = df[c].combine_first(df[b + "_y"])
        df = df.drop(columns=[c, b + "_y"])
    TE = df[df.season.isin(TEST)].sort_values(["date", "gameId"]).reset_index(drop=True)
    yrs = TE.season.values
    rep = json.load(open(os.path.join(MODELS, "player_report.json")))["stats"]
    retr = json.load(open(os.path.join(MODELS, "player_retrain_report.json")))["stats"]
    lvl = json.load(open(os.path.join(MODELS, "player_level_report.json")))["stats"]
    disp = json.load(open(os.path.join(MODELS, "player_dispersion_report.json")))["stats"]
    print(f"⛸️  {len(TE)} patineur-matchs de test 2023-24 → 2025-26 ({time.time()-t0:.0f}s)", flush=True)

    cache = os.path.join(OUT, "calib_mu.pkl")
    MU = pd.read_pickle(cache) if os.path.exists(cache) else pd.DataFrame(index=TE.index)
    if len(MU) != len(TE):
        MU = pd.DataFrame(index=TE.index)
    stats = sorted({s for s, _ in MARKETS}, key=TP.STATS.index)
    missing = {s: [f for f in rep[s]["features"] if f not in df.columns] for s in stats}
    missing = {s: m for s, m in missing.items() if m}
    if missing:
        raise SystemExit(f"Variables absentes du cadre : {missing}")
    for s in stats:
        if f"mu_{s}" in MU:
            continue
        frozen = retr[s]["kept"] == "A"
        feats = rep[s]["features"]
        y = f"y_{s}"
        mono = {f"vs_lift_{x}": 1 for x in TP.STATS if f"vs_lift_{x}" in feats}
        p = dict(BASE, monotone_constraints=mono) if mono else BASE
        mu = np.zeros(len(TE))
        for S in ([TEST[0]] if frozen else TEST):
            tr, va = (df[df.season <= 2021], df[df.season == 2022]) if frozen else \
                     (df[df.season <= S - 2], df[df.season == S - 1])
            dva = xgb.DMatrix(va[feats], label=va[y], feature_names=feats)
            b0 = xgb.train(p, xgb.DMatrix(tr[feats], label=tr[y], feature_names=feats), 2000,
                           evals=[(dva, "val")], early_stopping_rounds=50, verbose_eval=False)
            R = b0.best_iteration + 1
            if frozen:
                b1, rows = b0[:R], TE.index.values
            else:
                full = df[df.season <= S - 1]
                b1 = xgb.train(p, xgb.DMatrix(full[feats], label=full[y], feature_names=feats), R,
                               verbose_eval=False)
                rows = TE.index.values[yrs == S]
            mu[rows] = b1.predict(xgb.DMatrix(TE.loc[rows, feats], feature_names=feats))
        mu = np.clip(mu, 1e-6, None)
        if lvl[s].get("adopt"):
            mu = mu * causal_k(TE, TE[y].values.astype(float), mu, lvl[s]["n0"])
        MU[f"mu_{s}"] = mu
        MU.to_pickle(cache)
        print(f"   {s:9s} μ {'figé' if frozen else 'récent'}{' + recalage' if lvl[s].get('adopt') else ''} "
              f"moyenne {mu.mean():.3f} pour {TE[y].mean():.3f} observé ({time.time()-t0:.0f}s)", flush=True)

    def k_of(s, mu):
        d = disp[s]
        if d["kept"] == "M":
            tier = np.digitize(mu, d["k_M"]["tiers_mu"])
            return np.array(d["k_M"]["k"], dtype=float)[tier]
        return np.full(len(mu), float(rep[s]["k"]))

    rng = np.random.default_rng(7)
    out = {"generated": time.strftime("%Y-%m-%d"),
           "model": "chaîne joueur servie, walk-forward 2023-24 → 2025-26 (μ, recalage, loi servis)",
           "bins": "classes de 5 points de probabilité prévue", "markets": {}}
    for s, n in MARKETS:
        y = TE[f"y_{s}"].values
        mu = MU[f"mu_{s}"].values
        ks = k_of(s, mu)
        pr = np.empty(len(mu))
        for k in np.unique(ks):
            w = ks == k
            pr[w] = p_ge(n, mu[w], k)
        hit = (y >= n).astype(float)
        b = np.clip(np.digitize(pr, EDGES) - 1, 0, len(EDGES) - 2)
        rows, ece = [], 0.0
        for i in np.unique(b):
            w = b == i
            m, pm, om = int(w.sum()), float(pr[w].mean()), float(hit[w].mean())
            se = float(np.sqrt(pm * (1 - pm) / m))
            rows.append({"bin": [float(EDGES[i]), float(EDGES[i + 1])], "n": m, "pred": round(pm, 4),
                         "obs": round(om, 4), "se": round(se, 4), "z": round((om - pm) / se, 2) if se > 0 else 0.0})
            ece += m * abs(om - pm)
        ece /= len(pr)
        sim = []
        for _ in range(SIMS):
            hs = (rng.random(len(pr)) < pr).astype(float)
            sim.append(sum(abs(hs[b == i].mean() - pr[b == i].mean()) * (b == i).sum() for i in np.unique(b)) / len(pr))
        by = {int(se): {"pred": round(float(pr[yrs == se].mean()), 4), "obs": round(float(hit[yrs == se].mean()), 4)}
              for se in TEST}
        key = f"{s}>={n}"
        out["markets"][key] = {"n": int(len(pr)), "pred": round(float(pr.mean()), 4), "obs": round(float(hit.mean()), 4),
                               "brier": round(float(((pr - hit) ** 2).mean()), 5),
                               "ece": round(float(ece), 4), "ece_hasard_median": round(float(np.median(sim)), 4),
                               "ece_hasard_p95": round(float(np.quantile(sim, .95)), 4),
                               "by_season": by, "bins": rows}
        worst = max(rows, key=lambda r: abs(r["z"]) if r["n"] >= 200 else 0)
        print(f"   {key:12s} prévu {pr.mean():.3f} observé {hit.mean():.3f}  ECE {ece:.4f} "
              f"(hasard {np.median(sim):.4f}, p95 {np.quantile(sim, .95):.4f})  pire classe {worst['bin']} z {worst['z']:+.1f}",
              flush=True)
    dst = os.path.join(MODELS, "player_calibration_report.json")
    json.dump(out, open(dst, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(f"✅ models/player_calibration_report.json ({time.time()-t0:.0f}s)")


if __name__ == "__main__":
    main()
