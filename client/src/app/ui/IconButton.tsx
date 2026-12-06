import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * IconButton — bouton rond qui ne porte qu'une icône (flèches, +, ✕, réglages).
 *
 * `label` est OBLIGATOIRE : c'est ce que lit un lecteur d'écran et ce
 * qu'affiche l'infobulle au survol — une icône seule ne dit rien à personne.
 *
 *   neutral   contour discret          → flèches de navigation, ✕
 *   action    teinté couleur d'action  → « + » ajouter
 *   ghost     sans fond ni contour     → icône dans une barre d'outils
 *
 * La zone tactile fait toujours au moins 44 px (`.tap-44`), même quand le
 * cercle visible est plus petit. Ne pas coller deux IconButton sans `gap`.
 */
export type IconButtonVariant = "neutral" | "action" | "ghost";

const VARIANT: Record<IconButtonVariant, string> = {
  neutral: "border border-line-strong bg-surface-2 text-fg hover:bg-line",
  action:  "border border-action/35 bg-action/10 text-action hover:bg-action/15",
  ghost:   "text-fg-2 hover:text-fg hover:bg-surface",
};
const PRESSED = "border border-ok/35 bg-ok/15 text-ok";

const SIZE = { sm: "w-7 h-7", md: "w-8 h-8", lg: "w-10 h-10" } as const;

export function IconButton({
  label, icon, variant = "neutral", size = "md", pressed, className = "", type = "button", ...rest
}: {
  label: string;
  icon: ReactNode;
  variant?: IconButtonVariant;
  size?: keyof typeof SIZE;
  pressed?: boolean;
  className?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label">) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={`tap-44 inline-flex items-center justify-center rounded-full shrink-0 transition-[transform,background-color,color] active:scale-95 disabled:opacity-30 disabled:pointer-events-none ${SIZE[size]} ${pressed ? PRESSED : VARIANT[variant]} ${className}`}
      {...rest}
    >
      {icon}
    </button>
  );
}
