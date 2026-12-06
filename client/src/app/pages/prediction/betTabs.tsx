/**
 * betTabs.tsx — onglets de la page Prédiction (2026-10-14, demande du user) :
 * les paris étaient tous empilés sur une seule page, et il fallait descendre
 * très bas pour atteindre les grilles joueur.
 *
 *   « Joueurs »        grilles de paris joueur (buts, passes, points…)
 *   « Équipes / Match » groupes de marchés du match ou du club
 *
 * ⚠️ Les DEUX panneaux restent montés ; l'onglet inactif est seulement caché
 * (classe `hidden`). Le « Top 90% + », placé au-dessus des onglets, lit un registre
 * que chaque producteur remplit à son montage et vide à son démontage
 * (`topBetsRegistry.tsx`) : démonter un onglet ferait disparaître ses paris
 * du Top, et rechargerait ses grilles à chaque changement d'onglet.
 *
 * L'onglet choisi est gardé en mémoire (`localStorage`, comme l'état plié des
 * sections), une clé par type de page. Stockage indisponible → « Joueurs ».
 *
 * 2026-12-06 (refonte UX) : le sélecteur est `ui/SegmentedControl` (flèches
 * du clavier, `aria-checked`) au lieu de boutons teintés à la couleur `accent`.
 */
import { useState, type ReactNode } from "react";
import { useI18n } from "../../i18n";
import { SegmentedControl } from "../../ui";

export type BetTab = "players" | "markets";

const KEY = "iceedge_predTab:";

function readTab(scope: string): BetTab {
  try {
    const v = localStorage.getItem(KEY + scope);
    return v === "markets" ? "markets" : "players";
  } catch {
    return "players";
  }
}

export function BetTabs({ scope, players, markets }: {
  /** Type de page (« game », « team ») : chacun garde son onglet. */
  scope: string;
  players: ReactNode;
  markets: ReactNode;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<BetTab>(() => readTab(scope));
  const pick = (next: BetTab) => {
    setTab(next);
    try { localStorage.setItem(KEY + scope, next); } catch { /* stockage indisponible */ }
  };

  return (
    <>
      <SegmentedControl
        label={t("pred.betsLabel")}
        size="md"
        fullWidth
        value={tab}
        onChange={pick}
        options={[
          { value: "players", label: t("pred.tabPlayers") },
          { value: "markets", label: t("pred.tabMarkets") },
        ]}
      />
      <div className={tab === "players" ? "flex flex-col gap-3" : "hidden"}>{players}</div>
      <div className={tab === "markets" ? "flex flex-col gap-3" : "hidden"}>{markets}</div>
    </>
  );
}
