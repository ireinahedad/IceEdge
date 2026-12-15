"""
level_tirs.py — le recalage de niveau des TIRS, re-mesuré sur la chaîne servie.

    python explore_players/calibration.py   # d'abord (cache out/calib_mu.pkl)
    python explore_players/level_tirs.py    # écrit ../models/player_level_tirs_report.json

Question (section 5.4 du document technique) : le texte dit que le modèle
réentraîné ne sur-prédit plus les tirs, alors que la calibration donne une
cadence de 1,636 prévue pour 1,600 observée. Le recalage des tirs avait été
rejeté le 2026-10-15 (level_wf.py), mais les variables de tentatives
(attempts.py) sont entrées dans le modèle de tirs le 2026-10-16 et ont relevé
le niveau prévu : le verdict ne porte plus sur le modèle servi.

Prédictions hors échantillon de calibration.py (μ servi des tirs, tentatives
comprises, réentraîné chaque été), aucun réentraînement ici.

RÈGLE, celle de level_wf.py, inchangée (posée le 2026-10-15, donc avant ce run) :
k = 1 + w·(r − 1), r = Σ obs / Σ μ des jours précédents de la saison,
w = n / (n + n0) ; n0 choisi sur 2023-24 dans {50 … 1600} ; recalage adopté si
Δ log-vraisemblance > 0 sur 2023-24 ET sur 2024-26, avec z ≥ 2 sur 2024-26.
Signe : Δ POSITIF = le recalage fait mieux (log-vraisemblance, comme level_wf.py).
Descriptif seulement : z par blocs de journées, autres n0, calibration avant/après.

Contrôle : « 2+ tirs » recalculé doit retomber sur player_calibration_report.json.
Rien n'est servi ici : player_level_report.json n'est pas modifié.
"""
from __future__ import annotations
import json, os, sys, time
import numpy as np
import pandas as pd
from scipy.stats import nbinom

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import train_player as TP                                   # noqa: E402
from retrain import TEST, causal_k                          # noqa: E402
from score_model import level_k                             # noqa: E402
from level_wf import N0_GRID, VAL, TST, zstat               # noqa: E402
from bootstrap_blocs import block_bootstrap                 # noqa: E402

MODELS = TP.MODELS_DIR
OUT = os.path.join(HERE, "out")


def ece(p, hit):
    b = np.clip((p / 0.05).astype(int), 0, 19)
    return float(sum(abs(hit[b == i].sum() - p[b == i].sum()) for i in np.unique(b)) / len(p))


def remove_level(TE, y, mu, n0):
    """μ sans recalage, à partir d'un μ déjà recalé par causal_k(n0).

    Le k d'un jour ne dépend que des jours précédents : en avançant jour par
    jour, on connaît k avant de devoir diviser. Inversion exacte."""
    raw = mu.copy()
    for _, ix in TE.groupby("season", sort=False).indices.items():
        obs = lam = 0.0
        n = 0
        day = TE.date.values[ix]
        for d in pd.unique(day):
            w = ix[day == d]
            raw[w] = mu[w] / (level_k(obs, lam, n, n0) if n > 0 else 1.0)
            obs, lam, n = obs + y[w].sum(), lam + raw[w].sum(), n + len(set(TE.gameId.values[w]))
    return raw


def run(stat="shots", dst="player_level_tirs_report.json", served_n0=None):
    """`served_n0` : n0 du recalage déjà contenu dans calib_mu.pkl (None = aucun)."""
    df = pd.read_pickle(os.path.join(OUT, "retrain_frame.pkl"))[["season", "date", "gameId", f"y_{stat}"]]
    TE = df[df.season.isin(TEST)].sort_values(["date", "gameId"]).reset_index(drop=True)
    del df
    MU = pd.read_pickle(os.path.join(OUT, "calib_mu.pkl"))
    if len(MU) != len(TE):
        raise SystemExit("calib_mu.pkl ne correspond plus au cadre : relancer calibration.py")
    K = float(json.load(open(os.path.join(MODELS, "player_report.json"), encoding="utf-8"))["stats"][stat]["k"])
    yrs, y = TE.season.values, TE[f"y_{stat}"].values.astype(float)
    mu = np.clip(MU[f"mu_{stat}"].values.astype(float), 1e-6, None)
    val, tst = yrs == VAL, np.isin(yrs, TST)
    p_ge = lambda n, m: nbinom.sf(n - 1, K, K / (K + m))

    # Contrôle : mêmes lignes, même ordre que calibration.py
    ref = json.load(open(os.path.join(MODELS, "player_calibration_report.json"), encoding="utf-8"))["markets"][f"{stat}>=2"]
    p2, h2 = p_ge(2, mu), (y >= 2).astype(float)
    got = (round(float(p2.mean()), 4), round(float(h2.mean()), 4), round(float(((p2 - h2) ** 2).mean()), 5))
    if got != (ref["pred"], ref["obs"], ref["brier"]):
        raise SystemExit(f"CONTRÔLE raté : {got} contre {ref['pred'], ref['obs'], ref['brier']}")
    print(f"   {len(TE)} joueur-matchs ; contrôle « 2+ » identique à la calibration {got}")

    if served_n0 is not None:
        cached, mu = mu, remove_level(TE, y, mu, served_n0)
        gap = float(np.abs(mu * causal_k(TE, y, mu, served_n0) - cached).max())
        if gap > 1e-5:
            raise SystemExit(f"CONTRÔLE raté : recalage mal retiré (écart {gap:.2e})")
        print(f"   recalage servi (n0 {served_n0}) retiré ; remis, il redonne le cache (écart max {gap:.1e})")

    base = TP.nb_ll(y, mu, K)
    grid, best = {}, None
    for n0 in N0_GRID:
        kk = causal_k(TE, y, mu, n0)
        d = TP.nb_ll(y, mu * kk, K) - base
        grid[n0] = {"dll_val": round(float(d[val].mean()), 7), "dll_test": round(float(d[tst].mean()), 7),
                    "z_test": round(zstat(d[tst]), 2)}
        print(f"   n0={n0:5d}  2023-24 {d[val].mean():+.6f}   2024-26 {d[tst].mean():+.6f} (z {zstat(d[tst]):+.2f})")
        if best is None or d[val].mean() > best[1][val].mean():
            best = (n0, d, kk)
    n0, d, kk = best
    day = block_bootstrap(d[tst], TE.date.values[tst], "day")
    out = {"generated": time.strftime("%Y-%m-%d"), "stat": stat, "law_k": K, "n": int(len(TE)),
           "rule": "celle de level_wf.py : n0 choisi sur 2023-24 ; adopté si Δ log-vraisemblance > 0 sur 2023-24 "
                   "ET sur 2024-26, z ≥ 2 sur 2024-26",
           "signe": "Δ POSITIF = le recalage fait mieux", "n0": n0,
           "dll_val": grid[n0]["dll_val"], "z_val": round(zstat(d[val]), 2),
           "dll_test": grid[n0]["dll_test"], "z_test": grid[n0]["z_test"], "z_test_jour": day["z_bloc"],
           "grid": grid, "by_season": {}}
    ml = mu * kk
    for s in TEST:
        w = yrs == s
        hit = (y[w] >= 2).astype(float)
        out["by_season"][s] = {
            "obs": round(float(y[w].mean()), 4), "model": round(float(mu[w].mean()), 4),
            "leveled": round(float(ml[w].mean()), 4), "dll": round(float(d[w].mean()), 7), "z": round(zstat(d[w]), 2),
            "k_final": round(float(kk[w][-1]), 4),
            "p2_obs": round(float(hit.mean()), 4), "p2_model": round(float(p_ge(2, mu[w]).mean()), 4),
            "p2_leveled": round(float(p_ge(2, ml[w]).mean()), 4),
            "ece2_model": round(ece(p_ge(2, mu[w]), hit), 4), "ece2_leveled": round(ece(p_ge(2, ml[w]), hit), 4)}
        print(f"   {s}  {out['by_season'][s]}")
    out["pooled"] = {"obs": round(float(y.mean()), 4), "model": round(float(mu.mean()), 4), "leveled": round(float(ml.mean()), 4)}
    if served_n0 is not None and served_n0 != n0:
        # Test apparié du n0 choisi contre celui déjà servi (Δ POSITIF = le choisi fait mieux).
        e = d - (TP.nb_ll(y, mu * causal_k(TE, y, mu, served_n0), K) - base)
        out["vs_n0_servi"] = {"n0_servi": served_n0,
                              "val": {"dll": round(float(e[val].mean()), 7), "z": round(zstat(e[val]), 2)},
                              "test": {"dll": round(float(e[tst].mean()), 7), "z": round(zstat(e[tst]), 2)}}
        print(f"   n0 {n0} contre n0 servi {served_n0} : {out['vs_n0_servi']}")
    out["adopt"] = bool(out["dll_val"] > 0 and out["dll_test"] > 0 and out["z_test"] >= 2)
    print(f"   n0={n0} : 2023-24 Δ {out['dll_val']:+.6f} (z {out['z_val']:+.2f}), 2024-26 Δ {out['dll_test']:+.6f} "
          f"(z {out['z_test']:+.2f}, par journée {day['z_bloc']:+.2f}) → {'ADOPTER' if out['adopt'] else 'NON'}")
    json.dump(out, open(os.path.join(MODELS, dst), "w", encoding="utf-8"),
              indent=1, ensure_ascii=False)
    print(f"✅ models/{dst}")


if __name__ == "__main__":
    run()
