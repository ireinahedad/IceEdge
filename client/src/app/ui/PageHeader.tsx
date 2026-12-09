import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { IconButton } from "./IconButton";

/**
 * PageHeader — l'en-tête collant d'une page (2026-12-06).
 *
 *   [‹]  TITRE DE LA PAGE                [actions] [avatar]
 *        sous-titre facultatif
 *   (children : onglets, filtres… sous le titre, facultatif)
 *
 * - Le titre est le `h1` de la page, en Oswald capitales (identité ArakIce).
 * - `back` : écrans de DÉTAIL seulement. Les 5 écrans racines (ceux de la
 *   barre du bas) n'ont pas de retour ; ils portent l'avatar du compte
 *   (`components/AccountButton`) dans `actions`.
 * - Le retrait du haut est `env(safe-area-inset-top)` : 0 dans un navigateur,
 *   la hauteur de l'encoche sur un iPhone.
 */
export function PageHeader({ title, subtitle, back, actions, children, accent, className = "" }: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: { label: string; onClick: () => void };
  actions?: ReactNode;
  children?: ReactNode;
  /** Couleur du liseré sous l'en-tête (2026-12-09) : le mode de la page, ex. `var(--ui-mode)`. */
  accent?: string;
  className?: string;
}) {
  return (
    <header
      className={`sticky top-0 z-40 bg-page/85 backdrop-blur-md ${className}`}
      style={{ paddingTop: "env(safe-area-inset-top, 0px)", ...(accent ? { borderBottom: `2px solid ${accent}` } : {}) }}
    >
      <div className="px-4 pt-3 pb-3 flex items-center gap-3 min-h-14">
        {back && (
          <IconButton label={back.label} icon={<ChevronLeft size={18} />} onClick={back.onClick} size="lg" />
        )}
        <div className="flex-1 min-w-0">
          {/* Deux lignes au plus (2026-12-06) : un nom de club long à côté d'un
              bouton d'action était coupé (« TORONTO MAPLE L… ») à 360 px. */}
          <h1 className="font-title text-fg text-xl font-bold uppercase leading-tight line-clamp-2 break-words">{title}</h1>
          {subtitle && <p className="text-caption text-fg-3 truncate">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
      {children && <div className="px-4 pb-3">{children}</div>}
    </header>
  );
}
