import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

/**
 * SectionHeader — l'en-tête de TOUTE section de page.
 *
 *   [▸] [icône] TITRE  (compteur)                 [actions]
 *       description facultative
 *
 * - Le titre est un vrai titre (`h2` par défaut) : la page garde un plan
 *   lisible par les lecteurs d'écran et les moteurs de recherche.
 * - `collapsible` : le titre devient le bouton qui plie / déplie la section
 *   (convention accordéon, `aria-expanded`). Les `actions` restent visibles
 *   et indépendantes, même section pliée — elles ne doivent pas plier.
 * - `count` : un nombre seul (« 12 »), pas une phrase.
 */
export function SectionHeader({
  title, icon, count, description, actions, collapsible, as: Heading = "h2", align = "start", className = "",
}: {
  title: ReactNode;
  icon?: ReactNode;
  count?: number | null;
  description?: ReactNode;
  actions?: ReactNode;
  collapsible?: { collapsed: boolean; onToggle: () => void; showLabel: string; hideLabel: string };
  as?: "h2" | "h3";
  align?: "start" | "center";
  className?: string;
}) {
  const label = (
    <>
      {/* Repère du mode de page (Prédiction / Statistiques) : invisible hors
          d'une page qui pose `data-mode` (ui/tokens.css, 2026-12-09). */}
      <span aria-hidden className="ui-mode-bar" />
      {icon && <span className="shrink-0 flex items-center">{icon}</span>}
      <span className="truncate">{title}</span>
      {count != null && (
        <span className="shrink-0 text-caption font-semibold normal-case tracking-normal text-fg-2 bg-surface-2 rounded-full px-1.5 tabular-nums">
          {count}
        </span>
      )}
    </>
  );

  return (
    <div className={`${collapsible?.collapsed ? "" : "mb-3"} ${className}`}>
      <div className={`min-h-8 flex items-center gap-2 ${align === "center" ? "justify-center" : "justify-between"}`}>
        <Heading className="min-w-0 m-0 text-title font-bold uppercase tracking-wider text-fg">
          {collapsible ? (
            <button
              type="button"
              onClick={collapsible.onToggle}
              aria-expanded={!collapsible.collapsed}
              title={collapsible.collapsed ? collapsible.showLabel : collapsible.hideLabel}
              // `max-w-full` (2026-12-06) : un <button> se dimensionne sur son
              // contenu ; sans plafond, un titre long débordait du h2 et passait
              // SOUS les `actions` au lieu de se couper (« … »).
              className="min-h-8 max-w-full flex items-center gap-2 min-w-0 select-none uppercase tracking-wider font-bold"
            >
              <ChevronRight
                size={14}
                aria-hidden
                className="text-fg-3 shrink-0 transition-transform motion-reduce:transition-none"
                style={{ transform: collapsible.collapsed ? "rotate(0deg)" : "rotate(90deg)" }}
              />
              {label}
            </button>
          ) : (
            <span className="flex items-center gap-2 min-w-0">{label}</span>
          )}
        </Heading>
        {actions && <div className="shrink-0 flex items-center gap-2">{actions}</div>}
      </div>
      {description && !collapsible?.collapsed && (
        <p className="mt-1 text-caption text-fg-3">{description}</p>
      )}
    </div>
  );
}
