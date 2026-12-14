import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Crown } from "lucide-react";
import { Button } from "../../ui";
import { useI18n } from "../../i18n";
import { useSubscription } from "../../context/SubscriptionContext";
import { features } from "../../platform";
import { trackEvent } from "../../analytics";
import { ONBOARDING_STEPS, type OnboardingStep } from "./onboardingSteps";
import { savedStep, saveStep } from "./onboardingStore";
import type { OnboardingEnd } from "./OnboardingGate";
import "./onboarding.css";

/**
 * Le parcours d'introduction (2026-12-14) — plein écran, au-dessus de l'app.
 *
 * Ne connaît aucun écran par son nom : il parcourt `ONBOARDING_STEPS`
 * (onboardingSteps.tsx). Il ne décide pas non plus QUAND s'afficher ni ne
 * parle au serveur : c'est `OnboardingGate`, qui reçoit la fin par `onFinish`.
 *
 * - L'écran courant est retenu par son `id` (pas son numéro) : si la liste
 *   change en cours de route (l'écran Pro disparaît quand l'abonnement se
 *   charge et dit « déjà Pro »), on reste sur le même écran.
 * - Navigation : Suivant / Précédent, glisser au doigt, flèches du clavier ;
 *   « Passer » à tout moment (et Échap).
 * - Accessibilité : `role="dialog"` modal, Tab reste dedans, le titre de
 *   chaque écran prend le focus (lu par les lecteurs d'écran), la progression
 *   est un `progressbar` nommé « Étape 2 sur 5 ».
 * - Rendu dans `document.body` (portail) pour échapper à tout `backdrop-filter`
 *   d'une carte parente, comme `ui/Dialog`. z-[65] : au-dessus de la barre du
 *   bas et du bandeau de consentement (z-60), sous les fenêtres `Dialog` (z-70)
 *   et les toasts.
 */
const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
const SWIPE_PX = 56;

export function OnboardingFlow({ userId, onFinish }: { userId: string; onFinish: (how: OnboardingEnd) => void }) {
  const { t } = useI18n();
  const { isPro } = useSubscription();
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  const steps = useMemo(
    () => ONBOARDING_STEPS.filter((s) => !s.when || s.when({ proOffer: features.proUpgrade && !isPro })),
    [isPro],
  );

  const [stepId, setStepId] = useState(() => savedStep(userId) ?? steps[0].id);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const found = steps.findIndex((s) => s.id === stepId);
  const index = found >= 0 ? found : 0;
  const step = steps[index];
  const last = index === steps.length - 1;

  // Premier affichage d'un parcours neuf (pas une reprise) : on le compte.
  useEffect(() => {
    if (!savedStep(userId)) trackEvent("onboarding_start");
  }, [userId]);

  // Reprendre au même écran si l'app est fermée en plein milieu.
  useEffect(() => { saveStep(userId, step.id); }, [userId, step.id]);

  // Le titre de chaque écran prend le focus : un lecteur d'écran l'annonce, et
  // Tab repart du haut de l'écran.
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, [step.id]);

  const go = (delta: 1 | -1) => {
    const next = index + delta;
    if (next < 0 || next >= steps.length) return;
    setDir(delta > 0 ? "next" : "prev");
    setStepId(steps[next].id);
  };

  // Clavier : flèches, Échap, et Tab gardé dans le parcours. Lu par une ref pour
  // ne pas réabonner l'écouteur à chaque écran.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); onFinish("skip"); return; }
    if (e.key === "ArrowRight" && !last) { e.preventDefault(); go(1); return; }
    if (e.key === "ArrowLeft" && index > 0) { e.preventDefault(); go(-1); return; }
    if (e.key !== "Tab" || !root.current) return;
    const items = [...root.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) return;
    const a = items[0], z = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === a || document.activeElement === title.current)) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Glisser au doigt (pas à la souris : un clic-glisser sélectionne du texte).
  const onPointerDown = (e: ReactPointerEvent) => {
    swipe.current = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0 && !last) go(1);
    else if (dx > 0 && index > 0) go(-1);
  };

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[65] bg-page text-fg flex justify-center overflow-hidden onb-backdrop"
    >
      {/* Le halo de l'app (même dégradé que le fond d'AppShell), teinté de la couleur de l'écran. */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 h-[60vh] opacity-20 transition-[background] duration-500"
        style={{ background: `radial-gradient(ellipse 70% 60% at 50% 0%, ${step.accent}, transparent 70%)` }}
      />

      {/* En-tête et pied FIXES, seul le milieu défile : sur un petit écran
          (iPhone SE, 13 mini), « Passer » et « Suivant » restent toujours
          visibles. Mesuré le 2026-12-14 : sur 390 × 664, trois écrans
          débordaient avec un seul conteneur défilant. */}
      <div className="relative w-full max-w-[440px] h-full flex flex-col px-5 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
        <header className="h-11 shrink-0 flex items-center justify-between gap-3">
          <Progress index={index} total={steps.length} label={t("onb.progress", { n: index + 1, total: steps.length })} />
          {!last && (
            <Button variant="link" size="sm" onClick={() => onFinish("skip")} className="text-fg-2">
              {t("onb.skip")}
            </Button>
          )}
        </header>

        <main
          key={step.id}
          className={`flex-1 min-h-0 overflow-y-auto overscroll-contain -mx-5 px-5 flex flex-col touch-pan-y onb-step--${dir}`}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { swipe.current = null; }}
        >
          {/* `my-auto` et non `justify-center` : centré quand ça tient, et
              quand ça déborde, le haut reste atteignable au défilement. */}
          <div className="my-auto flex flex-col gap-4 py-3">
          <step.Visual />

          <div className="text-center">
            <p className="text-label font-bold uppercase tracking-[0.18em]" style={{ color: step.accent }}>
              {t(step.kicker)}
            </p>
            <h2
              id={titleId}
              ref={title}
              tabIndex={-1}
              className="mt-1.5 font-title uppercase text-display text-fg outline-none"
            >
              {t(step.title)}
            </h2>
            <p className="mt-2 mx-auto max-w-[34ch] text-title text-fg-2">{t(step.body)}</p>
          </div>

          {step.points && <Points step={step} proLabel={t("pro.badge")} t={t} />}

          {step.proAction && (
            <Button
              variant="secondary"
              fullWidth
              to="/pro"
              state={{ from: "/" }}
              icon={<Crown size={16} aria-hidden />}
              onClick={() => onFinish("pro")}
              className="onb-rise"
              style={{ "--d": "420ms" } as CSSProperties}
            >
              {t("onb.pro.cta")}
            </Button>
          )}

          {last && (
            <p className="text-center text-caption text-fg-3 onb-rise" style={{ "--d": "300ms" } as CSSProperties}>
              {t("onb.ready.responsible")}
            </p>
          )}
          </div>
        </main>

        <footer className="shrink-0 pt-3 flex items-center gap-3">
          {last ? (
            <Button to="/" size="lg" fullWidth onClick={() => onFinish("complete")} iconEnd={<ChevronRight size={18} aria-hidden />}>
              {t("onb.ready.cta")}
            </Button>
          ) : (
            <>
              <Button
                variant="tertiary"
                size="lg"
                onClick={() => go(-1)}
                disabled={index === 0}
                // Invisible plutôt qu'absent au premier écran : « Suivant » ne change pas de place.
                className={index === 0 ? "invisible" : ""}
                icon={<ChevronLeft size={18} aria-hidden />}
              >
                {t("onb.prev")}
              </Button>
              <Button size="lg" className="flex-1" onClick={() => go(1)} iconEnd={<ChevronRight size={18} aria-hidden />}>
                {t("onb.next")}
              </Button>
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** Points de la progression : celui de l'écran courant s'allonge. */
function Progress({ index, total, label }: { index: number; total: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={total}
      aria-valuenow={index + 1}
      aria-label={label}
      className="flex items-center gap-1.5"
    >
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          aria-hidden
          className={`onb-dot h-1.5 rounded-full ${i === index ? "w-6 bg-action" : i < index ? "w-1.5 bg-action/50" : "w-1.5 bg-line-strong"}`}
        />
      ))}
      <span aria-hidden className="ml-1.5 text-caption text-fg-3 tabular-nums">{index + 1}/{total}</span>
    </div>
  );
}

function Points({ step, proLabel, t }: { step: OnboardingStep; proLabel: string; t: (k: string) => string }) {
  return (
    <ul className="flex flex-col gap-2">
      {step.points!.map((p, i) => (
        <li
          key={p.text}
          className="flex items-center gap-3 rounded-xl bg-surface border border-line px-3 py-2 onb-rise"
          style={{ "--d": `${200 + i * 80}ms` } as CSSProperties}
        >
          <span
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
            style={{ color: step.accent, background: `color-mix(in srgb, ${step.accent} 14%, transparent)` }}
          >
            {p.icon}
          </span>
          <span className="flex-1 min-w-0 text-body text-fg">{t(p.text)}</span>
          {p.pro && (
            <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-pro/40 bg-pro/10 px-2 py-0.5 text-caption font-bold text-pro">
              <Crown size={11} aria-hidden /> {proLabel}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
