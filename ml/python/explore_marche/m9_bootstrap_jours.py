"""Le z par match est-il trop optimiste ? Bootstrap par blocs de journées.

Question posée le 2026-11-16 (commentaire de la section 6 du document
technique) : le test apparié par match suppose des matchs indépendants. Ceux
d'un même soir partagent des chocs. On refait ici les cinq tests appariés de
m1_melange.py (les comparaisons au marché sur lesquelles reposent le résumé et
la section 7.2), plus la chaîne servie contre une probabilité constante (gros
écart, où des chocs communs pèseraient le plus) avec trois erreurs-types sur le MÊME vecteur d'écarts :

  - par match (ce que donne le document) ;
  - bootstrap par blocs de journées (10 000 tirages, journées entières) ;
  - bootstrap par blocs de semaines (sensibilité : chocs de quelques jours) ;
et le z par saison de m1, rappelé.

Le facteur se_bloc / se_match mesure de combien le z par match est gonflé. S'il
est proche de 1, le z par match reste valable dans tout le document ; sinon il
faut diviser chaque z par ce facteur.

Aucune règle d'adoption n'est en jeu : c'est une mesure du protocole lui-même.
Lit les prédictions hors échantillon en cache (out/oos_<saison>.npz, écrites par
m1_melange.py) ; ne réentraîne rien.

    python explore_marche/m9_bootstrap_jours.py   # -> ml/models/bootstrap_jours_report.json
"""
import glob, json, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import m1_melange as M1                       # noqa: E402  (fait aussi le chdir vers ml/python)
from m1_melange import BW, ll, fit_logistic, apply_logistic, season_stats  # noqa: E402
from bootstrap_blocs import block_bootstrap   # noqa: E402

REPORT = f"{BW.MODELS}/bootstrap_jours_report.json"


def main():
    P = {}
    for f in sorted(glob.glob(os.path.join(M1.OUT, "oos_*.npz"))):
        s = int(os.path.basename(f)[4:8])
        d = np.load(f, allow_pickle=True)
        P[s] = {k: d[k] for k in d.files}
    ks = sorted(P)
    print(f"   {len(ks)} saisons en cache ({ks[0]}-{ks[-1]})")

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

    sk = sorted(served)
    deltas = {k: [] for k in ("melange_vs_marche", "servi_vs_marche", "melange_vs_servi",
                              "moitie_vs_marche", "brut_vs_marche", "servi_vs_constante")}
    S_lab, D_lab = [], []
    for i, s in enumerate(sk):
        past = sk[:i]
        if len(past) < M1.MIN_PAST:
            continue
        ytr, m_tr, k_tr = [], [], []
        for x in past:
            ok = np.isfinite(P[x]["pk"])
            if ok.any():
                ytr.append(P[x]["y"][ok]); m_tr.append(served[x][ok]); k_tr.append(P[x]["pk"][ok])
        if not ytr or sum(len(v) for v in ytr) < 500:
            continue
        ytr = np.concatenate(ytr)
        b = fit_logistic(ytr, np.column_stack([BW._logit(np.concatenate(m_tr)),
                                               BW._logit(np.concatenate(k_tr))]))
        ok = np.isfinite(P[s]["pk"])
        if not ok.any():
            continue
        y, pk = P[s]["y"][ok], P[s]["pk"][ok]
        ps, pb = served[s][ok], P[s]["p"][ok]
        pm = apply_logistic(b, np.column_stack([BW._logit(ps), BW._logit(pk)]))
        ph = 1 / (1 + np.exp(-0.5 * (BW._logit(ps) + BW._logit(pk))))
        deltas["melange_vs_marche"].append(ll(y, pm) - ll(y, pk))
        deltas["servi_vs_marche"].append(ll(y, ps) - ll(y, pk))
        deltas["melange_vs_servi"].append(ll(y, pm) - ll(y, ps))
        deltas["moitie_vs_marche"].append(ll(y, ph) - ll(y, pk))
        deltas["brut_vs_marche"].append(ll(y, pb) - ll(y, pk))
        pc = np.concatenate([P[x]["y"] for x in ks if x < s]).mean()   # taux de victoire à domicile du passé
        deltas["servi_vs_constante"].append(ll(y, ps) - ll(y, np.full(len(y), pc)))
        S_lab.append(np.full(len(y), s))
        D_lab.append(np.array([str(k)[:10] for k in P[s]["keys"][ok]]))

    S_all, D_all = np.concatenate(S_lab), np.concatenate(D_lab)
    ref = {}
    if os.path.exists(f"{BW.MODELS}/melange_marche_report.json"):
        ref = json.load(open(f"{BW.MODELS}/melange_marche_report.json", encoding="utf-8"))["tests"]
    out = {"question": "le z par match surestime-t-il la significativité ? (matchs d'un même soir corrélés)",
           "protocole": "mêmes écarts que m1_melange.py ; bootstrap par blocs de journées et de semaines, "
                        "10 000 tirages, graine 7 ; facteur = se_bloc / se_match",
           "signe": "écart NÉGATIF = le premier nommé fait mieux",
           "tests": {}}
    print("\n   test                    n      écart     z match  z jour  z sem.  z saison  facteur jour/sem.")
    for k, parts in deltas.items():
        d = np.concatenate(parts)
        st = season_stats(d, S_all)
        day, week = block_bootstrap(d, D_all, "day"), block_bootstrap(d, D_all, "week")
        out["tests"][k] = {"n": st["n"], "delta": st["delta"], "z_match": st["z"],
                           "z_saison": st["z_seasons"], "jour": day, "semaine": week,
                           "controle_m1": {"delta": ref.get(k, {}).get("delta"), "z": ref.get(k, {}).get("z")}}
        print(f"   {k:<22} {st['n']:>6} {st['delta']:+.5f}  {st['z']:+6.2f}  {day['z_bloc']:+6.2f}  "
              f"{week['z_bloc']:+6.2f}  {st['z_seasons']:+6.2f}    {day['facteur']:.2f} / {week['facteur']:.2f}"
              f"   (m1 : {ref.get(k, {}).get('delta')}, z {ref.get(k, {}).get('z')})", flush=True)
    f = [v["jour"]["facteur"] for v in out["tests"].values()]
    out["facteur_jour_median"] = float(np.median(f))
    BW._dump_json_atomic(out, REPORT)
    print(f"\n   facteur jour médian {np.median(f):.2f}\nOK {REPORT}")


if __name__ == "__main__":
    main()
