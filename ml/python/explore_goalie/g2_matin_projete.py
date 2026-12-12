"""Que vaut le modèle LE MATIN, avec ce que le service connaît vraiment ?

Question posée le 2026-11-16 (commentaire de la section 4.1, « Alignement du
soir »), relancée par le user le 2026-12-12. Toutes les mesures du document
donnent au modèle le gardien partant et les patineurs RÉELLEMENT habillés,
connus ~30 min avant le match. m3_precision.py mesure le PLANCHER (modèle
réentraîné sans aucune information d'alignement). Aucune ne mesure ce que
l'utilisateur voit le matin : le même modèle, nourri d'un alignement PROJETÉ.

Projection du matin, reconstruite sur l'historique, sans fuite :
  gardien    : l'habituel (plus grande part des 10 derniers départs), comme le
               service quand le partant n'est pas confirmé (g1_melange_matin.py) ;
  patineurs  : l'alignement du DERNIER match de l'équipe, chaque joueur avec ses
               cadences au jour du match (EWMA après son dernier match) ;
  vedettes   : les absents connus le matin = les joueurs clés absents du dernier
               match (approximation des blessés annoncés : l'historique n'a pas
               la liste des blessés). Même règle de départ (échange, intersaison)
               que build_dataset.py.

Variantes, sur les MÊMES modèles de score que g1 (un fold walk-forward par
saison, 26 variables, entraînés sur les vrais alignements) :
  reel           : alignement et gardien réels (soir) — ce que le document mesure
  gardien_matin  : alignement réel, gardien habituel
  matin          : alignement projeté et gardien habituel — ce que voit le matin

Mesure, pas de décision : rien n'est adopté ici. Lecture fixée avant le run :
matin − reel en log-loss moneyline (test apparié par match et par saison) ; à
comparer au plancher de m3_precision.py (+0,00291 : sans aucune information).

Contrôle : recalculées avec l'alignement RÉEL, les variables doivent rendre
celles de nhl_games_v4.csv (sinon, ne pas lire la suite).

    python explore_goalie/g1_melange_matin.py prep      # si pas déjà fait
    python explore_goalie/g2_matin_projete.py prep      # variables projetées + contrôle
    python explore_goalie/g2_matin_projete.py eval      # -> ml/models/matin_projete_report.json
    (les modèles viennent de `g1_melange_matin.py fit`)
"""
import bisect, json, os, pickle, sys
import numpy as np, pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
os.chdir(os.path.dirname(HERE))

from g1_melange_matin import (DATA_DIR, DATA, MODELS, OUT, CAND, NEED, SEASONS, TOTAL_LINE,
                              norm_team, mp_date, season_of, _ll, _paired, _load_df, _fold_paths)

PROJ = os.path.join(OUT, "alignement_projete.csv")
REPORT = f"{MODELS}/matin_projete_report.json"
FLOOR_M3 = 0.00291      # m3_precision.py, plancher « sans alignement », 2014-2026
LINEUP_HL = 20
STARS_PPG_FLOOR, STARS_D_PREMIUM = 0.15, 1.6
STARS_N_TOP_F, STARS_N_TOP_D = 6, 4
STARS_F_TIER = [1.0, 1.0, 0.85, 0.85, 0.70, 0.70]
STARS_D_TIER = [1.0, 1.0, 0.75, 0.75]
ATK_LATE = ["lineup_xg", "lineup_pts", "star_power", "stars_out_weight"]


def _norm_pos(p) -> str:
    return "D" if str(p).upper().startswith("D") else "F"


def _weight(ppg, grp, rank):
    base = max(float(ppg) if ppg == ppg else 0.0, STARS_PPG_FLOOR)
    if grp == "D":
        return base * STARS_D_PREMIUM * STARS_D_TIER[min(rank, len(STARS_D_TIER) - 1)]
    return base * STARS_F_TIER[min(rank, len(STARS_F_TIER) - 1)]


def _key_pool(active):
    fwd = sorted((kv for kv in active.items() if kv[1][3] == "F"), key=lambda kv: -kv[1][0])[:STARS_N_TOP_F]
    dfn = sorted((kv for kv in active.items() if kv[1][3] == "D"), key=lambda kv: -kv[1][0])[:STARS_N_TOP_D]
    return ([(pid, v[0], "F", r) for r, (pid, v) in enumerate(fwd)]
            + [(pid, v[0], "D", r) for r, (pid, v) in enumerate(dfn)])


def _stars(active, playing):
    """star_power et stars_out_weight pour un ensemble de joueurs alignés."""
    top5 = sorted(active.items(), key=lambda kv: -kv[1][0])[:5]
    present = [kv for kv in top5 if kv[0] in playing]
    out_w = sum(_weight(ppg, grp, r) for pid, ppg, grp, r in _key_pool(active) if pid not in playing)
    return round(sum(kv[1][0] for kv in present[:3]), 4), round(out_w, 4)


def stage_prep():
    sk = pd.read_csv(f"{DATA_DIR}/mp_skater_games.csv", low_memory=False,
                     usecols=["playerId", "playerTeam", "gameId", "gameDate", "situation",
                              "position", "icetime", "I_F_xGoals", "I_F_points"])
    sk = sk[sk["situation"] == "all"].copy()
    sk["team"] = sk["playerTeam"].map(norm_team)
    sk["date"] = sk["gameDate"].map(mp_date)
    sk["pos"] = sk["position"].map(_norm_pos)
    sk = sk.sort_values(["playerId", "date"]).reset_index(drop=True)

    # Cadences d'alignement (build_lineup_features) : AVANT le match (pré) et
    # APRÈS (post = ce que vaut le joueur au match suivant).
    lu = sk[sk["icetime"] > 0].copy()
    lu["xg60"] = lu["I_F_xGoals"] / (lu["icetime"] / 3600.0)
    g = lu.groupby("playerId", sort=False)
    for col, src in (("xg", "xg60"), ("toi", "icetime"), ("pts", "I_F_points")):
        lu[f"{col}_pre"] = g[src].transform(lambda s: s.shift(1).ewm(halflife=LINEUP_HL, min_periods=2).mean())
        lu[f"{col}_post"] = g[src].transform(lambda s: s.ewm(halflife=LINEUP_HL, min_periods=2).mean())
    lu["c_pre"] = lu["xg_pre"] * lu["toi_pre"] / 3600.0
    lu["c_post"] = lu["xg_post"] * lu["toi_post"] / 3600.0
    post = {pid: (d["date"].to_numpy(), d[["c_post", "pts_post"]].to_numpy(float))
            for pid, d in lu.groupby("playerId", sort=False)}

    def value_on(pid, date):
        """(contribution xG, pts) du joueur au jour `date` : après son dernier match."""
        dates, v = post.get(pid, (None, None))
        if dates is None:
            return np.nan, np.nan
        i = int(np.searchsorted(dates, date, side="left")) - 1
        return (v[i, 0], v[i, 1]) if i >= 0 else (np.nan, np.nan)

    # Vedettes (build_star_features), en un seul passage : réel et projeté.
    sk["ppg"] = sk.groupby("playerId")["I_F_points"].transform(
        lambda s: s.shift(1).ewm(halflife=15, min_periods=5).mean())
    sk["_season"] = sk["gameId"].astype(str).str[:4]
    open_season = sk["_season"].max()
    appear = {pid: (d["date"].tolist(), d["team"].tolist(), d["_season"].iloc[-1])
              for pid, d in sk.groupby("playerId", sort=False)}

    def still_with(pid, team, date, season):
        dates, teams, last_season = appear.get(pid, ((), (), None))
        i = bisect.bisect_left(dates, date)
        if i < len(dates):
            return teams[i] == team
        return season == last_season or season == open_season

    lu_by_game = {k: d for k, d in lu.groupby(["team", "gameId"], sort=False)}
    rows = []
    for team, gteam in sk.groupby("team", sort=False):
        gteam = gteam.sort_values(["date", "gameId"], kind="stable")
        roster, game_idx, prev_playing, prev_lu = {}, 0, None, None
        for gid, gg in gteam.groupby("gameId", sort=False):
            date, season = gg["date"].iloc[0], str(gid)[:4]
            playing = set(gg["playerId"])
            for pid in [p for p in roster if p not in playing and game_idx - roster[p][2] <= 10
                        and not still_with(p, team, date, season)]:
                del roster[pid]
            active = {pid: v for pid, v in roster.items() if game_idx - v[2] <= 10 and v[0] == v[0]}
            row = {"team": team, "date": date, "gameId": gid}
            if active:
                row["r_star_power"], row["r_stars_out_weight"] = _stars(active, playing)
                if prev_playing is not None:
                    # Absents connus le matin = clés absentes du match précédent.
                    known_out = {p for p in active if p not in prev_playing}
                    row["p_star_power"], row["p_stars_out_weight"] = _stars(
                        active, set(active) - known_out)
            cur = lu_by_game.get((team, gid))
            if cur is not None:
                row["r_lineup_xg"] = float(cur["c_pre"].sum())
                row["r_lineup_pts"] = float(cur["pts_pre"].sum())
            if prev_lu is not None:
                vals = [value_on(p, date) for p in prev_lu]
                row["p_lineup_xg"] = float(np.nansum([v[0] for v in vals]))
                row["p_lineup_pts"] = float(np.nansum([v[1] for v in vals]))
            rows.append(row)
            for pid, ppg, pos in zip(gg["playerId"], gg["ppg"], gg["pos"]):
                roster[pid] = [float(ppg) if ppg == ppg else np.nan, None, game_idx, pos]
            prev_playing = playing
            prev_lu = list(cur["playerId"]) if cur is not None else prev_lu
            game_idx += 1
    proj = pd.DataFrame(rows).drop_duplicates(["team", "date"], keep="last")
    os.makedirs(OUT, exist_ok=True)
    proj.to_csv(PROJ, index=False)

    # Contrôle : avec l'alignement RÉEL, on doit retrouver nhl_games_v4.csv.
    df = pd.read_csv(DATA, low_memory=False)
    print("   CONTRÔLE (alignement réel recalculé = nhl_games_v4.csv) :")
    for c in ATK_LATE:
        ok = n = 0
        for side in ("home", "away"):
            m = df[["date", f"{side}_team", f"{side}_{c}"]].merge(
                proj[["team", "date", f"r_{c}"]], left_on=[f"{side}_team", "date"],
                right_on=["team", "date"], how="inner").dropna()
            n += len(m)
            ok += int(np.isclose(m[f"{side}_{c}"], m[f"r_{c}"], atol=1e-3).sum())
        print(f"     {c:<17} {ok}/{n} ({ok / max(n, 1):.2%})")
    print("   attendu ≥ 99 % partout, sinon NE PAS lire la suite")
    for c in ATK_LATE:
        d = proj[f"p_{c}"] - proj[f"r_{c}"]
        print(f"   projeté − réel  {c:<17} moyenne {d.mean():+.4f}  écart-type {d.std():.4f}")


def stage_eval():
    import xgboost as xgb
    import train_score as TS
    from score_model import ScoreDistribution
    df = _load_df()
    cand = pd.read_csv(CAND)[["team", "date", "u_gsax60", "u_svpct", "u_backup"]]
    proj = pd.read_csv(PROJ)[["team", "date"] + [f"p_{c}" for c in ATK_LATE]]
    side_cols = {}
    for side in ("home", "away"):
        for src in (cand, proj):
            ren = {k: f"{side}__{k}" for k in src.columns if k not in ("team", "date")}
            df = df.merge(src.rename(columns=ren), left_on=[f"{side}_team", "date"],
                          right_on=["team", "date"], how="left").drop(columns=["team"])
            side_cols.setdefault(side, []).extend(ren.values())
    L = {k: {"ml": [], "ov": []} for k in ("reel", "gardien_matin", "matin")}
    seas = []
    for s in SEASONS:
        mp, pp = _fold_paths(s)
        if not (os.path.exists(mp) and os.path.exists(pp)):
            print(f"   modèle manquant pour {s} — lancer g1 « fit »"); return
        meta = pickle.load(open(pp, "rb"))
        model = xgb.Booster(); model.load_model(mp)
        te = df[df["season"] == s].dropna(subset=NEED + side_cols["home"] + side_cols["away"])
        te = te.reset_index(drop=True)
        if len(te) < 50:
            continue
        feats, tau, p_ot = meta["feats"], meta["tau"], meta["p_ot"]

        def probs(frame):
            lh, la = TS.lambdas_for(model, feats, TS.stack(frame), len(frame))
            ds = [ScoreDistribution(float(h), float(a), p_ot, tau) for h, a in zip(lh, la)]
            return np.array([d.p_home_win() for d in ds]), np.array([d.p_over(TOTAL_LINE) for d in ds])

        def variant(goalie, lineup):
            f = te.copy()
            for side in ("home", "away"):
                if goalie:
                    for c in ("gsax60", "svpct", "backup"):
                        f[f"{side}_goalie_{c}"] = f[f"{side}__u_{c}"]
                if lineup:
                    for c in ATK_LATE:
                        f[f"{side}_{c}"] = f[f"{side}__p_{c}"]
            return f

        y_ml = te["home_win"].to_numpy(float)
        y_ov = (te["total_goals"] > TOTAL_LINE).to_numpy(float)
        for name, (gk, lk) in {"reel": (False, False), "gardien_matin": (True, False),
                               "matin": (True, True)}.items():
            pm, po = probs(variant(gk, lk))
            L[name]["ml"].append(_ll(y_ml, pm)); L[name]["ov"].append(_ll(y_ov, po))
        seas.append(np.full(len(te), s))
        print(f"   {s}-{str(s + 1)[2:]} : {len(te)} matchs — moneyline réel "
              f"{L['reel']['ml'][-1].mean():.5f}  gardien matin {L['gardien_matin']['ml'][-1].mean():.5f}  "
              f"matin {L['matin']['ml'][-1].mean():.5f}", flush=True)
    seas = np.concatenate(seas)
    A = {k: {m: np.concatenate(v[m]) for m in v} for k, v in L.items()}
    matin = _paired(A["matin"]["ml"] - A["reel"]["ml"], seas)
    gard = _paired(A["gardien_matin"]["ml"] - A["reel"]["ml"], seas)
    ali = _paired(A["matin"]["ml"] - A["gardien_matin"]["ml"], seas)
    ov = _paired(A["matin"]["ov"] - A["reel"]["ov"], seas)
    out = {
        "question": "log-loss du modèle servi le matin (alignement projeté + gardien habituel)",
        "chaine": "modèle de score brut, folds de g1_melange_matin.py, sans couche de correction",
        "projection": "gardien habituel ; patineurs du dernier match ; clés absentes du dernier match = absents connus",
        "logloss_moneyline": {k: round(float(A[k]["ml"].mean()), 5) for k in A},
        "logloss_over_5_5": {k: round(float(A[k]["ov"].mean()), 5) for k in A},
        "matin_moins_reel_moneyline": matin,
        "gardien_matin_moins_reel_moneyline": gard,
        "alignement_projete_moins_reel_moneyline": ali,
        "matin_moins_reel_over_5_5": ov,
        "plancher_m3_sans_alignement": FLOOR_M3,
        "part_du_plancher": round(matin["delta"] / FLOOR_M3, 3),
        "xgboost": xgb.__version__,
    }
    with open(REPORT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=2)
    print(f"\n   moneyline  matin − réel            {matin['delta']:+.5f}  z {matin['z']:+.2f}  "
          f"z saisons {matin['z_saisons']:+.2f}")
    print(f"     dont gardien habituel           {gard['delta']:+.5f}  z {gard['z']:+.2f}")
    print(f"     dont alignement projeté         {ali['delta']:+.5f}  z {ali['z']:+.2f}")
    print(f"   plus 5,5   matin − réel            {ov['delta']:+.5f}  z {ov['z']:+.2f}")
    print(f"   plancher sans alignement (m3) : +{FLOOR_M3}  -> le matin en coûte "
          f"{out['part_du_plancher']:.0%}\nOK {REPORT}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    {"prep": stage_prep, "eval": stage_eval}.get(cmd, lambda: print(__doc__))()
