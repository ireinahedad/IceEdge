"""
ci_bootstrap.py — reconstitue l'historique que refresh_data.py suppose déjà sur disque
=====================================================================================

Pourquoi. `refresh_data.py` n'ajoute que la saison en cours à un historique
2008-2025 qu'il trouve dans `ml/data/` : `mp_*_games.csv`, les zips de patineurs
de `ml/data/raw/` (lus par le modèle joueur) et `officials.csv` (arbitres). Ces
fichiers sont exclus du dépôt (.gitignore) et le dépôt est PUBLIC : ils ne
doivent jamais y entrer. Sur GitHub Actions, ils vivent dans le cache du
workflow `refresh-ml.yml`, lisible seulement par les workflows du dépôt.

Ce script ne sert que quand ce cache est vide (premier lancement, ou purge
après 7 jours sans run). Chaque étape est sautée si son fichier existe déjà.

Ce qu'il fait :
  1. télécharge `all_teams.csv` et les zips gardiens/patineurs 2008-2024 et
     2025-26 de MoneyPuck dans `ml/data/raw/` ;
  2. reconstruit `mp_team_games.csv`, `mp_goalie_games.csv`,
     `mp_skater_games.csv` avec `fetch_data_v4.fetch_moneypuck(from_local=True)`,
     la même fonction que celle qui a construit les fichiers du poste ;
  3. récupère TOUT l'historique des arbitres (`officials.csv`), sans la limite
     de 15 min que `refresh_data.py` impose : une table d'effets arbitre
     calculée sur un historique partiel serait pire que l'ancienne.

Ce qu'il ne fait JAMAIS : toucher `odds.csv` (absent sur GitHub, et c'est voulu),
réentraîner, committer.

Usage (depuis ml/python) :
    python ci_bootstrap.py
"""

import os
import sys

import fetch_data_v4 as F

DATA_DIR = F.DATA_DIR
RAW_DIR = F.RAW_DIR

MP_FILES = ("mp_team_games.csv", "mp_goalie_games.csv", "mp_skater_games.csv")

# Nom local → URL. Les noms suivent le motif `{kind}*.zip` que lisent
# fetch_moneypuck(from_local=True) et train_player.load_skaters.
DOWNLOADS = {
    "all_teams.csv": F.MP_TEAMS_URL,
    "goalies_2008_to_2024.zip": F.MP_GBG_HIST.format(kind="goalies"),
    "goalies_2025.zip": F.MP_GBG_SEASON.format(kind="goalies", season=2025),
    "skaters_2008_to_2024.zip": F.MP_GBG_HIST.format(kind="skaters"),
    "skaters_2025.zip": F.MP_GBG_SEASON.format(kind="skaters", season=2025),
}


def download(name: str, url: str) -> None:
    path = os.path.join(RAW_DIR, name)
    if os.path.exists(path) and os.path.getsize(path) > 0:
        print(f"   ✓ {name} déjà présent")
        return
    print(f"   ⬇️  {name} …", flush=True)
    r = F.http_get(url, timeout=900)
    if r is None:
        sys.exit(f"   ❌ {name} inaccessible ({url}) — amorçage impossible")
    with open(path, "wb") as fh:
        fh.write(r.content)
    print(f"   ✅ {name} ({len(r.content) / 1e6:.0f} Mo)")


def main() -> None:
    os.makedirs(RAW_DIR, exist_ok=True)

    if all(os.path.exists(os.path.join(DATA_DIR, f)) for f in MP_FILES):
        print("✓ historique MoneyPuck présent (cache) — rien à reconstruire")
    else:
        print("🧱 Historique MoneyPuck absent — reconstruction complète")
        for name, url in DOWNLOADS.items():
            download(name, url)
        F.fetch_moneypuck(from_local=True)
        missing = [f for f in MP_FILES if not os.path.exists(os.path.join(DATA_DIR, f))]
        if missing:
            sys.exit(f"   ❌ toujours manquant après reconstruction : {', '.join(missing)}")

    # Les zips de patineurs sont lus par le modèle joueur même quand les CSV
    # viennent du cache : on vérifie qu'ils y sont.
    for name in ("skaters_2008_to_2024.zip", "skaters_2025.zip"):
        alt = os.path.join(RAW_DIR, name + ".zip")   # nommage du poste (.zip.zip)
        if not os.path.exists(os.path.join(RAW_DIR, name)) and not os.path.exists(alt):
            download(name, DOWNLOADS[name])

    officials = os.path.join(DATA_DIR, "officials.csv")
    if os.path.exists(officials):
        print("✓ officials.csv présent (cache)")
    else:
        # Le calendrier est requis pour lister les matchs à interroger.
        if not os.path.exists(os.path.join(DATA_DIR, "games_spine.csv")):
            F.fetch_spine()
        import fetch_officials_lines as FO
        print("🦓 Historique des arbitres — premier passage complet (sans limite de durée) …")
        FO.fetch_officials(workers=6, max_seconds=None)

    print("🏁 Amorçage terminé.")


if __name__ == "__main__":
    main()
