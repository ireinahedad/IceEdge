/**
 * StatsPage.tsx — l'onglet « Prédiction » de la barre du bas (`/stats`).
 *
 * Refonte du 2026-12-06 (skill arakice-ui-page, décisions du user) :
 *   - Prédiction et Statistiques ne partagent plus un onglet ni un
 *     commutateur à rondelle : chacun a le sien dans la barre du bas, et cette
 *     page n'a plus que son titre, l'aide « ? », le bet builder IA ✨ et
 *     l'avatar du compte ;
 *   - un seul champ de recherche, puis « Matchs | Équipes | Joueurs »
 *     (`SegmentedControl`) à la place des trois rondelles ;
 *   - les matchs sont le bloc de l'accueil (`GamesBoard`) : même bande de
 *     dates, mêmes cartes, partout dans l'app ;
 *   - les cartes d'équipe sont des `Card` (lien étiré) : plus de bouton « + »
 *     DANS un bouton ; la couleur du club passe en liseré ;
 *   - joueurs : recherche directe dans toute la LNH, en plus du choix par équipe.
 *
 * L'URL reste `/stats` (liens, pages SEO) ; le fichier garde son nom.
 */

import { HelpCircle, Plus, Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import { useNHLData, UITeam } from "../hooks/useNHLData";
import { BottomNav } from "../components/BottomNav";
import { MarketSelectorSheet } from "../components/MarketSelectorSheet";
import { HowItWorksSheet } from "../components/HowItWorksSheet";
import { PlayersTab } from "../components/PlayersTab";
import { AccountButton } from "../components/AccountButton";
import { SlipCommandLauncher } from "../components/SlipCommandSheet";
import { useI18n } from "../i18n";
import { ErrorState } from "../components/ErrorState";
import { teamAccent } from "../data/teamEmoji";
import { CONFERENCES, DIVISIONS, conferenceLabelKey, divisionLabelKey, divisionOf } from "../data/nhlDivisions";
import { nhlApiService } from "../services/nhlApiService";
import type { NHLPlayerInfo } from "../types/bet";
import { Button, Card, CardAction, EmptyState, IconButton, PageHeader, SearchField, SectionHeader, SegmentedControl } from "../ui";
import { TwinModeTitle } from "../components/TwinMode";
import { GamesBoard } from "./landing/GamesBoard";
import { useGameSlate } from "./landing/useGameSlate";

// « Par match » en premier, et ouvert par défaut (demande du user, 2026-09-29).
type Filter = "game" | "team" | "player";

/**
 * L'onglet ouvert (match / équipe / joueur) est gardé dans `sessionStorage`
 * (demande du user, 2026-10-02) : en revenant sur la page — bouton Retour
 * depuis une prédiction, barre du bas — on retombe sur le même onglet.
 * `sessionStorage` lève dans un onglet privé verrouillé : on retombe alors sur
 * « Matchs », sans erreur.
 */
const FILTER_KEY = "iceedge.stats.filter";
function readFilter(): Filter {
  try {
    const v = sessionStorage.getItem(FILTER_KEY);
    if (v === "game" || v === "team" || v === "player") return v;
  } catch { /* stockage indisponible */ }
  return "game";
}
function writeFilter(f: Filter) {
  try { sessionStorage.setItem(FILTER_KEY, f); } catch { /* stockage indisponible */ }
}

type Subject = { id: string; type: "team" | "player" | "game"; name: string; logo: string; subtitle: string };

// ─── Carte d'équipe ───────────────────────────────────────────────────────────

/**
 * Toute la carte mène à la prédiction de l'équipe ; le « + » (ajouter un pari
 * sur cette équipe) passe au-dessus du lien (`CardAction`). La couleur du club
 * est un liseré à gauche (`teamAccent`, éclairci quand le club est sombre) :
 * l'ancien fond dégradé aux couleurs du club exigeait un voile noir pour que
 * le texte blanc reste lisible sur les clubs clairs.
 */
function TeamCard({ team, onAdd }: { team: UITeam; onAdd: () => void }) {
  const { t } = useI18n();
  const hot = team.streak.startsWith("W");
  return (
    <Card to={`/stats/prediction/team/${team.id}`} label={t("stats.openTeam", { name: team.name })} padding="sm">
      <span aria-hidden className="absolute left-0 top-3 bottom-3 w-1 rounded-r-full" style={{ background: teamAccent(team.abbr) }} />
      <div className="flex items-center gap-3 pl-1.5">
        <img src={team.logo} alt="" className="w-10 h-10 object-contain shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-fg text-title font-semibold truncate">{team.name}</p>
          <p className="text-fg-2 text-caption tabular-nums">
            {team.record} · {team.pts} pts · <span className={hot ? "text-ok" : "text-danger"}>{team.streak}</span>
          </p>
        </div>
        <CardAction>
          <IconButton label={t("stats.addBetOn", { name: team.abbr })} icon={<Plus size={14} strokeWidth={3} />} variant="action" size="md" onClick={onAdd} />
        </CardAction>
      </div>
    </Card>
  );
}

// ─── Recherche directe d'un joueur (toute la LNH) ────────────────────────────

/** Même service que la recherche des graphiques (`/players/search`), à partir de 2 lettres. */
function usePlayerSearch(query: string) {
  const [results, setResults] = useState<NHLPlayerInfo[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults([]); setSearching(false); return; }
    let alive = true;
    setSearching(true);
    const handle = setTimeout(() => {
      nhlApiService.searchPlayers(q)
        .then((res) => { if (alive) setResults(res); })
        .catch(() => { if (alive) setResults([]); })
        .finally(() => { if (alive) setSearching(false); });
    }, 300);
    return () => { alive = false; clearTimeout(handle); };
  }, [query]);
  return { results, searching };
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function StatsPage() {
  const { t } = useI18n();
  const [filter, setFilterState] = useState<Filter>(readFilter);
  const setFilter = (f: Filter) => { setFilterState(f); writeFilter(f); };
  const [search, setSearch] = useState("");
  const [addSubject, setAddSubject] = useState<Subject | null>(null);
  const [howItWorks, setHowItWorks] = useState(false);

  const slate = useGameSlate();
  const { teams, loading, error, reload } = useNHLData();
  const playerSearch = usePlayerSearch(filter === "player" ? search : "");

  const q = search.trim().toLowerCase();
  const filteredTeams = teams.filter((tm) => !q || tm.name.toLowerCase().includes(q) || tm.abbr.toLowerCase().includes(q));
  const openAdd = (team: UITeam) => setAddSubject({ id: team.id, type: "team", name: team.name, logo: team.logo, subtitle: team.record });

  // Équipes et joueurs dépendent de `useNHLData` ; les matchs ont leur propre
  // chargement (`useGameSlate`) et leurs propres états dans `GamesBoard`.
  const teamsState = loading ? (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
      {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-16 icy-tile rounded-2xl animate-pulse" />)}
    </div>
  ) : error ? (
    <ErrorState onRetry={reload} hint={error} compact />
  ) : null;

  return (
    // 2026-12-09 (demande du user) : l'accueil de l'onglet porte AUSSI le mode
    // Prédiction (violet) — liseré, icône du titre, barre des titres de section —
    // comme les pages de détail de prédiction. Voir components/TwinMode.tsx.
    <div data-mode="prediction" className="flex flex-col min-h-screen max-w-[430px] md:max-w-5xl mx-auto w-full bg-page">
      <PageHeader
        title={<TwinModeTitle mode="prediction">{t("stats.tabPrediction")}</TwinModeTitle>}
        accent="var(--ui-mode)"
        actions={
          <>
            <IconButton label={t("stats.howItWorks")} icon={<HelpCircle size={16} />} variant="ghost" onClick={() => setHowItWorks(true)} />
            <SlipCommandLauncher variant="icon" />
            <AccountButton />
          </>
        }
      >
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={filter === "player" ? t("stats.searchPlayer") : filter === "team" ? t("stats.searchTeam") : t("stats.searchGame")}
          clearLabel={t("search.clear")}
        />
        <SegmentedControl
          fullWidth
          size="md"
          className="mt-3"
          label={t("stats.filterLabel")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "game", label: t("stats.segGames") },
            { value: "team", label: t("stats.segTeams") },
            { value: "player", label: t("stats.segPlayers") },
          ]}
        />
      </PageHeader>

      <div className="flex-1 px-4 pt-4 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
        {/* ── Matchs : le bloc de l'accueil, filtré par la recherche ── */}
        {filter === "game" && (
          <>
            {/* 2026-12-17 (demande du user) : même bouton que « Comparer » dans Stats. */}
            <Button variant="secondary" size="sm" className="mb-3" icon={<Trophy size={14} aria-hidden />} to="/stats/top">
              {t("top.title")}
            </Button>
            <GamesBoard slate={slate} foldKey="pred.games" query={search} bare />
          </>
        )}

        {/* ── Équipes ── */}
        {filter === "team" && (teamsState ?? (filteredTeams.length === 0 ? (
          <EmptyState message={t("search.noResultsFor", { q: search.trim() })} />
        ) : (
          /* Par conférence, puis par division (2026-09-25) : Est = Atlantique +
             Métropolitaine, Ouest = Centrale + Pacifique. Une recherche garde
             ce découpage et masque les groupes vides. Un club absent de la
             table (data/nhlDivisions) tombe à la fin, sans titre, plutôt que de
             disparaître. */
          <div className="flex flex-col gap-6">
            {CONFERENCES.map((conf) => {
              const divs = DIVISIONS.filter((d) => d.conference === conf)
                .map((d) => ({ d, items: filteredTeams.filter((tm) => divisionOf(tm.abbr) === d.key) }))
                .filter((x) => x.items.length > 0);
              if (divs.length === 0) return null;
              return (
                <section key={conf}>
                  <SectionHeader title={t(conferenceLabelKey(conf))} />
                  <div className="flex flex-col gap-4">
                    {divs.map(({ d, items }) => (
                      <div key={d.key}>
                        <h3 className="text-caption font-bold uppercase tracking-wider text-fg-3 mb-2">{t(divisionLabelKey(d.key))}</h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                          {items.map((team) => <TeamCard key={team.id} team={team} onAdd={() => openAdd(team)} />)}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
            {filteredTeams.filter((tm) => !divisionOf(tm.abbr)).map((team) => (
              <TeamCard key={team.id} team={team} onAdd={() => openAdd(team)} />
            ))}
          </div>
        )))}

        {/* ── Joueurs : recherche directe, sinon choix par équipe ── */}
        {filter === "player" && (q.length >= 2 ? (
          playerSearch.searching ? (
            <div className="flex flex-col gap-2">
              {[1, 2, 3].map((i) => <div key={i} className="h-14 icy-tile rounded-2xl animate-pulse" />)}
            </div>
          ) : playerSearch.results.length === 0 ? (
            <EmptyState message={t("search.noResultsFor", { q: search.trim() })} />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {playerSearch.results.map((p) => {
                const team = String((p as unknown as { teamId?: string }).teamId ?? "").toUpperCase();
                return (
                  <Card key={String(p.id)} to={`/stats/prediction/player/${p.id}`} label={t("stats.openPlayer", { name: p.name })} padding="sm">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-fg text-title font-semibold truncate">{p.name}</p>
                      <p className="text-fg-3 text-caption shrink-0">{[team, p.position].filter(Boolean).join(" · ")}</p>
                    </div>
                  </Card>
                );
              })}
            </div>
          )
        ) : (teamsState ?? <PlayersTab teams={teams} />))}
      </div>

      <BottomNav />

      {addSubject && (
        <MarketSelectorSheet onClose={() => setAddSubject(null)} preselectedSubject={addSubject} />
      )}

      {howItWorks && <HowItWorksSheet onClose={() => setHowItWorks(false)} />}
    </div>
  );
}
