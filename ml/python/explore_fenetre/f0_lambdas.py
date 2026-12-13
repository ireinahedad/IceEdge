"""λ des deux modèles de score sur tous les matchs : test et validation par le
modèle lui-même, entraînement en out-of-fold (comme explore_score/s0_lambdas.py).
Usage : python f0_lambdas.py <dossier du modèle> <sortie.csv>"""
import json, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import numpy as np, pandas as pd, xgboost as xgb
import train_score as T
mdir, out_csv = Path(sys.argv[1]), sys.argv[2]
df = pd.read_csv(HERE.parents[1] / "data" / "nhl_games_v4.csv", low_memory=False)
df = df.dropna(subset=["home_reg_score", "away_reg_score", "went_to_ot", "total_goals",
                       "home_win", "date"]).reset_index(drop=True)
tr, va, te = T.split(df)
rep = json.load(open(mdir / "score_report.json", encoding="utf-8"))
feats = rep["features"]
m = xgb.Booster(); m.load_model(str(mdir / "score_model.json"))
params = {"objective": "count:poisson", "eval_metric": "poisson-nloglik", "seed": 42,
          **rep["params"]}
out = []
for name, d in (("train", tr), ("val", va), ("test", te)):
    s = T.stack(d)
    lh, la = T.lambdas_for(m, feats, s, len(d))
    x = d[["game_id", "season", "date", "home_team", "away_team", "home_reg_score",
           "away_reg_score", "home_score", "away_score", "went_to_ot", "home_win"]].copy()
    x["lam_h"], x["lam_a"], x["split"] = lh, la, name
    if name == "train":
        oh, oa = T.oof_lambdas(d, feats, params, rep["best_iteration"] + 1)
        x["lam_h"], x["lam_a"] = oh, oa
    out.append(x)
X = pd.concat(out, ignore_index=True)
X.to_csv(out_csv, index=False)
print(mdir, len(X), X.groupby("split")[["lam_h", "lam_a"]].mean().round(4).to_dict())
