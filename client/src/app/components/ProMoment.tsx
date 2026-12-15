import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { Crown } from "lucide-react";
import { trackEvent } from "../analytics";
import { useAuth } from "../context/AuthContext";
import { useSubscription } from "../context/SubscriptionContext";
import { useTrialCta } from "../experiments";
import { useI18n } from "../i18n";
import { features } from "../platform";
import { Button, Card } from "../ui";

/**
 * ProMoment — l'offre Pro là où elle répond à ce que la personne est en train
 * de faire (2026-12-15, demande du user). Trois endroits, un seul composant :
 *
 *   game  page d'un match, avant de choisir un pari → paris à valeur
 *   slip  coupon en préparation                     → meilleurs paris, combinés
 *   ai    analyse IA refusée faute de Pro           → analyse incluse
 *
 * Rien pour un abonné, ni tant qu'on ne SAIT pas que le compte est gratuit
 * (pas d'éclair de pub chez un Pro). `features.proUpgrade` : Guideline 3.1.1.
 *
 * Mesure : `pro_moment_view` (carte vraiment à l'écran, une fois par montage) et
 * `pro_moment_click`, avec `where`.
 */
export type ProMomentWhere = "game" | "slip" | "ai";

export function ProMoment({ where }: { where: ProMomentWhere }) {
  const { t } = useI18n();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const { isPro, status, loading } = useSubscription();
  // L'essai sans carte n'existe que sur le web (`serverTrial`).
  const trial = useTrialCta() && features.serverTrial;
  const ref = useRef<HTMLDivElement>(null);

  const known = !authLoading && !loading && (!user || status != null);
  const show = features.proUpgrade && known && !isPro;

  useEffect(() => {
    const el = ref.current;
    if (!show || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      trackEvent("pro_moment_view", { where });
    }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, [show, where]);

  if (!show) return null;
  return (
    <div ref={ref}>
      <Card tone="plain" padding="sm">
        <p className="flex items-center gap-1.5 text-fg text-title font-bold">
          <Crown size={14} className="text-pro shrink-0" aria-hidden />
          {t(`proMoment.${where}.t`)}
        </p>
        <p className="mt-1 text-fg-2 text-caption leading-snug">{t(`proMoment.${where}.d`)}</p>
        {/* `state.from` : /pro ne revient pas par l'historique (voir ProLock). */}
        <Button
          variant="secondary"
          size="sm"
          className="mt-2.5"
          to="/pro"
          state={{ from: location.pathname + location.search }}
          onClick={() => trackEvent("pro_moment_click", { where })}
        >
          {trial ? t("home.trialCta") : t("pro.cta")}
        </Button>
        {trial && <span className="ml-2 text-caption text-fg-3">{t("home.trialNoCard")}</span>}
      </Card>
    </div>
  );
}
