import type { UserBettingStats } from "./../../types/user";
import { useI18n } from "../../i18n";
import { Card, SectionHeader } from "../../ui";

// 2026-12-09 (refonte du Profil) : tokens seulement (`var(--ui-action)` dans
// les SVG), titres par `SectionHeader`, « season avg » et « bets » traduits,
// une seule couleur pour les barres par marché (l'échelle maison jaune / bleu
// disait « mauvais » sous 60 %, ce qui n'est pas vrai pour tous les marchés).

// ─── Performance score ring ───────────────────────────────────────────────────

export function ScoreRing({ score }: { score: number }) {
  const pct = (score / 1000) * 100;
  const size = 120;
  const radius = (size - 16) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - pct / 100);

  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${score} XP`}
    >
      <svg
        width={size}
        height={size}
        style={{ transform: "rotate(-90deg)" }}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--ui-line)"
          strokeWidth={8}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--ui-action)"
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 1s ease" }}
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-title text-display font-bold leading-none text-action tabular-nums">
          {score}
        </span>
        <span className="text-caption uppercase tracking-widest text-action mt-1">
          XP
        </span>
      </div>
    </div>
  );
}

// ─── Monthly hit-rate sparkline ───────────────────────────────────────────────

const CHART_H = 56;
const CHART_W = 280;

/**
 * Courbe du taux de réussite mensuel.
 *
 * ⚠️ DEUX CAS QUI CASSAIENT CE COMPOSANT, et qui ne sont pas théoriques : ils
 * sont l'état NORMAL d'un compte neuf. Tant que les statistiques sortaient
 * d'une table vide, personne ne les voyait.
 *
 *   0 mois — `Math.max(...[])` vaut `-Infinity`, `min` vaut `Infinity`, chaque
 *            `y` part en `NaN` et le `step` se calcule sur `length - 1 = -1`.
 *            Le `<path>` reçoit `d="MNaN,NaN"`, que le navigateur ignore en
 *            silence : une carte vide, aucune erreur en console.
 *   1 mois — `step = W / 0 = Infinity`. Même silence.
 *
 * D'où la sortie anticipée ci-dessous, et le `span` pour le point unique : un
 * seul mois n'est pas une tendance, on l'affiche comme une valeur.
 */
export function HitRateChart({
  stats,
}: {
  stats: UserBettingStats;
}) {
  const { t } = useI18n();
  const months = stats.monthlyStats;

  const header = (
    <SectionHeader
      title={t("profile.hitRateTrend")}
      // La moyenne en description, pas en `actions` : à côté d'un titre en
      // majuscules de 32 caractères, elle le coupait (« TENDANCE DU TAUX DE R… »).
      description={<span className="text-label font-bold text-action tabular-nums">{t("profile.seasonAvg", { n: stats.hitRate })}</span>}
    />
  );

  if (months.length === 0) {
    return (
      <Card>
        {header}
        <p className="text-body text-fg-3">{t("profile.noTrendYet")}</p>
      </Card>
    );
  }

  // Échelle verticale. Le `- 5` garde une amplitude non nulle quand tous les
  // mois affichent le même taux : sans lui, `(hitRate - min) / (max - min)`
  // diviserait par zéro sur une courbe parfaitement plate.
  const max  = Math.max(...months.map((m) => m.hitRate));
  const min  = Math.min(...months.map((m) => m.hitRate)) - 5;
  const span = max - min || 1;

  // Un seul mois : pas de segment à tracer, on pose le point au centre.
  const step = months.length > 1 ? CHART_W / (months.length - 1) : 0;
  const xAt  = (i: number) => (months.length > 1 ? i * step : CHART_W / 2);
  const yAt  = (hitRate: number) => CHART_H - ((hitRate - min) / span) * CHART_H;

  const pts  = months.map((m, i) => `${xAt(i)},${yAt(m.hitRate)}`);
  const line = `M${pts.join(" L")}`;
  const area = `${line} L${xAt(months.length - 1)},${CHART_H} L${xAt(0)},${CHART_H} Z`;

  return (
    <Card>
      {header}

      <svg
        role="img"
        aria-label={months.map((m) => `${m.month} ${m.hitRate} %`).join(", ")}
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        className="w-full"
        style={{ height: CHART_H }}
      >
        <defs>
          <linearGradient
            id="chartFill"
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <stop
              offset="0%"
              stopColor="var(--ui-action)"
              stopOpacity="0.3"
            />
            <stop
              offset="100%"
              stopColor="var(--ui-action)"
              stopOpacity="0"
            />
          </linearGradient>
        </defs>

        {months.length > 1 && (
          <>
            <path d={area} fill="url(#chartFill)" />
            <path
              d={line}
              fill="none"
              stroke="var(--ui-action)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}

        {months.map((m, i) => (
          <circle
            key={i}
            cx={xAt(i)}
            cy={yAt(m.hitRate)}
            r="3"
            fill="var(--ui-action)"
          />
        ))}
      </svg>

      <div className={`flex mt-2 ${months.length > 1 ? "justify-between" : "justify-center"}`}>
        {months.map((m, i) => (
          <span key={i} className="text-caption text-fg-2">
            {m.month}
          </span>
        ))}
      </div>
    </Card>
  );
}

// ─── Market breakdown bars ────────────────────────────────────────────────────

export function MarketBreakdown({
  stats,
}: {
  stats: UserBettingStats;
}) {
  const { t } = useI18n();
  return (
    <Card>
      <SectionHeader title={t("profile.perfByMarket")} />

      {stats.marketBreakdown.length === 0 && (
        <p className="text-body text-fg-3">{t("profile.noMarketYet")}</p>
      )}

      <ul className="flex flex-col gap-3">
        {stats.marketBreakdown.map((m) => (
          <li key={m.marketType}>
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-body text-fg-2 truncate">{m.label}</span>
              <span className="flex items-center gap-2 shrink-0">
                <span className="text-caption text-fg-3 tabular-nums">{t("profile.betsN", { n: m.bets })}</span>
                <span className="text-body font-bold text-fg tabular-nums">{m.hitRate}%</span>
              </span>
            </div>
            <div className="w-full bg-surface-2 rounded-full h-1.5" aria-hidden>
              <div
                className="h-1.5 rounded-full bg-action transition-all duration-700 motion-reduce:transition-none"
                style={{ width: `${m.hitRate}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
