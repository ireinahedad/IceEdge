/**
 * SchedulePage — calendrier des matchs de la saison NHL.
 *
 * Deux niveaux de sélection :
 *   1. Mois  (flèches ‹ ›) — borné à la fenêtre de saison de l'API.
 *   2. Semaine (pastilles `ChipTabs` sous le mois, « 1–7 déc. »). On ne charge
 *      QUE la semaine sélectionnée (lazy), pas tout le mois d'un coup.
 * « Aujourd'hui » ramène au mois et à la semaine en cours (2026-12-07).
 *
 * Refonte UX du 2026-12-07 (décisions du user) :
 *   - la carte d'un match est CELLE de l'accueil (`UpcomingGameRow`) : une
 *     seule carte de match dans toute l'app (décision du 2026-12-06). L'ancienne
 *     `GameRow` du calendrier (fiche V-D-DP, accroches, puce du meilleur pari)
 *     est retirée, et avec elle les requêtes `/standings` et `/predict/best-bets`.
 *     La carte est un vrai lien (clic du milieu, « ouvrir dans un onglet ») ;
 *     son « + » ouvre le sélecteur de marché, comme sur l'accueil ;
 *   - en-tête `PageHeader` ; le retour revient à l'historique, sinon à l'onglet
 *     Prédiction, qui s'allume sur /schedule (`BottomNav`) ;
 *   - ≥ 1024 px : les cartes d'une journée en 2 colonnes, comme l'accueil.
 *
 * Bornes/mois par défaut ancrés à la date réelle de l'API (getScheduleAnchor),
 * pas à l'horloge locale.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { BottomNav } from "../components/BottomNav";
import { nhlApiService } from "../services/nhlApiService";
import type { NHLGame } from "../types/bet";
import type { OddsEvent } from "../services/oddsApiService";
import { fetchHockeyOdds } from "../services/gameOdds";
import { useI18n } from "../i18n";
import { ErrorState } from "../components/ErrorState";
import { Button, ChipTabs, EmptyState, IconButton, PageHeader, SectionHeader } from "../ui";
import { UpcomingGameRow } from "./landing/LandingCards";
import { toDisplayGameBase } from "./landing/landingTypes";
import { applyOdds } from "./landing/useGameSlate";

// La feuille « ajouter un pari » ne se charge qu'au premier « + » (comme sur
// l'accueil, `GamesBoard`).
const MarketSelectorSheet = lazy(() =>
  import("../components/MarketSelectorSheet").then((m) => ({ default: m.MarketSelectorSheet })));

// ── Helpers de dates ('YYYY-MM-DD', heure locale) ────────────────────────────
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const isoLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDaysLocal = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + n);
  return isoLocal(d);
};
const dowMon = (date: string) => (new Date(`${date}T00:00:00`).getDay() + 6) % 7; // 0 = lundi
const monthIndex = (y: number, m: number) => y * 12 + m;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const todayIso = () => new Date().toISOString().slice(0, 10);
const safeDate = (d: string) => (isoDate.test(d) ? d : todayIso());
const fromIdx = (idx: number): YM => ({ y: Math.floor(idx / 12), m: ((idx % 12) + 12) % 12 });

type YM = { y: number; m: number };
type Bounds = { first: YM; last: YM };
type Week = { start: string; end: string };

function monthOf(date: string): YM {
  const [y, m] = safeDate(date).split("-").map(Number);
  return { y, m: m - 1 };
}

// Fenêtre de navigation : ~1 an de chaque côté de l'ancre (élargie ensuite si la
// saison réelle déborde), pour atteindre librement n'importe quel mois.
const MONTHS_EACH_SIDE = 12;
function windowAround(date: string): Bounds {
  const { y, m } = monthOf(date);
  const c = monthIndex(y, m);
  return { first: fromIdx(c - MONTHS_EACH_SIDE), last: fromIdx(c + MONTHS_EACH_SIDE) };
}

/** Mois d'ouverture : le mois de `date`, sauf en intersaison (juil.–sept.) où
 *  l'on saute au coup d'envoi (octobre) pour tomber sur des matchs. */
function defaultMonth(date: string, b: Bounds): YM {
  const { y, m } = monthOf(date);
  const target = m >= 6 && m <= 8 ? monthIndex(y, 9) : monthIndex(y, m);
  return clampCursor(target, b);
}

const clampCursor = (idx: number, b: Bounds): YM => {
  const min = monthIndex(b.first.y, b.first.m);
  const max = monthIndex(b.last.y, b.last.m);
  return fromIdx(Math.min(Math.max(idx, min), max));
};

/** Découpe un mois en semaines (lundi→dimanche), 1re/dernière tronquées au mois. */
function buildWeeks(y: number, m: number): Week[] {
  const last = iso(y, m, new Date(y, m + 1, 0).getDate());
  const weeks: Week[] = [];
  let s = iso(y, m, 1);
  while (s <= last) {
    let e = addDaysLocal(s, 6 - dowMon(s)); // dimanche de cette semaine
    if (e > last) e = last;
    weeks.push({ start: s, end: e });
    s = addDaysLocal(e, 1);
  }
  return weeks;
}

/**
 * Où en était le lecteur dans le calendrier : le mois affiché et la semaine
 * qu'il a CHOISIE (demande du user, 2026-10-06). Gardé dans `sessionStorage`,
 * comme l'onglet des Statistiques : en revenant d'un match — bouton Retour,
 * barre du bas — on retombe sur la même page du calendrier au lieu de la
 * semaine en cours. Partagé entre la page Calendrier et l'onglet « Par match »
 * des Statistiques, qui montrent le même `ScheduleContent`.
 *
 * `week` n'est posée que par un CHOIX (toucher une semaine, ou la restauration
 * elle-même), jamais par la semaine par défaut : sinon l'ancre de l'API, qui
 * arrive après le premier rendu, ne pourrait plus corriger le défaut.
 *
 * `sessionStorage` lève dans un onglet privé verrouillé : on retombe alors sur
 * le comportement d'avant, sans erreur.
 */
const NAV_KEY = "iceedge.schedule.nav";
type SavedNav = { y: number; m: number; week: string | null };
function readNav(): SavedNav | null {
  try {
    const raw = sessionStorage.getItem(NAV_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!Number.isInteger(v?.y) || !Number.isInteger(v?.m) || v.m < 0 || v.m > 11) return null;
    return { y: v.y, m: v.m, week: typeof v.week === "string" && isoDate.test(v.week) ? v.week : null };
  } catch { return null; }
}
function writeNav(nav: SavedNav) {
  try { sessionStorage.setItem(NAV_KEY, JSON.stringify(nav)); } catch { /* stockage indisponible */ }
}

export function SchedulePage() {
  const navigate = useNavigate();
  const { t } = useI18n();

  // Retour : la page d'avant, ou l'onglet Prédiction si le Calendrier a été
  // ouvert directement (`idx` 0 = première page de l'app), décision du user
  // du 2026-12-07 — avant, `navigate(-1)` faisait sortir de l'app.
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate("/stats");
  };

  return (
    <div className="flex flex-col min-h-screen bg-page pb-[calc(6rem+env(safe-area-inset-bottom,0px))] max-w-[430px] md:max-w-5xl mx-auto w-full">
      <PageHeader
        title={t("schedule.title")}
        subtitle={t("schedule.subtitle")}
        back={{ label: t("common.back"), onClick: goBack }}
      />
      <main className="flex-1 px-4 pt-2 pb-4">
        <ScheduleContent />
      </main>
      <BottomNav />
    </div>
  );
}

/** Nombre de jours entre deux dates `YYYY-MM-DD` (b − a). */
const dayDiff = (a: string, b: string) =>
  Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / 86_400_000);

/**
 * ScheduleContent — sélecteur mois/semaine + matchs de la semaine choisie.
 * N'est plus exporté (2026-12-07) : l'onglet « Par match » des statistiques,
 * qui l'embarquait, ne l'utilise plus.
 */
function ScheduleContent() {
  const { t, lang } = useI18n();
  const locale = lang === "fr" ? "fr-FR" : "en-US";

  // Lu UNE fois au montage : la page reprend là où le lecteur l'avait laissée.
  const [saved] = useState<SavedNav | null>(readNav);
  const [anchor, setAnchor] = useState<string>(() => todayIso());
  const [bounds, setBounds] = useState<Bounds>(() => {
    const b = windowAround(todayIso());
    // Un mois restauré hors de la fenêtre par défaut l'élargit (saison longue).
    if (saved) {
      const c = monthIndex(saved.y, saved.m);
      if (c < monthIndex(b.first.y, b.first.m)) b.first = { y: saved.y, m: saved.m };
      if (c > monthIndex(b.last.y, b.last.m)) b.last = { y: saved.y, m: saved.m };
    }
    return b;
  });
  const [cursor, setCursor] = useState<YM>(() =>
    saved ? { y: saved.y, m: saved.m } : defaultMonth(todayIso(), windowAround(todayIso())));
  const [week, setWeek] = useState<Week | null>(null);
  /** Semaine CHOISIE (restaurée ou touchée) ; `null` = semaine par défaut. */
  const pinnedWeek = useRef<string | null>(saved?.week ?? null);
  /** Le mois vient d'une restauration : l'ancre de l'API ne doit pas l'écraser. */
  const restoredMonth = useRef(saved != null);

  const [games, setGames] = useState<NHLGame[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  // Rejouer le chargement de la semaine sans changer de semaine : incrémenter
  // ce compteur relance l'effet ci-dessous. C'est ce que « Réessayer » fait.
  const [reloadKey, setReloadKey] = useState(0);
  /** Match dont le « + » a ouvert le sélecteur de marché. */
  const [sheetGameId, setSheetGameId] = useState<string | null>(null);
  // Prix du livre : le même cache que l'accueil (`fetchHockeyOdds`), donc les
  // mêmes chiffres sur la même carte, sans appel de plus si l'accueil a été vu.
  const [oddsEvents, setOddsEvents] = useState<OddsEvent[]>([]);
  useEffect(() => {
    let alive = true;
    fetchHockeyOdds().then((events) => { if (alive && events.length) setOddsEvents(events); });
    return () => { alive = false; };
  }, []);

  const weeks = useMemo(() => buildWeeks(cursor.y, cursor.m), [cursor.y, cursor.m]);

  const minIdx = monthIndex(bounds.first.y, bounds.first.m);
  const maxIdx = monthIndex(bounds.last.y, bounds.last.m);
  const curIdx = monthIndex(cursor.y, cursor.m);

  // 1) Ancre le calendrier sur la date/saison réelles de l'API (une fois).
  useEffect(() => {
    let alive = true;
    nhlApiService
      .getScheduleAnchor()
      .then((a) => {
        if (!alive || !a?.today) return;
        const at = safeDate(a.today);
        const b = windowAround(at);
        if (isoDate.test(a.seasonStart)) {
          const s = monthOf(a.seasonStart);
          if (monthIndex(s.y, s.m) < monthIndex(b.first.y, b.first.m)) b.first = s;
        }
        if (isoDate.test(a.seasonEnd)) {
          const e = monthOf(a.seasonEnd);
          if (monthIndex(e.y, e.m) > monthIndex(b.last.y, b.last.m)) b.last = e;
        }
        setAnchor(at);
        setBounds(b);
        // Mois restauré : on le garde (borné à la vraie saison) au lieu de
        // revenir au mois du jour.
        if (restoredMonth.current) setCursor((c) => clampCursor(monthIndex(c.y, c.m), b));
        else setCursor(defaultMonth(at, b));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // 2) À chaque changement de mois (ou d'ancre), sélectionne une semaine par
  //    défaut : celle qui contient l'ancre si le mois correspond, sinon la 1re.
  useEffect(() => {
    const ws = buildWeeks(cursor.y, cursor.m);
    // Une semaine choisie dans CE mois l'emporte sur le défaut ; changer de
    // mois l'oublie.
    const pinned = pinnedWeek.current ? ws.find((w) => w.start === pinnedWeek.current) : undefined;
    if (pinned) { setWeek(pinned); return; }
    pinnedWeek.current = null;
    const inMonth = anchor >= ws[0].start && anchor <= ws[ws.length - 1].end;
    setWeek((inMonth && ws.find((w) => anchor >= w.start && anchor <= w.end)) || ws[0]);
  }, [cursor.y, cursor.m, anchor]);

  // Mémorise le mois affiché et la semaine choisie — seulement une fois que le
  // lecteur a navigué (ou qu'on a restauré sa navigation). Sans ça, la simple
  // visite figerait le mois du jour, et la page resterait sur un mois périmé
  // à la visite suivante.
  useEffect(() => {
    if (!restoredMonth.current && !pinnedWeek.current) return;
    writeNav({ y: cursor.y, m: cursor.m, week: pinnedWeek.current });
  }, [cursor.y, cursor.m, week?.start]);

  const pickWeek = (w: Week) => {
    pinnedWeek.current = w.start;
    setWeek(w);
  };

  // 3) Charge UNIQUEMENT la semaine sélectionnée.
  useEffect(() => {
    if (!week) return;
    let alive = true;
    setLoading(true);
    setError(null);
    nhlApiService
      .getGamesRange(week.start, week.end)
      .then((g) => alive && setGames(g))
      .catch((err) => alive && setError(err ?? new Error("schedule load failed")))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [week?.start, week?.end, reloadKey]);

  // Les matchs de la semaine, journée par journée, déjà sous la forme de la
  // carte de l'accueil (avec les prix du livre quand il les a).
  const byDay = useMemo(() => {
    const display = new Map(applyOdds(games.map((g) => toDisplayGameBase(g)), oddsEvents).map((d) => [d.id, d]));
    const map = new Map<string, typeof games>();
    for (const g of games) {
      if (!map.has(g.gameDate)) map.set(g.gameDate, []);
      map.get(g.gameDate)!.push(g);
    }
    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, list]) => [date, list.map((g) => display.get(g.id)!)] as const);
  }, [games, oddsEvents]);

  const monthLabel = new Date(cursor.y, cursor.m, 1).toLocaleDateString(locale, {
    month: "long",
    year: "numeric",
  });
  /** « 1–7 déc. » / « Dec 1–7 » : la pastille dit toute la semaine, pas son 1er jour. */
  const weekLabel = (w: Week) => {
    const d1 = new Date(`${w.start}T00:00:00`);
    const d2 = new Date(`${w.end}T00:00:00`);
    const mon = d1.toLocaleDateString(locale, { month: "short" });
    const range = w.start === w.end ? `${d1.getDate()}` : `${d1.getDate()}–${d2.getDate()}`;
    return lang === "fr" ? `${range} ${mon}` : `${mon} ${range}`;
  };

  const stepMonth = (delta: number) => {
    // Le lecteur a choisi un mois : l'ancre de l'API, si elle arrive après,
    // ne doit pas le ramener au mois du jour.
    restoredMonth.current = true;
    setCursor(clampCursor(curIdx + delta, bounds));
  };

  // « Aujourd'hui » (2026-12-07, décision du user) : le mois et la semaine de
  // l'ancre. Caché quand on y est déjà. La semaine est ÉPINGLÉE avant de
  // changer de mois, sinon l'effet 2) choisirait la 1re semaine du mois.
  const onThisWeek = week != null && anchor >= week.start && anchor <= week.end;
  const goToday = () => {
    const target = clampCursor(monthIndex(monthOf(anchor).y, monthOf(anchor).m), bounds);
    const w = buildWeeks(target.y, target.m).find((x) => anchor >= x.start && anchor <= x.end);
    restoredMonth.current = true;
    pinnedWeek.current = w?.start ?? null;
    setCursor(target);
    if (w) setWeek(w);
  };

  // Cotes : jusqu'à J+2 seulement (demande du user, 2026-10-02, comme
  // l'accueil) ; un match terminé ou en cours n'en montre jamais.
  const oddsFor = (date: string) => {
    const d = dayDiff(anchor, date);
    return d >= -1 && d <= 2;
  };
  const sheetGame = sheetGameId ? byDay.flatMap(([, list]) => list).find((g) => g.id === sheetGameId) : undefined;

  return (
    <div className="flex flex-col">
      {/* Mois : ‹ Décembre 2026 › … Aujourd'hui */}
      <div className="flex items-center gap-1">
        <IconButton
          label={t("common.prevMonth")}
          icon={<ChevronLeft size={18} />}
          onClick={() => stepMonth(-1)}
          disabled={curIdx <= minIdx}
        />
        <h2 className="font-title text-fg text-emphasis font-bold uppercase tracking-wide min-w-[9.5rem] text-center" aria-live="polite">
          {monthLabel}
        </h2>
        <IconButton
          label={t("common.nextMonth")}
          icon={<ChevronRight size={18} />}
          onClick={() => stepMonth(1)}
          disabled={curIdx >= maxIdx}
        />
        {!onThisWeek && (
          <Button variant="secondary" size="sm" className="ml-auto" onClick={goToday} title={t("schedule.todayHint")}>
            {t("schedule.today")}
          </Button>
        )}
      </div>

      {/* Semaines du mois */}
      <ChipTabs
        className="mt-2"
        label={t("schedule.weekPicker")}
        value={week?.start ?? ""}
        onChange={(start) => { const w = weeks.find((x) => x.start === start); if (w) pickWeek(w); }}
        options={weeks.map((w) => ({ value: w.start, label: weekLabel(w) }))}
      />

      {/* Matchs de la semaine sélectionnée */}
      <div className="mt-4">
        {loading ? (
          <div className="grid gap-2 lg:grid-cols-2" aria-busy="true">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-20 icy-tile rounded-2xl animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <ErrorState
            error={error}
            title={t("schedule.error")}
            onRetry={() => setReloadKey((k) => k + 1)}
          />
        ) : byDay.length === 0 ? (
          <EmptyState
            message={t("schedule.noGames")}
            action={!onThisWeek ? <Button variant="secondary" size="sm" onClick={goToday}>{t("schedule.today")}</Button> : undefined}
          />
        ) : (
          <div className="flex flex-col gap-5">
            {byDay.map(([date, dayGames]) => (
              <section key={date}>
                <SectionHeader
                  as="h3"
                  count={dayGames.length}
                  title={new Date(`${date}T00:00:00`).toLocaleDateString(locale, {
                    weekday: "long",
                    day: "numeric",
                    month: "short",
                  })}
                />
                {/* 2 colonnes ≥ 1024 px, comme l'accueil (GamesBoard). */}
                <div className="grid gap-2 lg:grid-cols-2">
                  {dayGames.map((g) => (
                    <UpcomingGameRow
                      key={g.id}
                      game={g}
                      showOdds={oddsFor(date) && !g.final && !g.live}
                      onOpenSheet={() => setSheetGameId(g.id)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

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
    </div>
  );
}
