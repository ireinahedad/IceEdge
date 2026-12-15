"""
level_bloques.py — le recalage de niveau des TIRS BLOQUÉS, re-mesuré sur la chaîne servie.

    python explore_players/calibration.py      # d'abord (cache out/calib_mu.pkl)
    python explore_players/level_bloques.py    # écrit ../models/player_level_bloques_report.json

Question : le recalage servi (n0 = 50) a été adopté le 2026-10-15, la veille de
l'ajout des tentatives adverses au modèle de tirs bloqués (attempts.py). Tient-il
encore sur le modèle servi ? Même question, même test et même code que les tirs
(level_tirs.py). Les prédictions en cache contiennent déjà le recalage : il est
retiré jour par jour, exactement, avant la mesure.

RÈGLE (posée avant le run, 2026-12-15) : celle de level_wf.py, inchangée.
  • elle passe  : le recalage reste servi, avec le n0 qu'elle choisit ;
  • elle échoue : il reste servi quand même, sauf si le retirer gagne à z ≥ 2 sur
    2024-26 (règle de retrait du 2026-12-13 : ce qui est servi reste, sauf preuve).

RÉSULTAT (2026-12-15) : la règle passe (z 7,6 sur 2024-26). Elle choisit n0 = 200,
mais le service GARDE n0 = 50 : c'est un écart assumé à la première puce. Sur la
saison de choix, 200 et 50 sont à égalité (z 0,17) ; sur 2024-26, 200 fait moins
bien (z −3,04). Changer un réglage servi demande une preuve, et il n'y en a pas.
"""
import json, os
from level_tirs import MODELS, run

if __name__ == "__main__":
    n0 = json.load(open(os.path.join(MODELS, "player_level_report.json"), encoding="utf-8"))["stats"]["blocks"]["n0"]
    run("blocks", "player_level_bloques_report.json", served_n0=n0)
