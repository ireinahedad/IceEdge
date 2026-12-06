/**
 * GamesBoard.tsx — LE bloc « Matchs » de l'app (2026-12-06).
 *
 * Bande de dates, commutateur « Vainqueur | Handicap », cartes de match et
 * feuille « ajouter un pari ». Utilisé par l'accueil et par l'onglet
 * Prédiction : une seule carte de match dans toute l'app (décision du user,
 * 2026-12-06). Les données viennent de `useGameSlate()`, appelé par la page.
 */

import { lazy, Suspense, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useI18n } from "../../i18n";
import { useFoldState } from "../../hooks/useFoldState";
import { ErrorState } from "../../components/ErrorState";
import { Button, ChipTabs, EmptyState, SectionHeader, SegmentedControl } from "../../ui";
import { UpcomingGameRow, type HomeMarket } from "./LandingCards";
import type { GameSlate } from "./useGameSlate";

// La feuille « ajouter un pari » ne s'ouvre qu'au toucher du « + » : son code
// (et betMarkets, predictionShared, useNHLData…) sort du bundle principal et ne
// se télécharge qu'à la première ouverture (PERF_PLAN.md, P2.1).
const MarketSelectorSheet = lazy(() =>
  import("../../components/MarketSelectorSheet").then((m) => ({ default: m.MarketSelectorSheet })));

export function GamesBoard({ slate, foldKey, query = "", title, bare = false }: {
  slate: GameSlate;
  /** Clé de `useFoldState` : chaque page garde son propre plié / déplié. */
  foldKey: string;
  /** Filtre texte sur les équipes (nom ou abréviation) — champ de recherche de la page. */
  query?: string;
  /** Titre de la section ; « Matchs » par défaut. */
  title?: string;
  /**
   * Sans titre ni repli : la page dit déjà qu'il s'agit des matchs (onglet
   * Prédiction, où « Matchs » est le choix actif du sélecteur juste au-dessus).
   * Le commutateur de marché passe alors au bout de la bande de dates.
   */
  bare?: boolean;
}) {
  const { t } = useI18n();
  const { upcomingGames, liveGames, gameDays, dayIdx, goToDay, loading, loadError, reload, showOdds } = slate;
  const [foldCollapsed, toggle] = useFoldState(foldKey, false);
  const collapsed = bare ? false : foldCollapsed;
  /** Marché affiché sur les cartes (commutateur « Vainqueur | Handicap », 2026-12-06). */
  const [market, setMarket] = useState<HomeMarket>("winner");
  const [sheetGameId, setSheetGameId] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const games = q
    ? upcomingGames.filter((g) => [g.team1.name, g.team2.name, g.team1.abbr, g.team2.abbr]
        .some((s) => (s ?? "").toLowerCase().includes(q)))
    : upcomingGames;
  const sheetGame = sheetGameId ? liveGames.concat(upcomingGames).find((g) => g.id === sheetGameId) : undefined;

  const marketSwitch = !collapsed && !loading && !loadError && games.length > 0 ? (
    <SegmentedControl
      label={t("home.marketLabel")}
      value={market}
      onChange={setMarket}
      options={[
        { value: "winner", label: t("home.colWinner") },
        { value: "spread", label: t("home.colSpread") },
      ]}
    />
  ) : null;

  return (
    <section aria-label={bare ? (title ?? t("home.gamesTitle")) : undefined}>
      {bare ? (
        marketSwitch && <div className="flex justify-end mb-3">{marketSwitch}</div>
      ) : (
        <SectionHeader
          title={title ?? t("home.gamesTitle")}
          collapsible={{ collapsed, onToggle: toggle, showLabel: t("home.show"), hideLabel: t("home.hide") }}
          actions={marketSwitch}
        />
      )}
      {/* La bande de dates : toutes les journées qui ont des matchs, la
          choisie en plein, et le calendrier complet au bout. Visible section
          repliée aussi. Hauteur réservée pendant le chargement : pas de saut. */}
      <div className="mb-3 min-h-9">
        {loading ? (
          <div className="flex gap-1.5">
            {[1, 2, 3].map((i) => <div key={i} className="h-9 w-20 rounded-full bg-surface-2 animate-pulse" />)}
          </div>
        ) : (
          <ChipTabs
            label={t("home.dayPicker")}
            value={gameDays[dayIdx]?.dateStr ?? ""}
            onChange={(dateStr) => goToDay(gameDays.findIndex((d) => d.dateStr === dateStr))}
            options={gameDays.map((d) => ({ value: d.dateStr, label: d.label }))}
            trailing={
              <Button variant="link" size="sm" to="/schedule" iconEnd={<ChevronRight size={14} aria-hidden />}>
                {t("home.calendarLink")}
              </Button>
            }
          />
        )}
      </div>

      {collapsed ? null : loading ? (
        <div className="flex flex-col gap-2">
          {[1, 2, 3].map((i) => <div key={i} className="h-20 icy-tile rounded-2xl animate-pulse" />)}
        </div>
      ) : loadError ? (
        <ErrorState error={loadError} onRetry={reload} compact />
      ) : games.length > 0 ? (
        /* Deux colonnes sur grand écran (≥ 1024 px) : une seule ligne de match
           étirée laissait un grand vide. Pas dès 768 px : les cartes y
           deviennent trop étroites (mesuré). */
        <div className="grid gap-2 lg:grid-cols-2">
          {games.map((g) => (
            <UpcomingGameRow key={g.id} game={g} market={market} showOdds={showOdds && !g.final} onOpenSheet={() => setSheetGameId(g.id)} />
          ))}
        </div>
      ) : q ? (
        <EmptyState message={t("search.noResultsFor", { q: query.trim() })} />
      ) : (
        <EmptyState
          message={t("home.noGames")}
          action={<Button variant="secondary" size="sm" to="/schedule">{t("home.calendarLink")}</Button>}
        />
      )}

      {sheetGameId && (
        <Suspense fallback={null}>
          <MarketSelectorSheet
            onClose={() => setSheetGameId(null)}
            preselectedSubject={{
              id: sheetGameId,
              type: "game",
              name: sheetGame?.team1.abbr ?? t("home.game"),
              logo: "",
              subtitle: t("home.nhlGame"),
            }}
          />
        </Suspense>
      )}
    </section>
  );
}
