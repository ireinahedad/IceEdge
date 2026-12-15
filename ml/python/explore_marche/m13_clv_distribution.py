"""Distribution de la CLV par pari : part nulle, médiane, histogramme, concentration.

Question posée le 2026-11-16 (commentaire de la section 8) : 42 % de CLV
positives ici, 53 % pour la règle A2. Avec environ 3 relevés par match, beaucoup
de paris ont une CLV nulle (ligne qui n'a pas bougé), et « avoir raison plus
tôt » peut se résumer à quelques gros mouvements. On donne donc, pour les paris
moneyline DraftKings à edge ≥ 2 % de la section 7.8 :
  - la part de CLV positives, NULLES et négatives, et la médiane ;
  - un test de signe sur les paris dont la ligne a bougé ;
  - la part de la CLV totale portée par les plus gros mouvements, et la moyenne
    tronquée (5 % retirés de chaque côté) ;
  - l'histogramme, pour le modèle complet et sans l'alignement.

Mêmes paris que m2_clv_matin.py (contrôle : 3 388 paris, CLV +0,00367, t 11,9) :
probabilités moneyline en cache (out/pml_<variante>_<saison>.npz), paires
ouverture / clôture DraftKings de backtest_walkforward.load_snapshot_pairs.
Mesure descriptive, aucune règle d'adoption.

    python explore_marche/m13_clv_distribution.py   # -> ml/models/clv_distribution_report.json
"""
import glob, os, sys
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import m1_melange as M1                       # noqa: E402  (chdir vers ml/python)
from m1_melange import BW                     # noqa: E402

REPORT = f"{BW.MODELS}/clv_distribution_report.json"
EDGE, EPS = 0.02, 1e-9
BINS = [(-1, -0.03, "≤ −3"), (-0.03, -0.01, "−3 à −1"), (-0.01, -EPS, "−1 à 0"), (-EPS, EPS, "0"),
        (EPS, 0.01, "0 à 1"), (0.01, 0.03, "1 à 3"), (0.03, 1, "≥ 3")]


def dv(a, b):
    return (1 / a) / (1 / a + 1 / b)


def main():
    snaps, _ = BW.load_snapshot_pairs()
    dk = {}
    for (d, h, a), prs in snaps.items():
        for pr in prs:
            if pr.get("source") in ("oddsapi:draftkings", "oddsapi:live") and \
                    pr.get("home_ml_open", 0) > 1 and pr.get("home_ml_close", 0) > 1:
                dk[f"{d}|{h}|{a}"] = pr
                break
    out = {"question": "distribution de la CLV par pari, moneyline DraftKings, edge ≥ 2 %",
           "unite": "points de probabilité dévigée", "variantes": {}}
    for var in ("complet", "matin"):
        clv = []
        for f in sorted(glob.glob(os.path.join(M1.OUT, f"pml_{var}_*.npz"))):
            z = np.load(f, allow_pickle=True)
            for k, p in zip(z["keys"].astype(str), z["p"]):
                pr = dk.get(k)
                if pr is None:
                    continue
                po = dv(pr["home_ml_open"], pr["away_ml_open"])
                pc = dv(pr["home_ml_close"], pr["away_ml_close"])
                if p - po >= EDGE:
                    clv.append(pc - po)
                if (1 - p) - (1 - po) >= EDGE:
                    clv.append(po - pc)
        c = np.array(clv)
        pos, nul, neg = (c > EPS).mean(), (np.abs(c) <= EPS).mean(), (c < -EPS).mean()
        moved = c[np.abs(c) > EPS]
        k_pos = int((moved > 0).sum())
        z_sign = (k_pos - len(moved) / 2) / np.sqrt(len(moved) / 4)
        order = np.sort(c)[::-1]
        share_top = {f"{q}%": round(float(order[:max(1, int(len(c) * q / 100))].sum() / c.sum()), 3)
                     for q in (5, 10)}
        lo, hi = np.quantile(c, [0.05, 0.95])
        trimmed = c[(c >= lo) & (c <= hi)]
        hist = [{"classe": lab, "n": int(((c > a) & (c <= b)).sum() if lab != "0" else (np.abs(c) <= EPS).sum())}
                for a, b, lab in BINS]
        r = {"paris": int(len(c)), "clv_moyenne": round(float(c.mean()), 5),
             "t": round(float(c.mean() / c.std(ddof=1) * np.sqrt(len(c))), 2),
             "part_positive": round(float(pos), 3), "part_nulle": round(float(nul), 3),
             "part_negative": round(float(neg), 3), "mediane": round(float(np.median(c)), 5),
             "mediane_si_bouge": round(float(np.median(moved)), 5),
             "test_signe_si_bouge": {"n": int(len(moved)), "positives": k_pos, "z": round(float(z_sign), 2)},
             "part_clv_totale_par_les_plus_gros": share_top,
             "moyenne_tronquee_5pct": round(float(trimmed.mean()), 5),
             "t_tronquee": round(float(trimmed.mean() / trimmed.std(ddof=1) * np.sqrt(len(trimmed))), 2),
             "histogramme": hist}
        out["variantes"][var] = r
        print(f"   {var:<8} {r['paris']} paris  CLV {r['clv_moyenne']:+.5f} (t {r['t']:+.1f})  "
              f"+ {pos:.1%}  0 {nul:.1%}  − {neg:.1%}  médiane {r['mediane']:+.4f} "
              f"(si bouge {r['mediane_si_bouge']:+.4f})  signe z {z_sign:+.2f}  "
              f"top 5 % {share_top['5%']:.0%}, top 10 % {share_top['10%']:.0%}  "
              f"tronquée {r['moyenne_tronquee_5pct']:+.5f} (t {r['t_tronquee']:+.1f})")
        print("            " + "  ".join(f"{h['classe']}: {h['n']}" for h in hist))
    BW._dump_json_atomic(out, REPORT)
    print(f"OK {REPORT}")


if __name__ == "__main__":
    main()
