/**
 * ChartsHome.tsx — accueil de l'onglet « Stats » (`/stats/chart`).
 *
 * Refonte du 2026-12-06 (skill arakice-ui-page, décision du user « sélecteur +
 * liste ») : plus de page d'aiguillage. « Équipes | Matchs | Joueurs »
 * (`SegmentedControl`) affiche DIRECTEMENT la liste correspondante — les mêmes
 * composants que `/stats/chart/all-teams`, `all-games` et `all-players`, dont
 * les URL restent valides. Les deux comparaisons sont des liens au-dessus.
 *
 * Retirés : les cinq tuiles d'entrée et la grille des 32 clubs avec recherche
 * et filtre de division — chaque ligne de « Toutes les équipes » mène déjà à
 * l'espace du club (`/stats/chart/team/<abbr>`) : deux chemins vers le même
 * endroit.
 *
 * La vue choisie est gardée dans `sessionStorage`, comme l'onglet Prédiction.
 */

import { useState } from "react";
import { GitCompare } from "lucide-react";
import { useI18n } from "../../i18n";
import { Button, SegmentedControl } from "../../ui";
import { AllGamesCharts } from "./AllGamesCharts";
import { AllPlayersCharts } from "./AllPlayersCharts";
import { AllTeamsCharts } from "./AllTeamsCharts";

type View = "teams" | "games" | "players";
const VIEW_KEY = "iceedge.charts.view";
function readView(): View {
  try {
    const v = sessionStorage.getItem(VIEW_KEY);
    if (v === "teams" || v === "games" || v === "players") return v;
  } catch { /* stockage indisponible */ }
  return "teams";
}

export function ChartsHome() {
  const { t } = useI18n();
  const [view, setViewState] = useState<View>(readView);
  const setView = (v: View) => {
    setViewState(v);
    try { sessionStorage.setItem(VIEW_KEY, v); } catch { /* stockage indisponible */ }
  };

  return (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        fullWidth
        size="md"
        label={t("chart.viewLabel")}
        value={view}
        onChange={setView}
        options={[
          { value: "teams", label: t("stats.segTeams") },
          { value: "games", label: t("stats.segGames") },
          { value: "players", label: t("stats.segPlayers") },
        ]}
      />
      {/* Comparer : la suite naturelle d'une liste, jamais l'entrée principale. */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-caption text-fg-3 flex items-center gap-1.5">
          <GitCompare size={13} aria-hidden />{t("chart.compareLabel")}
        </span>
        <Button variant="secondary" size="sm" to="/stats/chart/compare-teams">{t("stats.segTeams")}</Button>
        <Button variant="secondary" size="sm" to="/stats/chart/compare-players">{t("stats.segPlayers")}</Button>
      </div>

      {view === "teams" && <AllTeamsCharts />}
      {view === "games" && <AllGamesCharts />}
      {view === "players" && <AllPlayersCharts />}
    </div>
  );
}
