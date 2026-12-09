import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { profileApiService } from "../../../services/userService";
import { useAuthGate } from "../../../context/AuthGateContext";
import { useAuth } from "../../../context/AuthContext";
import { useI18n } from "../../../i18n";
import type { ChatRoom, UserProfile } from "../../../types/user";
import { ErrorState } from "../../../components/ErrorState";
import { Button, EmptyState } from "../../../ui";
import { MessageSquare } from "lucide-react";
import { CreateRoomModal } from "./CreateRoomModal";
import { RoomList } from "./RoomList";
import { RoomChat } from "./RoomChat";
import { roomSearch } from "./chatFormat";

// ─── ChatTab — liste des salons, salon ouvert, création ──────────────────────
//
// 2026-12-08 (lot B de la refonte) :
//   • Le salon ouvert vit dans l'URL (`?tab=chat&room=ID`, décision du user) :
//     ouvrir = un lien (push), le retour du téléphone ramène à la liste au lieu
//     de quitter la Communauté.
//   • La liste des salons appartient à LeaguePage (une seule source : la
//     pastille de non-lus de l'onglet baisse quand on lit un salon).
//   • Échec du chargement → ErrorState + Réessayer (affichait « 0 salon »).
//   • ≥ 1024 px : liste à gauche, salon à droite (décision du user).

const LIST_SEARCH = "?tab=chat";

export function ChatTab({ rooms, setRooms, error, onRetry }: {
  /** `null` = en cours de chargement. */
  rooms: ChatRoom[] | null;
  setRooms: Dispatch<SetStateAction<ChatRoom[] | null>>;
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const { user } = useAuth();
  const { requireAuth } = useAuthGate();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const roomId = params.get("room");
  const currentUserId = user?.id ?? "";
  const [showCreate, setShowCreate] = useState(false);
  const [me, setMe] = useState<UserProfile | null>(null);

  const activeRoom = roomId && rooms ? rooms.find((r) => r.id === roomId) ?? null : null;
  const loaded = rooms !== null;

  useEffect(() => {
    // Le vrai profil, une fois — pour dessiner tout de suite ses propres messages.
    profileApiService.getProfile().then(setMe).catch(() => {});
  }, []);

  // Ouvrir un salon, c'est l'avoir lu : la pastille de l'onglet baisse aussi.
  useEffect(() => {
    if (!roomId) return;
    setRooms((prev) => prev && prev.some((r) => r.id === roomId && r.unread)
      ? prev.map((r) => (r.id === roomId ? { ...r, unread: 0 } : r))
      : prev);
  }, [roomId, loaded, setRooms]);

  const patch = (fn: (prev: ChatRoom[]) => ChatRoom[]) => setRooms((prev) => fn(prev ?? []));

  // Redirections APRÈS une action (créer, rejoindre, quitter) : là, navigate()
  // est le bon outil — ouvrir un salon depuis la liste, lui, est un lien.
  const openRoom = (id: string) => navigate({ search: roomSearch(id) });
  const toList = () => navigate({ search: LIST_SEARCH }, { replace: true });

  // Retour = l'historique s'il existe, sinon la liste (salon ouvert par un lien).
  function back() {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else toList();
  }

  // Les visiteurs lisent ; créer un salon demande un compte.
  function openCreate() {
    if (!requireAuth("gate.createRoom")) return;
    setShowCreate(true);
  }

  function handleUpdateRoom(updated: ChatRoom) {
    patch((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  }

  function handleCreateRoom(room: ChatRoom) {
    patch((prev) => [...prev, room]);
    openRoom(room.id);
  }

  function handleJoined(room: ChatRoom) {
    patch((prev) => prev.some((r) => r.id === room.id) ? prev.map((r) => (r.id === room.id ? room : r)) : [...prev, room]);
    openRoom(room.id);
  }

  function handleLeft(id: string) {
    toList();
    // Le serveur fait foi : un salon public reste visible, un privé disparaît.
    profileApiService.getChatRooms().then(setRooms).catch(() => {
      patch((prev) => prev.filter((r) => r.id !== id));
    });
  }

  function handleDeleted(id: string) {
    toList();
    patch((prev) => prev.filter((r) => r.id !== id));
  }

  async function handlePinToggle(room: ChatRoom) {
    if (!requireAuth("gate.pinRoom")) return;
    try {
      const updated = await profileApiService.pinRoom(room.id, !room.isPinned);
      patch((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch { /* non bloquant : l'épingle garde son état visible */ }
  }

  const listPane = !loaded ? (
    <div className="flex flex-col gap-2" aria-busy="true">
      {[1, 2, 3, 4].map((i) => <div key={i} className="h-16 bg-surface rounded-2xl animate-pulse" />)}
    </div>
  ) : error ? (
    <ErrorState error={error} title={t("chat.loadRoomsFailed")} onRetry={onRetry} />
  ) : (
    <RoomList
      rooms={rooms}
      activeRoomId={activeRoom?.id ?? null}
      onCreateNew={openCreate}
      onPinToggle={handlePinToggle}
      onJoined={handleJoined}
    />
  );

  let roomPane: ReactNode;
  if (activeRoom) {
    roomPane = (
      <RoomChat
        key={activeRoom.id}
        room={activeRoom}
        currentUserId={currentUserId}
        me={me}
        onBack={back}
        onUpdate={handleUpdateRoom}
        onLeft={handleLeft}
        onDeleted={handleDeleted}
        onPinToggle={handlePinToggle}
      />
    );
  } else if (roomId && loaded && !error) {
    // Lien vers un salon disparu, quitté, ou privé dont on n'est pas membre.
    roomPane = (
      <EmptyState
        icon={<MessageSquare size={22} />}
        message={t("chat.roomNotFound")}
        action={<Button variant="secondary" size="sm" to={{ search: LIST_SEARCH }} replace>{t("chat.backToRooms")}</Button>}
      />
    );
  } else {
    // Ordinateur seulement : sur téléphone, cette colonne est cachée sans salon.
    roomPane = <EmptyState icon={<MessageSquare size={22} />} message={t("chat.pickRoom")} />;
  }

  const roomOpen = !!roomId;
  return (
    <div className="flex flex-1 min-h-0 gap-5">
      <div className={`${roomOpen ? "hidden lg:flex" : "flex"} flex-col min-h-0 w-full lg:w-[340px] lg:flex-shrink-0`}>
        {listPane}
      </div>
      <div className={`${roomOpen ? "flex" : "hidden lg:flex"} flex-col flex-1 min-w-0 min-h-0`}>
        {roomPane}
      </div>

      {showCreate && (
        <CreateRoomModal
          onClose={() => setShowCreate(false)}
          onCreate={handleCreateRoom}
        />
      )}
    </div>
  );
}
