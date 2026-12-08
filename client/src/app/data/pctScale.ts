/**
 * pctScale.ts — l'échelle de couleur unique des probabilités.
 *
 * Une seule rampe pour TOUTES les pages de prédiction : rouge → mauve → bleu,
 * du moins probable au plus probable. Elle a remplacé le 2026-09-04 l'ancienne
 * rampe vert / bleu / jaune / rouge, qui était recopiée à l'identique dans sept
 * fichiers et divergeait déjà (accent de sport ici, violet ML là).
 *
 * Les paliers 38 / 50 / 65 sont ceux d'origine : seules les couleurs changent,
 * donc aucune tuile ne change de palier.
 */

/** Rouge (faible) → mauve → bleu (fort). */
export function pctColor(pct: number): string {
  if (pct >= 65) return "#60a5fa"; // bleu
  if (pct >= 50) return "#a78bfa"; // mauve
  if (pct >= 38) return "#c084fc"; // mauve rosé
  return "#f87171";                // rouge
}

/**
 * Un % de chance, arrondi de la même façon dans toute l'app (2026-12-07 :
 * la jauge disait « 12 % » et le bloc « Verrouiller » « 12.4 % » pour le même
 * coupon). Sous 1 % : « <1 », jamais un « 0 » trompeur. `null` : « — ».
 */
export function formatChance(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return "—";
  if (p > 0 && p < 1) return "<1";
  return String(Math.round(p));
}
