"""Le matin, avant le partant confirmé : gardien habituel, ou mélange pondéré
par la probabilité de départ ?

Question posée le 2026-11-16 (commentaire de la section 4.1 du document
technique), décisions du user du 2026-12-12 : la variante ne sert QUE le mode
« matin », tant que le partant réel n'est pas connu ; le partant confirmé reste
servi tel quel le soir. Lancé sur la machine du user.

Aujourd'hui (ml_service, décision du 2026-10-20) : sans partant confirmé, le
service prend le gardien HABITUEL de chaque équipe (plus grande part des 10
derniers départs). C'est la référence à battre.

Variantes, sur le MÊME modèle de score (fold walk-forward, 26 variables) :
  habituel : gardien habituel des deux côtés                  ← service actuel
  melange  : P(habituel part) estimée le matin (dos-à-dos, série de départs,
             part des 10 derniers, partant de la veille), puis
             P(issue) = Σ_scénarios P(scénario) · P(issue | scénario)
             sur les 4 scénarios (habituel / autre, domicile × visiteur)
  reel     : le partant réel (ce que le soir connaît) — plafond, pour mesurer
             la part de l'écart que le mélange récupère

On mélange les DISTRIBUTIONS, pas les variables : `goalie_backup` est un 0/1
sur lequel les arbres coupent, une moyenne de 0,5 serait routée tout entière
d'un côté (cf. `_goalie_backup_flag` dans ml_service.py).

CRITÈRE (fixé le 2026-12-12, AVANT tout run) — chaîne : modèle de score brut,
comme m2_clv_matin.py ; saisons 2012-13 à 2025-26.
  • ADOPTER en mode matin si, sur la log-loss moneyline, melange − habituel
    donne z ≤ −2 par match ET par saison, ET melange meilleur sur ≥ 70 % des
    saisons, ET log-loss du plus de 5,5 non dégradée (z < +2).
  • sinon : on garde le gardien habituel.
  Affiché sans décider : part de l'écart habituel → reel récupérée, log-loss
  du modèle P(départ) contre la fréquence de base.

Étapes (chacune reprend là où elle s'est arrêtée) :
    python explore_goalie/g1_melange_matin.py prep     # candidats + contrôle
    python explore_goalie/g1_melange_matin.py pstart   # P(départ), walk-forward
    python explore_goalie/g1_melange_matin.py fit      # un modèle de score par saison
    python explore_goalie/g1_melange_matin.py eval     # -> ml/models/goalie_melange_report.json
"""
import json, os, pickle, sys, time
import numpy as np, pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
os.chdir(os.path.dirname(HERE))

DATA_DIR = "../data"
DATA = "../data/nhl_games_v4.csv"
MODELS = "../models"
OUT = os.path.join(HERE, "out")
CAND = os.path.join(OUT, "candidats.csv")
REPORT = f"{MODELS}/goalie_melange_report.json"
NEED = ["home_reg_score", "away_reg_score", "went_to_ot", "total_goals"]
SEASONS = list(range(2012, 2026))
TOTAL_LINE = 5.5

# Mêmes constantes que build_dataset.py (le contrôle de `prep` le vérifie).
PRIOR_HOURS, PRIOR_SV, PRIOR_STARTS = 50.0, 0.906, 50
WINDOW, MIN_HISTORY, BACKUP_SHARE = 10, 5, 0.40
PSTART_FEATS = ["share_u", "streak_u", "u_started_last", "b2b", "b2b_x_last", "rest"]


def season_of(d: str) -> int:
    y, m = int(d[:4]), int(d[5:7])
    return y if m >= 8 else y - 1


def norm_team(abbr) -> str:
    m = {"ATL": "WPG", "PHX": "ARI", "ARI": "UTA", "L.A": "LAK", "S.J": "SJS",
         "N.J": "NJD", "T.B": "TBL"}
    abbr = (str(abbr) or "").strip().upper()
    while abbr in m:
        abbr = m[abbr]
    return abbr


def mp_date(v) -> str:
    s = str(int(v)) if not isinstance(v, str) else v.replace("-", "")
    return f"{s[:4]}-{s[4:6]}-{s[6:8]}"


# ── Étape 1 : candidats du matin, par équipe-match ───────────────────────────
#
# Pour chaque match d'une équipe, avec les seuls départs ANTÉRIEURS :
#   habituel (u) = plus grande part des 10 derniers départs de l'équipe
#                  (égalité : le plus récent), comme ml_service ;
#   autre (a)    = deuxième part ; sinon le dernier autre gardien à avoir
#                  commencé pour l'équipe (40 matchs) ; sinon aucun.
# Statistiques de chacun AU JOUR DU MATCH, même estimateur que build_dataset.py
# (cumul de ses départs antérieurs, régressé), relève = part < 0,40.
def stage_prep():
    gl = pd.read_csv(f"{DATA_DIR}/mp_goalie_games.csv", low_memory=False)
    if "situation" in gl.columns:
        gl = gl[gl["situation"] == "all"].copy()
    gl["team"] = gl["playerTeam"].map(norm_team)
    gl["date"] = gl["gameDate"].map(mp_date)
    gl = gl.sort_values(["team", "gameId", "icetime"], ascending=[True, True, False])
    st = gl.drop_duplicates(subset=["team", "gameId"], keep="first").copy()

    st["hours"] = st["icetime"].replace(0, np.nan) / 3600.0
    st["gsax"] = st["xGoals"] - st["goals"]
    st["sv"] = 1.0 - st["goals"] / st["ongoal"].replace(0, np.nan)

    # Cumuls APRÈS chaque départ, par gardien, triés par date.
    st = st.sort_values(["playerId", "date", "gameId"]).reset_index(drop=True)
    g = st.groupby("playerId", sort=False)
    st["c_gsax"] = g["gsax"].transform(lambda s: s.fillna(0).cumsum())
    st["c_hours"] = g["hours"].transform(lambda s: s.fillna(0).cumsum())
    st["c_svsum"] = g["sv"].transform(lambda s: s.fillna(0).cumsum())
    st["c_svcnt"] = g["sv"].transform(lambda s: s.notna().cumsum())
    st["c_n"] = g.cumcount() + 1
    hist = {pid: (d["date"].to_numpy(), d[["c_gsax", "c_hours", "c_svsum",
                                            "c_svcnt", "c_n"]].to_numpy(float))
            for pid, d in st.groupby("playerId", sort=False)}

    def stats_before(pid, date):
        """(gsax60, svpct) du gardien avant `date` — estimateur de build_dataset."""
        if pid not in hist:
            return 0.0, PRIOR_SV
        dates, c = hist[pid]
        i = int(np.searchsorted(dates, date, side="left")) - 1
        if i < 0:
            return 0.0, PRIOR_SV
        gsax, hours, svsum, svcnt, n = c[i]
        gsax60 = gsax / (hours + PRIOR_HOURS)
        svmean = svsum / svcnt if svcnt > 0 else PRIOR_SV
        svpct = (svmean * n + PRIOR_SV * PRIOR_STARTS) / (n + PRIOR_STARTS)
        return float(gsax60), float(svpct)

    rows = []
    st = st.sort_values(["team", "date", "gameId"]).reset_index(drop=True)
    for team, d in st.groupby("team", sort=False):
        pids = d["playerId"].to_numpy()
        dates = d["date"].to_numpy()
        for j in range(len(d)):
            prev = pids[max(0, j - WINDOW):j]
            if len(prev) < MIN_HISTORY:
                continue
            uniq, cnt = np.unique(prev, return_counts=True)
            share = dict(zip(uniq, cnt / len(prev)))
            last_seen = {p: k for k, p in enumerate(prev)}
            order = sorted(uniq, key=lambda p: (share[p], last_seen[p]), reverse=True)
            u = order[0]
            a = order[1] if len(order) > 1 else None
            if a is None:
                older = pids[max(0, j - 40):j]
                others = [p for p in older[::-1] if p != u]
                a = others[0] if others else None
            streak = 0
            for p in prev[::-1]:
                if p != u:
                    break
                streak += 1
            date = dates[j]
            prev_date = dates[j - 1]
            rest = (pd.Timestamp(date) - pd.Timestamp(prev_date)).days - 1
            b2b = int(rest == 0)
            u_last = int(prev[-1] == u)
            ug, us = stats_before(u, date)
            row = {"team": team, "date": date, "gameId": d["gameId"].iloc[j],
                   "actual": pids[j], "u": u, "a": a if a is not None else -1,
                   "has_alt": int(a is not None),
                   "u_gsax60": ug, "u_svpct": us,
                   "u_backup": float(share.get(u, 0.0) < BACKUP_SHARE),
                   "share_u": float(share[u]), "streak_u": min(streak, 10) / 10.0,
                   "u_started_last": u_last, "b2b": b2b, "b2b_x_last": b2b * u_last,
                   "rest": min(max(rest, 0), 4) / 4.0,
                   "y_u": int(pids[j] == u)}
            if a is not None:
                ag, asv = stats_before(a, date)
                row.update(a_gsax60=ag, a_svpct=asv,
                           a_backup=float(share.get(a, 0.0) < BACKUP_SHARE))
            else:
                row.update(a_gsax60=ug, a_svpct=us, a_backup=row["u_backup"])
            rows.append(row)
    cand = pd.DataFrame(rows)
    cand["season"] = cand["date"].map(season_of)
    os.makedirs(OUT, exist_ok=True)
    cand.to_csv(CAND, index=False)

    # Contrôle : quand l'habituel a commencé, ses statistiques doivent être
    # celles que build_dataset.py a écrites pour le partant du match.
    df = pd.read_csv(DATA, usecols=["date", "home_team", "away_team",
                                    "home_goalie_gsax60", "away_goalie_gsax60",
                                    "home_goalie_backup", "away_goalie_backup"])
    ok, n = 0, 0
    for side in ("home", "away"):
        m = df.merge(cand[cand["y_u"] == 1], left_on=[f"{side}_team", "date"],
                     right_on=["team", "date"], how="inner")
        n += len(m)
        ok += int((np.isclose(m[f"{side}_goalie_gsax60"], m["u_gsax60"], atol=1e-4)
                   & (m[f"{side}_goalie_backup"].fillna(-1) == m["u_backup"])).sum())
    print(f"   {len(cand)} équipes-matchs ; l'habituel commence dans "
          f"{cand['y_u'].mean():.1%} ; autre gardien connu dans {cand['has_alt'].mean():.1%}")
    print(f"   CONTRÔLE : {ok}/{n} partants habituels identiques à nhl_games_v4.csv "
          f"({ok / max(n, 1):.2%}) — attendu ≥ 99 %, sinon NE PAS lire la suite")


# ── Étape 2 : P(l'habituel commence), régression logistique walk-forward ─────
def _logit_fit(X, y, ridge=1e-3, iters=50):
    X = np.column_stack([np.ones(len(X)), X])
    w = np.zeros(X.shape[1])
    for _ in range(iters):
        p = 1 / (1 + np.exp(-X @ w))
        W = p * (1 - p)
        H = X.T @ (X * W[:, None]) + ridge * np.eye(X.shape[1])
        step = np.linalg.solve(H, X.T @ (y - p) - ridge * w)
        w += step
        if np.max(np.abs(step)) < 1e-8:
            break
    return w


def _logit_pred(w, X):
    return 1 / (1 + np.exp(-(w[0] + X @ w[1:])))


def _ll(y, p):
    p = np.clip(p, 1e-7, 1 - 1e-7)
    return -(y * np.log(p) + (1 - y) * np.log(1 - p))


def stage_pstart():
    cand = pd.read_csv(CAND)
    cand["p_u"] = np.nan
    lines = []
    for s in sorted(cand["season"].unique()):
        tr = cand[cand["season"] < s]
        if tr["season"].nunique() < 2:
            continue
        te = cand["season"] == s
        w = _logit_fit(tr[PSTART_FEATS].to_numpy(float), tr["y_u"].to_numpy(float))
        p = _logit_pred(w, cand.loc[te, PSTART_FEATS].to_numpy(float))
        # Sans autre gardien connu, le mélange n'a rien à mélanger.
        p = np.where(cand.loc[te, "has_alt"].to_numpy() == 1, p, 1.0)
        cand.loc[te, "p_u"] = p
        y = cand.loc[te, "y_u"].to_numpy(float)
        base = np.full(len(y), tr["y_u"].mean())
        lines.append((s, len(y), _ll(y, p).mean(), _ll(y, base).mean()))
    cand.to_csv(CAND, index=False)
    print("   P(l'habituel commence) — log-loss par saison (modèle / fréquence de base)")
    for s, n, a, b in lines:
        print(f"   {s}-{str(s + 1)[2:]}  {n:>5}  {a:.4f} / {b:.4f}")
    w = _logit_fit(cand[PSTART_FEATS].to_numpy(float), cand["y_u"].to_numpy(float))
    print("   coefficients (toutes saisons, pour lecture) : "
          + ", ".join(f"{k} {v:+.2f}" for k, v in zip(["const"] + PSTART_FEATS, w)))


# ── Étape 3 : un modèle de score par saison testée ───────────────────────────
def _load_df():
    df = pd.read_csv(DATA, low_memory=False)
    df = df.sort_values(["date", "home_team", "away_team"], kind="mergesort").reset_index(drop=True)
    df["season"] = df["date"].map(season_of)
    return df


def _fold_paths(s):
    return os.path.join(OUT, f"fold_{s}.json"), os.path.join(OUT, f"fold_{s}.pkl")


def stage_fit():
    import backtest_walkforward as BW
    import train_score as TS
    df = _load_df()
    feats = TS.stacked_features()
    params = BW.base_score_params(8)
    for s in SEASONS:
        mp, pp = _fold_paths(s)
        if os.path.exists(mp) and os.path.exists(pp):
            continue
        train_df = df[df["season"] < s].dropna(subset=NEED).reset_index(drop=True)
        t1 = time.time()
        m, _, tau, p_ot = BW.fit_score_fold(train_df, feats, params, 0, search_trials=8,
                                            season=s, use_cache=True)
        m.save_model(mp)
        with open(pp, "wb") as fh:
            pickle.dump({"tau": tau, "p_ot": float(p_ot), "feats": feats,
                         "n_train": int(len(train_df))}, fh)
        print(f"   {s}-{str(s + 1)[2:]} : {len(train_df)} matchs d'entraînement "
              f"({time.time() - t1:.0f}s)", flush=True)
    print("   COMPLET : un modèle par saison")


# ── Étape 4 : les trois chaînes, mêmes matchs ────────────────────────────────
def _paired(d, seasons):
    d, seasons = np.asarray(d, float), np.asarray(seasons)
    z = d.mean() / (d.std(ddof=1) / np.sqrt(len(d)))
    by = pd.Series(d).groupby(seasons).mean()
    zs = by.mean() / (by.std(ddof=1) / np.sqrt(len(by))) if len(by) > 1 else float("nan")
    return {"delta": round(float(d.mean()), 6), "z": round(float(z), 2),
            "z_saisons": round(float(zs), 2),
            "part_saisons": round(float((by < 0).mean()), 3), "n": int(len(d)),
            "par_saison": {int(k): round(float(v), 6) for k, v in by.items()}}


def stage_eval():
    import xgboost as xgb
    import train_score as TS
    from score_model import ScoreDistribution
    df = _load_df()
    cand = pd.read_csv(CAND)
    if cand["p_u"].isna().all():
        print("   lancer « pstart » d'abord"); return
    keep = ["team", "date", "p_u", "u_gsax60", "u_svpct", "u_backup",
            "a_gsax60", "a_svpct", "a_backup"]
    c = cand[keep].dropna(subset=["p_u"]).drop_duplicates(["team", "date"])
    res = {k: {"ml": [], "ov": []} for k in ("habituel", "melange", "reel")}
    seas = []
    for s in SEASONS:
        mp, pp = _fold_paths(s)
        if not (os.path.exists(mp) and os.path.exists(pp)):
            print(f"   modèle manquant pour {s} — lancer « fit »"); return
        meta = pickle.load(open(pp, "rb"))
        model = xgb.Booster(); model.load_model(mp)
        te = df[df["season"] == s].dropna(subset=NEED).reset_index(drop=True)
        for side in ("home", "away"):
            te = te.merge(c.rename(columns={k: f"{side}__{k}" for k in keep if k not in ("team", "date")}),
                          left_on=[f"{side}_team", "date"], right_on=["team", "date"],
                          how="left").drop(columns=["team"])
        te = te.dropna(subset=["home__p_u", "away__p_u"]).reset_index(drop=True)
        if len(te) < 50:
            continue
        feats, tau, p_ot = meta["feats"], meta["tau"], meta["p_ot"]

        def probs(frame):
            st_ = TS.stack(frame)
            lh, la = TS.lambdas_for(model, feats, st_, len(frame))
            dists = [ScoreDistribution(float(h), float(a), p_ot, tau) for h, a in zip(lh, la)]
            return (np.array([d.p_home_win() for d in dists]),
                    np.array([d.p_over(TOTAL_LINE) for d in dists]))

        def with_goalies(hk, ak):
            f = te.copy()
            for side, k in (("home", hk), ("away", ak)):
                for col in ("gsax60", "svpct", "backup"):
                    f[f"{side}_goalie_{col}"] = f[f"{side}__{k}_{col}"]
            return f

        combo = {(h, a): probs(with_goalies(h, a)) for h in ("u", "a") for a in ("u", "a")}
        ph, pa = te["home__p_u"].to_numpy(), te["away__p_u"].to_numpy()
        w = {("u", "u"): ph * pa, ("u", "a"): ph * (1 - pa),
             ("a", "u"): (1 - ph) * pa, ("a", "a"): (1 - ph) * (1 - pa)}
        mix_ml = sum(w[k] * combo[k][0] for k in combo)
        mix_ov = sum(w[k] * combo[k][1] for k in combo)
        real_ml, real_ov = probs(te)
        y_ml = te["home_win"].to_numpy(float)
        y_ov = (te["total_goals"] > TOTAL_LINE).to_numpy(float)
        for name, (pm, po) in {"habituel": combo[("u", "u")], "melange": (mix_ml, mix_ov),
                               "reel": (real_ml, real_ov)}.items():
            res[name]["ml"].append(_ll(y_ml, pm)); res[name]["ov"].append(_ll(y_ov, po))
        seas.append(np.full(len(te), s))
        print(f"   {s}-{str(s + 1)[2:]} : {len(te)} matchs — moneyline "
              f"habituel {res['habituel']['ml'][-1].mean():.5f}  "
              f"mélange {res['melange']['ml'][-1].mean():.5f}  "
              f"réel {res['reel']['ml'][-1].mean():.5f}", flush=True)
    seas = np.concatenate(seas)
    L = {k: {m: np.concatenate(v[m]) for m in v} for k, v in res.items()}
    ml = _paired(L["melange"]["ml"] - L["habituel"]["ml"], seas)
    ov = _paired(L["melange"]["ov"] - L["habituel"]["ov"], seas)
    gap = _paired(L["reel"]["ml"] - L["habituel"]["ml"], seas)
    recovered = ml["delta"] / gap["delta"] if gap["delta"] < 0 else float("nan")
    adopt = (ml["z"] <= -2 and ml["z_saisons"] <= -2 and ml["part_saisons"] >= 0.70
             and ov["z"] < 2)
    out = {
        "question": "mode matin : mélange pondéré par P(départ) contre gardien habituel",
        "critere": "melange − habituel, log-loss moneyline : z ≤ −2 par match et par saison, "
                   "≥ 70 % des saisons, plus de 5,5 non dégradé (z < +2) ; fixé le 2026-12-12",
        "chaine": "modèle de score brut par fold walk-forward (8 essais d'hyperparamètres), "
                  "sans couche de correction",
        "logloss_moneyline": {k: round(float(L[k]["ml"].mean()), 5) for k in L},
        "logloss_over_5_5": {k: round(float(L[k]["ov"].mean()), 5) for k in L},
        "melange_moins_habituel_moneyline": ml,
        "melange_moins_habituel_over_5_5": ov,
        "reel_moins_habituel_moneyline": gap,
        "part_ecart_recuperee": None if recovered != recovered else round(float(recovered), 3),
        "verdict": "ADOPTER" if adopt else "GARDER L'HABITUEL",
        "xgboost": xgb.__version__,
    }
    os.makedirs(MODELS, exist_ok=True)
    with open(REPORT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=2)
    print(f"\n   moneyline  mélange − habituel {ml['delta']:+.5f}  z {ml['z']:+.2f}  "
          f"z saisons {ml['z_saisons']:+.2f}  {ml['part_saisons']:.0%} des saisons")
    print(f"   plus 5,5   mélange − habituel {ov['delta']:+.5f}  z {ov['z']:+.2f}")
    print(f"   plafond    réel − habituel     {gap['delta']:+.5f}  z {gap['z']:+.2f}  "
          f"(part récupérée : {out['part_ecart_recuperee']})")
    print(f"   VERDICT : {out['verdict']}\nOK {REPORT}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    {"prep": stage_prep, "pstart": stage_pstart, "fit": stage_fit,
     "eval": stage_eval}.get(cmd, lambda: print(__doc__))()
