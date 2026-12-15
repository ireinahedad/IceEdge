"""
bootstrap_blocs.py — erreur-type d'un écart moyen quand les matchs ne sont pas
indépendants.

Le test apparié « par match » (backtest_walkforward._paired) traite chaque match
comme une observation indépendante. Or les matchs d'un même soir partagent des
chocs (une vague de blessures, un mouvement de ligne, une soirée de favoris qui
tombent) : leurs écarts de log-loss sont corrélés, et l'erreur-type par match
est trop petite. Le bootstrap par blocs rééchantillonne des JOURNÉES entières
(ou des semaines) avec remise : la corrélation à l'intérieur d'un bloc est
conservée, et l'erreur-type qui en sort la prend en compte.

    from bootstrap_blocs import block_bootstrap
    r = block_bootstrap(delta, dates)            # blocs = journées
    r = block_bootstrap(delta, dates, "week")    # blocs = semaines ISO

Renvoie n, n_blocs, delta, se_match, se_bloc, facteur (se_bloc / se_match),
z_match, z_bloc et l'intervalle percentile à 95 %. Graine fixe : le résultat est
reproductible.
"""
from __future__ import annotations
import numpy as np
import pandas as pd


def _blocks(dates, unit: str) -> np.ndarray:
    d = pd.to_datetime(pd.Series(np.asarray(dates)).astype(str).str[:10])
    if unit == "day":
        key = d.dt.strftime("%Y-%m-%d")
    elif unit == "week":
        iso = d.dt.isocalendar()
        key = iso.year.astype(str) + "-" + iso.week.astype(str)
    else:
        raise ValueError(unit)
    return pd.factorize(key)[0]


def block_bootstrap(delta, dates, unit: str = "day", B: int = 10_000, seed: int = 7) -> dict:
    delta = np.asarray(delta, float)
    ok = np.isfinite(delta)
    delta, dates = delta[ok], np.asarray(dates)[ok]
    n = len(delta)
    blk = _blocks(dates, unit)
    nb = int(blk.max()) + 1
    S = np.bincount(blk, weights=delta, minlength=nb)
    N = np.bincount(blk, minlength=nb).astype(float)
    rng = np.random.default_rng(seed)
    means = np.empty(B)
    step = max(1, 2_000_000 // nb)
    for i in range(0, B, step):
        k = min(step, B - i)
        w = rng.multinomial(nb, np.full(nb, 1.0 / nb), size=k).astype(float)
        means[i:i + k] = (w @ S) / (w @ N)
    mean = float(delta.mean())
    se_m = float(delta.std(ddof=1) / np.sqrt(n))
    se_b = float(means.std(ddof=1))
    lo, hi = np.quantile(means, [0.025, 0.975])
    return {"unit": unit, "n": n, "n_blocs": nb, "delta": round(mean, 6),
            "se_match": round(se_m, 6), "se_bloc": round(se_b, 6),
            "facteur": round(se_b / se_m, 3) if se_m else None,
            "z_match": round(mean / se_m, 2) if se_m else None,
            "z_bloc": round(mean / se_b, 2) if se_b else None,
            "ic95": [round(float(lo), 6), round(float(hi), 6)]}
