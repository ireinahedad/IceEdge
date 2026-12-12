"""
build_rag_index.py — l'HISTORIQUE hors échantillon que cite le RAG de l'« Analyse IA ».

Doc « ArakIce — RAG pour l'Analyse IA », étape 2 du plan. Sortie :
`../models/rag_track_record.json`, lue par le serveur (bloc PRÉCÉDENTS de
`llmFacts.ts`) ET par l'évaluation (mesure de surconfiance).

Ce que ça mesure : pour chaque famille de marché affichée sur la page match,
et par tranche de 5 points de probabilité annoncée, combien de fois l'événement
s'est réellement produit, avec l'intervalle de Wilson à 95 %. Sur la tranche de
TEST de `backtest._test_slice()` : des matchs que le modèle de score n'a pas
vus à l'entraînement.

Ce que ça ne mesure PAS :
  • le service exactement tel qu'il est servi. Les probabilités viennent de
    `ScoreDistribution` (λ du modèle de score + prolongation), le chemin de
    `backtest.py --reliability`. Les couches ajoutées dans `ml_service`
    (moteur par période, recalage de niveau, couche de séries) n'y sont pas.
    C'est la limite à écrire dans le rapport, pas à cacher ;
  • le ROI. Un modèle calibré ne bat pas le marché pour autant.

Deux choix assumés :
  • les DEUX côtés de chaque pari sont comptés (domicile 60 % et extérieur
    40 % sont deux événements). Ils tombent dans des tranches différentes, mais
    ne sont pas indépendants : l'IC de Wilson est donc un peu optimiste ;
  • toutes les lignes d'une famille sont regroupées (total 4.5, 5.5, 6.5…) :
    la tranche porte sur la probabilité ANNONCÉE, c'est ce que voit l'abonné.

Aucun appel réseau, aucun crédit d'API, rien n'est réentraîné, rien n'est
committé. Lancer depuis ml/python :

    python build_rag_index.py
"""

from __future__ import annotations

import json
from datetime import datetime, timezone

import numpy as np

import backtest
from score_model import ScoreDistribution, p_ot_for

OUT = f"{backtest.MODELS}/rag_track_record.json"
BIN_WIDTH = 0.05
MIN_BIN = 50
TOTAL_LINES = (3.5, 4.5, 5.5, 6.5, 7.5)
TEAM_LINES = (0.5, 1.5, 2.5, 3.5, 4.5)

# Préfixe de l'identifiant de TUILE (page match) → famille. Le serveur lit
# cette table plutôt que de la recopier : un seul endroit à tenir à jour.
TILE_PREFIX = {
    "mw-": "moneyline",          # vainqueur du match, prolongation incluse
    "ml-home-ot": "ot_so",       # victoire en prolongation / fusillade
    "ml-away-ot": "ot_so",
    "ml-": "regulation",         # vainqueur en temps réglementaire (3 issues)
    "dc-": "double_chance",
    "pl-": "puck_line",
    "o": "total", "u": "total",
    "tt-": "team_total",
}  # le serveur prend le PLUS LONG prefixe qui correspond (ml-home-ot avant ml-)


def _events(test, lam_h, lam_a, p_ot_vec, tau):
    """(famille → listes p, y) : chaque côté de chaque pari est un événement."""
    hs = test["home_score"].to_numpy(float)
    as_ = test["away_score"].to_numpy(float)
    hr = test["home_reg_score"].to_numpy(float)
    ar = test["away_reg_score"].to_numpy(float)
    ot = test["went_to_ot"].to_numpy(float)
    ev = {k: ([], []) for k in ("moneyline", "regulation", "ot_so", "double_chance",
                                "puck_line", "total", "team_total")}

    def add(fam, p, y):
        ev[fam][0].append(float(p))
        ev[fam][1].append(float(y))

    for i, (lh, la, pot) in enumerate(zip(lam_h, lam_a, p_ot_vec)):
        d = ScoreDistribution(float(lh), float(la), float(pot), tau)
        margin = hs[i] - as_[i]
        p_home = d.p_home_win()
        add("moneyline", p_home, margin > 0)
        add("moneyline", 1 - p_home, margin < 0)

        p_tie = d.p_regulation_tie()
        p_reg_h = float(d.M[d._margin > 0].sum())
        p_reg_a = float(d.M[d._margin < 0].sum())
        add("regulation", p_reg_h, hr[i] > ar[i])
        add("regulation", p_reg_a, ar[i] > hr[i])
        add("ot_so", p_tie * pot, ot[i] == 1 and margin > 0)
        add("ot_so", p_tie * (1 - pot), ot[i] == 1 and margin < 0)
        add("double_chance", 1 - p_reg_a, not (ar[i] > hr[i]))
        add("double_chance", 1 - p_reg_h, not (hr[i] > ar[i]))
        add("double_chance", 1 - p_tie, hr[i] != ar[i])

        p_hm15 = d.p_home_cover_minus_15()
        p_hp15 = d.p_home_cover_plus_15()
        add("puck_line", p_hm15, margin >= 2)
        add("puck_line", 1 - p_hm15, margin < 2)
        add("puck_line", p_hp15, margin > -2)
        add("puck_line", 1 - p_hp15, margin <= -2)

        total = hs[i] + as_[i]
        for line in TOTAL_LINES:
            p_o = d.p_over(line)
            add("total", p_o, total > line)
            add("total", 1 - p_o, total < line)
        for side, goals in (("home", hs[i]), ("away", as_[i])):
            for line in TEAM_LINES:
                p_o = d.p_team_over(side, line)
                add("team_total", p_o, goals > line)
                add("team_total", 1 - p_o, goals < line)
    return {k: (np.asarray(p), np.asarray(y)) for k, (p, y) in ev.items()}


def main() -> None:
    _, _, test = backtest._test_slice()
    if test is None:
        return
    test = test.dropna(subset=["home_score", "away_score", "home_reg_score",
                               "away_reg_score", "went_to_ot"]).reset_index(drop=True)
    got = backtest._lambdas(test)
    if got is None:
        return
    lam_h, lam_a, p_ot, tau, ot_w = got
    p_ot_vec = np.array([p_ot_for(ot_w, lh, la, p_ot) for lh, la in zip(lam_h, lam_a)])
    ok = np.isfinite(lam_h) & np.isfinite(lam_a) & np.isfinite(p_ot_vec)
    if not ok.all():
        print(f"   {int((~ok).sum())} matchs sans lambda : ecartes.")
    test, lam_h, lam_a, p_ot_vec = test[ok].reset_index(drop=True), lam_h[ok], lam_a[ok], p_ot_vec[ok]

    edges = [round(i * BIN_WIDTH, 2) for i in range(int(round(1 / BIN_WIDTH)) + 1)]
    markets = {}
    for fam, (p, y) in _events(test, lam_h, lam_a, p_ot_vec, tau).items():
        rows = backtest._bins(y, p, edges, MIN_BIN)
        ece, mce, _ = backtest._ece(rows, len(y), MIN_BIN)
        markets[fam] = {"n_events": int(len(y)),
                        "brier": round(float(np.mean((p - y) ** 2)), 5),
                        "ece": round(float(ece), 5),
                        # NaN n'est pas du JSON valide pour Node : None quand aucune tranche n'est assez peuplee.
                        "mce": round(float(mce), 5) if np.isfinite(mce) else None,
                        "bins": rows}
        print(f"   {fam:<14} {len(y):>7} evenements  Brier {markets[fam]['brier']:.4f}  "
              f"ECE {ece:.4f}  tranches >= {MIN_BIN} : {sum(1 for r in rows if r.get('n', 0) >= MIN_BIN)}")

    out = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "backtest._test_slice() : tranche de test du modele de score, jamais vue a l'entrainement",
        "period": [str(test["date"].min()), str(test["date"].max())],
        "n_games": int(len(test)),
        "bin_width": BIN_WIDTH, "min_bin": MIN_BIN,
        "total_lines": list(TOTAL_LINES), "team_lines": list(TEAM_LINES),
        "tile_prefix": TILE_PREFIX,
        "caveats": [
            "Probabilites de ScoreDistribution, sans les couches de ml_service (periodes, niveau, series).",
            "Les deux cotes de chaque pari sont comptes : IC de Wilson legerement optimiste.",
            "Lignes regroupees par famille : la tranche porte sur la probabilite annoncee.",
        ],
        "markets": markets,
    }
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2, ensure_ascii=False)
    print(f"\n   {OUT} ({len(test)} matchs, {out['period'][0]} -> {out['period'][1]})")


if __name__ == "__main__":
    main()
