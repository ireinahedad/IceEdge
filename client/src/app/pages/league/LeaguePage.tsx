// pages/league/LeaguePage.tsx
//
// Lot A de la refonte (2026-12-08) : l'onglet vit dans l'URL (`?tab=chat`),
// en-tête `PageHeader` (voir LeagueHeader), recherche en `ui/SearchField`,
// classement sans fenêtre de profil (une ligne = un lien vers /player/:id).

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { BottomNav } from "../../components/BottomNav";
import { LeagueHeader, type LeagueTab } from "./LeagueHeader";
import { FullLeaderboard } from "./FullLeaderBoard";
import { PlayerSearchBar, usePlayerSearch } from "./PlayerSearchBar";
import { ChatTab } from "./chat/ChatTab";
import { profileApiService } from "../../services/userService";
import { ErrorState } from "../../components/ErrorState";
import type { LeaderboardEntry, ChatRoom } from "../../types/user";
import "./league-theme.css";

export function LeaguePage() {
  // 2026-11-22 : on arrive sur le classement (podium en tête), plus sur le chat.
  // 2026-12-08 : l'onglet est lu dans l'URL (`?tab=chat`), posé par les liens
  // de l'en-tête — plus d'état React en double.
  const [params] = useSearchParams();
  const tab: LeagueTab = params.get("tab") === "chat" ? "chat" : "leaderboard";
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  /**
   * Les salons — UNE seule source pour toute la page (2026-12-08, lot B).
   *
   * Avant, LeaguePage (pour la pastille de non-lus) et ChatTab (pour la liste)
   * tenaient chacun leur copie : une seule requête réseau grâce à `getShared`,
   * mais ouvrir un salon remettait ses non-lus à 0 dans la copie du chat
   * seulement — la pastille de l'onglet ne baissait jamais. ChatTab reçoit
   * maintenant la liste et son setter.
   * `null` = en cours ; une erreur est GARDÉE (l'onglet Chat affiche
   * ErrorState + Réessayer au lieu de « 0 salon »). La pastille, elle, se tait.
   */
  const [rooms, setRooms] = useState<ChatRoom[] | null>(null);
  const [roomsError, setRoomsError] = useState<unknown>(null);
  const [roomsKey, setRoomsKey] = useState(0);
  /**
   * L'échec du CLASSEMENT seulement.
   *
   * Les deux appels avaient un `.catch(() => [])` : un classement injoignable
   * s'affichait comme un classement vide, sans un mot. Celui des salons garde
   * son repli — l'onglet Chat a sa propre gestion et le badge de non-lus ne
   * doit pas empêcher le classement de s'afficher.
   */
  const [lbError, setLbError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // La recherche de joueur appartient à la PAGE, pas à un onglet : la barre
  // l'affiche, le classement s'en sert comme filtre. Un seul appel réseau pour
  // les deux (voir PlayerSearchBar).
  const playerSearch = usePlayerSearch();

  useEffect(() => {
    setLoading(true);
    setLbError(null);
    profileApiService.getLeaderboard()
      .then(setLeaderboard)
      .catch((err: unknown) => setLbError(err ?? new Error("leaderboard load failed")))
      .finally(() => setLoading(false));
  }, [reloadKey]);

  useEffect(() => {
    setRooms(null);
    setRoomsError(null);
    profileApiService.getChatRooms()
      .then(setRooms)
      .catch((err: unknown) => { setRoomsError(err ?? new Error("rooms load failed")); setRooms([]); });
  }, [roomsKey]);

  const totalUnread = (rooms ?? []).reduce((acc, r) => acc + (r.unread ?? 0), 0);

  return (
    /* La page est jouée depuis le centre de l'aréna, mais les gradins ont été
       retirés (2026-09-03) : il ne reste que la pénombre du bol en fond, et
       tout le reste est du mobilier de stade. Pas de glace ici — la page
       League n'est pas un match, c'est la foule autour du match. */
    /* Onglet Chat : la page fait EXACTEMENT la hauteur de l'écran (h-dvh), pour
       que la liste des messages défile en elle-même et que la zone de saisie
       reste au-dessus de la barre du bas (2026-12-08 — avant, avec
       `min-h-screen`, la liste s'allongeait : 43 messages → saisie à ~3 700 px,
       salon ouvert sur les plus anciens). Le classement garde sa hauteur libre. */
    <div className={`arena-stage flex flex-col ${tab === "chat" ? "h-dvh" : "min-h-screen"} text-fg max-w-[430px] md:max-w-5xl mx-auto w-full`}>
      <LeagueHeader tab={tab} totalUnread={totalUnread} />

      {/* 2026-12-08 (décision du user, lot B) : chaque onglet a SA recherche —
          joueur sur Classement (le tableau filtre), salon ou code sur Chat
          (dans RoomList). Deux champs empilés sur Chat, c'était le défaut. */}
      {tab === "leaderboard" && (
        <div className="relative z-30 px-4 pt-2 flex-shrink-0">
          <PlayerSearchBar search={playerSearch} />
        </div>
      )}

      {/* Single pane driven by the tab bar (Classement is the default), on all sizes. */}
      <div className="relative z-10 flex-1 flex flex-col px-4 pb-[calc(7rem+env(safe-area-inset-bottom,0px))] pt-4 overflow-hidden min-h-0">
        {/* Chat */}
        {/* Monté SEULEMENT sur l'onglet Chat (2026-12-08) : caché, il ouvrait
            quand même le socket et chargeait les votes du jour sur Classement.
            Le salon ouvert vit dans l'URL (`&room=`), rien ne se perd. */}
        {tab === "chat" && (
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <ChatTab
              rooms={rooms}
              setRooms={setRooms}
              error={roomsError}
              onRetry={() => setRoomsKey((k) => k + 1)}
            />
          </div>
        )}

        {/* Classement — c'est lui-même le tableau indicateur, donc cette
            enveloppe ne défile pas : c'est la dalle, à l'intérieur du caisson,
            qui défile. `overflow-hidden` ici est ce qui permet au cadre du
            tableau de tenir toute la hauteur de la page. */}
        <div
          className={`${tab === "leaderboard" ? "flex" : "hidden"} flex-col flex-1 min-h-0 overflow-hidden`}
        >
          {loading ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-14 bg-surface rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : lbError ? (
            <ErrorState error={lbError} onRetry={() => setReloadKey((k) => k + 1)} />
          ) : (
            <FullLeaderboard
              entries={leaderboard}
              search={playerSearch.query}
              remoteResults={playerSearch.results}
            />
          )}
        </div>
      </div>

      <BottomNav />
    </div>
  );
}