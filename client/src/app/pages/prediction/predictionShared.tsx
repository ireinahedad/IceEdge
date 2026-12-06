/**
 * predictionShared.tsx
 *
 * Extrait de PredictionPage.tsx le 2026-08-10.
 * Découpage mécanique : le corps du code est identique à l'original,
 * seuls les imports et les mots-clés `export` ont été ajoutés.
 */

import { useSearchParams } from "react-router";
import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState, createContext, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button, Card, EmptyState, SectionHeader } from "../../ui";
import { nhlApiService } from "../../services/nhlApiService";
import { nhlLogoUrl } from "../../data/teamEmoji";
import { useI18n } from "../../i18n";
import { FramedLabel } from "../../components/brand/FramedLabel";
import { useBookmaker } from "../../context/BookmakerContext";
import { loadGameOdds, type OddsTable } from "../../services/gameOdds";
import type { NHLGame } from "../../types/bet";
import type { HeadToHeadSeasonGame } from "../../services/nhlApiService";
import type { MktGroup } from "./gameMarkets";
import { ErrorState } from "../../components/ErrorState";
import { useSectionFold } from "./foldAll";

/**
 * Prediction source shown by every BetOption on the page.
 *   "ml"    → the ML model's % — the ONLY source shown on tiles since
 *             2026-10-01 (user request). Rules are visible only inside the
 *             bet sheet (ML / Rules / Ask LLM cards).
 *   "rules" → kept for type compatibility; no page selects it anymore.
 */
export type RevealMode = "rules" | "ml";
export const RevealModeCtx = createContext<RevealMode>("ml");

/**
 * `true` pendant un match EN COURS. Règles et ML partent alors du score et du
 * temps restant (serveur). La fiche d'un pari n'accepte plus que le chiffre ML
 * du paquet recalculé : sans lui, « indisponible », jamais l'avant-match.
 */
export const GameLiveCtx = createContext<boolean>(false);

/* ─── Cotes du livre, partagées par toutes les tuiles d'une page ─────────────
 *
 * Une page de prédiction rend jusqu'à une cinquantaine de tuiles. Chacune
 * interrogeant le flux pour son compte, c'est cinquante requêtes pour UNE
 * réponse — le flux est servi par match, pas par marché. La page charge donc
 * la table une fois et la passe par contexte, exactement comme `RevealModeCtx`
 * passe la source du pourcentage.
 *
 * Valeur par défaut = pas de cotes. Les écrans qui ne fournissent pas ce
 * contexte (page joueur : le fournisseur ne cote aucun pari joueur) affichent
 * leurs tuiles telles qu'aujourd'hui, sans rien de cassé.
 */
export interface BetOddsValue {
  /** `null` = pas encore chargé ou indisponible ; une table (même vide) sinon. */
  table: OddsTable | null;
  /** Le livre qui a fourni ces prix — affiché pour que l'utilisateur sache où parier. */
  bookTitle: string | null;
  /** Abréviation → nom complet : le flux nomme ses issues « Edmonton Oilers ». */
  nameByAbbr: Record<string, string>;
}
export const BetOddsCtx = createContext<BetOddsValue>({ table: null, bookTitle: null, nameByAbbr: {} });

/**
 * Charge les cotes d'un match chez le livre réglé par l'utilisateur.
 *
 * Rend la valeur neutre tant que les noms d'équipe manquent (la page charge
 * encore) : la table est alors `null`, et les tuiles n'affichent aucun prix
 * plutôt qu'un prix faux.
 */
export function useGameOdds(
  home: { abbr: string; name: string } | undefined,
  away: { abbr: string; name: string } | undefined,
): BetOddsValue {
  const { bookmakerId } = useBookmaker();
  const [state, setState] = useState<{ table: OddsTable | null; bookTitle: string | null }>(
    { table: null, bookTitle: null },
  );

  const homeName = home?.name ?? "";
  const awayName = away?.name ?? "";
  const homeAbbr = home?.abbr ?? "";
  const awayAbbr = away?.abbr ?? "";

  useEffect(() => {
    if (!homeName || !awayName) { setState({ table: null, bookTitle: null }); return; }
    let alive = true;
    loadGameOdds(homeName, awayName, bookmakerId,
      homeAbbr && awayAbbr ? { home: homeAbbr, away: awayAbbr } : undefined)
      .then((r) => { if (alive) setState({ table: r.table, bookTitle: r.bookTitle }); })
      // Un flux de cotes en panne ne doit pas retirer les prédictions de
      // l'écran : on retombe sur « pas de prix », l'état normal de la plupart
      // des marchés de toute façon.
      .catch(() => { if (alive) setState({ table: null, bookTitle: null }); });
    return () => { alive = false; };
  }, [homeName, awayName, homeAbbr, awayAbbr, bookmakerId]);

  const nameByAbbr = useMemo(() => {
    const m: Record<string, string> = {};
    if (home?.abbr) m[home.abbr.toUpperCase()] = home.name;
    if (away?.abbr) m[away.abbr.toUpperCase()] = away.name;
    return m;
  }, [home?.abbr, home?.name, away?.abbr, away?.name]);

  return { table: state.table, bookTitle: state.bookTitle, nameByAbbr };
}

/**
 * Head-to-head — the two teams' meetings this season (5 most recent), plus a
 * collapsible "Last season" section. Both come from the same route (one call
 * to the club's season schedule on the server). Last season is fetched only
 * the first time the user opens it, then kept for the rest of the visit;
 * closing it does not refetch.
 */
interface H2HMeeting {
  date: string;
  homeAbbr: string;
  awayAbbr: string;
  homeScore: number;
  awayScore: number;
  /** Séries éliminatoires. */
  playoffs?: boolean;
  /** `OT` | `SO` ; absent ou `REG` = temps réglementaire. */
  decidedIn?: string;
}

function toMeeting(g: HeadToHeadSeasonGame): H2HMeeting {
  return {
    date: g.date,
    homeAbbr: g.homeAbbr.toUpperCase(),
    awayAbbr: g.awayAbbr.toUpperCase(),
    homeScore: g.homeScore,
    awayScore: g.awayScore,
    playoffs: g.gameType === 3,
    decidedIn: g.lastPeriodType,
  };
}

type PrevSeasonState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "ok"; season: string; meetings: H2HMeeting[] };

/** `20252026` → `2025-26`. */
function seasonLabel(id: string): string {
  return /^\d{8}$/.test(id) ? `${id.slice(0, 4)}-${id.slice(6)}` : id;
}

function H2HRow({ m, locale, tags }: { m: H2HMeeting; locale: string; tags?: string[] }) {
  const homeWon = m.homeScore > m.awayScore;
  return (
    <div className="flex items-center gap-3 text-label bg-surface rounded-lg px-3 py-2">
      <span className="text-fg-3 w-14 flex-shrink-0 tabular-nums">
        {new Date(`${m.date}T00:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" })}
      </span>
      <div className="flex-1 flex items-center justify-center gap-2">
        <span className={`font-bold tabular-nums ${!homeWon ? "text-fg" : "text-fg-3"}`}>{m.awayAbbr}</span>
        <span className="text-fg font-black tabular-nums">{m.awayScore}</span>
        <span className="text-fg-3" aria-hidden>–</span>
        <span className="text-fg font-black tabular-nums">{m.homeScore}</span>
        <span className={`font-bold tabular-nums ${homeWon ? "text-fg" : "text-fg-3"}`}>{m.homeAbbr}</span>
      </div>
      {/* Colonne présente seulement quand on la demande, de même largeur que
          la date, pour que le score reste centré. */}
      {tags && (
        <span className="w-14 flex-shrink-0 flex flex-col items-end gap-0.5">
          {tags.map((tag) => (
            <span key={tag} className="text-caption text-fg-3 border border-line-strong rounded px-1 leading-4">{tag}</span>
          ))}
        </span>
      )}
    </div>
  );
}

function H2HSkeleton({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-9 bg-surface rounded-lg animate-pulse motion-reduce:animate-none" />)}
    </div>
  );
}

export function HeadToHead({ home, away }: {
  home: { abbr: string; logo: string };
  away: { abbr: string; logo: string };
}) {
  const { t, lang } = useI18n();
  const locale = lang === "fr" ? "fr-CA" : "en-US";
  // Section pliable, soumise au « tout plier » de la page (2026-10-13).
  const [collapsed, toggleFold] = useSectionFold("h2h");
  /** Les 5 rencontres les plus récentes de la saison en cours ; `null` = en cours de chargement. */
  const [meetings, setMeetings] = useState<H2HMeeting[] | "error" | null>(null);
  const curReq = useRef(0);

  // Même route que la saison précédente : le calendrier du club, en UN appel.
  // L'ancienne version balayait `/games/range` depuis le début de saison, plage
  // que le serveur plafonne à 45 jours : passé la mi-novembre, les rencontres
  // plus récentes disparaissaient.
  const loadCurrent = useCallback(() => {
    const id = ++curReq.current;
    setMeetings(null);
    nhlApiService.getHeadToHeadSeason(home.abbr.toUpperCase(), away.abbr.toUpperCase(), "current")
      .then((r) => { if (curReq.current === id) setMeetings(r.games.slice(0, 5).map(toMeeting)); })
      .catch(() => { if (curReq.current === id) setMeetings("error"); });
  }, [home.abbr, away.abbr]);

  useEffect(() => {
    loadCurrent();
    return () => { curReq.current++; };
  }, [loadCurrent]);

  // ── Saison précédente : repliée par défaut, chargée à la première ouverture ──
  const prevPanelId = useId();
  const [prevOpen, setPrevOpen] = useState(false);
  const [prev, setPrev] = useState<PrevSeasonState>({ status: "idle" });
  // Numéro de la dernière requête : une réponse arrivée après un changement
  // d'affiche (ou un nouvel essai) est ignorée au lieu d'écraser la bonne.
  const prevReq = useRef(0);

  useEffect(() => {
    prevReq.current++;
    setPrevOpen(false);
    setPrev({ status: "idle" });
  }, [home.abbr, away.abbr]);

  const loadPrev = useCallback(() => {
    const id = ++prevReq.current;
    setPrev({ status: "loading" });
    nhlApiService.getHeadToHeadSeason(home.abbr.toUpperCase(), away.abbr.toUpperCase(), "previous")
      .then((r) => {
        if (prevReq.current !== id) return;
        setPrev({
          status: "ok",
          season: r.season,
          meetings: r.games.map(toMeeting),
        });
      })
      .catch(() => { if (prevReq.current === id) setPrev({ status: "error" }); });
  }, [home.abbr, away.abbr]);

  const togglePrev = () => {
    const next = !prevOpen;
    setPrevOpen(next);
    if (next && (prev.status === "idle" || prev.status === "error")) loadPrev();
  };

  /** Victoires de chaque club sur la saison précédente (séries comprises). */
  const prevRecord = useMemo(() => {
    if (prev.status !== "ok" || prev.meetings.length === 0) return null;
    const winsOf = (abbr: string) => prev.meetings.filter(
      (m) => (m.homeScore > m.awayScore ? m.homeAbbr : m.awayAbbr) === abbr.toUpperCase(),
    ).length;
    return { away: winsOf(away.abbr), home: winsOf(home.abbr) };
  }, [prev, home.abbr, away.abbr]);

  /** Victoires de chaque club cette saison (les 5 dernières rencontres au plus). */
  const curRecord = useMemo(() => {
    if (!Array.isArray(meetings) || meetings.length === 0) return null;
    const winsOf = (abbr: string) => meetings.filter(
      (m) => (m.homeScore > m.awayScore ? m.homeAbbr : m.awayAbbr) === abbr.toUpperCase(),
    ).length;
    return { away: winsOf(away.abbr), home: winsOf(home.abbr) };
  }, [meetings, home.abbr, away.abbr]);

  const tagsOf = (m: H2HMeeting): string[] => {
    const out: string[] = [];
    if (m.playoffs) out.push(t("pred.h2hPlayoffs"));
    if (m.decidedIn === "OT") out.push(t("pred.h2hOT"));
    if (m.decidedIn === "SO") out.push(t("pred.h2hSO"));
    return out;
  };

  // 2026-12-06 : en-tête commun (`PredSection`). Le bilan de la saison
  // (« MTL 2–1 TOR ») reste lisible section pliée : il répond déjà à la question.
  return (
    <PredSection
      title={t("pred.h2hTitle")}
      fold={[collapsed, toggleFold]}
      description={t("pred.h2hThisSeason")}
      actions={curRecord ? (
        <span className="text-caption text-fg-2 font-semibold tabular-nums">
          {away.abbr.toUpperCase()} {curRecord.away}–{curRecord.home} {home.abbr.toUpperCase()}
        </span>
      ) : undefined}
    >
      {meetings === null ? (
        <H2HSkeleton rows={3} />
      ) : meetings === "error" ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-fg-3 text-label">{t("pred.h2hError")}</p>
          <Button variant="tertiary" size="sm" onClick={loadCurrent}>{t("common.retry")}</Button>
        </div>
      ) : meetings.length === 0 ? (
        <p className="text-fg-3 text-label">{t("pred.h2hNone")}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {meetings.map((m, i) => <H2HRow key={i} m={m} locale={locale} tags={tagsOf(m)} />)}
        </div>
      )}

      {/* ── Saison précédente (dépliable) ── */}
      <div className="mt-3 pt-3 border-t border-line">
        <button
          type="button"
          onClick={togglePrev}
          aria-expanded={prevOpen}
          aria-controls={prevPanelId}
          className="w-full min-h-8 flex items-center justify-between gap-3 text-label text-fg-3 hover:text-fg transition-colors"
        >
          <span className="font-medium">
            {t("pred.h2hPrev")}
            {prev.status === "ok" && <span className="ml-1 tabular-nums">· {seasonLabel(prev.season)}</span>}
          </span>
          <span className="flex items-center gap-2">
            {prevRecord && (
              <span className="tabular-nums text-fg-2">
                {away.abbr.toUpperCase()} {prevRecord.away}–{prevRecord.home} {home.abbr.toUpperCase()}
              </span>
            )}
            <ChevronDown
              aria-hidden
              className={`w-4 h-4 transition-transform motion-reduce:transition-none ${prevOpen ? "rotate-180" : ""}`}
            />
          </span>
        </button>

        {prevOpen && (
          <div id={prevPanelId} className="mt-3">
            {prev.status === "idle" || prev.status === "loading" ? (
              <H2HSkeleton rows={4} />
            ) : prev.status === "error" ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-fg-3 text-label">{t("pred.h2hPrevError")}</p>
                <Button variant="tertiary" size="sm" onClick={loadPrev}>{t("common.retry")}</Button>
              </div>
            ) : prev.meetings.length === 0 ? (
              <p className="text-fg-3 text-label">{t("pred.h2hPrevNone")}</p>
            ) : (
              <div className="flex flex-col gap-2">
                {prev.meetings.map((m, i) => <H2HRow key={i} m={m} locale={locale} tags={tagsOf(m)} />)}
              </div>
            )}
          </div>
        )}
      </div>
    </PredSection>
  );
}

/* ─── Game picker (player & team prediction pages) ──────────────────────────
 * A bet placed from a player or team page needs a gameId to be auto-settled,
 * and "which game?" is only obvious once it's on screen. Both pages therefore
 * open on the subject's NEXT game and let the user switch with a dropdown.
 * The choice lives in the `?game=` search param, so a link from a game page
 * (or a shared URL) opens on the right match instead of the default one.
 */

/** One selectable game, described from the point of view of one team. */
export interface UpcomingGame {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  /** Display string from the API, e.g. "7:00 PM ET". */
  startTime: string;
  homeAbbr: string;
  awayAbbr: string;
  /** The other team — i.e. the opponent of the team this list was built for. */
  opponentAbbr: string;
  isHome: boolean;
  status: NHLGame["status"];
}

/** How far ahead the dropdown looks. One range call covers every team. */
export const UPCOMING_DAYS = 14;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const shiftIso = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export function toUpcoming(g: NHLGame, teamAbbr: string): UpcomingGame {
  const homeAbbr = (g.homeTeam.abbreviation ?? "").toUpperCase();
  const awayAbbr = (g.awayTeam.abbreviation ?? "").toUpperCase();
  const isHome = homeAbbr === teamAbbr.toUpperCase();
  return {
    id: String(g.id),
    date: g.gameDate,
    startTime: g.startTime,
    homeAbbr,
    awayAbbr,
    opponentAbbr: isHome ? awayAbbr : homeAbbr,
    isHome,
    status: g.status,
  };
}

/**
 * Le jour LNH (`/schedule/anchor`) et les matchs non terminés des
 * {@link UPCOMING_DAYS} jours suivants — UN appel `/games/range` pour toutes
 * les équipes. Partagé par `useUpcomingGames` et le Bet builder IA.
 */
export async function fetchUpcomingWindow(): Promise<{ today: string; games: NHLGame[] }> {
  const anchor = await nhlApiService.getScheduleAnchor().catch(() => null);
  const today = anchor?.today && ISO_DATE.test(anchor.today)
    ? anchor.today
    : new Date().toISOString().slice(0, 10);
  const all = await nhlApiService.getGamesRange(today, shiftIso(today, UPCOMING_DAYS));
  return { today, games: all.filter(g => g.status !== "final") };
}

/**
 * A team's games over the next {@link UPCOMING_DAYS} days, soonest first.
 * `null` while loading, `[]` when the team has no game in that window.
 *
 * `pinnedId` (the `?game=` value) is fetched on its own and merged in when it
 * falls outside the window — without that, a link to a game further out would
 * silently switch the page over to a different match.
 */
export function useUpcomingGames(teamAbbr: string | undefined, pinnedId?: string): UpcomingGame[] | null {
  const [scheduled, setScheduled] = useState<UpcomingGame[] | null>(null);
  const [pinned, setPinned] = useState<UpcomingGame | null>(null);

  // Schedule window — refetched only when the team changes, never when the
  // user picks a different game in the dropdown.
  useEffect(() => {
    if (!teamAbbr) { setScheduled(null); return; }
    let alive = true;
    setScheduled(null);
    (async () => {
      const abbr = teamAbbr.toUpperCase();
      try {
        const { games } = await fetchUpcomingWindow();
        const list = games
          .filter(g => [g.homeTeam.abbreviation, g.awayTeam.abbreviation]
            .some(a => (a ?? "").toUpperCase() === abbr))
          .map(g => toUpcoming(g, abbr));
        if (alive) setScheduled(list);
      } catch {
        // Schedule unavailable — the page still works, just without a game.
        if (alive) setScheduled([]);
      }
    })();
    return () => { alive = false; };
  }, [teamAbbr]);

  // A `?game=` id outside the window (older, or further ahead) is fetched once.
  useEffect(() => {
    if (!teamAbbr || !pinnedId || !scheduled || scheduled.some(g => g.id === pinnedId)) {
      setPinned(null);
      return;
    }
    let alive = true;
    nhlApiService.getGame(pinnedId)
      .then(g => { if (alive) setPinned(toUpcoming(g, teamAbbr)); })
      .catch(() => { if (alive) setPinned(null); }); // unknown id → fall back to the next game
    return () => { alive = false; };
  }, [teamAbbr, pinnedId, scheduled]);

  return useMemo(() => {
    if (scheduled === null) return null;
    const all = pinned ? [...scheduled, pinned] : scheduled;
    // One game per team per day, so the date alone orders them.
    return [...all].sort((a, b) => a.date.localeCompare(b.date));
  }, [scheduled, pinned]);
}

/**
 * The game the page is bound to: `?game=` when it points at a listed game,
 * otherwise the next one. `select` rewrites the param in place (replace) —
 * switching games is not a new page.
 */
export function useSelectedGame(games: UpcomingGame[] | null) {
  const [params, setParams] = useSearchParams();
  const fromUrl = params.get("game") ?? undefined;

  const selected = useMemo(() => {
    if (!games || games.length === 0) return null;
    return games.find(g => g.id === fromUrl) ?? games[0];
  }, [games, fromUrl]);

  const select = useCallback((id: string) => {
    const next = new URLSearchParams(params);
    next.set("game", id);
    setParams(next, { replace: true });
  }, [params, setParams]);

  return { selected, select };
}

/** Header card: which game these bets are for, with a dropdown to switch. */
export function GameSelector({ games, selected, onSelect }: {
  games: UpcomingGame[] | null;
  selected: UpcomingGame | null;
  onSelect: (gameId: string) => void;
}) {
  const { t, lang } = useI18n();
  const locale = lang === "fr" ? "fr-CA" : "en-US";

  const optionLabel = (g: UpcomingGame) => {
    const day = ISO_DATE.test(g.date)
      ? new Date(`${g.date}T00:00:00`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" })
      : g.date;
    return `${g.isHome ? "vs" : "@"} ${g.opponentAbbr} · ${day}${g.startTime ? ` · ${g.startTime}` : ""}`;
  };

  if (games === null) {
    return <SkeletonBlocks count={1} className="h-16" />;
  }

  // 2026-12-06 : Card + tokens ; « Voir le match » devient un lien.
  return (
    <Card padding="sm" className="px-4">
      <div className="flex items-center gap-2 mb-2 min-h-8">
        <span className="text-fg-3 text-caption uppercase tracking-wider font-semibold">{t("pred.forGame")}</span>
        {selected && (
          <Button variant="link" size="sm" to={`/stats/prediction/game/${selected.id}`} className="ml-auto">
            {t("pred.viewGame")}
          </Button>
        )}
      </div>

      {games.length === 0 || !selected ? (
        <p className="text-fg-3 text-label">{t("pred.noUpcoming")}</p>
      ) : (
        <div className="flex items-center gap-2">
          <img src={nhlLogoUrl(selected.opponentAbbr)} alt="" className="w-7 h-7 object-contain flex-shrink-0" />
          <select
            value={selected.id}
            onChange={e => onSelect(e.target.value)}
            aria-label={t("pred.chooseGame")}
            className="flex-1 min-w-0 rounded-xl border border-line-strong bg-page px-2.5 py-2 text-label font-semibold text-fg"
          >
            {games.map(g => (
              <option key={g.id} value={g.id}>{optionLabel(g)}</option>
            ))}
          </select>
        </div>
      )}
    </Card>
  );
}


/* ─── Section repliable ──────────────────────────────────────────────────────
 *
 * 2026-12-06 : les sections de la page (confrontations, nouvelles, marchés,
 * grilles joueur, Top 90 %) avaient chacune leur en-tête repliable dessiné à la
 * main, en trois styles (▲▼, chevron, chevron bleu). Une seule forme désormais :
 * `Card` + `SectionHeader` repliable (titre = bouton, `aria-expanded`).
 * `actions` reste visible section pliée (résumé, compteur d'alertes…).
 */
export function PredSection({ title, count, actions, description, fold, padding = "md", children }: {
  title: ReactNode;
  count?: number | null;
  actions?: ReactNode;
  description?: ReactNode;
  /** `[collapsed, toggle]` de `useSectionFold` ; absent = section fixe. */
  fold?: [boolean, () => void];
  padding?: "sm" | "md";
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const collapsed = fold?.[0] ?? false;
  return (
    <Card as="section" padding={padding}>
      <SectionHeader
        as="h2"
        title={title}
        count={count}
        actions={actions}
        description={description}
        collapsible={fold ? { collapsed, onToggle: fold[1], showLabel: t("home.show"), hideLabel: t("home.hide") } : undefined}
      />
      {!collapsed && children}
    </Card>
  );
}

/* ─── En-tête d'un club ou d'un joueur ──────────────────────────────────────
 * Logo, nom, une ligne d'infos, puis 4 cases de stats (2026-12-06 : était
 * dessiné deux fois, avec des hex et des libellés `fr ? … : …`).
 */
export function SubjectHeader({ logo, name, meta, children }: {
  logo: string; name: string; meta: string; children?: ReactNode;
}) {
  return (
    <Card as="section">
      <div className="flex items-center gap-3 mb-3">
        <img src={logo} alt="" className="w-12 h-12 object-contain flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-fg font-bold text-emphasis leading-tight truncate">{name}</p>
          <p className="text-fg-3 text-label truncate">{meta}</p>
        </div>
      </div>
      {children}
    </Card>
  );
}

export function StatCells({ cells }: { cells: { label: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-4 gap-2">
      {cells.map(c => (
        <div key={c.label} className="bg-surface rounded-xl p-2 text-center flex flex-col-reverse">
          <dt className="text-fg-3 text-caption">{c.label}</dt>
          <dd className="text-fg text-title font-bold tabular-nums">{c.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/* --- Loading skeleton --- */
/**
 * Blocs gris pulsés, le seul squelette des pages de prédiction (2026-12-06 :
 * il était recopié quatre fois avec un hex en dur).
 */
export function SkeletonBlocks({ count = 4, className = "h-20" }: { count?: number; className?: string }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`${className} bg-surface rounded-2xl animate-pulse motion-reduce:animate-none`} />
      ))}
    </div>
  );
}

export function LoadingSkeleton() {
  return <SkeletonBlocks count={4} />;
}

/* ─── Titre de la page ───────────────────────────────────────────────────────
 *
 * 2026-12-06 : le `h1` de la page disait « Prédiction » pour un match, un club
 * ou un joueur. Chaque page pose maintenant son sujet (« MTL @ TOR », « Canadiens
 * de Montréal », « Nick Suzuki ») une fois ses données reçues.
 */
export const PredictionTitleCtx = createContext<(title: string) => void>(() => {});

export function usePredictionTitle(title: string | null | undefined) {
  const set = useContext(PredictionTitleCtx);
  useEffect(() => { if (title) set(title); }, [title, set]);
}

/* ─── Gabarit : contexte à gauche, paris à droite ────────────────────────────
 *
 * Décision du user, 2026-12-06 : sur ordinateur (md, 768 px et plus), le
 * contexte (en-tête du sujet, confrontations, nouvelles, vote) va à gauche et
 * les paris à droite. Sur téléphone : une colonne, contexte puis paris.
 */
export function PredictionLayout({ context, bets }: { context: ReactNode; bets: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-5 md:items-start">
      <div className="flex flex-col gap-3 min-w-0">{context}</div>
      <div className="flex flex-col gap-3 min-w-0">{bets}</div>
    </div>
  );
}

/* ─── Entrée « Statistiques » ─────────────────────── */

/**
 * Le raccourci vers les graphiques du sujet, en bannière pleine largeur.
 *
 * Il vivait dans l'en-tête de `PredictionPage`, en pastille de 30 px collée à
 * droite du titre : la cible était petite, et surtout elle était HORS du regard
 * de quelqu'un qui fait défiler les paris. Il est posé ici, juste au-dessus de
 * la barre des marchés — donc au-dessus de TOUS les paris de la page, quel que
 * soit le sujet (match, équipe, joueur), les trois écrans rendant cette barre.
 *
 * Le libellé est `stats.statistics` et non `pred.chart` : la page Stats appelle
 * déjà cette même destination « Statistiques », et deux noms pour une seule
 * porte, c'est une porte de plus à chercher.
 *
 * La destination est inchangée : `/stats/chart/:type/:id`.
 */
export function StatsBanner({ type, id }: { type: "team" | "player" | "game"; id: string }) {
  const { t } = useI18n();
  if (!id) return null;
  // 2026-12-06 : un vrai lien (clic du milieu, nouvel onglet), plus un navigate().
  return (
    <FramedLabel
      className="framed-label--banner"
      text={t("stats.statistics")}
      to={`/stats/chart/${type}/${id}`}
    />
  );
}

/* ─── Main PredictionPage ──────────────────────────── */

export function NotFound() {
  const { t } = useI18n();
  // 2026-12-06 : EmptyState + lien vers l'onglet Prédiction. L'ancien « Retour »
  // (navigate(-1)) ne menait nulle part sur une page ouverte depuis un lien.
  return (
    <div className="py-16">
      <EmptyState
        message={<><span className="block text-emphasis font-bold text-fg mb-1">{t("pred.notFound")}</span>{t("pred.notExist")}</>}
        action={<Button variant="secondary" size="sm" to="/stats">{t("pred.goBack")}</Button>}
      />
    </div>
  );
}

/* ─── Marchés du serveur — seule source des pourcentages « règles » ─────────
 *
 * Les pages match, équipe et joueur affichaient jusqu'au 2026-09-24 des tuiles
 * construites dans le navigateur, avec des pourcentages écrits en dur (54 % sur
 * l'over, 22 % de prolongation, 52 % sur les tirs…) tant que le serveur n'avait
 * pas répondu — et POUR TOUJOURS s'il ne répondait pas (`.catch(() => {})`).
 * Désormais : pas de réponse = squelette, échec = écran d'erreur avec
 * « Réessayer ». Jamais un chiffre local.
 *
 * `key` identifie ce qui est chargé (id du match, de l'équipe, du joueur) : le
 * changer relance la requête. `load` n'est pas une dépendance — il est recréé à
 * chaque rendu par l'appelant, et c'est `key` qui dit si la question a changé.
 */
export function useServerGroups(
  load: () => Promise<MktGroup[]>,
  key: string | undefined,
  /**
   * Rafraîchissement périodique (match en cours). Les rappels remplacent les
   * marchés SEULEMENT en cas de succès, sans repasser par le squelette ni par
   * l'erreur : la page ne clignote pas, et un échec passager garde les chiffres
   * affichés. `undefined` = pas de rappel (arrêt au coup de sifflet final).
   */
  pollMs?: number,
): {
  groups: MktGroup[] | null; failed: boolean; retry: () => void; refresh: () => void;
  /**
   * Rafraîchissement périodique en échec depuis au moins `STALE_AFTER_MS` :
   * l'heure du dernier succès (les chiffres affichés datent de là). `null` =
   * chiffres à jour. Pendant un match, la page le dit au lieu de laisser croire
   * que de vieux chiffres sont actuels.
   */
  staleSince: number | null;
} {
  const [groups, setGroups] = useState<MktGroup[] | null>(null);
  const [lastOkAt, setLastOkAt] = useState<number | null>(null);
  const [lastErrAt, setLastErrAt] = useState<number | null>(null);
  // Dernier `load` reçu, pour `refresh` (l'appelant le recrée à chaque rendu).
  const loadRef = useRef(load);
  loadRef.current = load;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    setGroups(null);
    setFailed(false);
    load()
      .then((g) => { if (alive) { setGroups(Array.isArray(g) ? g : []); setLastOkAt(Date.now()); } })
      .catch((e: unknown) => {
        console.warn("[prediction] marchés du serveur indisponibles :", e);
        if (alive) setFailed(true);
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  useEffect(() => {
    if (!key || !pollMs) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      load()
        .then((g) => { if (alive && Array.isArray(g)) { setGroups(g); setFailed(false); setLastOkAt(Date.now()); } })
        // On garde les derniers chiffres (vrais, mais datés) ; `staleSince` le dira.
        .catch(() => { if (alive) setLastErrAt(Date.now()); })
        .finally(() => { if (alive) timer = setTimeout(tick, pollMs); });
    };
    timer = setTimeout(tick, pollMs);
    return () => { alive = false; if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pollMs]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  /** Rechargement silencieux (ex. dernier état au coup de sifflet final). */
  const refresh = useCallback(() => {
    loadRef.current()
      .then((g) => { if (Array.isArray(g)) { setGroups(g); setFailed(false); setLastOkAt(Date.now()); } })
      .catch(() => { setLastErrAt(Date.now()); });
  }, []);
  const staleSince = lastOkAt != null && lastErrAt != null && lastErrAt > lastOkAt
    && lastErrAt - lastOkAt >= STALE_AFTER_MS ? lastOkAt : null;
  return { groups, failed, retry, refresh, staleSince };
}

/** Au-delà, des chiffres « en direct » non rafraîchis sont signalés comme datés. */
const STALE_AFTER_MS = 90_000;

/** À la place des marchés tant qu'ils ne sont pas là : squelette, ou erreur + « Réessayer ». */
export function ServerGroupsPending({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const { t } = useI18n();
  if (failed) {
    return <ErrorState onRetry={onRetry} title={t("pred.rulesUnavailable")} hint={t("pred.unavailableHint")} compact />;
  }
  return <SkeletonBlocks count={3} />;
}
