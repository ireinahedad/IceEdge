/**
 * PickemSection.tsx — « Votes du jour » dans Communauté › Chat.
 * NEWS_CONSENSUS_PLAN.md, F3 : le remplaçant de #pickems, avec les vrais
 * utilisateurs.
 *
 * Une section dépliable et COMPACTE (demande du user, 2026-10-24) : une ligne de
 * résumé, puis un anneau par match, deux par rangée. L'anneau partage le cercle
 * entre les deux équipes, à leurs couleurs ; les logos dessous servent de
 * boutons de vote. Le serveur décide de la fermeture (mise au jeu), l'écran suit.
 *
 * UN appel (`GET /api/pickem/today`) pour tous les matchs. Échec ou soirée sans
 * match : la section n'apparaît pas. Sous 10 votes, pas de pourcentage : l'anneau
 * devient une jauge « 6/10 ». Graphiques en SVG : pas de recharts ici, le chat ne
 * doit pas télécharger le paquet des graphiques.
 *
 * 2026-12-08 (lot B de la refonte de la Communauté) : `SectionHeader`
 * repliable ; une carte = `Card tone="plain"` ; le match est un LIEN vers sa
 * prédiction (était `navigate()`) ; plus aucun texte sous 11 px — l'anneau
 * passe de 40 à 48 px et ne porte plus que le % (le sigle de 4,6 px qu'il
 * contenait est déjà dans la légende) ; couleurs par tokens.
 */

import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../../i18n";
import { useAuth } from "../../../context/AuthContext";
import { useAuthGate } from "../../../context/AuthGateContext";
import { nhlLogoUrl } from "../../../data/teamEmoji";
import { sideColors } from "../../../data/teamContrast";
import {
  fetchPickemDay, castPickem, PickemError,
  type PickemDay, type PickemDayGame,
} from "../../../services/pickemService";
import { PickemLeaderboard } from "./PickemLeaderboard";
import { Card, SectionHeader } from "../../../ui";

// 2026-11-22 : section FERMÉE par défaut (demande du user). Nouvelle clé pour
// que ceux qui l'avaient ouverte repartent aussi fermés, une fois.
const OPEN_KEY = "iceedge_pickem_open_v2";

// ─── État ─────────────────────────────────────────────────────────────────────

function readOpen(): boolean {
  try { return localStorage.getItem(OPEN_KEY) === "1"; } catch { return false; }
}
function writeOpen(v: boolean) {
  try { localStorage.setItem(OPEN_KEY, v ? "1" : "0"); } catch { /* aperçu, navigation privée */ }
}

export function PickemSection() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [day, setDay] = useState<PickemDay | null>(null);
  const [open, setOpen] = useState(readOpen);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchPickemDay(ctrl.signal).then((d) => { if (!ctrl.signal.aborted) setDay(d); });
    return () => ctrl.abort();
  }, [user?.id]);

  if (!day || day.games.length === 0) return null;

  const toggle = () => setOpen((v) => { writeOpen(!v); return !v; });
  const update = (g: PickemDayGame) =>
    setDay((d) => d && { ...d, games: d.games.map((x) => (x.gameId === g.gameId ? g : x)) });

  const total = day.games.reduce((n, g) => n + g.total, 0);
  const mine = day.games.filter((g) => g.myVote).length;

  return (
    <section>
      <SectionHeader
        title={t("pickem.day.title")}
        count={day.games.length}
        collapsible={{ collapsed: !open, onToggle: toggle, showLabel: t("home.show"), hideLabel: t("home.hide") }}
        // Le résumé reste visible replié : de quoi savoir s'il vaut la peine d'ouvrir.
        actions={<span className="text-caption text-fg-3 text-right">{t("pickem.day.summary", { n: total, mine, games: day.games.length })}</span>}
      />
      {open && (
        <div className="flex flex-col gap-2">
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2">
            {day.games.map((g) => <GameDonut key={g.gameId} game={g} onChange={update} />)}
          </ul>
          <PickemLeaderboard />
          <p className="text-caption text-fg-3 px-1">{t("pickem.note")}</p>
        </div>
      )}
    </section>
  );
}

// ─── L'anneau ─────────────────────────────────────────────────────────────────

/** r = 100/2π : la circonférence vaut 100, un pourcentage = une longueur de trait. */
const R = 15.9155;
const GAP = 1.2;

function Ring({ g, colors, shown }: { g: PickemDayGame; colors: { away: string; home: string }; shown: boolean }) {
  const { t } = useI18n();
  const common = { cx: 18, cy: 18, r: R, fill: "none", strokeWidth: 3.6 } as const;

  if (!g.enough || g.away.pct == null || g.home.pct == null) {
    // Jauge : combien de votes avant d'afficher une répartition.
    const filled = shown ? Math.min(100, (g.total / g.minVotes) * 100) : 0;
    return (
      <svg viewBox="0 0 36 36" className="w-12 h-12 flex-shrink-0 -rotate-90" role="img"
           aria-label={t("pickem.day.votes", { n: g.total, min: g.minVotes })}>
        <circle {...common} stroke="var(--ui-line)" strokeDasharray="2 1.2" />
        <circle {...common} stroke="var(--ui-action)" strokeOpacity={0.6} strokeLinecap="round"
                strokeDasharray={`${filled} ${100 - filled}`}
                className="motion-safe:transition-[stroke-dasharray] motion-safe:duration-700" />
        <text x="18" y="18" transform="rotate(90 18 18)" textAnchor="middle" dominantBaseline="central"
              // 8,5 unités × 48/36 = 11,3 px à l'écran : le plancher de 11 px tient.
              style={{ fill: "var(--ui-fg-2)", fontSize: 8.5 }} className="font-bold">{g.total}/{g.minVotes}</text>
      </svg>
    );
  }

  // Visiteur depuis midi dans le sens horaire, domicile ensuite ; un petit jour entre les deux.
  const away = shown ? g.away.pct : 50;
  const home = 100 - away;
  const fav = g.home.pct >= g.away.pct ? g.home : g.away;
  const favColor = fav === g.home ? colors.home : colors.away;
  return (
    <svg viewBox="0 0 36 36" className="w-12 h-12 flex-shrink-0 -rotate-90" role="img"
         aria-label={`${g.away.team} ${g.away.pct} % · ${g.home.team} ${g.home.pct} %`}>
      <circle {...common} stroke={colors.away}
              strokeDasharray={`${Math.max(0, away - GAP)} ${100 - Math.max(0, away - GAP)}`}
              className="motion-safe:transition-[stroke-dasharray] motion-safe:duration-700" />
      <circle {...common} stroke={colors.home}
              strokeDasharray={`${Math.max(0, home - GAP)} ${100 - Math.max(0, home - GAP)}`}
              strokeDashoffset={-away}
              className="motion-safe:transition-[stroke-dasharray,stroke-dashoffset] motion-safe:duration-700" />
      {/* Le % du favori, à sa couleur d'équipe (DONNÉE). 9 unités → 12 px. */}
      <text x="18" y="18" transform="rotate(90 18 18)" textAnchor="middle" dominantBaseline="central"
            style={{ fill: favColor, fontSize: 9 }} className="font-bold">{fav.pct}%</text>
    </svg>
  );
}

// ─── Une carte : anneau + vote ────────────────────────────────────────────────

function GameDonut({ game: g, onChange }: { game: PickemDayGame; onChange: (g: PickemDayGame) => void }) {
  const { t, lang } = useI18n();
  const { requireAuth } = useAuthGate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // L'anneau part du 50/50 puis tourne à sa place.
  const [shown, setShown] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setShown(true)); return () => cancelAnimationFrame(id); }, []);

  const colors = sideColors(g.away.team, g.home.team);
  const status = g.status.toLowerCase();
  const live = status === "live";
  const final = status === "final";
  const crowdPick = g.enough && g.home.pct != null && g.away.pct != null && g.home.pct !== g.away.pct
    ? (g.home.pct > g.away.pct ? g.home.team : g.away.team) : null;

  const when = live ? t("pickem.day.live")
    : final ? `${t("pickem.day.final")} ${g.awayScore ?? "–"}–${g.homeScore ?? "–"}`
    : g.startsAt ? new Date(g.startsAt).toLocaleTimeString(lang === "fr" ? "fr-CA" : "en-US", { hour: "numeric", minute: "2-digit" })
    : "";

  async function vote(team: string) {
    if (!requireAuth("gate.pickem")) return;
    if (g.locked || busy || team === g.myVote) return;
    setBusy(true);
    setError(null);
    try {
      const s = await castPickem(g.gameId, team);
      onChange({ ...g, ...s });
    } catch (e) {
      const started = e instanceof PickemError && e.code === "GAME_STARTED";
      if (started) onChange({ ...g, locked: true });
      setError(started ? t("pickem.closed") : t("pickem.error"));
    } finally {
      setBusy(false);
    }
  }

  // Vote ouvert : deux boutons. Vote fermé : une légende, rien à toucher.
  const TeamButton = ({ side }: { side: "away" | "home" }) => {
    const s = g[side];
    const mine = g.myVote === s.team;
    return (
      <button type="button" onClick={() => vote(s.team)} disabled={busy} aria-pressed={mine}
        aria-label={`${s.team}${mine ? ` — ${t("pickem.yourPick")}` : ""}`}
        className={`w-full min-h-7 flex items-center gap-1 rounded-md px-1.5 border transition active:scale-95 disabled:active:scale-100 ${
          mine ? "bg-surface-2" : "border-line"}`}
        // Couleur d'équipe : une DONNÉE.
        style={mine ? { borderColor: colors[side] } : undefined}>
        <span aria-hidden className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: colors[side] }} />
        <img src={nhlLogoUrl(s.team)} alt="" className="w-3.5 h-3.5 object-contain" loading="lazy" />
        <span className="text-label font-bold text-fg">{s.team}</span>
        {g.enough && s.pct != null && <span className="ml-auto text-caption text-fg-3 tabular-nums">{s.pct}%</span>}
      </button>
    );
  };

  const TeamLegend = ({ side }: { side: "away" | "home" }) => {
    const s = g[side];
    const mine = g.myVote === s.team;
    const won = final && g.winner === s.team;
    return (
      <div className="w-full min-h-7 flex items-center gap-1 px-1.5">
        <span aria-hidden className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: colors[side] }} />
        <span className={`text-label font-bold ${won ? "text-warn" : "text-fg-2"}`}>{s.team}</span>
        {mine && <span className="text-caption" style={{ color: colors[side] }} role="img" aria-label={t("pickem.yourPick")}>✓</span>}
        <span className="ml-auto text-caption text-fg-3 tabular-nums">{g.enough && s.pct != null ? `${s.pct}%` : ""}</span>
      </div>
    );
  };

  const footer = error
    ?? (final && g.winner && crowdPick
      ? (crowdPick === g.winner ? t("pickem.day.publicRight") : t("pickem.day.publicWrong"))
      : t("pickem.voters", { n: g.total }));

  return (
    <Card as="li" tone="plain" padding="none" className="px-2 py-1.5 flex flex-col gap-1 min-w-0">
      <div className="w-full flex items-center justify-between gap-1">
        <Link to={`/stats/prediction/game/${g.gameId}`}
          className="text-caption font-semibold text-fg-2 tracking-wide truncate hover:text-action">
          {g.away.team} <span className="text-fg-3">–</span> {g.home.team}
        </Link>
        <span className={`flex-shrink-0 text-caption ${live ? "text-live font-bold" : "text-fg-3"}`}>{when}</span>
      </div>

      <div className="flex items-center gap-1.5">
        <Ring g={g} colors={colors} shown={shown} />
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          {g.locked
            ? <><TeamLegend side="away" /><TeamLegend side="home" /></>
            : <><TeamButton side="away" /><TeamButton side="home" /></>}
        </div>
      </div>

      <p className={`text-caption truncate ${
        error ? "text-warn"
        : final && g.winner && crowdPick ? (crowdPick === g.winner ? "text-ok font-semibold" : "text-warn font-semibold")
        : "text-fg-3"}`}>
        {footer}
      </p>
    </Card>
  );
}
