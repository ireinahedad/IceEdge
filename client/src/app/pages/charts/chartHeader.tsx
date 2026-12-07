/**
 * chartHeader.tsx — ce que l'en-tête d'une page de statistiques affiche.
 *
 * 2026-12-06 (refonte UX, décision du user) : l'en-tête de détail est
 * `ui/PageHeader`. Son titre dit le SUJET (« MTL @ TOR », le club, le joueur)
 * et un bouton « Prédiction » mène à la prédiction du même sujet quand elle
 * existe. `ChartPage` pose une valeur par défaut (club, listes, comparaisons) ;
 * une vue qui en sait plus (match, joueur) la remplace par `useChartHeader`.
 */
import { createContext, useContext, useEffect } from "react";

export interface ChartHeaderInfo {
  title?: string;
  /** Page de prédiction du même sujet ; absent = pas de bouton (match terminé…). */
  predictionTo?: string;
}

export const ChartHeaderCtx = createContext<(info: ChartHeaderInfo | null) => void>(() => {});

/** Remplace le titre et le lien « Prédiction » de l'en-tête tant que la vue est montée. */
export function useChartHeader(info: ChartHeaderInfo | null) {
  const set = useContext(ChartHeaderCtx);
  const title = info?.title;
  const predictionTo = info?.predictionTo;
  useEffect(() => {
    if (title || predictionTo) set({ title, predictionTo });
    return () => set(null);
  }, [title, predictionTo, set]);
}
