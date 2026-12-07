import type { ReactNode } from "react";

/**
 * Notice — un encadré d'information posé dans la page (2026-12-07).
 *
 *   info    bloc clair neutre : « ce chiffre est approximatif »
 *   warn    ambre : à remarquer, pas une faute (« match en cours »)
 *   danger  rouge : une action a échoué (`role="alert"`)
 *
 * Pas une erreur de chargement (c'est `components/ErrorState`, avec
 * « Réessayer ») ni un message éphémère (c'est `toast`).
 */
const TONE = {
  info: "icy-tile",
  warn: "bg-warn/10 border border-warn/25",
  danger: "bg-danger/10 border border-danger/25",
} as const;
const ACCENT = { info: "text-fg-3", warn: "text-warn", danger: "text-danger" } as const;

export function Notice({ tone = "info", icon, title, children, className = "" }: {
  tone?: keyof typeof TONE;
  /** Icône lucide de 14 px. */
  icon?: ReactNode;
  title?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={`flex items-start gap-2 px-3 py-2.5 rounded-xl ${TONE[tone]} ${className}`}
    >
      {icon && <span className={`shrink-0 mt-0.5 ${ACCENT[tone]}`} aria-hidden>{icon}</span>}
      <div className="min-w-0 text-caption leading-snug">
        {title && <p className={`font-bold ${tone === "info" ? "text-fg" : ACCENT[tone]}`}>{title}</p>}
        <div className={`${title ? "mt-0.5 " : ""}${tone === "danger" && !title ? "text-danger" : "text-fg-2"}`}>{children}</div>
      </div>
    </div>
  );
}
