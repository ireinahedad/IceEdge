/**
 * PredictionPage.tsx — coquille de la page Prédiction.
 *
 * Ce fichier faisait 2367 lignes ; il a été découpé le 2026-08-10 en 10 fichiers
 * (`./prediction/`) sans toucher une ligne de code — seuls les imports et les
 * `export` ont été ajoutés. Il ne reste ici que l'aiguillage par type de sujet.
 *
 *   predictionShared.tsx   H2H, sélecteur de match, bannière Statistiques,
 *                          squelettes, NotFound, RevealModeCtx, gabarit 2 colonnes
 *   gameMarkets.tsx        types de marché, construction des groupes, contexte LLM
 *   PredictionSheet.tsx    fiche de marché, BetOption, MarketGroup, alignements
 *   TeamPrediction · GamePrediction · PlayerPrediction
 *
 * NGamesPrediction et PlayerPropPrediction ont été retirés le 2026-09-15 :
 * aucune route ne les rendait.
 *
 * 2026-12-06 (refonte UX, skill arakice-ui-page) : en-tête `ui/PageHeader`.
 * Le titre dit le SUJET (« MTL @ TOR », le club, le joueur) — chaque page le
 * pose par `usePredictionTitle` une fois ses données reçues ; « Prédiction »
 * passe en sous-titre. Retour : la page d'avant, ou l'onglet Prédiction si la
 * page a été ouverte directement (lien partagé, moteur de recherche).
 *
 * 2026-12-06 (décisions du user) : bouton « Statistiques » en haut à droite —
 * le même que « Prédiction » sur les pages Stats — à la place de la bannière
 * et du bouton du bas. Il REMPLACE l'entrée d'historique (`replace`) : passer
 * dix fois de Prédiction à Statistiques et retour ne demande qu'UN retour pour
 * revenir où l'on était avant. ChartPage fait de même dans l'autre sens.
 *
 * `PredictionPage` reste le seul export public : `routes.tsx` est inchangé.
 */

import { useCallback, useState } from "react";
import { useParams, useNavigate } from "react-router";
import { BottomNav } from "../components/BottomNav";
import "../components/rink-theme.css";
import { useI18n } from "../i18n";
import { Button, PageHeader } from "../ui";
import { TwinModeBadge } from "../components/TwinMode";
import { GamePrediction } from "./prediction/GamePrediction";
import { PlayerPrediction } from "./prediction/PlayerPrediction";
import { TeamPrediction } from "./prediction/TeamPrediction";
import { NotFound, PredictionTitleCtx, RevealModeCtx } from "./prediction/predictionShared";
import { FoldAllProvider } from "./prediction/foldAll";
import { TopBetsProvider } from "./prediction/topBetsRegistry";


export function PredictionPage() {
  const { type, id } = useParams<{ type: string; id: string }>();
  const navigate = useNavigate();
  const { t } = useI18n();
  const key = `${type}:${id}`;
  // Titre posé par la page du sujet ; ignoré s'il appartient au sujet d'avant.
  const [title, setTitle] = useState<{ key: string; text: string } | null>(null);
  const subjectTitle = title?.key === key ? title.text : null;
  const setSubjectTitle = useCallback((text: string) => setTitle({ key, text }), [key]);

  // La page Statistiques du même sujet (club : son espace, joueur, match).
  const statsTo = id && (type === "game" || type === "team" || type === "player")
    ? `/stats/chart/${type}/${type === "team" ? id.toLowerCase() : id}`
    : undefined;

  const goBack = () => {
    // `idx` 0 = première page ouverte dans l'app : rien à quoi revenir.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate("/stats");
  };

  const renderContent = () => {
    if (!type || !id) return <NotFound />;
    switch (type) {
      case "game":    return <GamePrediction gameId={id} />;
      case "team":    return <TeamPrediction teamId={id} />;
      case "player":  return <PlayerPrediction playerId={id} />;
      default:        return <NotFound />;
    }
  };

  return (
    <RevealModeCtx.Provider value="ml">
      <PredictionTitleCtx.Provider value={setSubjectTitle}>
        {/* 2026-12-09 (demande du user) : la page porte son MODE — violet pour
            Prédiction, vert sarcelle pour sa jumelle Statistiques — dans le
            liseré de l'en-tête, la pastille du sous-titre et la barre des
            titres de section. Le bouton vers la jumelle reste un simple bouton
            en haut à droite (le user a refusé un sélecteur à 2 segments). */}
        <div data-mode="prediction" className="flex flex-col min-h-screen bg-page pb-[calc(6rem+env(safe-area-inset-bottom,0px))] max-w-[430px] md:max-w-5xl mx-auto w-full">
          <PageHeader
            title={subjectTitle ?? t("pred.title")}
            subtitle={<TwinModeBadge mode="prediction" />}
            back={{ label: t("common.back"), onClick: goBack }}
            accent="var(--ui-mode)"
            actions={statsTo ? (
              <Button variant="secondary" size="sm" to={statsTo} replace>{t("stats.statistics")}</Button>
            ) : undefined}
          />

          <div className="flex-1 px-4 py-4">
            {/* Registre du « Top 90% + » et ordre « tout plier » : propres à
                CETTE page — la clé les remet à zéro d'un sujet à l'autre. */}
            <FoldAllProvider key={key}>
              <TopBetsProvider>
                {renderContent()}
              </TopBetsProvider>
            </FoldAllProvider>
          </div>

          <BottomNav />
        </div>
      </PredictionTitleCtx.Provider>
    </RevealModeCtx.Provider>
  );
}
