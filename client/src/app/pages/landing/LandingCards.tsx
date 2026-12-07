/**
 * LandingCards.tsx
 *
 * Extrait de HockeyLanding.tsx le 2026-08-10.
 * Découpage mécanique : le corps du code est identique à l'original,
 * seuls les imports et les mots-clés `export` ont été ajoutés.
 */

import { weekdayShort } from "../../data/gameDay";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { IceedgeLogo } from "../../components/brand/IceedgeLogo";
import { useI18n } from "../../i18n";
import { Button, Card, CardAction, IconButton } from "../../ui";
import { BookPricePill, FairOddsPill } from "../../components/BookPricePill";
import { fetchGameMlSummary, type GameMlSummary } from "../../services/mlSummary";
import { DisplayGame } from "./landingTypes";
import { formatRecord, useTeamRecords } from "../charts/teamSpace";


// ─── Brand header (logo always returns home) ───────────────────────────────────

/**
 * En-tête de marque : le mot-clé cliquable qui ramène à l'accueil.
 *
 * Ce composant a porté un sélecteur de sport, d'où son nom ; le sous-libellé est
 * tombé le 2026-08-21 et le tennis est sorti du produit le 2026-08-24. Le nom est
 * conservé pour ne pas toucher au seul appelant sans raison.
 */
export function SportSelector({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  // `compact` (2026-09-27) : l'en-tête se réduit quand on fait défiler
  // l'accueil. La hauteur du bouton suit (44 → 28 px), et le contenu est mis à
  // l'échelle plutôt que redessiné à une autre taille : la transition reste
  // fluide et le logo ne recharge pas une autre variante d'image.
  return (
    // Un vrai lien (2026-12-06) : convention du logo qui ramène à l'accueil.
    <Link
      to="/"
      className="w-full flex items-center justify-center select-none rounded-xl"
      style={{ height: compact ? 28 : 44, transition: "height 0.25s ease" }}
      aria-label={t("common.homeAria")}
    >
      <span
        className="flex items-center gap-3"
        style={{
          transform: `scale(${compact ? 0.64 : 1})`,
          transformOrigin: "center",
          transition: "transform 0.25s ease",
        }}
      >
        {/* ARAKICE logo mark — always returns to the home page */}
        <IceedgeLogo size={44} wordmark={false} />
        <span
          className="uppercase font-bold text-fg leading-none"
          style={{
            fontFamily: "'Oswald', 'Oswald Fallback', 'Arial Narrow', sans-serif",
            fontSize: 27,
            letterSpacing: "0.2em",
          }}
        >
          ARAKICE
        </span>
      </span>
    </Link>
  );
}

// ─── Étiquette de jour d'un match ─────────────────────────────────────────────

/**
 * « Auj. », « Demain », sinon « mar. 22 sept. ».
 *
 * Lue sur `startTimeUTC` — l'INSTANT de la mise au jeu, ramené au fuseau de la
 * personne — et non sur `gameDate`, qui est le jour NHL : un match du mardi
 * 19 h ET porte déjà la date du mercredi en UTC. `gameDate` ne sert que de
 * repli, et il est découpé à la main plutôt que passé à `new Date()`, qui
 * lirait « 2026-09-22 » comme minuit UTC et pourrait reculer d'un jour.
 */
/** La journée LNH d'un match (`YYYY-MM-DD`) : `gameDate`, sinon l'instant UTC. */
export function gameIsoDay(game: DisplayGame): string | undefined {
  return game.gameDate?.slice(0, 10) || game.startTimeUTC?.slice(0, 10) || undefined;
}

function gameDayLabel(game: DisplayGame, lang: string): string | null {
  const locale = lang === "fr" ? "fr-CA" : "en-US";
  let d: Date | null = null;
  if (game.startTimeUTC) {
    const parsed = new Date(game.startTimeUTC);
    if (!Number.isNaN(parsed.getTime())) d = parsed;
  }
  if (!d && game.gameDate) {
    const [y, m, day] = game.gameDate.slice(0, 10).split("-").map(Number);
    if (y && m && day) d = new Date(y, m - 1, day);
  }
  if (!d) return null;

  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(d) - startOfDay(new Date())) / 86_400_000);
  if (days === 0) return lang === "fr" ? "Auj." : "Today";
  if (days === 1) return lang === "fr" ? "Demain" : "Tmrw";
  return d.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
}

// ─── Probabilités d'une carte de match ────────────────────────────────────────

/**
 * Ce que les deux cartes de l'accueil affichent d'un match : les deux
 * probabilités du modèle.
 *
 * ── Le badge d'edge, retiré le 2026-10-02 ───────────────────────────────────
 *
 * Il calculait un TROISIÈME edge, à lui : marge du livre non retirée, seuil
 * 8 points, côté domicile seulement, visible par tous et jusque sur les cartes
 * EN DIRECT (proba d'avant-match contre cote en direct). Décision du user : la
 * section Value bets (Pro, critère serveur `valueBets.service.ts`) est le seul
 * endroit de l'accueil qui parle d'edge.
 *
 * ── Ce bloc portait aussi l'AJOUT RAPIDE, retiré le 2026-09-20 ──────────────
 *
 * Un « + » sur la ligne de match (et son jumeau « Ajouter » sur la carte en
 * direct) inscrivait d'un geste le moneyline de l'équipe à DOMICILE, puis
 * passait au ✓ vert. Deux problèmes : rien à l'écran ne disait quelle
 * sélection venait d'être posée — on croyait ouvrir le match, on repartait
 * avec un pari — et le ✓ ne se défaisait pas depuis l'accueil, il fallait
 * aller le retirer dans le pari. « Plus de paris » reste le chemin, et il
 * montre ce qu'on choisit.
 *
 * ▶ Revenu le 2026-09-28 sous une autre forme, à la demande du user : chaque
 *   case du tableau Handicap / Vainqueur est une sélection précise (toucher =
 *   ajout, case entourée de vert ; double toucher = retrait). Les deux reproches
 *   ci-dessus y trouvent leur réponse : on voit QUELLE case est prise, et elle
 *   se défait sur place. Voir `PickCell` plus bas.
 */
/**
 * ⏸️ Probabilités du modèle MASQUÉES sur les cartes de match de l'accueil
 * (2026-09-24), jusqu'au début de la saison régulière NHL 2026-27.
 *
 * En pré-saison le modèle sort des chiffres serrés (53 % – 47 %) sur des
 * alignements qui ne sont pas ceux de la saison : affichés à côté de chaque
 * match, ils intriguent plus qu'ils n'aident. Masqué : le pourcentage des deux
 * équipes, la barre de la carte en direct et le % du O/U. Le reste de l'app
 * (page du match, meilleurs paris) n'est pas touché.
 *
 * ✔ Repassé à `true` le 2026-09-30 : la saison régulière 2026-27 a commencé
 *   le 29 septembre (heure de l'Est). Pour la prochaine pré-saison, remettre
 *   `false` vers la mi-septembre et le rallumer au premier match de saison.
 *
 * ⚠️ Le tableau Handicap / Vainqueur des matchs à venir (2026-09-27) et sa
 * barre du vainqueur (2026-09-29) affichent le % du modèle ML À LA DEMANDE de
 * l'utilisatrice : ils ne lisent PAS ce drapeau.
 * Celui-ci ne masque plus que la barre de la carte en direct.
 */
const SHOW_MODEL_PCT_ON_HOME = true;

/** « 54% », « … » tant que le paquet ML n'est pas arrivé, « — » s'il est indisponible. */
function pctLabel(pct: number | null | undefined): string {
  return pct != null ? `${pct}%` : pct === undefined ? "…" : "—";
}

function useGamePct(game: DisplayGame) {
  if (!SHOW_MODEL_PCT_ON_HOME) return { homePct: null, awayPct: null, showPct: false };
  return { homePct: game.team1.winPct, awayPct: game.team2.winPct, showPct: true };
}

// ─── Hockey live game card ─────────────────────────────────────────────────────

/**
 * Carte d'un match en direct.
 *
 * 2026-09-30 (demande du user) : plus de bouton « Plus », plus de « Parier » ;
 * sous le score, la fiche V-D-DP de la saison en cours de chaque équipe au
 * lieu du O/U ; et en bas deux boutons, Statistiques (page du match dans les
 * graphiques) et Prédiction (page de prédiction du match).
 */
export function LiveGameCard({ game }: { game: DisplayGame }) {
  const { t } = useI18n();
  const { homePct, awayPct, showPct } = useGamePct(game);
  const records = useTeamRecords();
  const matchup = `${game.team2.abbr} @ ${game.team1.abbr}`;

  // Carte = un lien étiré vers le match (2026-12-06) : focusable au clavier,
  // clic du milieu possible. Les deux boutons du bas passent AU-DESSUS du
  // lien (`relative z-[2]`) — jamais un bouton dans un élément cliquable.
  return (
    <div data-live-card className="w-[280px] flex-shrink-0">
    <Card to={`/stats/prediction/game/${game.id}`} label={t("home.openGame", { matchup })}>

      {/* Header: live badge */}
      <div className="flex items-center justify-between mb-3 gap-2">
        <span className="text-caption text-live font-semibold uppercase tracking-wide flex items-center gap-1 flex-shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-live animate-pulse motion-reduce:animate-none inline-block" aria-hidden />{game.period}
        </span>
      </div>

      {/* Teams + score */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex flex-col items-center gap-1">
          <img src={game.team1.logo} alt="" className="w-8 h-8 object-contain" />
          <span className="text-fg text-label font-bold">{game.team1.abbr}</span>
          <span className="text-fg-3 text-caption tabular-nums" title={t("chart.recordLegend")}>{formatRecord(records, game.team1.abbr)}</span>
        </div>
        <div className="flex items-center gap-2.5" aria-label={`${game.team1.abbr} ${game.team1.score} – ${game.team2.abbr} ${game.team2.score}`}>
          <span className="text-fg text-display font-bold tabular-nums">{game.team1.score}</span>
          <span className="text-fg-2 text-emphasis" aria-hidden>–</span>
          <span className="text-fg text-display font-bold tabular-nums">{game.team2.score}</span>
        </div>
        <div className="flex flex-col items-center gap-1">
          <img src={game.team2.logo} alt="" className="w-8 h-8 object-contain" />
          <span className="text-fg text-label font-bold">{game.team2.abbr}</span>
          <span className="text-fg-3 text-caption tabular-nums" title={t("chart.recordLegend")}>{formatRecord(records, game.team2.abbr)}</span>
        </div>
      </div>

      {/* Model probability bar */}
      {showPct && <div className="flex items-center gap-2 mb-2">
        <span className="text-caption font-bold w-7 flex-shrink-0 text-action">{pctLabel(homePct)}</span>
        <div className="flex-1 bg-page rounded-full h-1 overflow-hidden flex">
          <div className="h-full rounded-l-full transition-all duration-500 bg-action" style={{ width: `${homePct ?? 0}%` }} />
          <div className="h-full bg-surface-2 flex-1" />
        </div>
        <span className="text-fg-2 text-caption font-bold w-7 text-right flex-shrink-0">{pctLabel(awayPct)}</span>
      </div>}

      {/* Ligne des vrais prix — seulement quand le livre en propose.
          Les pastilles ouvrent la fiche du livre : au-dessus du lien. */}
      {game.bookHome && game.bookAway ? (
        <CardAction className="flex items-center justify-between mt-2 pt-2 border-t border-line">
          {/* Match EN DIRECT : pas de cote minimale, notre % est d'avant-match. */}
          <BookPricePill price={game.bookHome} ticket={{
            match: matchup, when: game.period ?? null,
            market: t("handoff.mktWinner"), selection: t("home.evWinnerShort", { team: game.team1.abbr }),
          }} />
          <span className="text-caption text-fg-2">{t("common.moneyline")}</span>
          <BookPricePill price={game.bookAway} ticket={{
            match: matchup, when: game.period ?? null,
            market: t("handoff.mktWinner"), selection: t("home.evWinnerShort", { team: game.team2.abbr }),
          }} />
        </CardAction>
      ) : showPct && homePct != null && awayPct != null ? (
        /* Pas de prix du livre : la cote juste du modèle, en gris (2026-10-02). */
        <div className="flex items-center justify-between mt-2 pt-2 border-t border-line">
          <FairOddsPill pct={homePct} title={t("home.oddsFairHint")} />
          <span className="text-caption text-fg-2">{t("common.moneyline")}</span>
          <FairOddsPill pct={awayPct} title={t("home.oddsFairHint")} />
        </div>
      ) : null}

      {/* Statistiques · Prédiction du match — deux vrais liens. */}
      <CardAction className="grid grid-cols-2 gap-2 mt-2">
        <Button variant="secondary" size="sm" to={`/stats/chart/game/${game.id}`}>
          {t("home.teamStats")}
        </Button>
        <Button variant="secondary" size="sm" to={`/stats/prediction/game/${game.id}`}>
          {t("home.teamPrediction")}
        </Button>
      </CardAction>
    </Card>
    </div>
  );
}

/**
 * La rangée « En direct » (2026-09-30) : un vrai conteneur défilant, au doigt
 * et avec les mêmes flèches que le bandeau des équipes (`.jersey-arrow`). Elle
 * remplace le défilement automatique en boucle, qui dupliquait les cartes —
 * avec deux matchs en direct on voyait quatre cartes. Chaque flèche avance
 * d'une carte ; l'aimantation (`scroll-snap`) garde une carte bien cadrée.
 */
export function LiveGamesRow({ games }: { games: DisplayGame[] }) {
  const { t } = useI18n();
  const viewport = useRef<HTMLDivElement>(null);
  const go = (dir: -1 | 1) => {
    const el = viewport.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>("[data-live-card]");
    el.scrollBy({ left: dir * ((card?.offsetWidth ?? 280) + 12), behavior: "smooth" });
  };
  return (
    <div className="live-carousel -mx-4">
      <div ref={viewport} className="live-viewport">
        <div className="live-track">
          {games.map((g) => <LiveGameCard key={g.id} game={g} />)}
        </div>
      </div>
      {games.length > 1 && (
        <>
          <button type="button" className="jersey-arrow jersey-arrow--prev" aria-label={t("home.livePrev")} onClick={() => go(-1)}>
            <span className="jersey-arrow-dot"><ChevronLeft size={16} /></span>
          </button>
          <button type="button" className="jersey-arrow jersey-arrow--next" aria-label={t("home.liveNext")} onClick={() => go(1)}>
            <span className="jersey-arrow-dot"><ChevronRight size={16} /></span>
          </button>
        </>
      )}
    </div>
  );
}

// ─── Hockey upcoming game row ──────────────────────────────────────────────────

/**
 * Chiffres du MODÈLE ML d'un match pour le tableau de la ligne : vainqueur et
 * handicap ±1.5, lus dans le RÉSUMÉ ML (`GET /predict/summary?ids=…`, par lots
 * — tiré par le serveur du paquet ML du match, celui que rouvre la page du
 * match ; 5 min côté client, 25 s en direct). PERF_PLAN.md P1.1.
 *
 * Chaque paire totalise 100 % PAR CONSTRUCTION : on lit un seul côté et on
 * prend le complément (pas de push sur une demi-ligne, pas de nul au
 * moneyline). `undefined` = en cours, `null` = modèle indisponible.
 *
 * `enabled` (2026-09-29) : le calendrier ne le lève qu'à l'approche du
 * viewport. Une semaine y compte ~50 matchs, et `predictLimiter` plafonne la
 * route à 60 requêtes/min par compte en prod — tout demander d'un coup
 * ferait tomber les derniers en 429.
 */
interface HomeMl {
  homeWin: number | null;
  /** P(domicile −1.5) et P(visiteur −1.5). */
  homeMinus: number | null;
  awayMinus: number | null;
}
export function useGameMl(gameId: string, enabled = true): HomeMl | null | undefined {
  // PERF_PLAN.md P1.1 : le RÉSUMÉ du match (3 chiffres, par lots), plus le
  // paquet complet (~171 ko par match). Voir `services/mlSummary.ts`.
  const [summary, setSummary] = useState<GameMlSummary | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setSummary(undefined);
    fetchGameMlSummary(gameId).then((s) => { if (alive) setSummary(s); });
    return () => { alive = false; };
  }, [gameId, enabled]);
  if (summary === undefined) return undefined;
  if (summary === null) return null;
  const r = (v: number | null) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
  return { homeWin: r(summary.homeWin), homeMinus: r(summary.homeMinus), awayMinus: r(summary.awayMinus) };
}

/** Un % du modèle ML (violet, comme partout où l'app montre le ML). */
function MlPct({ value, loading }: { value: number | null; loading: boolean }) {
  return (
    <span className="text-caption font-bold tabular-nums w-[30px] text-right flex-shrink-0 text-ml">
      {loading ? "…" : value != null ? `${value}%` : "—"}
    </span>
  );
}

// ─── Barre moneyline du modèle (2026-09-29) ──────────────────────────────────

/** Le bleu pâle de l'app (accent), le même que les onglets et les liens. */
const ML_BAR_BLUE = "var(--ui-action)";

/**
 * Le vainqueur prédit, en un trait. Une ligne fine, sans chiffre : seule la
 * part de la FAVORITE est peinte en bleu pâle, et elle part de son côté —
 * à gauche pour le visiteur (l'équipe du haut), à droite pour le domicile.
 * Décisions du user (2026-09-29) : pas les couleurs des clubs, pas de % aux
 * bouts — les chiffres sont déjà dans le tableau.
 *
 * Deux formes :
 *   - trait fin (défaut), glissé sous l'heure dans le calendrier ;
 *   - `band` (2026-09-30) : bandeau pleine largeur en haut de la carte d'un
 *     match de l'accueil, posé DERRIÈRE la rangée d'en-tête du tableau
 *     (« Handicap · Vainqueur ») — la carte ne grandit pas. Sans arrondi : la
 *     carte, en `overflow-hidden`, lui donne ses coins. Son fond non rempli
 *     est un gris clair et non sombre, pour que les libellés foncés posés
 *     dessus se lisent aussi bien sur le gris que sur le bleu.
 *
 * `awayPct` est une probabilité du modèle ML (0–100). Sans elle (modèle
 * indisponible), rien — jamais de 50/50 de repli.
 */
export function MoneylineBar({ awayPct, loading, awayAbbr, homeAbbr, band = false, className = "" }: {
  awayPct: number | null;
  loading: boolean;
  awayAbbr: string;
  homeAbbr: string;
  band?: boolean;
  className?: string;
}) {
  // Sans probabilité : rien — jamais de 50/50 de repli. Le bandeau garde
  // pourtant son fond, sur lequel sont écrits les libellés de l'en-tête.
  if (!loading && awayPct == null) return band ? <div className="absolute inset-x-0 top-0 h-5 bg-white/40" aria-hidden /> : null;
  const away = awayPct ?? 50;
  const awayFav = away > 50;
  const fav = awayFav ? away : 100 - away;
  return (
    <div
      className={`${band ? "absolute inset-x-0 top-0 h-5 bg-white/40" : "relative h-[3px] rounded-full bg-white/10"} overflow-hidden${loading ? " animate-pulse" : ""} ${className}`}
      role={loading ? undefined : "img"}
      aria-label={loading ? undefined : `ML : ${awayAbbr} ${away}% – ${homeAbbr} ${100 - away}%`}
      title={loading ? undefined : `${awayAbbr} ${away}% · ${homeAbbr} ${100 - away}%`}
    >
      {!loading && (
        <div
          className={`absolute inset-y-0 transition-[width] duration-500${band ? "" : " rounded-full"}`}
          style={{ width: `${fav}%`, background: ML_BAR_BLUE, [awayFav ? "left" : "right"]: 0 }}
        />
      )}
    </div>
  );
}

// ─── Ligne d'un match à venir ─────────────────────────────────────────────────

/**
 * Le tableau Handicap / Vainqueur est en LECTURE SEULE depuis le 2026-12-06
 * (décision du user, audit UX de l'accueil, option B).
 *
 * Avant, chaque case ajoutait un pari au coupon au toucher (2026-09-28/29),
 * alors que toucher le reste de la carte ouvrait le match : deux actions
 * superposées, rien à l'écran ne disait que les cases étaient des boutons, et
 * un toucher à côté changeait de page. Désormais :
 *   - toute la carte = un lien vers la page du match (lien étiré) ;
 *   - ajouter un pari = le bouton « + » explicite, qui ouvre le sélecteur de
 *     marché déjà préréglé sur ce match (il montre ce qu'on choisit et
 *     confirme l'ajout).
 */
function Cell({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-1.5">{children}</div>;
}

/** Le marché affiché sur les cartes de l'accueil (commutateur au-dessus de la liste). */
export type HomeMarket = "winner" | "spread";

export function UpcomingGameRow({ game, onOpenSheet, showOdds = true, market = "winner" }: {
  game: DisplayGame; onOpenSheet: () => void;
  /** `false` : pas de cote (match à plus de 2 jours, décision du user 2026-10-02). */
  showOdds?: boolean;
  /**
   * UN marché à la fois (2026-12-06, accueil minimaliste) : 4 chiffres par
   * carte au lieu de 8. Le commutateur « Vainqueur | Handicap » est au-dessus
   * de la liste ; la page du match garde tous les marchés.
   */
  market?: HomeMarket;
}) {
  const { t, lang } = useI18n();
  const ml = useGameMl(game.id);
  const mlLoading = ml === undefined;
  // Le jour de semaine, toujours : le titre de la journée est au-dessus, mais
  // une carte doit se lire seule (capture d'écran, défilement rapide).
  const day = weekdayShort(gameIsoDay(game), lang) || gameDayLabel(game, lang);
  const matchup = `${game.team2.abbr} @ ${game.team1.abbr}`;

  // ── Qui porte le −1.5 ? ──────────────────────────────────────────────────
  // D'abord le livre (c'est la ligne réellement proposée, et sa cote doit
  // aller avec), puis le modèle ML, puis la cote du vainqueur, puis domicile.
  const spread = game.bookSpread;
  const homeFav =
    spread?.home ? spread.home.point < 0
    : spread?.away ? spread.away.point > 0
    : ml?.homeWin != null ? ml.homeWin >= 50
    : game.bookHome && game.bookAway ? game.bookHome <= game.bookAway
    : true;

  // Vainqueur : le visiteur est le complément exact du domicile.
  const winHome = ml?.homeWin ?? null;
  const winAway = winHome == null ? null : 100 - winHome;
  // Handicap : le favori à −1.5, l'autre à +1.5 = complément du −1.5 adverse.
  const favMinus = homeFav ? ml?.homeMinus ?? null : ml?.awayMinus ?? null;
  const plHome = homeFav ? favMinus : favMinus == null ? null : 100 - favMinus;
  const plAway = homeFav ? (favMinus == null ? null : 100 - favMinus) : favMinus;
  const lineHome = homeFav ? -1.5 : 1.5;
  const lineAway = -lineHome;
  // La cote du livre n'accompagne que SA ligne.
  const priceHome = spread?.home && spread.home.point === lineHome ? spread.home.price : undefined;
  const priceAway = spread?.away && spread.away.point === lineAway ? spread.away.price : undefined;

  const teamRow = (
    side: { logo: string; abbr: string; score?: number },
    isHome: boolean,
    line: number, pl: number | null, plPrice: number | undefined,
    win: number | null, winPrice: number | undefined,
  ) => (
    <>
      {/* `shrink-0` + pas d'ellipse : une abréviation fait 3 lettres, elle ne
          doit jamais être coupée (à 390 px elle tombait à « M… », puis à rien). */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Sous 400 px de large, le logo cède sa place : sans lui le tableau
            passait SOUS la colonne de l'heure (mesuré à 360 et 390 px). */}
        <img src={side.logo} alt="" className="w-5 h-5 object-contain flex-shrink-0 max-[399px]:hidden" />
        {/* « @ » devant l'équipe à domicile : la convention des affiches
            (« MTL @ TOR »), lisible sans infobulle — remplace le « H ». */}
        <span className="text-fg text-label font-semibold whitespace-nowrap">
          {isHome && <span className="text-fg-3 font-bold mr-0.5" title={t("home.homeTeam")}>@</span>}
          {side.abbr}
        </span>
        {/* Match terminé (hier) ou en cours (2026-12-07) : le score à côté de l'équipe. */}
        {(game.final || game.live) && side.score != null && (
          <span className="text-fg text-label font-bold tabular-nums ml-1 flex-shrink-0">{side.score}</span>
        )}
      </div>
      {/* Handicap */}
      {market === "spread" && <Cell>
        <span className="text-fg-2 text-caption font-semibold tabular-nums w-[26px] flex-shrink-0">
          {line > 0 ? "+1.5" : "−1.5"}
        </span>
        <MlPct value={pl} loading={mlLoading} />
        {showOdds && (plPrice != null
          ? <BookPricePill price={plPrice} link={false} />
          : <FairOddsPill pct={pl} title={t("home.oddsFairHint")} reserve />)}
      </Cell>}
      {/* Vainqueur */}
      {market === "winner" && <Cell>
        <MlPct value={win} loading={mlLoading} />
        {showOdds && (winPrice != null
          ? <BookPricePill price={winPrice} link={false} />
          : <FairOddsPill pct={win} title={t("home.oddsFairHint")} reserve />)}
      </Cell>}
    </>
  );

  return (
    <Card
      to={`/stats/prediction/game/${game.id}`}
      label={t("home.openGame", { matchup })}
      padding="none"
      className="overflow-hidden"
    >
      {/* Le vainqueur prédit : bandeau pleine largeur derrière la rangée
          d'en-tête du tableau (demande du user, 2026-09-30), visiteur à
          gauche, domicile à droite — le même ordre que le tableau. */}
      <MoneylineBar band awayPct={winAway} loading={mlLoading} awayAbbr={game.team2.abbr} homeAbbr={game.team1.abbr} />

      <div className="relative flex items-stretch gap-3 px-3.5 pb-3.5">

        {/* Colonne date + heure + « + ».
            La date manquait : la section de l'accueil peut porter les matchs
            de demain ou d'après-demain, et « 19:00 » seul ne dit pas lequel. */}
        <div className="flex flex-col items-center justify-center gap-0.5 min-w-[44px] flex-shrink-0 pt-6">
          {day && <span className="text-fg-2 text-caption whitespace-nowrap">{day}</span>}
          {game.final ? (
            <span className="text-label font-bold uppercase text-action">{t("home.final")}</span>
          ) : game.live ? (
            /* En cours (2026-12-07) : ni heure ni « + » — on ne parie plus
               avant la mise au jeu ; la période remplace l'heure. */
            <>
              <span className="text-caption font-bold uppercase text-live flex items-center gap-1 whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-live animate-pulse motion-reduce:animate-none" aria-hidden />
                {t("common.live")}
              </span>
              {game.period && <span className="text-fg-2 text-caption tabular-nums whitespace-nowrap">{game.period}</span>}
            </>
          ) : (
            <>
              <span className="text-label font-semibold text-action">{game.time}</span>
              <span className="text-fg-2 text-caption">{t("common.et")}</span>
              {/* Ajouter un pari : visible sur tous les écrans (« Plus de
                  paris » était masqué sur téléphone). Au-dessus du lien. */}
              <CardAction className="mt-1">
                <IconButton
                  label={t("home.addBet", { matchup })}
                  icon={<Plus size={14} strokeWidth={3} />}
                  variant="action"
                  size="sm"
                  onClick={onOpenSheet}
                />
              </CardAction>
            </>
          )}
        </div>

        {/* Équipes + tableau Handicap / Vainqueur (2026-09-27), collé à droite.
            Chaque case = le % du modèle ML (violet) + la cote du livre quand il
            la propose. Lecture seule : voir le commentaire au-dessus de `Cell`. */}
        {/* Un seul marché affiché : les équipes à gauche (près de l'heure),
            les chiffres à droite — plus de vide au milieu de la carte. */}
        <div className="flex-1 min-w-0">
        <div
          className="grid w-full items-center gap-x-3 sm:gap-x-4 gap-y-2"
          style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}
        >
          {/* Rangée d'en-tête = la hauteur du bandeau (h-5), libellés foncés
              pour se lire sur le bleu pâle comme sur le gris du bandeau
              (décor fixe, indépendant du thème). */}
          <span className="h-5" />
          <span className="h-5 flex items-center text-[#0b1f2a] text-caption font-bold">
            {market === "spread" ? t("home.colSpread") : t("home.colWinner")}
          </span>
          {/* Visiteur TOUJOURS en haut, domicile en bas (demande du user,
              2026-09-29) — l'ordre de toute l'app. */}
          {teamRow(game.team2, false, lineAway, plAway, priceAway, winAway, game.bookAway)}
          {teamRow(game.team1, true, lineHome, plHome, priceHome, winHome, game.bookHome)}
        </div>
        </div>

        {/* Repère « ouvre une page » : la convention des listes cliquables. */}
        {/* Masqué sur téléphone : la place y manque, et toute la carte reste un lien. */}
        <div className="hidden sm:flex items-center pt-6 flex-shrink-0" aria-hidden>
          <ChevronRight size={16} className="text-fg-3" />
        </div>
      </div>
    </Card>
  );
}
