"""Calibration de la chaîne servie en walk-forward, avec l'ECE attendue par hasard.

Question posée le 2026-11-16 (commentaire de la section 7.7) : la courbe de
calibration publiée porte sur la seule tranche de test (4 304 matchs, modèle
brut, classes de 10 points). On la refait ici sur toutes les saisons prédites
en walk-forward par la chaîne servie (modèle de score + couche de correction,
chacun ajusté sur les seules saisons passées), en classes de 5 points, et on la
compare au plancher : l'ECE qu'aurait, par pur hasard, un modèle parfaitement
calibré sur le même effectif (200 tirages de Bernoulli aux probabilités prévues).

Tous les matchs des saisons servies, cotés ou non. Même calcul pour le modèle
brut, à côté. Mesure descriptive, aucune règle d'adoption.

    python explore_marche/m12_calibration_wf.py   # -> ml/models/calibration_wf_report.json
"""
import glob, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import m1_melange as M1                       # noqa: E402  (chdir vers ml/python)
from m1_melange import BW, fit_logistic, apply_logistic   # noqa: E402

REPORT = f"{BW.MODELS}/calibration_wf_report.json"
EDGES = np.round(np.arange(0, 1.0001, 0.05), 2)
SIMS = 200


def ece_bins(p, y):
    b = np.clip(np.digitize(p, EDGES) - 1, 0, len(EDGES) - 2)
    rows, ece = [], 0.0
    for i in np.unique(b):
        w = b == i
        n, pm, om = int(w.sum()), float(p[w].mean()), float(y[w].mean())
        se = float(np.sqrt(pm * (1 - pm) / n))
        rows.append({"lo": float(EDGES[i]), "n": n, "pred": round(pm, 4), "obs": round(om, 4),
                     "z": round((om - pm) / se, 2) if se > 0 else 0.0})
        ece += n * abs(om - pm)
    return ece / len(p), b, rows


def floor(p, b, rng):
    sim = []
    for _ in range(SIMS):
        ys = (rng.random(len(p)) < p).astype(float)
        sim.append(sum(abs(ys[b == i].mean() - p[b == i].mean()) * (b == i).sum() for i in np.unique(b)) / len(p))
    return float(np.median(sim)), float(np.quantile(sim, 0.95))


def main():
    P = {}
    for f in sorted(glob.glob(os.path.join(M1.OUT, "oos_*.npz"))):
        d = np.load(f, allow_pickle=True)
        P[int(os.path.basename(f)[4:8])] = {k: d[k] for k in d.files}
    ks = sorted(P)
    ys, ps, pb, ss = [], [], [], []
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
        ps.append(apply_logistic(b, np.column_stack([BW._logit(P[s]["p"]), std(P[s]["X"])])))
        pb.append(P[s]["p"]); ys.append(P[s]["y"]); ss.append(np.full(len(P[s]["y"]), s))
    y, ps, pb, ss = map(np.concatenate, (ys, ps, pb, ss))
    rng = np.random.default_rng(7)
    out = {"echantillon": f"walk-forward, toutes les saisons servies {int(ss.min())}-{int(ss.max())}, cotées ou non",
           "n": int(len(y)), "classes": "5 points", "plancher": f"{SIMS} tirages de Bernoulli aux probabilités prévues"}
    for name, p in (("chaine_servie", ps), ("modele_brut", pb)):
        ece, b, rows = ece_bins(p, y)
        med, p95 = floor(p, b, rng)
        out[name] = {"ece": round(ece, 4), "ece_hasard_median": round(med, 4), "ece_hasard_p95": round(p95, 4),
                     "bins": rows}
        print(f"   {name:<14} n {len(y)}  ECE {ece:.4f}  (hasard {med:.4f}, p95 {p95:.4f})")
        for r in rows:
            if r["n"] >= 100:
                print(f"      {r['lo']:.2f}  n {r['n']:>5}  prévu {r['pred']:.3f}  observé {r['obs']:.3f}  z {r['z']:+.2f}")
    BW._dump_json_atomic(out, REPORT)
    print(f"OK {REPORT}")


if __name__ == "__main__":
    main()
