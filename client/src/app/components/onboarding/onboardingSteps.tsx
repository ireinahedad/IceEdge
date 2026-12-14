import type { ComponentType, CSSProperties, ReactNode } from "react";
import {
  Activity, CalendarDays, Sparkles, Trophy, Layers, TrendingUp, Crown, Bot, Users, ChartColumn, Plus,
} from "lucide-react";
import { IceedgeLogo } from "../brand/IceedgeLogo";
import { useI18n } from "../../i18n";

/**
 * Les écrans de l'introduction des nouveaux comptes — LA liste à modifier pour
 * ajouter, retirer ou réordonner un écran. `OnboardingFlow` ne connaît aucun
 * écran par son nom : il parcourt ce tableau.
 *
 * Pour ajouter un écran : une entrée ici (un `id` STABLE — c'est lui qui est
 * retenu pour reprendre au bon endroit), ses clés `onb.*` dans `i18n/index.tsx`
 * (EN + FR), et au besoin un visuel. `when` le masque selon le contexte.
 *
 * Règles de contenu (2026-12-14) :
 *  - phrases courtes, pas de paragraphe ;
 *  - aucune couleur en dur : les visuels n'utilisent que les tokens de `ui/` ;
 *  - rien de promis que l'app ne fait pas. Les meilleurs paris et les paris à
 *    valeur sont Pro : ils portent le badge, l'écran ne les présente pas comme
 *    gratuits. Les chiffres des visuels sont étiquetés « Exemple ».
 */

export interface StepContext {
  /** Un chemin vers Pro existe sur ce build (`features.proUpgrade`) et le compte n'est pas déjà Pro. */
  proOffer: boolean;
}

export interface OnboardingStep {
  id: string;
  /** Couleur de l'écran : un token, `var(--ui-…)`. */
  accent: string;
  kicker: string;
  title: string;
  body: string;
  Visual: ComponentType;
  points?: { icon: ReactNode; text: string; pro?: boolean }[];
  /** Bouton secondaire « Découvrir l'offre Pro » sous les points. */
  proAction?: boolean;
  when?: (ctx: StepContext) => boolean;
}

const ICON = { size: 16, "aria-hidden": true } as const;

/** Décalage de l'animation d'entrée d'un élément (`--d`, lu par onboarding.css). */
function d(ms: number): CSSProperties {
  return { "--d": `${ms}ms` } as CSSProperties;
}

export const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: "welcome",
    accent: "var(--ui-action)",
    kicker: "onb.welcome.kicker",
    title: "onb.welcome.title",
    body: "onb.welcome.body",
    Visual: WelcomeVisual,
    points: [
      { icon: <CalendarDays {...ICON} />, text: "onb.welcome.p1" },
      { icon: <ChartColumn {...ICON} />,  text: "onb.welcome.p2" },
      { icon: <Users {...ICON} />,        text: "onb.welcome.p3" },
    ],
  },
  {
    id: "predictions",
    accent: "var(--ui-ml)",
    kicker: "onb.pred.kicker",
    title: "onb.pred.title",
    body: "onb.pred.body",
    Visual: PredictionVisual,
    points: [
      { icon: <Activity {...ICON} />,     text: "onb.pred.p1" },
      { icon: <CalendarDays {...ICON} />, text: "onb.pred.p2" },
      { icon: <Sparkles {...ICON} />,     text: "onb.pred.p3" },
    ],
  },
  {
    id: "best-bets",
    accent: "var(--ui-ok)",
    kicker: "onb.bets.kicker",
    title: "onb.bets.title",
    body: "onb.bets.body",
    Visual: BestBetsVisual,
    points: [
      { icon: <Trophy {...ICON} />,     text: "onb.bets.p1", pro: true },
      { icon: <Layers {...ICON} />,     text: "onb.bets.p2" },
      { icon: <TrendingUp {...ICON} />, text: "onb.bets.p3", pro: true },
    ],
  },
  {
    id: "pro",
    accent: "var(--ui-pro)",
    kicker: "onb.pro.kicker",
    title: "onb.pro.title",
    body: "onb.pro.body",
    Visual: ProVisual,
    points: [
      { icon: <Trophy {...ICON} />,     text: "pro.b.bestbets.t" },
      { icon: <Layers {...ICON} />,     text: "pro.b.parlays.t" },
      { icon: <Bot {...ICON} />,        text: "pro.b.llm.t" },
    ],
    // Trois avantages, pas plus : avec le bouton « Découvrir l'offre », un
    // quatrième le poussait sous le pli sur un iPhone 13 (mesuré 2026-12-14).
    proAction: true,
    when: (ctx) => ctx.proOffer,
  },
  {
    id: "ready",
    accent: "var(--ui-action)",
    kicker: "onb.ready.kicker",
    title: "onb.ready.title",
    body: "onb.ready.body",
    Visual: ReadyVisual,
  },
];

// ─── Visuels ──────────────────────────────────────────────────────────────
// Dessinés en CSS + icônes, tokens seulement. `onb-rise` (onboarding.css)
// les fait monter en cascade ; `--d` règle le décalage de chaque élément.

function Glow({ tone }: { tone: string }) {
  return (
    <span
      aria-hidden
      className="absolute inset-0 m-auto w-40 h-40 rounded-full blur-3xl opacity-25 onb-pulse"
      style={{ background: tone }}
    />
  );
}

function WelcomeVisual() {
  return (
    <div className="relative h-36 shrink-0 flex items-center justify-center">
      <Glow tone="var(--ui-action)" />
      {/* Cercle de mise au jeu stylisé autour de la marque */}
      <span aria-hidden className="absolute w-36 h-36 rounded-full border border-action/25 onb-spin-slow" style={{ borderStyle: "dashed" }} />
      <span aria-hidden className="absolute w-28 h-28 rounded-full border-2 border-action/40" />
      <div className="relative onb-rise" style={d(60)}>
        <IceedgeLogo size={68} wordmark={false} />
      </div>
    </div>
  );
}

function PredictionVisual() {
  const { t } = useI18n();
  return (
    <div className="relative h-36 shrink-0 flex items-center justify-center">
      <Glow tone="var(--ui-ml)" />
      <div className="relative w-full max-w-[300px] icy-card rounded-2xl p-3.5 onb-rise" style={d(60)}>
        <div className="flex items-center justify-between text-caption text-fg-3 uppercase tracking-wider">
          <span>{t("onb.pred.vHome")}</span>
          <span className="rounded-full border border-line px-2 py-0.5 normal-case tracking-normal">{t("onb.example")}</span>
          <span>{t("onb.pred.vAway")}</span>
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-display font-bold text-ml tabular-nums">62&nbsp;%</span>
          <span className="text-emphasis font-semibold text-fg-2 tabular-nums">38&nbsp;%</span>
        </div>
        <div className="mt-2 h-2 rounded-full bg-surface-2 overflow-hidden" aria-hidden>
          <div className="h-full rounded-full bg-ml onb-bar" style={{ "--w": "62%" } as CSSProperties} />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {["onb.pred.f1", "onb.pred.f2", "onb.pred.f3"].map((k, i) => (
            <span key={k} className="text-caption text-fg-2 rounded-full bg-ml/10 border border-ml/25 px-2 py-0.5 onb-rise" style={d(260 + i * 90)}>
              {t(k)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function BestBetsVisual() {
  const { t } = useI18n();
  const rows = [
    { label: "onb.bets.v1", pct: 71, tone: "text-ok" },
    { label: "onb.bets.v2", pct: 64, tone: "text-ok" },
    { label: "onb.bets.v3", pct: 58, tone: "text-action" },
  ];
  return (
    <div className="relative h-36 shrink-0 flex items-center justify-center">
      <Glow tone="var(--ui-ok)" />
      <div className="relative w-full max-w-[300px] flex flex-col gap-1.5">
        {rows.map((r, i) => (
          <div
            key={r.label}
            className="icy-card rounded-xl px-3 py-2 flex items-center gap-3 onb-rise"
            style={d(60 + i * 110)}
          >
            <span className="w-6 h-6 rounded-full bg-ok/15 text-ok text-label font-bold flex items-center justify-center shrink-0">{i + 1}</span>
            <span className="flex-1 min-w-0 text-body text-fg truncate">{t(r.label)}</span>
            <span className={`text-title font-bold tabular-nums ${r.tone}`}>{r.pct}&nbsp;%</span>
            <span className="w-6 h-6 rounded-full border border-action/40 text-action flex items-center justify-center shrink-0" aria-hidden>
              <Plus size={13} />
            </span>
          </div>
        ))}
        <span className="self-center text-caption text-fg-3 onb-rise" style={d(420)}>{t("onb.example")}</span>
      </div>
    </div>
  );
}

function ProVisual() {
  return (
    <div className="relative h-36 shrink-0 flex items-center justify-center">
      <Glow tone="var(--ui-pro)" />
      <span aria-hidden className="absolute w-32 h-32 rounded-full border border-pro/30 onb-spin-slow" style={{ borderStyle: "dashed" }} />
      <div className="relative w-20 h-20 rounded-3xl bg-pro/15 border border-pro/40 flex items-center justify-center onb-rise" style={d(60)}>
        <Crown size={38} className="text-pro" aria-hidden />
      </div>
    </div>
  );
}

function ReadyVisual() {
  return (
    <div className="relative h-36 shrink-0 flex items-center justify-center">
      <Glow tone="var(--ui-action)" />
      {/* Une rondelle qui glisse jusqu'au centre */}
      <span aria-hidden className="absolute w-32 h-32 rounded-full border-2 border-action/30" />
      <span aria-hidden className="absolute w-3 h-3 rounded-full bg-action" />
      <span aria-hidden className="relative w-16 h-9 rounded-[50%] bg-black border border-line-strong shadow-lg shadow-black/60 onb-puck" />
    </div>
  );
}
