"""
build_playoffs.py
=================
Dataset des matchs de SÉRIES → ml/data/nhl_playoffs_v4.csv, pour la couche de
séries. Script SÉPARÉ de build_dataset.py : il lit les fichiers de la saison
régulière sans jamais les écrire ; nhl_games_v4.csv, inference_state.json et
elo_ratings.json n'en dépendent pas. Plan et décisions : document
« ArakiceML — couche de séries (plan et suivi) ».

Même pipeline que la saison régulière (build_dataset.assemble), sur la
chronologie saison régulière + séries, dont on ne garde que les lignes de
séries. Ce qui est propre aux séries, et pourquoi :

  • Équipe (MoneyPuck) : le fichier par équipe contient les séries, les EWMA
    décalées les incluent déjà — rien à faire.
  • ELO : figé à la fin de la saison régulière (build_dataset.add_elo), comme
    ce que ml_service lit dans elo_ratings.json en avril-juin.
  • Gardien, alignement, vedettes : MoneyPuck ne publie PAS les séries par
    gardien ni par patineur. Le service verra donc en avril des états de
    joueurs figés à la fin de la saison régulière ; seuls changent le partant
    et l'alignement du soir. On fait pareil : états calculés sur tous les
    matchs MoneyPuck AVANT la date du match (donc la saison régulière seule),
    appliqués au partant et aux patineurs réels lus dans playoff_rosters.csv
    (boxscores LNH, `fetch_data_v4.py --only rosters`).
  • `road_trip_len` et `getaway` regardent les matchs SUIVANTS ; en séries
    leur existence dépend du résultat → vidés (fuite).

Les formules joueurs sont reprises de build_dataset.py, qu'on ne modifie pas.
Pour qu'elles ne divergent jamais, ce script VÉRIFIE l'équivalence avant
d'écrire : rejouées sur la saison régulière, elles doivent rendre exactement
les features de build_dataset.py. Puis un garde-fou de remplissage : si une
feature du modèle de score est vide à plus de MAX_NAN_SHARE en séries, rien
n'est écrit (c'est ce qui avait laissé passer 9 features vides le 2026-12-06).

Usage :
    cd ml/python
    python fetch_data_v4.py --only spine      # games_spine_playoffs.csv
    python fetch_data_v4.py --only rosters    # playoff_rosters.csv
    python build_dataset.py                   # saison régulière (inchangé)
    python build_playoffs.py
"""
import bisect
import os
import sys

import numpy as np
import pandas as pd

import build_dataset as BD

DATA_DIR = BD.DATA_DIR
PO_SPINE = f"{DATA_DIR}/games_spine_playoffs.csv"
ROSTERS = f"{DATA_DIR}/playoff_rosters.csv"
OUT = f"{DATA_DIR}/nhl_playoffs_v4.csv"
MAX_NAN_SHARE = 0.05
PARITY_TOL = 1e-9


# ══════════════════════════════════════════════════════════════════════════════
# Gardiens — mêmes formules que BD.build_goalie_features
# ══════════════════════════════════════════════════════════════════════════════

def goalie_starters() -> pd.DataFrame:
    """Départs de saison régulière, triés (playerId, date), avec l'état « après
    ce départ » : ce que build_dataset donnerait au départ SUIVANT du gardien."""
    gl = pd.read_csv(f"{DATA_DIR}/mp_goalie_games.csv", low_memory=False)
    if "situation" in gl.columns:
        gl = gl[gl["situation"] == "all"].copy()
    gl["team"] = gl["playerTeam"].map(BD.norm_team)
    gl["date"] = gl["gameDate"].map(BD.mp_date)
    gl = gl.sort_values(["team", "gameId", "icetime"], ascending=[True, True, False])
    st = gl.drop_duplicates(subset=["team", "gameId"], keep="first").copy()
    st = st.sort_values(["playerId", "date"]).reset_index(drop=True)
    st["hours"] = st["icetime"].replace(0, np.nan) / 3600.0
    st["gsax_abs"] = st["xGoals"] - st["goals"]
    st["g_svpct_raw"] = 1.0 - st["goals"] / st["ongoal"].replace(0, np.nan)
    grp = st.groupby("playerId", sort=False)
    # build_dataset : valeur au départ k+1 = cumsum(...)[k] (shift(1) puis cumsum).
    cum_gsax = grp["gsax_abs"].cumsum()
    cum_hours = grp["hours"].cumsum()
    st["post_gsax60"] = (cum_gsax / (cum_hours.fillna(0.0) + BD.GOALIE_PRIOR_HOURS)).fillna(0.0)
    cum_sv = grp["g_svpct_raw"].transform(lambda s: s.expanding().mean())
    n = grp.cumcount() + 1
    st["post_svpct"] = ((cum_sv.fillna(BD.GOALIE_PRIOR_SVPCT) * n
                         + BD.GOALIE_PRIOR_SVPCT * BD.GOALIE_PRIOR_STARTS)
                        / (n + BD.GOALIE_PRIOR_STARTS))
    st["post_starts"] = n
    return st


def _backup_flag(prev_pids: np.ndarray, pid) -> float:
    if len(prev_pids) < BD.GOALIE_BACKUP_MIN_HISTORY:
        return np.nan
    return float(np.mean(prev_pids == pid) < BD.GOALIE_BACKUP_SHARE)


def goalie_features_frozen(st: pd.DataFrame, games: pd.DataFrame) -> pd.DataFrame:
    """`games` : (team, date, gameId, playerId) du partant. État figé = tous les
    départs MoneyPuck avant la date ; aucun → le prior, comme build_dataset."""
    by_pid = {pid: g for pid, g in st.groupby("playerId", sort=False)}
    by_team = {t: g.sort_values(["date", "gameId"]) for t, g in st.groupby("team", sort=False)}
    rows = []
    for r in games.itertuples(index=False):
        g = by_pid.get(r.playerId)
        k = -1 if g is None else bisect.bisect_left(g["date"].tolist(), r.date) - 1
        if k >= 0:
            last = g.iloc[k]
            vals = (last["post_gsax60"], last["post_svpct"], int(last["post_starts"]))
        else:
            vals = (0.0, BD.GOALIE_PRIOR_SVPCT, 0)
        t = by_team.get(r.team)
        prev = (t[t["date"] < r.date]["playerId"].to_numpy()[-BD.GOALIE_BACKUP_WINDOW:]
                if t is not None else np.array([]))
        rows.append({"team": r.team, "gameId": r.gameId, "date": r.date,
                     "goalie_gsax60": vals[0], "goalie_svpct": vals[1], "goalie_starts": vals[2],
                     "goalie_backup": _backup_flag(prev, r.playerId)})
    return pd.DataFrame(rows)


def check_goalies(st: pd.DataFrame) -> list[str]:
    """Le « post » d'un départ doit valoir le pré-match de build_dataset au
    départ suivant ; le drapeau de relève, celui de build_dataset."""
    ref, _ = BD.build_goalie_features()
    m = st.merge(ref, on=["team", "gameId", "date"], how="inner", suffixes=("", "_bd"))
    m = m.sort_values(["playerId", "date"]).reset_index(drop=True)
    nxt = m.groupby("playerId")[["goalie_gsax60", "goalie_svpct", "goalie_starts"]].shift(-1)
    errs = []
    for post, pre in (("post_gsax60", "goalie_gsax60"), ("post_svpct", "goalie_svpct"),
                      ("post_starts", "goalie_starts")):
        d = (m[post] - nxt[pre]).abs().dropna()
        if len(d) == 0 or d.max() > PARITY_TOL:
            errs.append(f"gardien {pre} : écart max {d.max() if len(d) else 'aucune paire'}")
    # Relève : rejouée sur les départs de saison régulière eux-mêmes.
    tg = st.sort_values(["team", "date", "gameId"])
    mine = {}
    for team, g in tg.groupby("team", sort=False):
        pid = g["playerId"].to_numpy()
        for j, gid in enumerate(g["gameId"].to_numpy()):
            mine[(team, gid)] = _backup_flag(pid[max(0, j - BD.GOALIE_BACKUP_WINDOW):j], pid[j])
    a = pd.Series([mine.get((t, g), np.nan) for t, g in zip(ref["team"], ref["gameId"])])
    b = ref["goalie_backup"].reset_index(drop=True)
    if not ((a == b) | (a.isna() & b.isna())).all():
        errs.append(f"gardien goalie_backup : {int((~((a == b) | (a.isna() & b.isna()))).sum())} écarts")
    return errs


# ══════════════════════════════════════════════════════════════════════════════
# Alignement — mêmes formules que BD.build_lineup_features
# ══════════════════════════════════════════════════════════════════════════════

def lineup_post() -> pd.DataFrame:
    sk = pd.read_csv(f"{DATA_DIR}/mp_skater_games.csv", low_memory=False)
    if "situation" in sk.columns:
        sk = sk[sk["situation"] == "all"].copy()
    sk = sk[sk["icetime"] > 0].copy()
    sk["team"] = sk["playerTeam"].map(BD.norm_team)
    sk["date"] = sk["gameDate"].map(BD.mp_date)
    sk = sk.sort_values(["playerId", "date"]).reset_index(drop=True)
    sk["xg60"] = sk["I_F_xGoals"] / (sk["icetime"] / 3600.0)
    grp = sk.groupby("playerId", sort=False)
    ew = dict(halflife=BD.LINEUP_HL, min_periods=2)
    # build_dataset : shift(1).ewm(...) au match k+1 = ewm(...) au match k.
    sk["post_xg60"] = grp["xg60"].transform(lambda s: s.ewm(**ew).mean())
    sk["post_toi"] = grp["icetime"].transform(lambda s: s.ewm(**ew).mean())
    sk["post_pts"] = grp["I_F_points"].transform(lambda s: s.ewm(**ew).mean())
    sk["post_contrib"] = sk["post_xg60"] * sk["post_toi"] / 3600.0
    return sk


def lineup_features_frozen(sk: pd.DataFrame, dressed: pd.DataFrame) -> pd.DataFrame:
    """`dressed` : (team, date, playerId), un patineur ayant joué par ligne.
    Chaque joueur prend son état après son DERNIER match MoneyPuck avant la date."""
    left = dressed.assign(_d=pd.to_datetime(dressed["date"])).sort_values("_d")
    right = sk[["playerId", "date", "post_contrib", "post_pts"]].assign(
        _d=pd.to_datetime(sk["date"])).sort_values("_d")
    m = pd.merge_asof(left, right.drop(columns=["date"]), on="_d", by="playerId",
                      allow_exact_matches=False, direction="backward")
    return (m.groupby(["team", "date"], as_index=False)
             .agg(lineup_xg=("post_contrib", "sum"), lineup_pts=("post_pts", "sum"),
                  lineup_size=("post_contrib", "size")))


def check_lineup(sk: pd.DataFrame) -> list[str]:
    """Rejoué sur les alignements de saison régulière, le calcul figé doit
    rendre exactement lineup_xg / lineup_pts / lineup_size de build_dataset."""
    ref, _, _ = BD.build_lineup_features()
    mine = lineup_features_frozen(sk, sk[["team", "date", "playerId"]])
    m = ref.merge(mine, on=["team", "date"], how="outer", suffixes=("_bd", ""), indicator=True)
    errs = []
    if (m["_merge"] != "both").any():
        errs.append(f"alignement : {int((m['_merge'] != 'both').sum())} équipes-matchs non appariés")
    for c in ("lineup_xg", "lineup_pts", "lineup_size"):
        d = (m[c] - m[f"{c}_bd"]).abs()
        if d.max() > 1e-6:
            errs.append(f"alignement {c} : écart max {d.max():.3g}")
    return errs


# ══════════════════════════════════════════════════════════════════════════════
# Vedettes — boucle de BD.build_star_features, plus un instantané par saison
# ══════════════════════════════════════════════════════════════════════════════

def star_loop() -> tuple[pd.DataFrame, dict]:
    """Rejoue build_star_features À L'IDENTIQUE (lignes de saison régulière, pour
    la vérification) et garde l'effectif de chaque équipe à la fin de chaque
    saison : {(équipe, 'AAAA'): (effectif, index du match suivant)}."""
    sk = pd.read_csv(f"{DATA_DIR}/mp_skater_games.csv", low_memory=False)
    if "situation" in sk.columns:
        sk = sk[sk["situation"] == "all"].copy()
    team_col = "playerTeam" if "playerTeam" in sk.columns else "team"
    sk["team"] = sk[team_col].map(BD.norm_team)
    sk["date"] = sk["gameDate"].map(BD.mp_date)
    sk["pos"] = sk["position"].map(BD._norm_pos) if "position" in sk.columns else "F"
    sk = sk.sort_values(["playerId", "date"]).reset_index(drop=True)
    sk["ppg"] = (sk.groupby("playerId")["I_F_points"]
                   .transform(lambda s: s.shift(1).ewm(halflife=15, min_periods=5).mean()))
    sk["_season"] = sk["gameId"].astype(str).str[:4]
    open_season = sk["_season"].max()
    appear = {pid: (g_["date"].tolist(), g_["team"].tolist(), g_["_season"].iloc[-1])
              for pid, g_ in sk.groupby("playerId", sort=False)}

    def still_with(pid, team, date, season) -> bool:
        dates, teams, last_season = appear.get(pid, ((), (), None))
        i = bisect.bisect_left(dates, date)
        if i < len(dates):
            return teams[i] == team
        return season == last_season or season == open_season

    rows, snaps = [], {}
    for team, g in sk.groupby("team", sort=False):
        g = g.sort_values(["date", "gameId"], kind="stable")
        roster: dict = {}
        game_idx = 0
        for gid, gg in g.groupby("gameId", sort=False):
            date = gg["date"].iloc[0]
            season = str(gid)[:4]
            playing = set(gg["playerId"])
            for pid in [p for p in roster if p not in playing
                        and game_idx - roster[p][2] <= 10
                        and not still_with(p, team, date, season)]:
                del roster[pid]
            active = {pid: v for pid, v in roster.items() if game_idx - v[2] <= 10 and v[0] == v[0]}
            if active:
                rows.append({"team": team, "gameId": gid, "date": date,
                             **_star_values(active, playing)})
            for pid, ppg, name, pos in zip(gg["playerId"], gg["ppg"], gg["name"], gg["pos"]):
                roster[pid] = [float(ppg) if ppg == ppg else np.nan, name, game_idx, pos]
            game_idx += 1
            snaps[(team, season)] = (dict(roster), game_idx)
    return pd.DataFrame(rows), snaps


def _star_values(active: dict, playing: set) -> dict:
    top5 = sorted(active.items(), key=lambda kv: -kv[1][0])[:5]
    present = [kv for kv in top5 if kv[0] in playing]
    out_w = sum(BD._player_weight(ppg, grp, rank)
                for pid, ppg, name, grp, rank in BD._key_pool(active) if pid not in playing)
    return {"star_power": round(sum(kv[1][0] for kv in present[:3]), 4),
            "stars_missing": len(top5) - len(present),
            "stars_out_weight": round(out_w, 4)}


def star_features_frozen(snaps: dict, games: pd.DataFrame, dressed: pd.DataFrame) -> pd.DataFrame:
    """Effectif figé à la fin de la saison régulière ; présents = patineurs du
    boxscore. Pas de retrait d'effectif (aucun échange possible en séries, et
    le service garde l'effectif de fin de saison)."""
    play = dressed.groupby(["team", "gameId"])["playerId"].apply(set).to_dict()
    rows = []
    for r in games.itertuples(index=False):
        snap = snaps.get((r.team, str(r.season)))
        if snap is None:
            continue
        roster, game_idx = snap
        active = {pid: v for pid, v in roster.items() if game_idx - v[2] <= 10 and v[0] == v[0]}
        if active:
            rows.append({"team": r.team, "gameId": r.gameId, "date": r.date,
                         **_star_values(active, play.get((r.team, r.gameId), set()))})
    return pd.DataFrame(rows)


def check_stars(mine: pd.DataFrame) -> list[str]:
    ref, _ = BD.build_star_features()
    m = ref.merge(mine, on=["team", "gameId", "date"], how="outer", suffixes=("_bd", ""), indicator=True)
    errs = []
    if (m["_merge"] != "both").any():
        errs.append(f"vedettes : {int((m['_merge'] != 'both').sum())} lignes non appariées")
    for c in ("star_power", "stars_missing", "stars_out_weight"):
        d = (m[c] - m[f"{c}_bd"]).abs()
        if d.max() > 1e-9:
            errs.append(f"vedettes {c} : écart max {d.max():.3g}")
    return errs


# ══════════════════════════════════════════════════════════════════════════════

def model_feature_columns() -> list[str]:
    import train_score as TS
    cols = [f"{s}_{c}" for c in TS.ATK_COLS + TS.DEF_COLS for s in ("home", "away")]
    return sorted(set(cols)) + ["home_elo", "away_elo"]


def main():
    for f in ("games_spine.csv", "mp_team_games.csv", "mp_goalie_games.csv", "mp_skater_games.csv"):
        if not os.path.exists(f"{DATA_DIR}/{f}"):
            print(f"❌ {f} manquant — lance d'abord : python fetch_data_v4.py")
            sys.exit(1)
    for path, cmd in ((PO_SPINE, "--only spine"), (ROSTERS, "--only rosters")):
        if not os.path.exists(path):
            print(f"❌ {os.path.basename(path)} manquant — python fetch_data_v4.py {cmd}")
            sys.exit(1)

    spine = pd.read_csv(f"{DATA_DIR}/games_spine.csv")
    po = pd.read_csv(PO_SPINE)
    for d in (spine, po):
        d["home_team"] = d["home_team"].map(BD.norm_team)
        d["away_team"] = d["away_team"].map(BD.norm_team)
    ros = pd.read_csv(ROSTERS)
    ros["team"] = ros["team"].map(BD.norm_team)
    missing = sorted(set(po["game_id"]) - set(ros["game_id"]))
    print(f"📂 {len(spine)} matchs de saison régulière, {len(po)} de séries, "
          f"boxscores pour {ros['game_id'].nunique()} ({len(missing)} manquants)")

    # Une ligne par (équipe, match de séries).
    games = pd.concat([po[["game_id", "season", "date", "home_team"]].rename(columns={"home_team": "team"}),
                       po[["game_id", "season", "date", "away_team"]].rename(columns={"away_team": "team"})],
                      ignore_index=True).rename(columns={"game_id": "gameId"})
    gk = ros[ros["is_goalie"].astype(str).str.lower().eq("true")].copy()
    gk["_st"] = gk["starter"].astype(str).str.lower().eq("true")
    gk = gk.sort_values(["game_id", "team", "_st", "toi_s"], ascending=[True, True, False, False]) \
           .drop_duplicates(["game_id", "team"])
    starters = games.merge(gk[["game_id", "team", "player_id"]]
                           .rename(columns={"game_id": "gameId", "player_id": "playerId"}),
                           on=["gameId", "team"], how="inner")
    sk_ros = ros[~ros["is_goalie"].astype(str).str.lower().eq("true")] \
        .rename(columns={"game_id": "gameId", "player_id": "playerId"})
    played = sk_ros[sk_ros["toi_s"] > 0][["team", "date", "playerId"]]

    print("🔎 Équivalence avec build_dataset.py (rejouée sur la saison régulière) …")
    st = goalie_starters()
    skp = lineup_post()
    star_rs, snaps = star_loop()
    errs = check_goalies(st) + check_lineup(skp) + check_stars(star_rs)
    if errs:
        print("❌ Les formules de ce script ne reproduisent plus build_dataset.py — rien n'est écrit :")
        for e in errs:
            print("   - " + e)
        sys.exit(1)
    print("   ✅ gardien, alignement et vedettes identiques à build_dataset.py")

    g_po = goalie_features_frozen(st, starters)
    l_po = lineup_features_frozen(skp, played)
    s_po = star_features_frozen(snaps, games, sk_ros[["team", "gameId", "playerId"]])
    print(f"🧊 États figés : {len(g_po)} partants, {len(l_po)} alignements, {len(s_po)} lignes vedettes")

    team_feats, _ = BD.build_team_features()
    ot_flags = BD.build_ot_flags()
    po["game_type"] = 3
    rs = spine.copy()
    rs["game_type"] = 2
    both = pd.concat([rs, po], ignore_index=True).sort_values(["date", "game_id"]).reset_index(drop=True)
    # Seules les lignes de séries sont gardées : les features joueurs des lignes
    # de saison régulière de ce passage ne servent à rien et ne sont pas fournies.
    df, _ = BD.assemble(both, team_feats, g_po, l_po, s_po, ot_flags)
    out = df[df["game_type"] == 3].copy()
    for side in ("home", "away"):
        for c in ("road_trip_len", "getaway"):
            if f"{side}_{c}" in out.columns:
                out[f"{side}_{c}"] = np.nan

    cols = model_feature_columns()
    nan = out.reindex(columns=cols).isna().mean().sort_values(ascending=False)
    print("📋 Remplissage des features du modèle de score (séries) :")
    print("   " + "  ".join(f"{c} {100 * (1 - v):.1f}%" for c, v in nan.items()))
    bad = nan[nan > MAX_NAN_SHARE]
    if len(bad):
        print(f"❌ {len(bad)} features vides à plus de {MAX_NAN_SHARE:.0%} — rien n'est écrit : "
              + ", ".join(f"{c} ({v:.0%})" for c, v in bad.items()))
        sys.exit(1)

    lost = sorted(set(po["game_id"]) - set(out["game_id"]))
    out.to_csv(OUT, index=False, encoding="utf-8")
    print(f"✅ Séries : {len(out)} matchs × {len(out.columns)} colonnes → nhl_playoffs_v4.csv"
          f" ({len(lost)} écartés{': ' + ', '.join(map(str, lost[:5])) if lost else ''})")


if __name__ == "__main__":
    main()
