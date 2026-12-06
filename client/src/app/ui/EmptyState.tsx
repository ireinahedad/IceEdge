import type { ReactNode } from "react";

/**
 * EmptyState — « il n'y a rien à montrer », à ne pas confondre avec une erreur
 * (`components/ErrorState.tsx`, qui propose « Réessayer »).
 * Un message court, une action facultative pour en sortir.
 */
export function EmptyState({ message, icon, action, compact = false }: {
  message: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div role="status" className={`flex flex-col items-center gap-2 text-center ${compact ? "py-6" : "py-10"}`}>
      {icon && <span className="text-fg-3">{icon}</span>}
      <p className="text-body text-fg-2">{message}</p>
      {action}
    </div>
  );
}
