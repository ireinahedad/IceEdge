import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Button } from "../ui";

/**
 * @deprecated Utiliser `Button` de `ui/` (voir `ui/README.md`).
 *
 * Adaptateur (2026-12-06) : AppButton ne dessine plus rien lui-même, il
 * transmet à `ui/Button`, avec le MÊME rendu qu'avant pour les écrans qui
 * l'utilisent encore (Login, Pro, coupon, chat, ErrorState…). On les migre
 * page par page ; ce fichier disparaîtra avec le dernier appelant.
 *
 * Correspondance des anciennes variantes :
 *   primary     → primary
 *   ghost       → tertiary
 *   destructive → destructive
 *   secondary   → vert plein et tertiary → violet plein : couleurs historiques,
 *                 qui n'existent pas dans le nouveau système. Gardées ici telles
 *                 quelles, à remplacer lors de la migration de chaque écran.
 */
type Variant = "primary" | "secondary" | "tertiary" | "ghost" | "destructive";

const LEGACY_FILL: Partial<Record<Variant, { background: string; color: string }>> = {
  secondary: { background: "#3bc47a", color: "#072E49" },
  tertiary:  { background: "#a78bfa", color: "#0A0E0C" },
};

export function AppButton({
  variant = "primary",
  size = "md",
  fullWidth = false,
  loading = false,
  children,
  className = "",
  style,
  ...rest
}: {
  variant?: Variant;
  size?: "sm" | "md" | "lg";
  fullWidth?: boolean;
  loading?: boolean;
  children: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const legacy = LEGACY_FILL[variant];
  const mapped = variant === "ghost" ? "tertiary" : variant === "destructive" ? "destructive" : "primary";
  return (
    <Button
      variant={mapped}
      size={size}
      fullWidth={fullWidth}
      loading={loading}
      className={className}
      style={legacy ? { ...legacy, ...style } : style}
      {...rest}
    >
      {children}
    </Button>
  );
}
