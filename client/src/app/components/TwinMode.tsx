// components/TwinMode.tsx
//
// Les pages JUMELLES d'un même sujet (match, club, joueur) : Prédiction et
// Statistiques. Demande du user (2026-12-09) : qu'on voie tout de suite sur
// laquelle on est — Prédiction en violet (la couleur du modèle), Statistiques
// en vert sarcelle. La couleur vient de `data-mode` posé sur la racine de la
// page (ui/tokens.css) ; ce fichier ne fournit que la pastille du sous-titre
// de l'en-tête (icône + nom) et, pour les ACCUEILS des onglets Prédiction et
// Stats (2026-12-09, demande du user), le titre précédé de l'icône du mode.
// Le passage d'une page à l'autre reste un simple bouton en haut à droite (le
// user a refusé un sélecteur à 2 segments).

import { BarChart2, Target } from "lucide-react";
import { useI18n } from "../i18n";

export type TwinMode = "prediction" | "stats";

const COLOR: Record<TwinMode, string> = { prediction: "var(--ui-ml)", stats: "var(--ui-stats)" };

export function TwinModeBadge({ mode }: { mode: TwinMode }) {
  const { t } = useI18n();
  const Icon = mode === "prediction" ? Target : BarChart2;
  return (
    <span className="inline-flex items-center gap-1 font-semibold" style={{ color: COLOR[mode] }}>
      <Icon size={12} aria-hidden />
      {mode === "prediction" ? t("pred.title") : t("stats.statistics")}
    </span>
  );
}

/** Titre d'un accueil d'onglet : l'icône du mode, dans sa couleur, puis le nom. */
export function TwinModeTitle({ mode, children }: { mode: TwinMode; children: React.ReactNode }) {
  const Icon = mode === "prediction" ? Target : BarChart2;
  return (
    <span className="inline-flex items-center gap-2">
      <Icon size={20} aria-hidden style={{ color: COLOR[mode] }} className="shrink-0" />
      {children}
    </span>
  );
}
