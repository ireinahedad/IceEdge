"""Demi-vies des moyennes d'équipe et retour vers la moyenne en début de saison.

Deux questions laissées ouvertes par la section 4.1 du document technique
(commentaire du 2026-11-16, tests demandés le 2026-12-13) :

  1. Les demi-vies 6 (forme) et 20 (niveau) des moyennes mobiles d'équipe sont
     posées, jamais réglées. Une autre paire prédit-elle mieux ?
  2. Les moyennes sont continues : en octobre, elles portent encore l'effectif
     d'avant l'été. Un retour vers la moyenne de la ligue au changement de
     saison, comme les 30 % de l'ELO, et pondéré par la part de l'effectif
     conservée, prédit-il mieux ?

PROTOCOLE, FIXÉ AVANT TOUT RUN (celui de `backtest_walkforward.py --recency`,
pour que les résultats se comparent à celui de septembre) :
  • walk-forward, saisons >= 2012 avec >= 800 matchs d'historique ;
  • seules les moyennes mobiles d'équipe changent ; tout le reste du jeu de
    données est identique, octet pour octet (contrôle ci-dessous) ;
  • mêmes hyperparamètres par fold pour toutes les variantes (cache de
    `search_params_fold`, choisis sur le modèle actuel : léger avantage au
    modèle actuel, assumé) ; τ ajusté par variante sur son propre train ;
  • métrique qui DÉCIDE : log-loss de la puck line, deux jambes, par match ;
    moneyline et déviance de Poisson affichées, elles ne décident rien ;
  • ADOPTION si, et seulement si : z apparié <= -Z ET gain sur >= 70 % des
    saisons ET moneyline pas significativement dégradé (z < +2) ;
    Z corrigé de Bonferroni dans chaque test, 5 % bilatéral :
      test 1, 8 variantes -> Z = 2,73 ;  test 2, 2 variantes -> Z = 2,24.
  • Le sous-ensemble « début de saison » (les deux équipes à < 20 matchs de la
    saison) est affiché : c'est là que le test 2 doit agir. Il ne décide rien.

VARIANTES
  Test 1 : demi-vies (forme, niveau) dans {3, 6, 12} x {10, 20, 40}, sauf
           (6, 20), l'actuel.
  Test 2 : au changement de saison, tout l'historique des saisons passées est
           rapproché de la moyenne de la ligue de la saison précédente :
             x_passé -> m + rho * (x_passé - m)
           R30 : rho = 0,70 (le retour de l'ELO) ;
           RE  : rho = r, part du temps de glace de la saison précédente
                 (patineurs, saison régulière) tenue par des joueurs déjà
                 alignés par l'équipe cette saison, match du soir compris
                 (l'alignement du soir est connu avant le match, comme les
                 variables d'alignement du modèle).
           Les matchs de la saison en cours ne sont pas touchés.

Sortie : ../models/demi_vies_report.json (ASCII échappé, utf-8).
"""
from __future__ import annotations

import json
import sys
import time

import numpy as np
import pandas as pd

import backtest_walkforward as BW
import build_dataset as BD
import train_score as TS

REPORT = "../models/demi_vies_report.json"
SEASON_SHARE = 0.70
EARLY_GAMES = 20
TEST1 = [(s, l) for s in (3, 6, 12) for l in (10, 20, 40) if (s, l) != (6, 20)]
Z1, Z2 = 2.73, 2.24


# ── Table équipe-match brute : copie exacte de build_team_features ───────────
def team_table() -> tuple[pd.DataFrame, list[str]]:
    mp = pd.read_csv(f"{BD.DATA_DIR}/mp_team_games.csv", low_memory=False)
    mp["team"] = mp["playerTeam"].map(BD.norm_team)
    mp["date"] = mp["gameDate"].map(BD.mp_date)

    def per_situation(sit, prefix, cols):
        d = mp[mp["situation"] == sit].copy()
        hours = d["iceTime"].replace(0, np.nan) / 3600.0
        out = d[["team", "date", "gameId"]].copy()
        for src, dst in cols.items():
            if src.endswith("_per60"):
                out[f"{prefix}{dst}"] = d[src[:-6]] / hours
            else:
                out[f"{prefix}{dst}"] = d[src]
        return out

    all_sit = per_situation("all", "", {
        "goalsFor": "gf", "goalsAgainst": "ga",
        "xGoalsFor_per60": "xgf60", "xGoalsAgainst_per60": "xga60",
        "shotsOnGoalFor": "sog_f", "shotsOnGoalAgainst": "sog_a"})
    all_sit["finishing"] = mp.loc[mp["situation"] == "all", "goalsFor"].values \
        - mp.loc[mp["situation"] == "all", "xGoalsFor"].values
    all_sit["win"] = (all_sit["gf"] > all_sit["ga"]).astype(float)
    ev = per_situation("5on5", "ev_", {
        "xGoalsFor_per60": "xgf60", "xGoalsAgainst_per60": "xga60",
        "highDangerxGoalsFor_per60": "hdxgf60",
        "highDangerxGoalsAgainst_per60": "hdxga60"})
    d5 = mp[mp["situation"] == "5on5"]
    ev["ev_cf_pct"] = (d5["shotAttemptsFor"] / (d5["shotAttemptsFor"]
                       + d5["shotAttemptsAgainst"]).replace(0, np.nan)).values
    ev["ev_xgf_pct"] = (d5["xGoalsFor"] / (d5["xGoalsFor"]
                        + d5["xGoalsAgainst"]).replace(0, np.nan)).values
    pp = per_situation("5on4", "pp_", {"xGoalsFor_per60": "xgf60"})
    pk = per_situation("4on5", "pk_", {"xGoalsAgainst_per60": "xga60"})
    tg = all_sit.merge(ev, on=["team", "date", "gameId"], how="left") \
        .merge(pp, on=["team", "date", "gameId"], how="left") \
        .merge(pk, on=["team", "date", "gameId"], how="left") \
        .sort_values(["team", "date", "gameId"]).reset_index(drop=True)
    raw = [c for c in tg.columns if c not in ("team", "date", "gameId")]
    tg["season"] = (tg["gameId"].astype("int64") // 1_000_000).astype(int)
    return tg, raw


# ── Part de l'effectif conservée ─────────────────────────────────────────────
def retention(tg: pd.DataFrame) -> np.ndarray:
    """r par ligne de `tg` : part du temps de glace de la saison régulière
    précédente de l'équipe tenue par des patineurs déjà alignés par l'équipe
    cette saison, match de la ligne compris. NaN sans saison précédente."""
    sk = pd.read_csv(f"{BD.DATA_DIR}/mp_skater_games.csv", low_memory=False,
                     usecols=["playerId", "playerTeam", "gameId", "situation",
                              "icetime"])
    sk = sk[sk["situation"] == "all"].copy()
    sk["team"] = sk["playerTeam"].map(BD.norm_team)
    gid = sk["gameId"].astype("int64")
    sk["season"] = (gid // 1_000_000).astype(int)
    sk["regular"] = (gid // 10_000) % 100 == 2
    prev_toi = (sk[sk["regular"]].groupby(["team", "season", "playerId"])["icetime"]
                .sum())
    dressed = sk.groupby(["team", "gameId"])["playerId"].apply(set).to_dict()

    r = np.full(len(tg), np.nan)
    for (team, season), g in tg.groupby(["team", "season"], sort=False):
        try:
            prev = prev_toi.loc[(team, season - 1)]
        except KeyError:
            continue
        total = float(prev.sum())
        if total <= 0:
            continue
        prev = prev.to_dict()
        seen, kept = set(), 0.0
        for i, gm in zip(g.index, g["gameId"].astype("int64")):
            for p in dressed.get((team, gm), ()):
                if p not in seen:
                    seen.add(p)
                    kept += prev.get(p, 0.0)
            r[i] = kept / total
    return r


# ── Moyenne mobile exponentielle décalée, par récurrence ─────────────────────
def ewm_variant(x: np.ndarray, seas: np.ndarray, hl: float,
                rho: np.ndarray | None, league_prev: np.ndarray | None) -> np.ndarray:
    """EWMA(halflife=hl, adjust=True, min_periods=3) de x décalé d'un match,
    comme pandas. Si `rho` est donné, l'historique des saisons passées est
    rapproché de `league_prev` (moyenne de la ligue la saison précédente) :
    x_passé -> m + rho (x_passé - m). rho = 1 rend l'EWMA d'origine."""
    d = 0.5 ** (1.0 / hl)
    n = len(x)
    out = np.full(n, np.nan)
    s_old = w_old = s_new = w_new = 0.0
    cnt = 0
    cur = None
    for j in range(n):
        if seas[j] != cur:
            s_old, w_old = s_old + s_new, w_old + w_new
            s_new = w_new = 0.0
            cur = seas[j]
        if cnt >= 3:
            w = w_old + w_new
            if rho is None or w_old == 0.0 or not np.isfinite(rho[j]) \
                    or not np.isfinite(league_prev[j]):
                out[j] = (s_old + s_new) / w
            else:
                m = league_prev[j]
                old = m * w_old + rho[j] * (s_old - m * w_old)
                out[j] = (old + s_new) / w
        s_old *= d; w_old *= d; s_new *= d; w_new *= d
        if np.isfinite(x[j]):
            s_new += x[j]; w_new += 1.0; cnt += 1
    return out


def features(tg, raw, hl_s, hl_l, rho_kind=None, r=None) -> pd.DataFrame:
    league = {c: tg.groupby("season")[c].mean() for c in raw}
    blocks = []
    for team, g in tg.groupby("team", sort=False):
        g = g.sort_values(["date", "gameId"])
        idx = g.index.to_numpy()
        seas = g["season"].to_numpy()
        block = {"team": team, "date": g["date"].to_numpy(),
                 "gameId": g["gameId"].to_numpy(), "team_gp": np.arange(len(g))}
        if rho_kind is None:
            rho = None
        elif rho_kind == "R30":
            rho = np.full(len(g), 0.70)
        else:
            rho = r[idx]
        for c in raw:
            lp = None if rho is None else \
                pd.Series(seas - 1).map(league[c]).to_numpy(dtype=float)
            x = g[c].to_numpy(dtype=float)
            block[f"{c}_s"] = ewm_variant(x, seas, hl_s, rho, lp)
            block[f"{c}_l"] = ewm_variant(x, seas, hl_l, rho, lp)
        blocks.append(pd.DataFrame(block))
    return pd.concat(blocks, ignore_index=True)


def substitute(df: pd.DataFrame, fv: pd.DataFrame) -> pd.DataFrame:
    """Même substitution que `backtest_walkforward._with_team_variant`."""
    f = fv.drop(columns=["gameId"]).drop_duplicates(subset=["team", "date"],
                                                    keep="last")
    cols = [c for c in f.columns if c not in ("team", "date", "team_gp")]
    out = df.copy()
    for side in ("home", "away"):
        m = out[[f"{side}_team", "date"]].merge(
            f, left_on=[f"{side}_team", "date"], right_on=["team", "date"],
            how="left")
        for c in cols:
            if f"{side}_{c}" in out.columns:
                out[f"{side}_{c}"] = m[c].to_numpy()
    return out


def paired(delta):
    n = len(delta)
    se = float(delta.std(ddof=1) / np.sqrt(n))
    mean = float(delta.mean())
    return {"n": n, "delta": round(mean, 6), "se": round(se, 6),
            "z": round(mean / se, 2)}


def main():
    t0 = time.time()
    df = pd.read_csv(BW.DATA)
    df["season"] = df["date"].map(BW.season_of)
    seasons = [s for s in sorted(df["season"].unique())
               if s >= 2012 and (df["season"] < s).sum() >= 800
               and df.loc[df["season"] == s, "home_reg_score"].notna().sum() >= 50]
    if len(sys.argv) > 1 and sys.argv[1] == "--quick":
        seasons = seasons[-1:]
    df["_early"] = BW._early_mask(df)
    need = ["home_reg_score", "away_reg_score", "went_to_ot", "total_goals"]
    feats = TS.stacked_features()
    base = BW.base_score_params(8)

    tg, raw = team_table()
    print(f"table equipe-match : {len(tg)} lignes, {len(raw)} colonnes brutes")

    # Contrôle 1 : la récurrence redonne l'EWMA pandas de build_dataset.
    ctrl = substitute(df, features(tg, raw, 6, 20))
    tcols = [c for c in df.columns if c.startswith(("home_", "away_"))
             and c in ctrl.columns and df[c].dtype.kind == "f"]
    worst = max(float(np.nanmax(np.abs(ctrl[c].to_numpy() - df[c].to_numpy())))
                if np.isfinite(ctrl[c].to_numpy() - df[c].to_numpy()).any() else 0.0
                for c in tcols)
    nan_mis = sum(int((ctrl[c].isna() != df[c].isna()).sum()) for c in tcols)
    print(f"controle (6, 20) : ecart max {worst:.2e}, NaN discordants {nan_mis}")
    if worst > 1e-9 or nan_mis:
        print("ERREUR : la reconstruction ne redonne pas le jeu actuel. Arret.")
        return
    del ctrl

    r = retention(tg)
    first = tg.groupby(["team", "season"]).head(1).index
    r_first = r[first]
    print(f"retention au 1er match : mediane {np.nanmedian(r_first):.3f}, "
          f"au 20e : {np.nanmedian(r[tg.groupby(['team','season']).cumcount() == 19]):.3f}")

    # Contrôle 2 : rho = 1 redonne l'actuel (le chemin rho n'introduit rien).
    ones = np.ones(len(tg))
    c2 = features(tg, raw, 6, 20, "RE", ones)
    c0 = features(tg, raw, 6, 20)
    d2 = max(float(np.nanmax(np.abs(c2[c].to_numpy() - c0[c].to_numpy())))
             for c in c0.columns if c.endswith(("_s", "_l")))
    print(f"controle rho = 1 : ecart max {d2:.2e}")
    if d2 > 1e-9:
        print("ERREUR : rho = 1 ne redonne pas l'actuel. Arret.")
        return
    del c2, c0

    variants = [("actuel", df, 1)]
    for s, l in TEST1:
        variants.append((f"HL_{s}_{l}", substitute(df, features(tg, raw, s, l)), 1))
    variants.append(("R30", substitute(df, features(tg, raw, 6, 20, "R30")), 2))
    variants.append(("RE", substitute(df, features(tg, raw, 6, 20, "RE", r)), 2))
    print(f"{len(variants)} variantes construites ({time.time() - t0:.0f} s)")

    per = {v[0]: {"pl": [], "ml": [], "dev": [], "season": [], "early": []}
           for v in variants}
    for s in seasons:
        idx_tr = df.index[df["season"] < s]
        idx_te = df.index[df["season"] == s]
        line = []
        for name, d, _ in variants:
            tr = d.loc[idx_tr].dropna(subset=need).reset_index(drop=True)
            te = d.loc[idx_te].dropna(subset=need).reset_index(drop=True)
            cut = int(len(tr) * 0.85)
            params = BW.search_params_fold(tr.iloc[:cut].reset_index(drop=True),
                                           feats, base, 8, seed=42, season=s,
                                           use_cache=True)
            res = BW._recency_eval(tr, te, feats, params)
            for k in ("pl", "ml", "dev"):
                per[name][k].append(res[k])
            per[name]["season"].append(np.full(len(te), s))
            per[name]["early"].append(te["_early"].to_numpy(dtype=bool))
            line.append(float(res["pl"].mean()))
        print(f"{s}-{str(s + 1)[2:]} {len(per['actuel']['pl'][-1]):>5} "
              + " ".join(f"{v:.5f}" for v in line)
              + f"  ({time.time() - t0:.0f} s)", flush=True)

    cat = {n: {k: np.concatenate(v) for k, v in d.items()} for n, d in per.items()}
    ref = cat["actuel"]
    n_seas = len(np.unique(ref["season"]))
    out = {"protocol": {
        "metric": "log-loss puck line (2 jambes), par match",
        "adopt_if": "z <= -Z ET gain sur >= 70% des saisons ET moneyline z < +2",
        "Z": {"test1_demi_vies": Z1, "test2_retour": Z2},
        "early_subset": f"les deux equipes a < {EARLY_GAMES} matchs de la saison",
        "seasons": [int(s) for s in seasons],
        "params": "hyperparametres par fold du modele actuel (cache), communs"},
        "baseline": {"ll_puckline": round(float(ref["pl"].mean()), 6),
                     "ll_moneyline": round(float(ref["ml"].mean()), 6),
                     "deviance": round(float(ref["dev"].mean()), 6),
                     "n_games": int(len(ref["pl"])), "demi_vies": [6, 20]},
        "retention": {"median_first_game": round(float(np.nanmedian(r_first)), 3)},
        "variants": {}}
    print(f"\n{'variante':>10} {'dPL':>9} {'z':>6} {'saisons+':>8} {'dML':>9} "
          f"{'z ML':>6} {'dDEV':>9} {'dPL debut':>10} {'z':>6}  verdict")
    for name, _, test in variants[1:]:
        v = cat[name]
        dpl, dml, ddev = v["pl"] - ref["pl"], v["ml"] - ref["ml"], v["dev"] - ref["dev"]
        better = [int(s) for s in np.unique(ref["season"])
                  if dpl[ref["season"] == s].mean() < 0]
        p_pl, p_ml, p_dev = paired(dpl), paired(dml), paired(ddev)
        p_early = paired(dpl[ref["early"]])
        share = len(better) / n_seas
        z_thr = Z1 if test == 1 else Z2
        adopt = p_pl["z"] <= -z_thr and share >= SEASON_SHARE and p_ml["z"] < 2
        verdict = "ADOPTER" if adopt else ("PIRE" if p_pl["z"] >= z_thr
                                           else "NON TRANCHABLE")
        out["variants"][name] = {
            "test": test, "puckline": p_pl, "moneyline": p_ml, "deviance": p_dev,
            "early_puckline": p_early, "seasons_better": better,
            "share_seasons_better": round(share, 3), "verdict": verdict,
            "by_season": [{"season": int(s),
                           "d_puckline": round(float(dpl[ref["season"] == s].mean()), 6),
                           "d_moneyline": round(float(dml[ref["season"] == s].mean()), 6)}
                          for s in np.unique(ref["season"])]}
        print(f"{name:>10} {p_pl['delta']:>+9.5f} {p_pl['z']:>+6.2f} "
              f"{len(better):>3}/{n_seas:<4} {p_ml['delta']:>+9.5f} {p_ml['z']:>+6.2f} "
              f"{p_dev['delta']:>+9.5f} {p_early['delta']:>+10.5f} "
              f"{p_early['z']:>+6.2f}  {verdict}")
    with open(REPORT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2)
    print(f"\nOK {REPORT} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main()
