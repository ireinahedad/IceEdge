"""Kelly sur le mélange modèle ⊕ ouverture, entier et fractionné.

Question posée le 2026-11-16 (commentaire « Métriques de rendement » de la
section 6) : le critère de Kelly est appliqué avec les probabilités BRUTES du
modèle. Or la section 7.3 montre que la vérité tombe à mi-chemin entre le modèle
et le marché : le modèle surestime son edge, et Kelly entier mise donc trop.
Proposition : calculer l'edge et la mise sur le mélange modèle ⊕ marché (l'edge
est alors à peu près divisé par deux), avec un Kelly fractionné.

Protocole (walk-forward, mêmes prédictions que m9/m10) :
  - p_servi : chaîne servie (modèle de score + couche), hors échantillon ;
  - p_ouv   : probabilité dévigée du prix d'OUVERTURE, le prix auquel on mise ;
  - p_mél   : logistique sur [logit p_servi, logit p_ouv], ajustée pour la saison
              S sur les seules saisons < S (au moins 500 matchs avec ouverture).
    Le mélange n'utilise que l'ouverture, connue au moment de miser (pas la
    clôture, contrairement au test d'information de la section 7.2).
  - Pari sur chaque côté dont l'edge (p − p_ouv) atteint 2 points, au prix
    d'ouverture. Deux sélections : edge du modèle seul, edge du mélange.
  - Mises : 1 unité (fixe), Kelly entier, ½ et ¼, rejoués dans l'ordre
    chronologique avec un bankroll composé (mise plafonnée à 25 % du bankroll ;
    à mise fixe, 1 % du bankroll courant).
  - Comme en 7.4, les matchs dont le prix bouge de plus de 15 points entre
    l'ouverture et la clôture (probables erreurs de source) sont écartés.

Le rendement pondéré par la mise (Σ gains / Σ mises) ne dépend pas de la
fraction de Kelly : diviser toutes les mises par 4 divise gains et mises par 4.
La fraction ne change que la croissance composée et le pire repli, qui sont
donc donnés à côté. z du rendement : bootstrap par blocs de journées.

Aucune règle de mise n'est adoptée ici : c'est une mesure descriptive.
Ouverture SBRO (jeu de données) et DraftKings (premier instantané, 10 h 25),
séparées comme en section 7.4.

    python explore_marche/m11_kelly_melange.py   # -> ml/models/kelly_melange_report.json
"""
import glob, os, sys
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import m1_melange as M1                       # noqa: E402  (chdir vers ml/python)
from m1_melange import BW, fit_logistic, apply_logistic   # noqa: E402
from bootstrap_blocs import block_bootstrap   # noqa: E402

REPORT = f"{BW.MODELS}/kelly_melange_report.json"
DATA = "../data/nhl_games_v4.csv"
EDGE = 0.02
MOVE_MAX = 0.15
FRACTIONS = {"entier": 1.0, "demi": 0.5, "quart": 0.25}


def devig(dh, da):
    ih, ia = 1 / dh, 1 / da
    return ih / (ih + ia)


def served_predictions():
    P = {}
    for f in sorted(glob.glob(os.path.join(M1.OUT, "oos_*.npz"))):
        d = np.load(f, allow_pickle=True)
        P[int(os.path.basename(f)[4:8])] = {k: d[k] for k in d.files}
    ks, rows = sorted(P), []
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
        ps = apply_logistic(b, np.column_stack([BW._logit(P[s]["p"]), std(P[s]["X"])]))
        rows.append(pd.DataFrame({"key": P[s]["keys"].astype(str), "season": s, "y": P[s]["y"], "p_servi": ps}))
    return pd.concat(rows, ignore_index=True)


def openings():
    G = pd.read_csv(DATA, usecols=["date", "home_team", "away_team", "source", "home_ml_open", "away_ml_open",
                             "home_ml_close", "away_ml_close"],
                    low_memory=False)
    G = G[(G.source == "sbro") & (G.home_ml_open > 1) & (G.away_ml_open > 1)]
    sb = pd.DataFrame({"key": (G.date.astype(str) + "|" + G.home_team + "|" + G.away_team).values,
                       "src": "SBRO", "dh": G.home_ml_open.values, "da": G.away_ml_open.values,
                       "ch": G.home_ml_close.values, "ca": G.away_ml_close.values})
    snaps, _ = BW.load_snapshot_pairs()
    dk = []
    for (d, h, a), pairs in snaps.items():
        for pr in pairs:
            if "draftkings" in pr.get("source", "") or pr.get("source") == "oddsapi:live":
                if pr.get("home_ml_open", 0) > 1 and pr.get("away_ml_open", 0) > 1:
                    dk.append({"key": f"{d}|{h}|{a}", "src": "DraftKings",
                               "dh": pr["home_ml_open"], "da": pr["away_ml_open"],
                               "ch": pr.get("home_ml_close", np.nan), "ca": pr.get("away_ml_close", np.nan)})
                    break
    dk = pd.DataFrame(dk)
    return pd.concat([sb, dk], ignore_index=True).drop_duplicates(["key", "src"])


def blend(E):
    """p_mél walk-forward : logistique [logit p_servi, logit p_ouv] ajustée sur les saisons < S, même source."""
    E = E.copy()
    E["p_mel"] = np.nan
    for src in E.src.unique():
        for s in sorted(E.season.unique()):
            tr = (E.src == src) & (E.season < s)
            te = (E.src == src) & (E.season == s)
            if tr.sum() < 500 or te.sum() == 0:
                continue
            b = fit_logistic(E.y[tr].to_numpy(float),
                             np.column_stack([BW._logit(E.p_servi[tr]), BW._logit(E.p_ouv[tr])]))
            E.loc[te, "p_mel"] = apply_logistic(b, np.column_stack([BW._logit(E.p_servi[te]),
                                                                    BW._logit(E.p_ouv[te])]))
    return E


def bets(E, col):
    """Un pari par côté dont l'edge (col − p_ouv) atteint EDGE, au prix d'ouverture."""
    out = []
    for side in ("home", "away"):
        p = E[col] if side == "home" else 1 - E[col]
        po = E.p_ouv if side == "home" else 1 - E.p_ouv
        dec = E.dh if side == "home" else E.da
        won = E.y if side == "home" else 1 - E.y
        m = (p - po >= EDGE) & p.notna()
        out.append(pd.DataFrame({"date": E.date[m], "key": E.key[m], "p": p[m], "dec": dec[m], "won": won[m]}))
    return pd.concat(out).sort_values(["date", "key"]).reset_index(drop=True)


def kelly(p, dec):
    b = dec - 1
    return np.clip((p * b - (1 - p)) / b, 0, None)


def measure(B, stake):
    r = np.where(B.won == 1, B.dec - 1, -1.0)
    s = np.asarray(stake, float)
    roi = float((s * r).sum() / s.sum())
    x = s * r / s.mean()
    z = block_bootstrap(x, B.date.to_numpy(), "day")["z_bloc"]
    bank, peak, mdd = 1.0, 1.0, 0.0
    for f, ri in zip(np.clip(s, 0, 0.25), r):
        bank += f * bank * ri
        peak = max(peak, bank)
        mdd = max(mdd, (peak - bank) / peak)
    return {"n": int((s > 0).sum()), "roi_pct": round(100 * roi, 2), "z": z,
            "bankroll_final": round(float(bank), 3), "pire_repli_pct": round(100 * mdd, 1)}


def main():
    S = served_predictions()
    O = openings()
    G = pd.read_csv(DATA, usecols=["date", "home_team", "away_team"], low_memory=False)
    G["key"] = G.date.astype(str) + "|" + G.home_team + "|" + G.away_team
    E = S.merge(O, on="key").merge(G[["key", "date"]].drop_duplicates("key"), on="key")
    E["p_ouv"] = devig(E.dh, E.da)
    # Comme en 7.4 : on écarte les matchs dont le prix bouge de plus de 15 points entre
    # l'ouverture et la clôture, probablement des erreurs de source.
    mv = (devig(E.ch, E.ca) - E.p_ouv).abs()
    n0 = len(E)
    E = E[mv.notna() & (mv <= MOVE_MAX)].reset_index(drop=True)
    print(f"   {n0 - len(E)} matchs écartés (prix bougé de plus de {MOVE_MAX:.0%} ou clôture absente)")
    E = blend(E)
    out = {"question": "Kelly sur le mélange modèle ⊕ ouverture, entier et fractionné",
           "edge_min": EDGE, "rendement": "Σ gains / Σ mises, au prix d'ouverture",
           "bankroll": "composé, chronologique, mise plafonnée à 25 % ; fixe = 1 % du bankroll courant",
           "filtre": "matchs dont le prix bouge de plus de 15 points entre ouverture et clôture écartés",
           "sources": {}}
    for src in ("SBRO", "DraftKings"):
        e = E[(E.src == src) & E.p_mel.notna()].reset_index(drop=True)
        if e.empty:
            continue
        r = {"matchs": int(len(e)), "periode": f"{e.date.min()} → {e.date.max()}",
             "edge_moyen_modele": round(float((e.p_servi - e.p_ouv).abs().mean()), 4),
             "edge_moyen_melange": round(float((e.p_mel - e.p_ouv).abs().mean()), 4), "strategies": {}}
        for sel, col in (("modele", "p_servi"), ("melange", "p_mel")):
            B = bets(e, col)
            r["strategies"][f"{sel} · fixe"] = measure(B, np.full(len(B), 0.01))
            k = kelly(B.p.to_numpy(), B.dec.to_numpy())
            for name, fr in FRACTIONS.items():
                r["strategies"][f"{sel} · Kelly {name}"] = measure(B, k * fr)
        out["sources"][src] = r
        print(f"\n   {src} : {r['matchs']} matchs ({r['periode']}), edge moyen |p − p_ouv| "
              f"modèle {r['edge_moyen_modele']:.4f}, mélange {r['edge_moyen_melange']:.4f}")
        for k_, v in r["strategies"].items():
            print(f"   {k_:<24} {v['n']:>5} paris  rendement {v['roi_pct']:+6.2f} %  z {v['z']:+5.2f}  "
                  f"bankroll {v['bankroll_final']:>7.3f}  pire repli {v['pire_repli_pct']:5.1f} %", flush=True)
    BW._dump_json_atomic(out, REPORT)
    print(f"OK {REPORT}")


if __name__ == "__main__":
    main()
