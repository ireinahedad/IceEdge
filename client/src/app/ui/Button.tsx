import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link, type LinkProps } from "react-router";
import { Spinner } from "./Spinner";

/**
 * Button — LE bouton de l'app. Voir `ui/README.md` pour le choix de variante.
 *
 *   primary      fond plein, couleur d'action     → l'action principale d'un écran (une seule)
 *   secondary    contour teinté d'action          → actions utiles mais pas principales
 *   tertiary     contour neutre, texte atténué    → annuler, fermer, action discrète
 *   destructive  contour rouge                    → supprimer, quitter, irréversible
 *   link         texte seul, couleur d'action     → « Voir tout », lien dans une phrase
 *
 * Navigation : passer `to` et le bouton devient un vrai lien (<Link>) — clic
 * du milieu, « ouvrir dans un onglet » et lecteurs d'écran fonctionnent.
 * Ne JAMAIS faire `onClick={() => navigate(...)}` pour aller sur une page.
 *
 * Bascule : `pressed` (true/false) fait du bouton un interrupteur
 * (`aria-pressed`) ; l'état actif prend la couleur « ok » (ex. « Dans le coupon »).
 */
export type ButtonVariant = "primary" | "secondary" | "tertiary" | "destructive" | "link";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-1.5 font-bold select-none transition-[transform,background-color,border-color,color,opacity] " +
  "active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none aria-disabled:opacity-40 aria-disabled:pointer-events-none";

const VARIANT: Record<ButtonVariant, string> = {
  primary:     "rounded-xl bg-action text-on-action hover:brightness-110",
  secondary:   "rounded-xl border border-action/35 bg-action/10 text-action hover:bg-action/15",
  tertiary:    "rounded-xl border border-line-strong text-fg-2 hover:text-fg hover:bg-surface",
  destructive: "rounded-xl border border-danger/30 text-danger hover:bg-danger/10",
  link:        "rounded-md text-action underline-offset-2 hover:underline",
};

/** État « activé » d'un bouton-bascule (`pressed`). */
const PRESSED = "rounded-xl border border-ok/35 bg-ok/15 text-ok";

// Mêmes gabarits que l'ancien AppButton : les écrans qui l'utilisaient ne bougent pas.
const SIZE: Record<ButtonSize, string> = {
  sm: "text-label px-3 py-1.5 tap-44",
  md: "text-title px-4 py-2.5",
  lg: "text-title px-6 py-3.5",
};
// `link` n'a pas de rembourrage : il se lit comme du texte.
const LINK_SIZE: Record<ButtonSize, string> = {
  sm: "text-label tap-44",
  md: "text-title",
  lg: "text-title",
};

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  /** Icône avant le libellé (lucide, 14–16 px). */
  icon?: ReactNode;
  /** Icône après le libellé (souvent un chevron). */
  iconEnd?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function buttonClasses({ variant = "primary", size = "md", fullWidth = false, pressed, className = "" }: {
  variant?: ButtonVariant; size?: ButtonSize; fullWidth?: boolean; pressed?: boolean; className?: string;
}): string {
  const look = pressed ? PRESSED : VARIANT[variant];
  const sizing = variant === "link" ? LINK_SIZE[size] : SIZE[size];
  return `${BASE} ${look} ${sizing} ${fullWidth ? "w-full" : ""} ${className}`.trim();
}

type ButtonProps = CommonProps & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className"> & {
  to?: undefined;
  /** Action en cours : indicateur + bouton inactif, libellé conservé (pas de saut de largeur). */
  loading?: boolean;
  /** Interrupteur : true / false. Absent = bouton simple. */
  pressed?: boolean;
};

type LinkButtonProps = CommonProps & Omit<LinkProps, "children" | "className"> & {
  to: LinkProps["to"];
};

export function Button(props: ButtonProps | LinkButtonProps) {
  if (props.to !== undefined) {
    const { variant, size, fullWidth, icon, iconEnd, className, children, ...link } = props as LinkButtonProps;
    return (
      <Link {...link} className={buttonClasses({ variant, size, fullWidth, className })}>
        {icon}
        {children}
        {iconEnd}
      </Link>
    );
  }

  const {
    variant, size, fullWidth, icon, iconEnd, className, children,
    loading = false, pressed, disabled, type = "button", ...rest
  } = props as ButtonProps;
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      aria-pressed={pressed}
      className={buttonClasses({ variant, size, fullWidth, pressed, className })}
      {...rest}
    >
      {loading ? <Spinner /> : icon}
      {children}
      {iconEnd}
    </button>
  );
}
