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
 *
 * 2026-12-07 (décision du user) : UN seul bouton « Comparer », qui suit la vue
 * (« Comparer des équipes » sur Équipes, « Comparer des joueurs » sur Joueurs,
 * rien sur Matchs). Les deux boutons « Équipes · Joueurs » répétaient les mots
 * du sélecteur juste au-dessus.
 *
 * 2026-12-17 (demande du user) : sur Matchs, le même bouton mène à « Top
 * prédictions » (`/stats/top`).
 */

import { useState } from "react";
import { GitCompare, Trophy } from "lucide-react";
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
  // Par défaut, le premier onglet : Matchs depuis le 2026-12-07 (était Équipes).
  return "games";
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
          // Ordre Matchs · Équipes · Joueurs (demande du user, 2026-12-07) :
          // le même que l'onglet Prédiction (Par match / équipe / joueur).
          { value: "games", label: t("stats.segGames") },
          { value: "teams", label: t("stats.segTeams") },
          { value: "players", label: t("stats.segPlayers") },
        ]}
      />
      {/* Comparer : la suite naturelle d'une liste, jamais l'entrée principale. */}
      {view === "games" ? (
        <Button variant="secondary" size="sm" className="self-start" icon={<Trophy size={14} aria-hidden />} to="/stats/top">
          {t("top.title")}
        </Button>
      ) : (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          icon={<GitCompare size={14} aria-hidden />}
          to={view === "teams" ? "/stats/chart/compare-teams" : "/stats/chart/compare-players"}
        >
          {view === "teams" ? t("chart.compare.teams") : t("chart.compare.players")}
        </Button>
      )}

      {view === "teams" && <AllTeamsCharts />}
      {view === "games" && <AllGamesCharts />}
      {view === "players" && <AllPlayersCharts />}
    </div>
  );
}
