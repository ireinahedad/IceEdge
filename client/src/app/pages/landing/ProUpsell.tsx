/**
 * ProUpsell.tsx — le rappel « ArakIce Pro » en bas de l'accueil, pour les
 * non-abonnés.
 *
 * 2026-12-06 (accueil minimaliste) : version COMPACTE. Les deux aperçus
 * floutés (Meilleurs paris, Value bets) sont retirés — ils répétaient la carte
 * Pro du haut (`ProTopCard`, qui porte l'appel principal). Il reste ce que Pro
 * apporte, en deux lignes, et un bouton secondaire.
 *
 * Guideline 3.1.1 (build iOS sans chemin vers Pro, `features.proUpgrade`
 * faux) : pas de bouton et PAS de « disponible sur le web » — seulement la
 * mention que c'est réservé aux abonnés. Même règle que `ProLock`.
 */

import { useTrialCta } from "../../experiments";
import { trackEvent } from "../../analytics";
import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { Crown, Star, Zap, Lock } from "lucide-react";
import { useI18n } from "../../i18n";
import { features } from "../../platform";
import { Button, Card, SectionHeader } from "../../ui";

function Feature({ icon, title, desc }: { icon: ReactNode; title: string; desc: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-fg text-body font-semibold">
          {title}
          <Lock size={11} className="text-fg-3" aria-hidden />
        </span>
        <span className="block text-fg-2 text-caption leading-snug">{desc}</span>
      </span>
    </li>
  );
}

export function ProUpsell({ accent }: { accent: string }) {
  const { t } = useI18n();
  const trialCta = useTrialCta();
  const location = useLocation();

  return (
    <section>
      <SectionHeader icon={<Crown size={14} className="text-pro" aria-hidden />} title="ArakIce Pro" />
      <Card padding="md">
        <p className="text-fg-2 text-caption mb-3">{t("home.proSub")}</p>
        <ul className="flex flex-col gap-3">
          <Feature icon={<Star size={14} style={{ color: accent }} aria-hidden />} title={t("home.bestBets")} desc={t("home.proBestBetsDesc")} />
          <Feature icon={<Zap size={14} className="text-ok" aria-hidden />} title={t("home.evTitle")} desc={t("home.proEvDesc")} />
        </ul>
        {features.proUpgrade ? (
          /* `state.from` : /pro ne peut pas revenir par l'historique, Stripe
             Checkout y est empilé. Voir `useProBackTarget` dans ProPage. */
          <div className="mt-4">
            <Button
              variant="secondary"
              size="md"
              fullWidth
              to="/pro"
              state={{ from: location.pathname + location.search }}
              onClick={() => trackEvent(trialCta ? "pro_upsell_trial_click" : "pro_upsell_click")}
            >
              {trialCta ? t("home.trialCta") : t("pro.cta")}
            </Button>
            {trialCta && <p className="text-center text-caption text-fg-3 mt-1.5">{t("home.trialNoCard")}</p>}
          </div>
        ) : (
          <p className="text-caption text-fg-3 mt-3">{t("home.proOnly")}</p>
        )}
      </Card>
    </section>
  );
}
