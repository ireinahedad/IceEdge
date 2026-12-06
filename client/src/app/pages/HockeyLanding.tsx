/**
 * HockeyLanding.tsx — page d'accueil.
 *
 * Ce fichier faisait 1468 lignes ; il a été découpé le 2026-08-10 en 5 fichiers
 * (`./landing/`) sans toucher une ligne de code — seuls les imports et les
 * `export` ont été ajoutés. Il ne reste ici que l'assemblage des sections et
 * `LazySection`, qui diffère le montage de chacune jusqu'à ce qu'elle approche
 * du viewport.
 *
 *   landingTypes.ts       DisplayGame et conversions
 *   EvSection.tsx         paris à valeur (EV), réservé aux abonnés Pro — lus au serveur
 *   BestBetsSection.tsx   Best Bets : tri, paliers de risque, cotes implicites
 *   BestParlaySection.tsx Best Parlay : combinés du serveur, repliés, chargés à l'ouverture
 *   LandingCards.tsx      en-tête de marque, pastilles de cote, cartes de match
 *
 * `HockeyLanding` reste le seul export public : `routes.tsx` est inchangé.
 */

import { useState, useEffect, useMemo, useRef, lazy, Suspense } from "react";
import { useNavigationType } from "react-router";
import { ChevronRight, Gamepad2 } from "lucide-react";
import { BottomNav } from "../components/BottomNav";
import { Button, ChipTabs, EmptyState, SectionHeader, SegmentedControl } from "../ui";
import { ErrorState } from "../components/ErrorState";
import { nhlApiService } from "../services/nhlApiService";
import { useSport } from "../context/SportContext";
import { useSubscription } from "../context/SubscriptionContext";
import { useI18n } from "../i18n";
import { extractH2HOdds } from "../services/oddsApiService";
import { fetchHockeyOdds, findOddsEvent } from "../services/gameOdds";
import "../components/home-theme.css";
import "../components/rink-theme.css";
import { BestBetsSection } from "./landing/BestBetsSection";
import { BestParlaySection } from "./landing/BestParlaySection";
import { EvSection } from "./landing/EvSection";
import { LiveGamesRow, SportSelector, UpcomingGameRow, type HomeMarket } from "./landing/LandingCards";
import { homeWeek } from "../data/gameDay";
import { useFoldState } from "../hooks/useFoldState";
import { ProUpsell } from "./landing/ProUpsell";
import { ProTopCard } from "./landing/ProTopCard";
import { useVariant } from "../experiments";
import { features } from "../platform";
import { AddSheetState, DisplayGame, extractSpreadOdds, toDisplayGame, toDisplayGameBase } from "./landing/landingTypes";


// La feuille « ajouter un pari » ne s'ouvre qu'au toucher d'un match : son code
// (et betMarkets, predictionShared, useNHLData…) sort du bundle principal et ne
// se télécharge qu'à la première ouverture (PERF_PLAN.md, P2.1).
const MarketSelectorSheet = lazy(() =>
  import("../components/MarketSelectorSheet").then((m) => ({ default: m.MarketSelectorSheet })));

// ─── Lazy section ───────────────────────────────────────────────────────────
// Defers a section's rendering (and any data-fetching it does on mount) until it
// scrolls near the viewport, so the home page reveals one section at a time
// instead of mounting and loading everything at once.
function LazySection({ children, minHeight = 200 }: { children: React.ReactNode; minHeight?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") { setShow(true); return; }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) { setShow(true); io.disconnect(); }
      },
      { rootMargin: "200px" }, // start loading just before it comes into view
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} style={show ? undefined : { minHeight }}>
      {show ? children : <div className="icy-tile rounded-2xl animate-pulse" style={{ height: minHeight }} />}
    </div>
  );
}

// ─── Navigation gardée ─────────────────────────────────────────────────────────
/**
 * Où en était le lecteur sur l'accueil (demande du user, 2026-10-06) : en
 * revenant d'un match — bouton Retour, barre du bas — il retombe sur la même
 * journée (« Matchs de demain »…) et, au Retour, à la même hauteur de page.
 *
 *   · la journée : sa DATE dans `sessionStorage` (pas son rang : après minuit,
 *     « J+1 » ne désigne plus le même soir). Une date passée ou sans match est
 *     ignorée, et l'accueil s'ouvre comme avant sur la première journée.
 *   · le défilement : en mémoire seulement, et rendu sur un Retour (POP)
 *     uniquement — toucher « Accueil » dans la barre du bas repart du haut.
 *
 * `sessionStorage` lève dans un onglet privé verrouillé : on retombe alors sur
 * le comportement d'avant, sans erreur.
 */
const DAY_KEY = "iceedge.home.day";
function readSavedDay(): string | null {
  try { return sessionStorage.getItem(DAY_KEY); } catch { return null; }
}
function writeSavedDay(date: string) {
  try { sessionStorage.setItem(DAY_KEY, date); } catch { /* stockage indisponible */ }
}
/** Hauteur de défilement de l'accueil au moment où on l'a quitté. */
let savedScrollY: number | null = null;

/** Le conteneur qui défile vraiment (celui d'`App.tsx`, pas la fenêtre). */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let n = el?.parentElement ?? null; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

// ─── Main component ────────────────────────────────────────────────────────────

export function HockeyLanding() {
  const { theme } = useSport();
  const { t, lang } = useI18n();
  const { isPro } = useSubscription();
  // Test A/B `pro_position` (2026-11-18) : B montre une carte Pro tout en haut.
  const proPosition = useVariant("pro_position");
  const accent = theme.accent;
  const [addSheet, setAddSheet] = useState<AddSheetState>({ open: false });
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
  // `topPredictions` supprimé le 2026-08-29 : cet état était alimenté mais
  // JAMAIS rendu, et il portait un `trend: "+2%"` écrit en dur — une variation
  // inventée qui n'attendait qu'un composant pour s'afficher.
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
  /** Marché affiché sur les cartes (commutateur « Vainqueur | Handicap », 2026-12-06). */
  const [market, setMarket] = useState<HomeMarket>("winner");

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

  // En-tête qui se réduit au défilement (2026-09-27). Ce n'est pas la fenêtre
  // qui défile mais le conteneur de `App.tsx` : on écoute donc TOUS les
  // défilements en phase de capture, et on ne garde que celui d'un ancêtre de
  // l'en-tête (le bandeau des équipes, qui défile à l'horizontale, est ignoré).
  // Deux seuils (56 / 8 px) : réduire l'en-tête remonte la page, un seuil
  // unique la ferait osciller.
  const headerRef = useRef<HTMLDivElement>(null);
  const [compactHeader, setCompactHeader] = useState(false);
  // Section « matchs du jour » : dépliée au départ, puis gardée comme
  // l'utilisateur l'a laissée (2026-10-11).
  const [gamesCollapsed, toggleGames] = useFoldState("home.games", false);
  // Défilement à rendre au Retour (voir « Navigation gardée » plus haut).
  const navType = useNavigationType();
  const pendingScroll = useRef<number | null>(navType === "POP" ? savedScrollY : null);
  const lastScrollY = useRef(0);
  useEffect(() => () => { savedScrollY = lastScrollY.current; }, []);
  useEffect(() => {
    const onScroll = (e: Event) => {
      const target = e.target;
      const header = headerRef.current;
      let y: number | null = null;
      if (target === document || target === document.documentElement) y = window.scrollY || 0;
      else if (target instanceof Element && header && target.contains(header)) y = target.scrollTop;
      if (y == null) return;
      lastScrollY.current = y;
      const top = y;
      setCompactHeader((c) => (c ? top > 8 : top > 56));
    };
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);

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
        console.error("[HockeyLanding] Failed to load games:", err);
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

  // Rendre la hauteur de page une fois les matchs affichés : avant, la page
  // n'a que des squelettes et le défilement serait borné trop haut.
  useEffect(() => {
    if (loading || pendingScroll.current == null) return;
    const y = pendingScroll.current;
    pendingScroll.current = null;
    requestAnimationFrame(() => {
      const el = scrollParent(headerRef.current);
      if (el) el.scrollTop = y;
      else window.scrollTo(0, y);
    });
  }, [loading]);

  function openGameSheet(gameId: string) {
    setAddSheet({ open: true, gameId });
  }

  // Largeur : même gabarit que StatsPage (max-w-[430px] md:max-w-5xl), qui est
  // la mesure de référence de l'app. L'accueil était la seule page à courir
  // pleine largeur — sur grand écran elle se lisait comme un autre produit.
  return (
    <div className="flex flex-col min-h-screen pb-[calc(6rem+env(safe-area-inset-bottom,0px))] max-w-[430px] md:max-w-5xl mx-auto w-full bg-page">
      {/* Le titre de la page, pour les lecteurs d'écran et les moteurs de
          recherche : à l'écran, c'est le logo qui le dit. */}
      <h1 className="sr-only">{t("home.pageTitle")}</h1>
      {/* Header — the only top padding is env(safe-area-inset-top), which is 0
          in a browser and only grows on a notched device. */}
      <div ref={headerRef} className="sticky top-0 z-40 bg-page/90"
        style={{ backdropFilter: "blur(16px)", paddingTop: "env(safe-area-inset-top, 0px)" }}>
        <div
          className="px-4"
          style={{
            paddingTop: compactHeader ? 6 : 12,
            paddingBottom: compactHeader ? 6 : 12,
            transition: "padding 0.25s ease",
          }}
        >
          <SportSelector compact={compactHeader} />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Accueil minimaliste (2026-12-06, plan validé par le user) : UN rôle,
            « qu'est-ce qui se passe ce soir ? ». Dans l'ordre : en direct,
            matchs du jour choisi, meilleur combiné, Pro, mention légale.
            Retirés : carrousel des 32 équipes (déjà dans Stats), panneaux
            Prédiction ML (sa page répète cette liste) et Calendrier (devenu un
            lien au bout de la bande de dates), lignes bleue / rouge et cercle
            de mise au jeu. La glace de fond (`rink-ice`) reste. */}
        <div className="rink-ice">
          <div className="px-4 py-4 flex flex-col gap-8">

            {!isPro && features.proUpgrade && proPosition === "B" && <ProTopCard accent={accent} />}

            {/* En direct — en HAUT quand des matchs sont en cours : c'est ce
                qu'on vient voir pendant un match. Rien quand il n'y en a pas
                (2026-10-04), ni pendant le chargement ou en cas d'échec : la
                section des matchs porte déjà l'erreur et « Réessayer ». */}
            {liveGames.length > 0 && (
              <section>
                <SectionHeader
                  icon={<span className="w-2 h-2 rounded-full bg-live animate-pulse motion-reduce:animate-none" aria-hidden />}
                  title={t("home.liveNow")}
                  count={liveGames.length}
                />
                <LiveGamesRow games={liveGames} />
              </section>
            )}

            {/* Matchs du jour choisi */}
            <section>
              <SectionHeader
                title={t("home.gamesTitle")}
                collapsible={{ collapsed: gamesCollapsed, onToggle: toggleGames, showLabel: t("home.show"), hideLabel: t("home.hide") }}
                actions={!gamesCollapsed && !loading && !loadError && upcomingGames.length > 0 ? (
                  <SegmentedControl
                    label={t("home.marketLabel")}
                    value={market}
                    onChange={setMarket}
                    options={[
                      { value: "winner", label: t("home.colWinner") },
                      { value: "spread", label: t("home.colSpread") },
                    ]}
                  />
                ) : null}
              />
              {/* La bande de dates : toutes les journées qui ont des matchs,
                  la choisie en plein, et le calendrier complet au bout.
                  Visible section repliée aussi (elle ne plie pas). Hauteur
                  réservée pendant le chargement : pas de saut de mise en page. */}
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

              {gamesCollapsed ? null : loading ? (
                <div className="flex flex-col gap-2">
                  {[1, 2, 3].map((i) => <div key={i} className="h-20 icy-tile rounded-2xl animate-pulse" />)}
                </div>
              ) : loadError ? (
                /* Le bouton relance TOUT le chargement de l'accueil, matchs en
                   direct compris — d'où l'absence d'un second bouton plus bas. */
                <ErrorState error={loadError} onRetry={() => setReloadKey((k) => k + 1)} compact />
              ) : upcomingGames.length > 0 ? (
                /* Deux colonnes sur grand écran (≥ 1024 px) : une seule ligne
                   de match étirée laissait un grand vide. Pas dès 768 px : les
                   cartes y deviennent trop étroites (mesuré). Le titre du jour
                   au-dessus des cartes est parti : la bande de dates le dit. */
                <div className="grid gap-2 lg:grid-cols-2">
                  {upcomingGames.map((g) => (
                    <UpcomingGameRow key={g.id} game={g} market={market} showOdds={showOdds && !g.final} onOpenSheet={() => openGameSheet(g.id)} />
                  ))}
                </div>
              ) : (
                <EmptyState
                  message={t("home.noGames")}
                  action={<Button variant="secondary" size="sm" to="/schedule">{t("home.calendarLink")}</Button>}
                />
              )}
            </section>

            {/* Best Parlay (2026-10-04) — pour tout le monde : deux combinés
                gratuits, les autres Pro (le serveur tranche). Repliée, et sans
                aucune requête tant qu'on ne l'ouvre pas. Elle porte son propre
                `px-4`, d'où le `-mx-4`. */}
            <div className="-mx-4">
              <BestParlaySection accent={accent} date={gameDays[dayIdx]?.dateStr} />
            </div>

            {/* 2026-09-27 : pour un abonné, Meilleurs paris PUIS Value bets.
                Pour les autres, un rappel Pro compact (2026-12-06) — la carte
                Pro du haut porte l'appel principal. */}
            {isPro ? (
              <div className="-mx-4 flex flex-col gap-8">
                <LazySection minHeight={360}>
                  <BestBetsSection accent={accent} isLoading={loading} locked={false} date={gameDays[dayIdx]?.dateStr} />
                </LazySection>
                <LazySection minHeight={180}>
                  <EvSection accent={accent} />
                </LazySection>
              </div>
            ) : (
              <ProUpsell accent={accent} />
            )}

            {/* Aucun argent réel — tout en bas de la page (2026-09-28). */}
            <div className="flex justify-center">
              <p className="flex items-start gap-2 text-caption text-fg-3 max-w-[420px]">
                <Gamepad2 size={14} className="flex-shrink-0 mt-px text-action" aria-hidden />
                <span>
                  <span className="font-bold text-fg-2">{t("home.noRealMoney")}</span>{" "}
                  {t("home.noRealMoneyHint")}
                </span>
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Market selector sheet */}
      {addSheet.open && (
        <Suspense fallback={null}>
        <MarketSelectorSheet
          onClose={() => setAddSheet({ open: false })}
          preselectedSubject={
            addSheet.gameId
              ? {
                  id: addSheet.gameId,
                  type: "game",
                  name: liveGames.concat(upcomingGames).find((g) => g.id === addSheet.gameId)?.team1.abbr ?? t("home.game"),
                  logo: "",
                  subtitle: t("home.nhlGame"),
                }
              : undefined
          }
        />
        </Suspense>
      )}

      <BottomNav />
    </div>
  );
}

/** Pose les prix du livre sur les matchs, sans toucher aux probabilités du modèle. */
function applyOdds(games: DisplayGame[], events: Awaited<ReturnType<typeof fetchHockeyOdds>>): DisplayGame[] {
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
