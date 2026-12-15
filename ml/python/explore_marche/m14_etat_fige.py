"""Combien coute un etat fige au lundi ? Walk-forward a etat perime, test apparie.

Question posee le 2026-11-16 (commentaire de la section 9 du document technique,
et point 6 de la note generale). A l'entrainement, les variables du match N
utilisent les matchs 1 a N-1. En production, l'etat (forme, ELO, gardiens,
joueurs) etait rafraichi le lundi : un match du samedi etait predit avec un etat
vieux de 2 ou 3 matchs. Depuis le 2026-12-13, refresh-ml.yml le refait chaque
jour : cette mesure dit ce que ce passage au quotidien rapporte.

Protocole. Le modele ne change pas, seul l'age de l'etat change. Pour chaque
saison S :
  1. modele de score entraine sur les saisons < S (variables normales), comme
     m1_melange.py ;
  2. la saison S est predite plusieurs fois par CE modele, avec l'etat arrete a :
       quotidien   la veille du match            <- reference (walk-forward actuel)
       lundi       le samedi d'avant le lundi de la semaine : le run du lundi 9 h
                   (heure de Bali) tombe le dimanche soir a New York, il ne voit
                   donc pas les matchs du dimanche (measure_level.refresh_cutoff)
       retard_1j   l'avant-veille : un run quotidien qui arrive apres les matchs
       fige_21j    trois semaines plus tot : ordre de grandeur de la panne du
                   21 novembre au 13 decembre 2026
  3. couche de correction ajustee sur les saisons < S avec l'etat QUOTIDIEN,
     puis appliquee a chaque variante                          -> chaine servie.

Ce qui est fige : moyennes mobiles d'equipe, ELO, statistiques des gardiens,
drapeau de releve, cadences des patineurs, effectif et joueurs-cles. Ce qui
reste a jour, comme en service : repos, dos-a-dos, partant et alignement du
soir. Le recalage de niveau k ne touche pas la victoire : hors de ce test.

REGLE FIXEE AVANT LE RUN (2026-12-15). Ecart = log-loss(lundi) -
log-loss(quotidien), moneyline, chaine servie ; POSITIF = le lundi fait pire.
  PERTE VISIBLE  si ecart > 0 avec z >= 2 par match ET par blocs de journees,
                 ET perte sur >= 70 % des saisons -> rafraichissement quotidien
                 recommande.
  NON TRANCHABLE sinon : la borne haute de l'intervalle a 95 % donne le cout
                 maximal compatible avec les donnees.
Les autres variantes, la deviance des buts et les decoupages sont descriptifs.

CONTROLES (le script s'arrete s'ils echouent) : la variante « quotidien »,
reconstruite par le meme code que les autres, doit retrouver les variables de
nhl_games_v4.csv ; ses probabilites sont comparees a out/oos_*.npz (m1).

Environ 10 min. Aucun fichier servi n'est modifie.
    python explore_marche/m14_etat_fige.py          # -> ml/models/etat_fige_report.json
    python explore_marche/m14_etat_fige.py prep     # variables figees et controle seuls
"""
import bisect, os, sys, time
from collections import deque
from datetime import date, timedelta
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import m1_melange as M1                       # noqa: E402  (chdir vers ml/python)
from m1_melange import BW, TS, ll, fit_logistic, apply_logistic, season_stats  # noqa: E402
from m2_clv_matin import sort_games, game_keys, keys_match, npz_keys  # noqa: E402
from bootstrap_blocs import block_bootstrap   # noqa: E402
from measure_level import refresh_cutoff      # noqa: E402
import build_dataset as BD                    # noqa: E402

REPORT = f"{BW.MODELS}/etat_fige_report.json"
CACHE = f"{BD.DATA_DIR}/etat_fige.csv"        # derive de MoneyPuck : ml/data/*.csv est ignore par git
NEED = ["home_reg_score", "away_reg_score", "went_to_ot", "total_goals"]
REF = "quotidien"
CUTOFFS = {
    "quotidien": lambda d: d - timedelta(days=1),
    "lundi": refresh_cutoff,
    "retard_1j": lambda d: d - timedelta(days=2),
    "fige_21j": lambda d: d - timedelta(days=21),
}
TEAM_COLS = sorted({c for c in TS.ATK_COLS + TS.DEF_COLS if c.endswith(("_s", "_l"))}) + ["elo"]
GOALIE_COLS = ["goalie_gsax60", "goalie_svpct", "goalie_backup"]
SKATER_COLS = ["lineup_xg", "lineup_pts", "star_power", "stars_out_weight"]
FROZEN = TEAM_COLS + GOALIE_COLS + SKATER_COLS
JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]


# ── Variables figees ─────────────────────────────────────────────────────────
#
# Toutes les variables sont DECALEES : la ligne du match j resume les matchs
# < j. L'etat arrete a la date c est donc la ligne du PREMIER match posterieur a
# c. Pour « quotidien », ce premier match est celui du soir : on retombe sur la
# variable d'origine, ce que le controle verifie.

def first_after(dates: np.ndarray, cut: np.ndarray) -> np.ndarray:
    """Pour chaque match, indice du premier match posterieur a son arret."""
    return np.searchsorted(dates, cut, side="right")


def lookup_by(df: pd.DataFrame, by: str, cols: list, variant: str) -> np.ndarray:
    """Valeurs de `cols` a l'etat arrete, par groupe. `df` trie par (by, date)."""
    vals, out = df[cols].to_numpy(float), np.full((len(df), len(cols)), np.nan)
    dates, cut = df["date"].to_numpy(str), df[f"cut_{variant}"].to_numpy(str)
    for ix in df.groupby(by, sort=False).indices.values():
        out[ix] = vals[ix][first_after(dates[ix], cut[ix])]
    return out


def add_cuts(df: pd.DataFrame) -> pd.DataFrame:
    u = df["date"].unique()
    for v, f in CUTOFFS.items():
        df[f"cut_{v}"] = df["date"].map({d: f(date.fromisoformat(d)).isoformat() for d in u})
    return df


def frozen_team(G: pd.DataFrame) -> pd.DataFrame:
    """Moyennes mobiles et ELO, depuis les lignes du jeu de donnees."""
    L = pd.concat([pd.DataFrame({"team": G[f"{s}_team"], "date": G["date"],
                                 **{c: G[f"{s}_{c}"] for c in TEAM_COLS}})
                   for s in ("home", "away")], ignore_index=True)
    L = add_cuts(L.sort_values(["team", "date"], kind="mergesort").reset_index(drop=True))
    out = L[["team", "date"]].copy()
    for v in CUTOFFS:
        out[[f"{c}__{v}" for c in TEAM_COLS]] = lookup_by(L, "team", TEAM_COLS, v)
        rate = np.zeros(len(L))
        for ix in L.groupby("team", sort=False).indices.values():
            rate[ix] = np.arange(len(ix)) - first_after(L["date"].to_numpy(str)[ix],
                                                        L[f"cut_{v}"].to_numpy(str)[ix])
        out[f"rates__{v}"] = rate             # matchs de l'equipe absents de l'etat
    return out


def frozen_goalies() -> pd.DataFrame:
    """Partant du soir, avec ses statistiques et sa part de departs a l'arret."""
    feats, _ = BD.build_goalie_features()
    gl = pd.read_csv(f"{BD.DATA_DIR}/mp_goalie_games.csv", low_memory=False)
    if "situation" in gl.columns:
        gl = gl[gl["situation"] == "all"]
    gl = gl.assign(team=gl["playerTeam"].map(BD.norm_team))
    gl = (gl.sort_values(["team", "gameId", "icetime"], ascending=[True, True, False])
            .drop_duplicates(["team", "gameId"])[["team", "gameId", "playerId"]])
    st = feats.merge(gl, on=["team", "gameId"], how="left", validate="one_to_one")
    st = add_cuts(st.sort_values(["playerId", "date"], kind="mergesort").reset_index(drop=True))
    stats = ["goalie_gsax60", "goalie_svpct"]
    for v in CUTOFFS:
        st[[f"{c}__{v}" for c in stats]] = lookup_by(st, "playerId", stats, v)
    st = st.sort_values(["team", "date", "gameId"]).reset_index(drop=True)
    dates = st["date"].to_numpy(str)
    for v in CUTOFFS:
        cut, flag = st[f"cut_{v}"].to_numpy(str), np.full(len(st), np.nan)
        for ix in st.groupby("team", sort=False).indices.values():
            pid = st["playerId"].to_numpy()[ix]
            for k, j in enumerate(first_after(dates[ix], cut[ix])):
                prev = pid[max(0, j - BD.GOALIE_BACKUP_WINDOW):j]
                if len(prev) >= BD.GOALIE_BACKUP_MIN_HISTORY:
                    flag[ix[k]] = float(np.mean(prev == pid[k]) < BD.GOALIE_BACKUP_SHARE)
        st[f"goalie_backup__{v}"] = flag
    return st[["team", "date"] + [f"{c}__{v}" for v in CUTOFFS for c in GOALIE_COLS]]


def load_skaters() -> pd.DataFrame:
    sk = pd.read_csv(f"{BD.DATA_DIR}/mp_skater_games.csv", low_memory=False,
                     usecols=lambda c: c in ("playerId", "name", "playerTeam", "gameId", "gameDate",
                                             "situation", "position", "icetime", "I_F_xGoals", "I_F_points"))
    if "situation" in sk.columns:
        sk = sk[sk["situation"] == "all"].copy()
    sk["team"] = sk["playerTeam"].map(BD.norm_team)
    sk["date"] = sk["gameDate"].map(BD.mp_date)
    return sk


def frozen_lineup(sk: pd.DataFrame) -> pd.DataFrame:
    """Somme des cadences des habilles du soir, cadences arretees a la date.
    Memes formules que build_dataset.build_lineup_features."""
    sk = sk[sk["icetime"] > 0].sort_values(["playerId", "date"]).reset_index(drop=True)
    sk["xg60"] = sk["I_F_xGoals"] / (sk["icetime"] / 3600.0)
    grp = sk.groupby("playerId", sort=False)
    prior = lambda c: grp[c].transform(
        lambda s: s.shift(1).ewm(halflife=BD.LINEUP_HL, min_periods=2).mean())
    sk["contrib"] = prior("xg60") * prior("icetime") / 3600.0
    sk["pts"] = prior("I_F_points")
    sk = add_cuts(sk)
    agg = {}
    for v in CUTOFFS:
        sk[[f"c__{v}", f"p__{v}"]] = lookup_by(sk, "playerId", ["contrib", "pts"], v)
        agg[f"lineup_xg__{v}"], agg[f"lineup_pts__{v}"] = (f"c__{v}", "sum"), (f"p__{v}", "sum")
    return sk.groupby(["team", "date"], as_index=False).agg(**agg)


def frozen_stars(sk: pd.DataFrame) -> pd.DataFrame:
    """star_power et stars_out_weight avec l'effectif connu a l'arret.

    Meme boucle que build_dataset.build_star_features, mais l'effectif d'avant
    chaque match est garde en memoire : le soir du match i on relit celui
    d'avant le match j (premier match posterieur a l'arret). Les partis sont
    retires a la date du soir, parce que le service ne compte absents que les
    joueurs que le serveur nomme.
    """
    sk = sk.copy()
    sk["pos"] = sk["position"].map(BD._norm_pos) if "position" in sk.columns else "F"
    sk = sk.sort_values(["playerId", "date"]).reset_index(drop=True)
    sk["ppg"] = (sk.groupby("playerId")["I_F_points"]
                   .transform(lambda s: s.shift(1).ewm(halflife=15, min_periods=5).mean()))
    sk["_season"] = sk["gameId"].astype(str).str[:4]
    open_season = sk["_season"].max()
    appear = {pid: (g["date"].tolist(), g["team"].tolist(), g["_season"].iloc[-1])
              for pid, g in sk.groupby("playerId", sort=False)}

    def still_with(pid, team, day, season):
        dates, teams, last = appear[pid]
        i = bisect.bisect_left(dates, day)
        return teams[i] == team if i < len(dates) else (season == last or season == open_season)

    rows = []
    for team, g in sk.groupby("team", sort=False):
        g = g.sort_values(["date", "gameId"], kind="stable")
        roster, seen, snaps = {}, [], deque(maxlen=40)     # snaps : (indice, effectif avant ce match)
        for i, (gid, gg) in enumerate(g.groupby("gameId", sort=False)):
            day, season, playing = gg["date"].iloc[0], str(gid)[:4], set(gg["playerId"])
            seen.append(day)
            snaps.append((i, {p: v for p, v in roster.items() if i - v[2] <= 10}))
            row = {"team": team, "date": day}
            for v, f in CUTOFFS.items():
                j = bisect.bisect_right(seen, f(date.fromisoformat(day)).isoformat())
                first = snaps[0][0]
                snap = snaps[max(j, first) - first][1]
                active = {p: list(x) for p, x in snap.items()
                          if x[0] == x[0] and (p in playing or still_with(p, team, day, season))}
                if not active:
                    continue
                top5 = sorted(active.items(), key=lambda kv: -kv[1][0])[:5]
                row[f"star_power__{v}"] = round(sum(kv[1][0] for kv in
                                                    [kv for kv in top5 if kv[0] in playing][:3]), 4)
                row[f"stars_out_weight__{v}"] = round(sum(
                    BD._player_weight(ppg, grp, rank)
                    for p, ppg, _, grp, rank in BD._key_pool(active) if p not in playing), 4)
            rows.append(row)
            for p in [p for p, x in roster.items() if p not in playing and i - x[2] <= 10
                      and not still_with(p, team, day, season)]:
                del roster[p]
            for p, ppg, name, pos in zip(gg["playerId"], gg["ppg"], gg["name"], gg["pos"]):
                roster[p] = (float(ppg), name, i, pos)
    return pd.DataFrame(rows)


def prep(G: pd.DataFrame) -> pd.DataFrame:
    src = [BW.DATA, f"{BD.DATA_DIR}/mp_skater_games.csv", f"{BD.DATA_DIR}/mp_goalie_games.csv",
           os.path.abspath(__file__)]
    if os.path.exists(CACHE) and os.path.getmtime(CACHE) > max(map(os.path.getmtime, src)):
        print(f"   variables figees relues dans {CACHE}")
        return pd.read_csv(CACHE)
    t0 = time.time()
    F = frozen_team(G)
    print(f"   equipes et ELO ({time.time() - t0:.0f}s)", flush=True)
    sk = load_skaters()
    for name, part in (("gardiens", frozen_goalies), ("alignements", lambda: frozen_lineup(sk)),
                       ("joueurs-cles", lambda: frozen_stars(sk))):
        F = F.merge(part().drop_duplicates(["team", "date"], keep="last"),
                    on=["team", "date"], how="left")
        print(f"   {name} ({time.time() - t0:.0f}s)", flush=True)
    F.to_csv(CACHE, index=False)
    return F


def variant_frame(G: pd.DataFrame, F: pd.DataFrame, v: str) -> pd.DataFrame:
    """Le jeu de donnees, variables d'etat remplacees par leur valeur a l'arret."""
    D = G.copy()
    idx = F.set_index(["team", "date"])
    for s in ("home", "away"):
        X = idx.reindex(pd.MultiIndex.from_arrays([G[f"{s}_team"], G["date"]]))
        for c in FROZEN:
            D[f"{s}_{c}"] = X[f"{c}__{v}"].to_numpy()
        D[f"{s}_rates"] = X[f"rates__{v}"].to_numpy()
    for c in ("ev_xgf_pct_s", "star_power", "elo", "lineup_xg"):     # ecarts lus par la couche
        D[f"{c}_diff"] = D[f"home_{c}"] - D[f"away_{c}"]
    return D


def control(G: pd.DataFrame, D: pd.DataFrame) -> dict:
    """« quotidien » reconstruit = jeu de donnees ?"""
    part = {}
    for c in FROZEN:
        a = np.concatenate([G[f"{s}_{c}"].to_numpy(float) for s in ("home", "away")])
        b = np.concatenate([D[f"{s}_{c}"].to_numpy(float) for s in ("home", "away")])
        part[c] = round(float(np.isclose(a, b, atol=1e-3, equal_nan=True).mean()), 5)
    worst = min(part, key=part.get)
    print(f"   CONTROLE variables : {len(FROZEN)} reconstruites, la moins fidele est "
          f"{worst} ({part[worst]:.2%} de valeurs identiques, attendu >= 99 %)")
    if part[worst] < 0.99:
        sys.exit("ERREUR : la reconstruction ne reproduit pas nhl_games_v4.csv, rien n'est mesure.")
    return part


# ── Mesure ───────────────────────────────────────────────────────────────────

def compare(d: np.ndarray, E: pd.DataFrame) -> dict:
    st = season_stats(d, E["season"].to_numpy())
    day = block_bootstrap(d, E["date"].to_numpy(), "day")
    return {"n": st["n"], "delta": st["delta"], "ic95_jours": day["ic95"], "z_match": st["z"],
            "z_jour": day["z_bloc"], "z_saison": st["z_seasons"], "n_saisons": st["n_seasons"],
            "saisons_pires": st["n_seasons"] - len(st["seasons_better"])}


def main():
    G = sort_games(pd.read_csv(BW.DATA, low_memory=False))
    G["season"] = G["date"].map(BW.season_of)
    F = prep(G)
    frames = {v: variant_frame(G, F, v) for v in CUTOFFS}
    fidelite = control(G, frames[REF])
    for v in CUTOFFS:
        r = np.concatenate([frames[v]["home_rates"], frames[v]["away_rates"]])
        print(f"   {v:<10} matchs manquants a l'etat, par equipe : moyenne {r.mean():.2f}, "
              f"au moins 1 : {(r >= 1).mean():.1%}, au moins 3 : {(r >= 3).mean():.1%}")
    if sys.argv[1:] == ["prep"]:
        return

    atk, dfn = list(TS.ATK_COLS), list(TS.DEF_COLS)
    base = BW.base_score_params(8)
    ok = G[NEED].notna().all(axis=1)
    seasons = [int(s) for s in sorted(G["season"].unique())
               if s >= 2012 and (G["season"] < s).sum() >= 800 and (ok & (G["season"] == s)).sum() >= 50]
    only = os.environ.get("SAISONS")          # essai rapide : SAISONS=2015 (jamais de rapport)
    if only:
        seasons = [s for s in seasons if s <= int(only)]
    P, ecart_m1 = {}, {}
    for s in seasons:
        t0 = time.time()
        prior = G[(G["season"] < s) & ok].reset_index(drop=True)
        m = ((G["season"] == s) & ok).to_numpy()
        params = BW.search_params_fold(prior.iloc[:int(len(prior) * 0.85)].reset_index(drop=True),
                                       TS.stacked_features(atk, dfn), base, 8, seed=42, season=s,
                                       use_cache=True, atk=atk, dfn=dfn)
        # Les variantes sont empilees dans UN appel : meme modele, meme tau, meme prolongation.
        r = BW._eval_v2(prior, pd.concat([frames[v][m] for v in CUTOFFS], ignore_index=True),
                        atk, dfn, params, use_gamma=False)
        n, cur = int(m.sum()), G[m].reset_index(drop=True)
        P[s] = {"cur": cur, "y": cur["home_win"].to_numpy(float)}
        for i, v in enumerate(CUTOFFS):
            D = frames[v][m]
            P[s][v] = {"p": np.asarray(r["p_ml"][i * n:(i + 1) * n], float),
                       "dev": np.asarray(r["dev"][i * n:(i + 1) * n], float),
                       "X": BW._correction_X(D, BW.CORRECTION_FEATURES),
                       "rates": (D["home_rates"] + D["away_rates"]).to_numpy(float)}
        f, txt = os.path.join(M1.OUT, f"oos_{s}.npz"), "pas de cache m1 comparable"
        if os.path.exists(f):
            z = np.load(f, allow_pickle=True)
            if keys_match(npz_keys(z), cur):
                ecart_m1[s] = round(float(np.abs(z["p"] - P[s][REF]["p"]).max()), 6)
                txt = f"ecart max avec m1 {ecart_m1[s]:.5f}"
        print(f"   {s}-{str(s + 1)[2:]}  {n:>5} matchs  {txt}  ({time.time() - t0:.0f}s)", flush=True)

    # Couche de correction : ajustee sur le passe a etat quotidien, comme m1.
    parts = []
    for i, s in enumerate(seasons):
        past = seasons[:i]
        if len(past) < M1.MIN_PAST:
            continue
        X_tr = np.concatenate([P[x][REF]["X"] for x in past])
        mu, sd = np.nanmean(X_tr, axis=0), np.nanstd(X_tr, axis=0)
        sd[sd == 0] = 1.0
        std = lambda X: np.nan_to_num((X - mu) / sd, nan=0.0)
        b = fit_logistic(np.concatenate([P[x]["y"] for x in past]),
                         np.column_stack([BW._logit(np.concatenate([P[x][REF]["p"] for x in past])), std(X_tr)]))
        E = pd.DataFrame({"season": s, "date": P[s]["cur"]["date"], "y": P[s]["y"]})
        for v in CUTOFFS:
            q = P[s][v]
            E[f"servi__{v}"] = apply_logistic(b, np.column_stack([BW._logit(q["p"]), std(q["X"])]))
            E[f"brut__{v}"], E[f"dev__{v}"], E[f"rates__{v}"] = q["p"], q["dev"], q["rates"]
        parts.append(E)
    if not parts:
        print(f"   essai : il faut au moins {M1.MIN_PAST + 1} saisons pour comparer"); return
    E = pd.concat(parts, ignore_index=True)
    y = E["y"].to_numpy()
    L = {(c, v): ll(y, E[f"{c}__{v}"].to_numpy()) for c in ("servi", "brut") for v in CUTOFFS}

    out = {"question": "cout d'un etat (forme, ELO, gardiens, joueurs) fige au lundi, contre un etat a jour la veille",
           "echantillon": f"walk-forward, {len(E)} matchs, saisons {E.season.min()}-{E.season.max()}",
           "signe": "ecart = variante - quotidien ; POSITIF = la variante fait pire",
           "regle": "PERTE VISIBLE si ecart > 0, z >= 2 par match et par journee, perte sur >= 70 % des "
                    "saisons (moneyline, chaine servie, variante lundi) ; fixee avant le run",
           "controle_variables": fidelite, "controle_m1_ecart_max": ecart_m1,
           "log_loss_quotidien": {c: round(float(L[c, REF].mean()), 5) for c in ("servi", "brut")},
           "variantes": {}}
    print(f"\n   {len(E)} matchs, saisons {E.season.min()}-{E.season.max()} ; log-loss quotidien, "
          f"chaine servie : {L['servi', REF].mean():.5f}")
    print("   ecart avec quotidien (POSITIF = pire)   ecart    z match  z jour  z saison  saisons pires")
    for v in CUTOFFS:
        if v == REF:
            continue
        dp = np.abs(E[f"servi__{v}"] - E[f"servi__{REF}"])
        blk = {"servi": compare(L["servi", v] - L["servi", REF], E),
               "brut": compare(L["brut", v] - L["brut", REF], E),
               "deviance_buts": compare((E[f"dev__{v}"] - E[f"dev__{REF}"]).to_numpy(), E),
               "deplacement_proba": {"moyen": round(float(dp.mean()), 5),
                                     "p95": round(float(dp.quantile(.95)), 5),
                                     "part_plus_2_points": round(float((dp > 0.02).mean()), 4)}}
        out["variantes"][v] = blk
        for c in ("servi", "brut", "deviance_buts"):
            r = blk[c]
            print(f"   {v:<12}{c:<24} {r['delta']:+.6f}  {r['z_match']:+6.2f}  {r['z_jour']:+6.2f}  "
                  f"{r['z_saison']:+6.2f}    {r['saisons_pires']}/{r['n_saisons']}")
        print(f"   {'':<12}probabilite deplacee de {100 * dp.mean():.2f} point en moyenne, "
              f"plus de 2 points dans {(dp > .02).mean():.1%} des matchs")

    # Decoupages de la variante lundi : le retard, puis le jour de la semaine.
    d = L["servi", "lundi"] - L["servi", REF]
    groups = {"retard": pd.cut(E["rates__lundi"], [-1, 0, 2, 4, 99],
                               labels=["0 match", "1-2", "3-4", "5 et plus"]).astype(str),
              "jour": pd.to_datetime(E["date"]).dt.dayofweek.map(dict(enumerate(JOURS)))}
    out["lundi_par"] = {}
    for name, g in groups.items():
        print(f"\n   lundi - quotidien, par {name} (retard = matchs manquants, deux equipes additionnees)")
        out["lundi_par"][name] = {}
        for k in (JOURS if name == "jour" else ["0 match", "1-2", "3-4", "5 et plus"]):
            m = (g == k).to_numpy()
            if m.sum() < 2:
                continue
            r = block_bootstrap(d[m], E["date"].to_numpy()[m], "day")
            out["lundi_par"][name][k] = {"n": r["n"], "delta": r["delta"], "z_jour": r["z_bloc"]}
            print(f"   {k:<12} {r['n']:>6}  {r['delta']:+.6f}  z jour "
                  + (f"{r['z_bloc']:+.2f}" if r["z_bloc"] is not None else "n/a"))

    r = out["variantes"]["lundi"]["servi"]
    visible = (r["delta"] > 0 and r["z_match"] >= 2 and r["z_jour"] >= 2
               and r["saisons_pires"] / r["n_saisons"] >= 0.70)
    out["verdict"] = "PERTE VISIBLE" if visible else "NON TRANCHABLE"
    print(f"\n   VERDICT (regle fixee avant le run) : {out['verdict']} ; ecart {r['delta']:+.6f}, "
          f"intervalle a 95 % [{r['ic95_jours'][0]:+.6f} ; {r['ic95_jours'][1]:+.6f}]")
    if only:
        print("   essai partiel (SAISONS) : aucun rapport ecrit"); return
    BW._dump_json_atomic(out, REPORT)
    print(f"OK {REPORT}")


if __name__ == "__main__":
    main()
