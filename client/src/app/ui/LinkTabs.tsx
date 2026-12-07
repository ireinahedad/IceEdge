/**
 * LinkTabs — onglets qui CHANGENT D'URL (sous-sections d'une page), avec le
 * même dessin que `SegmentedControl`.
 *
 * Différence avec `SegmentedControl` : chaque onglet est un lien (`<Link>`),
 * donc clic du milieu, « ouvrir dans un onglet » et retour du navigateur
 * marchent ; l'onglet courant porte `aria-current="page"`. À utiliser quand
 * chaque choix a sa propre adresse (ex. Aperçu | Matchs | Joueurs d'un club).
 * Pour une simple vue dans la même page : `SegmentedControl`.
 *
 * `color` (optionnel) : couleur de l'onglet actif — ex. celle d'un club.
 * `replace` : passer d'un onglet à l'autre sans empiler l'historique (le
 * retour quitte alors la page au lieu de rejouer les onglets).
 * Ajouté le 2026-12-06 (pages de détail des statistiques).
 */
import { Link } from "react-router";

export function LinkTabs({ label, items, color, replace = false, fullWidth = false, className = "" }: {
  /** Nom de la navigation, lu par les lecteurs d'écran. */
  label: string;
  items: { to: string; label: string; active: boolean }[];
  color?: string;
  replace?: boolean;
  fullWidth?: boolean;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={`${fullWidth ? "flex" : "inline-flex"} icy-tile rounded-full p-0.5 gap-0.5 ${className}`}>
      {items.map((it) => (
        <Link
          key={it.to}
          to={it.to}
          replace={replace}
          aria-current={it.active ? "page" : undefined}
          className={`${fullWidth ? "flex-1" : ""} text-center rounded-full font-semibold whitespace-nowrap text-label px-4 py-1.5 transition-colors ${
            it.active ? "bg-surface-2 text-fg" : "text-fg-3 hover:text-fg-2"
          }`}
          style={it.active && color ? { color } : undefined}
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}
