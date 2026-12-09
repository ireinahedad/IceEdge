import type { ReactNode } from "react";
import { Link, type LinkProps } from "react-router";

/**
 * Card — LE bloc de contenu de l'app (le verre givré `icy-card` d'ArakIce).
 *
 *   <Card>…</Card>                               bloc simple
 *   <Card to="/match/1" label="Ouvrir le match"> carte entière cliquable
 *     …
 *     <CardAction><Button …/></CardAction>       bouton AU-DESSUS du lien
 *   </Card>
 *
 * Carte cliquable = un lien étiré (`absolute inset-0`) : focusable au clavier,
 * clic du milieu possible, et AUCUN bouton imbriqué dans un élément
 * cliquable. Tout ce qui est interactif dans la carte passe par <CardAction>.
 *
 *   padding  none | sm (12 px) | md (16 px, défaut)
 *   tone     glass (défaut, icy-card) | tile (icy-tile, plus clair : chips,
 *            squelettes, panneau dans une carte) | plain (2026-12-07 : fond
 *            uni `surface` + bordure fine, SANS verre givré — pour une page
 *            qui empile beaucoup de cartes, où le givre devient bruyant)
 */
const PAD = { none: "", sm: "p-3", md: "p-4" } as const;
const TONE = { glass: "icy-card", tile: "icy-tile", plain: "bg-surface border border-line" } as const;

export function Card({
  children, to, state, label, current, padding = "md", tone = "glass", className = "", as: Tag = "div",
}: {
  children: ReactNode;
  /** Destination : toute la carte devient un lien. */
  to?: LinkProps["to"];
  state?: LinkProps["state"];
  /** Obligatoire avec `to` : ce que lit un lecteur d'écran (« Ouvrir le match MTL @ TOR »). */
  label?: string;
  /** Avec `to` : la carte mène à ce qui est DÉJÀ affiché (salon ouvert à côté) → `aria-current`. */
  current?: boolean;
  padding?: keyof typeof PAD;
  tone?: keyof typeof TONE;
  className?: string;
  as?: "div" | "section" | "article" | "li";
}) {
  return (
    <Tag className={`relative rounded-2xl ${TONE[tone]} ${PAD[padding]} ${className}`}>
      {to !== undefined && (
        <Link
          to={to}
          state={state}
          aria-label={label}
          aria-current={current ? "page" : undefined}
          className="absolute inset-0 z-[1] rounded-[inherit] outline-offset-[-2px] active:bg-surface transition-colors"
        />
      )}
      {children}
    </Tag>
  );
}

/** Enveloppe d'un élément interactif posé dans une Card cliquable : il passe au-dessus du lien. */
export function CardAction({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`relative z-[2] ${className}`}>{children}</div>;
}
