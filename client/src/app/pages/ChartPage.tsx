/**
 * ChartPage.tsx — coquille de la page Charts.
 *
 * Ce fichier faisait 3106 lignes ; il a été découpé le 2026-08-10 en 11 fichiers
 * (`./charts/`) sans toucher une ligne de code — seuls les imports et les
 * `export` ont été ajoutés. Il ne reste ici que la navigation et l'aiguillage
 * vers la section demandée.
 *
 *   chartsTheme.ts      palette, types de tri, formateurs de valeurs
 *   chartsMetrics.ts    modèle de métrique + jeux de métriques joueur
 *   ChartControls.tsx   sélecteur d'adversaire, en-têtes triables, recherche
 *   ChartVisuals.tsx    courbes, barres empilées, camemberts, tables d'équipe
 *   ChartsHome.tsx      accueil de l'onglet Stats (Équipes | Matchs | Joueurs + Comparer)
 *   teamSpace.tsx       navigation à l'intérieur d'un club
 *   TeamCharts · PlayerCharts · GameCharts                  vues unitaires
 *   AllTeamsCharts · AllPlayersCharts · AllGamesCharts      vues ligue
 *   CompareCharts       joueur contre joueur, équipe contre équipe (2026-09-29)
 *
 * `ChartPage` reste le seul export public : trois routes y mènent
 * (`/stats/chart`, `/stats/chart/:type/:id?`, `/stats/chart/team/:id/:section`).
 *
 * ── Navigation (2026-12-06, refonte UX — décision du user) ────
 * L'en-tête de détail est `ui/PageHeader` : titre = le sujet (club, affiche,
 * joueur, ou la liste), « Statistiques » en sous-titre, retour, et un bouton
 * « Prédiction » vers la prédiction du même sujet. Dans l'espace d'un club,
 * des onglets `LinkTabs` Aperçu | Matchs | Joueurs, à la couleur du club.
 * Retirés : le cadre animé « STATISTIQUES », le fil d'Ariane et les pastilles
 * Équipe · Match · Joueur (doublon du sélecteur du hub, et mêmes mots pour
 * deux niveaux différents). Le fil d'Ariane survit comme destination du
 * retour quand la page a été ouverte directement (`parent`).
 */

import { useCallback, useState } from "react";
import { useParams, useNavigate, useLocation, useSearchParams } from "react-router";
import { BottomNav } from "../components/BottomNav";
import { useI18n } from "../i18n";
import { AllGamesCharts } from "./charts/AllGamesCharts";
import { AllPlayersCharts } from "./charts/AllPlayersCharts";
import { AllTeamsCharts } from "./charts/AllTeamsCharts";
import { ChartsHome } from "./charts/ChartsHome";
import { ComparePlayersCharts, CompareTeamsCharts } from "./charts/CompareCharts";
import { GameCharts } from "./charts/GameCharts";
import { PlayerCharts } from "./charts/PlayerCharts";
import { TeamCharts } from "./charts/TeamCharts";
import { teamSectionPath, toTeamSection, useTeamName } from "./charts/teamSpace";
import { ChartHeaderCtx, type ChartHeaderInfo } from "./charts/chartHeader";
import { Button, LinkTabs, PageHeader } from "../ui";
import { TwinModeBadge, TwinModeTitle } from "../components/TwinMode";
import { AccountButton } from "../components/AccountButton";
import { ChartMessage } from "./charts/ChartControls";
import "../components/rink-theme.css";
import "./charts/charts-tables.css";

/* ── Charts page shell ───────────────────────────────────── */
export function ChartPage() {
  const { type, id, section: sectionParam } = useParams<{ type: string; id: string; section: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();

  // L'espace d'un club : `/stats/chart/team/mtl` et ses deux sous-sections.
  // `/stats/chart/team` tout court (sélecteur vide) n'en est PAS un — il n'y a
  // pas encore de club dont porter les couleurs.
  const inTeamSpace = type === "team" && !!id;
  const section = toTeamSection(sectionParam);
  const teamName = useTeamName(inTeamSpace ? id : undefined);

  // Un match ou un joueur ouvert DEPUIS un club garde le chemin du retour dans
  // l'état de navigation : l'URL d'un match est la même partout
  // (`/stats/chart/game/:id`), elle ne peut donc pas dire d'où l'on vient.
  const fromTeam = (location.state as { fromTeam?: string } | null)?.fromTeam;

  // Un cran au-dessus (ancien fil d'Ariane) : joueur d'un club → club →
  // toutes les équipes → accueil. Sert de destination au retour quand la page
  // est la PREMIÈRE de l'historique (lien partagé, rechargement).
  const parent =
    !type ? "/stats" :
    inTeamSpace && section !== "overview" ? teamSectionPath(id, "overview") :
    type === "team"   ? "/stats/chart" :
    type === "player" ? (fromTeam ? teamSectionPath(fromTeam, "players") : "/stats/chart") :
    type === "game"   ? (fromTeam ? teamSectionPath(fromTeam, "games") : "/stats/chart") :
    "/stats/chart";

  // La flèche revient d'où l'on vient — la page prédiction d'un joueur, celle
  // d'un match, Stats… `location.key` vaut "default" quand cette page est la
  // PREMIÈRE entrée de l'historique : là il n'y a rien derrière, on monte d'un cran.
  const goBack = () => (location.key === "default" ? navigate(parent) : navigate(-1));

  // Titre et lien « Prédiction » : valeur par défaut ici, remplacée par la vue
  // quand elle en sait plus (affiche d'un match, nom d'un joueur).
  const key = location.pathname + location.search;
  const [override, setOverride] = useState<{ key: string; info: ChartHeaderInfo } | null>(null);
  const setHeader = useCallback(
    (info: ChartHeaderInfo | null) => setOverride(info ? { key, info } : null),
    [key],
  );
  const own = override?.key === key ? override.info : null;
  const fallbackTitle =
    inTeamSpace ? teamName :
    type === "all-teams" ? t("chart.allTeams") :
    type === "all-games" ? t("chart.gm.allGames") :
    type === "all-players" ? t("chart.allPlayers") :
    type === "compare-players" ? t("chart.compare.players") :
    type === "compare-teams" ? t("chart.compare.teams") :
    t("chart.title");
  const title = own?.title ?? fallbackTitle;
  const predictionTo = own?.predictionTo
    ?? (inTeamSpace ? `/stats/prediction/team/${id.toLowerCase()}` : undefined);

  const content =
    !type ? (
      <ChartsHome />
    ) : type === "all-players" ? (
      <AllPlayersCharts />
    ) : type === "all-teams" ? (
      <AllTeamsCharts />
    ) : type === "all-games" ? (
      <AllGamesCharts />
    ) : type === "compare-players" ? (
      <ComparePlayersCharts />
    ) : type === "compare-teams" ? (
      <CompareTeamsCharts />
    ) : type === "game" ? (
      <GameCharts gameId={id} />
    ) : type === "player" ? (
      <PlayerCharts initialPlayerId={id} />
    ) : type === "team" ? (
      inTeamSpace && section === "games" ? (
        <AllGamesCharts teamSpace={id} />
      ) : inTeamSpace && section === "players" ? (
        // Le joueur regardé vit dans la query string plutôt que dans le chemin :
        // l'URL doit rester celle du CLUB pour que ses onglets restent affichés
        // et que le retour remonte chez lui, pas vers « tous les joueurs ».
        <PlayerCharts teamSpace={id} initialPlayerId={searchParams.get("player") ?? undefined} />
      ) : (
        <TeamCharts teamId={id} />
      )
    ) : (
      <ChartMessage>{t("chart.noData")}</ChartMessage>
    );

  return (
    <ChartHeaderCtx.Provider value={setHeader}>
    {/* 2026-12-09 (demande du user) : une page de DÉTAIL des statistiques
        porte le mode « stats » (vert sarcelle) — liseré, pastille, barre des
        titres de section. L'accueil de l'onglet (sans `type`) aussi, depuis
        le même jour (demande du user) : liseré, icône du titre, barres. */}
    <div data-mode="stats" className="flex flex-col min-h-screen bg-page pb-[calc(6rem+env(safe-area-inset-bottom,0px))] max-w-[430px] md:max-w-5xl mx-auto w-full">
      {/* 2026-12-06 : l'accueil de la section est l'onglet « Stats » de la barre
          du bas — un vrai titre et l'avatar du compte. */}
      {!type ? (
        <PageHeader
          title={<TwinModeTitle mode="stats">{t("chart.title")}</TwinModeTitle>}
          accent="var(--ui-mode)"
          actions={<AccountButton />}
        />
      ) : (
        <PageHeader
          title={title}
          subtitle={<TwinModeBadge mode="stats" />}
          back={{ label: t("common.back"), onClick: goBack }}
          accent="var(--ui-mode)"
          actions={predictionTo ? (
            // `replace` (décision du user, 2026-12-06) : les allers-retours
            // Statistiques ↔ Prédiction ne s'empilent pas dans l'historique.
            <Button variant="secondary" size="sm" to={predictionTo} replace>{t("pred.title")}</Button>
          ) : undefined}
        >
          {inTeamSpace && (
            <LinkTabs
              label={t("chart.teamTab.label")}
              fullWidth
              replace
              // 2026-12-09 : l'onglet actif prend la couleur du MODE (était
              // celle du club) — décision du user « onglets dans la couleur du mode ».
              color="var(--ui-stats)"
              items={[
                { to: teamSectionPath(id, "overview"), label: t("chart.teamTab.overview"), active: section === "overview" },
                { to: teamSectionPath(id, "games"),    label: t("chart.teamTab.games"),    active: section === "games" },
                { to: teamSectionPath(id, "players"),  label: t("chart.teamTab.players"),  active: section === "players" },
              ]}
            />
          )}
        </PageHeader>
      )}

      <div className="chart-tables flex-1 px-4 py-4">{content}</div>

      <BottomNav />
    </div>
    </ChartHeaderCtx.Provider>
  );
}
