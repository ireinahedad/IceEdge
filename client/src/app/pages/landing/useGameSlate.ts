/**
 * useGameSlate.ts — les matchs de la semaine, journée par journée.
 *
 * Extrait de HockeyLanding.tsx le 2026-12-06 (refonte de l'onglet Prédiction) :
 * l'accueil ET l'onglet Prédiction affichent la même liste de matchs, avec la
 * même bande de dates et les mêmes cartes (`GamesBoard`). Le code est celui de
 * l'accueil, déplacé tel quel — seuls l'emballage du hook et le libellé du
 * journal d'erreur ont changé.
 *
 * Renvoie aussi les matchs EN DIRECT (la section « En direct » de l'accueil).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { nhlApiService } from "../../services/nhlApiService";
import { useI18n } from "../../i18n";
import { extractH2HOdds } from "../../services/oddsApiService";
import { fetchHockeyOdds, findOddsEvent } from "../../services/gameOdds";
import { homeWeek } from "../../data/gameDay";
import { DisplayGame, extractSpreadOdds, toDisplayGame, toDisplayGameBase } from "./landingTypes";

/**
 * La journée que le lecteur regardait (demande du user, 2026-10-06) : sa DATE
 * dans `sessionStorage` (pas son rang : après minuit, « J+1 » ne désigne plus
 * le même soir). Partagée par l'accueil et l'onglet Prédiction : changer de
 * jour sur l'un le retrouve sur l'autre. Une date passée ou sans match est
 * ignorée. `sessionStorage` lève dans un onglet privé verrouillé : on retombe
 * sur la première journée, sans erreur.
 */
const DAY_KEY = "iceedge.home.day";
function readSavedDay(): string | null {
  try { return sessionStorage.getItem(DAY_KEY); } catch { return null; }
}
function writeSavedDay(date: string) {
  try { sessionStorage.setItem(DAY_KEY, date); } catch { /* stockage indisponible */ }
}

export type GameSlate = ReturnType<typeof useGameSlate>;

export function useGameSlate() {
  const { t, lang } = useI18n();
  // Matchs SANS cotes ; les cotes sont posées au rendu (voir `oddsEvents`).
  const [liveGamesRaw, setLiveGames] = useState<DisplayGame[]>([]);
  const [upcomingGamesRaw, setUpcomingGames] = useState<DisplayGame[]>([]);

  // Vrais prix du livre relayé (voir `oddsApiService`) — stockés à part, ils
  // n'écrasent JAMAIS la probabilité du modèle. `fetchHockeyOdds` partage sa
  // requête avec les pages Prédiction : une seule clé de cache côté proxy.
  // ⚠️ 2026-10-01 : les cotes sont gardées en état et posées AU RENDU. Avant,
  // l'effet les collait une fois sur les listes du moment — or les cotes
  // arrivent presque toujours AVANT les matchs (qui attendent le modèle) : on
  // les collait sur une liste vide, puis les matchs arrivaient sans elles, et
  // la colonne Vainqueur restait sans cote. Même perte à chaque rechargement
  // des matchs (langue, réessai).
  const [oddsEvents, setOddsEvents] = useState<Awaited<ReturnType<typeof fetchHockeyOdds>>>([]);
  useEffect(() => {
    let alive = true;
    fetchHockeyOdds().then((events) => { if (alive && events.length) setOddsEvents(events); });
    return () => { alive = false; };
  }, []);
  // ⚠️ L'appariement se faisait sur « domicile OU extérieur », et par
  // `includes` d'ABRÉVIATION dans le nom complet. Deux défauts distincts :
  //
  //   • le OU suffisait à apparier deux affiches différentes du même soir —
  //     il suffisait que l'un des deux côtés corresponde — et collait alors
  //     le prix du mauvais match sur la carte ;
  //   • le `includes` ne marchait que par accident : « tor » se trouve dans
  //     « toronto », mais « nyr » n'est dans aucun mot de « New York
  //     Rangers », « tbl » dans aucun de « Tampa Bay Lightning », « vgk »
  //     dans aucun de « Vegas Golden Knights ». Ces équipes-là n'ont jamais
  //     reçu de cote, en silence.
  //
  // `findOddsEvent` compare les noms complets, des deux côtés, et refuse le
  // reste — mieux vaut pas de prix qu'un prix qui n'est pas celui du match.
  const liveGames = useMemo(() => applyOdds(liveGamesRaw, oddsEvents), [liveGamesRaw, oddsEvents]);
  const upcomingGames = useMemo(() => applyOdds(upcomingGamesRaw, oddsEvents), [upcomingGamesRaw, oddsEvents]);
  const [loading, setLoading] = useState(true);
  /**
   * L'échec, gardé À PART des listes vides.
   *
   * Jusqu'ici le `catch` du chargement remettait les deux listes à `[]` et
   * l'accueil affichait « aucun match ce soir » : un réseau coupé était rendu
   * comme une soirée sans hockey, ce qui est faux et n'offre aucun recours.
   */
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);

  /**
   * Navigation par journée (demande du user, 2026-10-02) : deux flèches au
   * titre des matchs à venir, jusqu'à J+7. La semaine arrive en UNE requête
   * (`/games/range`) ; seules les journées qui ont des matchs sont des pas.
   * Les prédictions ML ne sont calculées que pour la journée AFFICHÉE (un
   * paquet ML par match, plafonné par `predictLimiter`), puis gardées.
   *
   * PERF_PLAN.md, P0.3 (2026-10-23) : les matchs s'affichent DÈS que le
   * calendrier répond ; le % ML de chaque carte arrive ensuite, match par
   * match (`fillMl`). Avant, la liste attendait le paquet ML de tous les
   * matchs — ~0,8 s de plus mesurés en prod, davantage un soir chargé ou à
   * cache froid. Les lignes à venir lisent de toute façon leur propre paquet
   * (`useGameMl`) ; ce remplissage sert la carte en direct (barre du vainqueur).
   */
  type RawGame = Awaited<ReturnType<typeof nhlApiService.getLiveGames>>[number];
  const [gameDays, setGameDays] = useState<{ offset: number; dateStr: string; label: string; games: RawGame[] }[]>([]);
  const [dayIdx, setDayIdx] = useState(0);
  const displayCache = useRef(new Map<string, DisplayGame>());
  /** Génération du chargement : un remplissage ML d'un chargement abandonné (langue, réessai) ne touche plus rien. */
  const loadGen = useRef(0);

  /**
   * Complète les cartes déjà affichées avec le % ML, au fil des réponses (un
   * paquet ML par match, promesse partagée avec `useGameMl` : aucun appel de
   * plus). Une carte absente des listes affichées n'est que mise en cache.
   */
  function fillMl(games: RawGame[], gen: number) {
    for (const g of games) {
      toDisplayGame(g)
        .then((dg) => {
          if (loadGen.current !== gen) return;
          displayCache.current.set(g.id, dg);
          const swap = (list: DisplayGame[]) =>
            list.some((x) => x.id === g.id) ? list.map((x) => (x.id === g.id ? dg : x)) : list;
          setLiveGames(swap);
          setUpcomingGames(swap);
        })
        .catch(() => { /* la carte garde « … » ; le paquet est retenté à la prochaine visite */ });
    }
  }
  /** Au-delà de J+2, pas de cote (demande du user, 2026-10-02). */
  const dayOffset = gameDays[dayIdx]?.offset ?? 0;
  // Hier aussi (2026-11-20) : ses matchs pas encore joués gardent leurs cotes ;
  // un match terminé n'en montre jamais (voir la ligne du match).
  const showOdds = dayOffset >= -1 && dayOffset <= 2;

  // Load NHL games + model predictions
  //
  // Les huit jours (J…J+7) arrivent en UNE requête `/games/range`, lancée en
  // même temps que `/games/live`. Avant le 2026-09-16, la boucle demandait
  // `/games?date=` jour par jour, en série : hors saison, 8 requêtes par visite
  // de l'accueil — et la boucle continuait après qu'on avait quitté la page,
  // faute de garde. `cancelled` ferme les deux.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    async function load() {
      try {
        const locale = lang === "fr" ? "fr-CA" : "en-US";
        const days = homeWeek();
        const [live, range] = await Promise.all([
          nhlApiService.getLiveGames(),
          nhlApiService.getGamesRange(days[0].dateStr, days[days.length - 1].dateStr),
        ]);
        if (cancelled) return;

        // Mise au jeu la plus PROCHE en premier. L'ordre venait de l'amont
        // (trié par date puis par identifiant de match) : à l'intérieur d'une
        // journée, un match de 22 h pouvait passer devant celui de 19 h.
        const byFaceoff = (a: (typeof live)[number], b: (typeof live)[number]) => {
          const ms = (g: (typeof live)[number]) => {
            const iso = g.startTimeUTC ? new Date(g.startTimeUTC).getTime() : NaN;
            return Number.isFinite(iso) ? iso : Number.MAX_SAFE_INTEGER;
          };
          const d = ms(a) - ms(b);
          return d !== 0 ? d : String(a.id).localeCompare(String(b.id));
        };

        // Toutes les journées de la semaine qui ont des matchs ; la première
        // est celle qu'on affiche d'abord (comme avant : ce soir, sinon la
        // prochaine soirée de hockey).
        const week = days.map(({ offset, d, dateStr }) => ({
          offset,
          dateStr,
          // Libellé COURT de la pastille de la bande de dates (2026-12-06).
          label: offset === -1 ? t("home.chipYesterday")
            : offset === 0 ? t("home.chipTonight")
            : offset === 1 ? t("home.chipTomorrow")
            : d.toLocaleDateString(locale, { weekday: "short", day: "numeric" }),
          // Hier : les matchs terminés (avec leur score) ET ceux pas encore
          // joués (2026-11-20, demande du user) — depuis Bali, la soirée LNH
          // d'« hier » se joue le matin local : ses matchs restent à venir.
          // Les autres jours, seulement ceux à venir ou en cours, comme avant.
          games: range.filter((g) =>
            String(g.gameDate ?? "").slice(0, 10) === dateStr &&
            (offset < 0 ? ["final", "scheduled", "live", "preview"] : ["scheduled", "live", "preview"]).includes(g.status)).sort(byFaceoff),
        })).filter((x) => x.games.length > 0);
        // La journée que le lecteur regardait avant de quitter l'accueil, si
        // elle est toujours dans la semaine ; sinon la première, comme avant.
        const savedDay = readSavedDay();
        // Sans journée gardée, on ouvre sur ce soir (ou la prochaine soirée),
        // jamais sur hier : la veille ne se voit qu'en reculant d'un pas.
        const firstUpcoming = Math.max(0, week.findIndex((w) => w.offset >= 0));
        // Jamais hier à l'arrivée, même si c'était la dernière journée regardée
        // (2026-11-18) : la veille ne se voit qu'en touchant « Hier ».
        const savedIdx = week.findIndex((w) => w.dateStr === savedDay && w.offset >= 0);
        const startIdx = savedIdx >= 0 ? savedIdx : firstUpcoming;
        const scheduled = week[startIdx]?.games ?? [];
        // Un match EN DIRECT figure dans les deux listes (`scheduled` garde le
        // statut "live" exprès, pour la liste du soir). Ses deux prédictions
        // (`POST /predict/single` moneyline + total, non cacheables) partaient
        // donc deux fois : 26 appels pour 18 matchs distincts, mesuré le
        // 2026-09-16. On calcule chaque match UNE fois, puis on range le même
        // résultat dans chaque liste — l'affichage ne change pas.
        const unique = new Map<string, (typeof live)[number]>();
        for (const g of [...live, ...scheduled]) if (!unique.has(g.id)) unique.set(g.id, g);
        // Cartes SANS % ML d'abord (affichées tout de suite), puis `fillMl`.
        const displayed = new Map([...unique.values()].map((g) => [g.id, toDisplayGameBase(g)] as const));
        const gen = ++loadGen.current;
        displayCache.current = new Map(displayed);
        setGameDays(week);
        setDayIdx(startIdx);
        setLiveGames(live.map((g) => displayed.get(g.id)!));
        setUpcomingGames(scheduled.map((g) => displayed.get(g.id)!));
        fillMl([...unique.values()], gen);
      } catch (err) {
        if (cancelled) return;
        console.error("[useGameSlate] Failed to load games:", err);
        setLiveGames([]);
        setUpcomingGames([]);
        setLoadError(err ?? new Error("landing load failed"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; loadGen.current++; };
  }, [lang, reloadKey]);

  // Changer de journée : ses matchs tout de suite, leur % ML au fil des
  // réponses (cache : une journée déjà vue est complète d'emblée).
  function goToDay(idx: number) {
    const target = gameDays[idx];
    if (!target || idx === dayIdx) return;
    setDayIdx(idx);
    writeSavedDay(target.dateStr);
    const missing = target.games.filter((g) => !displayCache.current.has(g.id));
    for (const g of missing) displayCache.current.set(g.id, toDisplayGameBase(g));
    setUpcomingGames(target.games.map((g) => displayCache.current.get(g.id)!).filter(Boolean));
    if (missing.length) fillMl(missing, loadGen.current);
  }

  return {
    liveGames,
    upcomingGames,
    gameDays,
    dayIdx,
    goToDay,
    loading,
    loadError,
    reload: () => setReloadKey((k) => k + 1),
    showOdds,
  };
}

/**
 * Pose les prix du livre sur les matchs, sans toucher aux probabilités du modèle.
 * Exporté le 2026-12-07 : le Calendrier montre la même carte, avec les mêmes prix.
 */
export function applyOdds(games: DisplayGame[], events: Awaited<ReturnType<typeof fetchHockeyOdds>>): DisplayGame[] {
  if (!events.length) return games;
  return games.map((g) => {
    const ev = findOddsEvent(events, g.team1.name, g.team2.name);
    if (!ev) return g;
    const odds = extractH2HOdds(ev);
    // Handicap ±1.5 du livre, pour la colonne « Handicap » de la ligne.
    const bookSpread = extractSpreadOdds(ev, g.team1.name, g.team2.name);
    if (!odds && !bookSpread) return g;
    return {
      ...g,
      ...(odds ? { bookHome: odds.home, bookAway: odds.away } : {}),
      ...(bookSpread ? { bookSpread } : {}),
    };
  });
}
