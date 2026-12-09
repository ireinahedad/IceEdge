import { useEffect, useState } from "react";
import { toast } from "../../../toast";
import { profileApiService } from "../../../services/userService";
import { useAuthGate } from "../../../context/AuthGateContext";
import { useI18n } from "../../../i18n";
import type { ChatRoom } from "../../../types/user";
import { Button, Card, CardAction, EmptyState, IconButton, SearchField, SectionHeader } from "../../../ui";
import { PickemSection } from "./PickemSection";
import { roomSearch, shortAgo } from "./chatFormat";

import { Lock, Pin, Plus } from "lucide-react";
import { userErrorMessage } from "../../../services/errors";

// ─── Liste des salons ─────────────────────────────────────────────────────────
// Une page sans onglets : les votes du jour, puis « Privé » (salons privés dont
// je suis membre) et « Public » (tous les salons publics), chacun repliable.
//
// 2026-12-08 (lot B de la refonte) :
//   • UNE recherche (salon ou code) et UN bouton « Nouveau salon », en tête —
//     il y avait « + Nouveau salon » en haut ET « Créer un nouveau salon » en bas.
//   • Une rangée = `Card tone="plain"` cliquable (lien vers `?room=`), décision
//     du user : plus de casier de vestiaire ni de panneau de bande, le cadenas
//     dit « privé ». Épingler / Rejoindre / Masquer passent par `CardAction`.
//   • Épingle = IconButton nommé avec `pressed` (3 épingles sans nom avant).
//   • Âge du dernier message traduit (« à l'instant », « 4 min » — était « now »).

const HIDDEN_ROOMS_KEY = "iceedge_hidden_rooms";

export function RoomList({ rooms, activeRoomId, onCreateNew, onPinToggle, onJoined }: {
  rooms: ChatRoom[];
  /** Le salon affiché à côté (ordinateur) : sa rangée est marquée. */
  activeRoomId: string | null;
  onCreateNew: () => void;
  onPinToggle: (room: ChatRoom) => void;
  onJoined: (room: ChatRoom) => void;
}) {
  const { t } = useI18n();
  const { requireAuth } = useAuthGate();
  const [search, setSearch] = useState("");
  const [openPublic, setOpenPublic] = useState(true);
  const [openPrivate, setOpenPrivate] = useState(true);
  const [codeResult, setCodeResult] = useState<ChatRoom | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(HIDDEN_ROOMS_KEY) ?? "[]"); } catch { return []; }
  });

  function hideRoom(id: string) {
    const next = [...hiddenIds, id];
    setHiddenIds(next);
    try { localStorage.setItem(HIDDEN_ROOMS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }
  function resetHidden() {
    setHiddenIds([]);
    try { localStorage.setItem(HIDDEN_ROOMS_KEY, "[]"); } catch { /* ignore */ }
  }

  const q = search.trim().toLowerCase();
  const matches = (r: ChatRoom) => !q || r.name.toLowerCase().includes(q) || (r.description ?? "").toLowerCase().includes(q);

  // Les salons épinglés remontent en tête de leur section.
  const byPinned = (a: ChatRoom, b: ChatRoom) => Number(!!b.isPinned) - Number(!!a.isPinned);
  const publicRooms  = rooms.filter((r) => !r.isPrivate && !hiddenIds.includes(r.id) && matches(r)).sort(byPinned);
  const privateRooms = rooms.filter((r) => r.isPrivate && r.isMember && matches(r)).sort(byPinned);
  const hiddenCount  = rooms.filter((r) => !r.isPrivate && hiddenIds.includes(r.id)).length;

  // Une recherche qui ressemble à un code et ne trouve aucun salon : on cherche le code.
  const looksLikeCode = /^[a-zA-Z0-9]{4,10}$/.test(search.trim()) && publicRooms.length === 0 && privateRooms.length === 0;

  async function handleJoinPublic(room: ChatRoom) {
    if (!requireAuth("gate.joinRoom")) return;
    setJoiningId(room.id);
    try {
      const joined = await profileApiService.joinRoom(room.id);
      onJoined(joined);
    } catch (e: any) {
      toast.error(userErrorMessage(e, t("chat.joinFailed")));
    } finally {
      setJoiningId(null);
    }
  }

  useEffect(() => {
    setCodeResult(null);
    setCodeError(null);
    if (!looksLikeCode) return;
    const timer = setTimeout(() => {
      profileApiService.lookupRoomByCode(search.trim())
        .then(setCodeResult)
        .catch(() => setCodeError(t("chat.noCode")));
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  async function handleJoinByCode() {
    if (!codeResult) return;
    if (!requireAuth("gate.joinRoom")) return;
    setJoining(true);
    try {
      const room = await profileApiService.joinRoomByCode(search.trim());
      setSearch("");
      setCodeResult(null);
      onJoined(room);
    } catch (e: any) {
      const message = userErrorMessage(e, t("chat.joinFailed"));
      setCodeError(message);
      toast.error(message);
    } finally {
      setJoining(false);
    }
  }

  function RoomRow({ room }: { room: ChatRoom }) {
    const isMine = !!room.isMember;
    return (
      <Card
        as="li"
        tone="plain"
        padding="sm"
        to={{ search: roomSearch(room.id) }}
        label={t("chat.openRoomNamed", { name: room.name })}
        current={room.id === activeRoomId}
        className={room.id === activeRoomId ? "ring-1 ring-action/70" : ""}
      >
        <div className="flex items-center gap-3">
          <div className="relative flex-shrink-0">
            {/* La couleur du salon est une DONNÉE (choisie à sa création). */}
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-emphasis font-bold text-white bg-surface-2"
              style={room.color ? { background: room.color } : undefined}
              aria-hidden
            >
              {room.icon}
            </div>
            {room.isLive && (
              <span aria-hidden className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-live animate-pulse border-2 border-page" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-title font-bold text-fg truncate">{room.name}</span>
              {room.isPrivate && (
                <Lock size={12} className="text-fg-3 flex-shrink-0" role="img" aria-label={t("chat.privateLabel")} />
              )}
              {room.role === "admin" && (
                <span className="text-caption text-action border border-action/40 rounded-full px-1.5 flex-shrink-0">{t("chat.adminBadge")}</span>
              )}
              {room.isLive && (
                <span className="text-caption font-bold text-live border border-live/40 rounded-full px-1.5 flex-shrink-0">{t("common.live")}</span>
              )}
            </div>
            <p className="text-label text-fg-2 truncate">{room.lastMessage || room.description}</p>
            <p className="text-caption text-fg-3">{room.memberCount} {t("common.members")}</p>
          </div>

          {isMine ? (
            <div className="flex flex-col items-end gap-1 flex-shrink-0">
              <span className="text-caption text-fg-3 tabular-nums">{shortAgo(room.lastMessageAt, t)}</span>
              <CardAction>
                <IconButton
                  variant="ghost"
                  size="sm"
                  label={room.isPinned ? t("chat.unpinRoomNamed", { name: room.name }) : t("chat.pinRoomNamed", { name: room.name })}
                  pressed={!!room.isPinned}
                  icon={<Pin size={14} />}
                  onClick={() => onPinToggle(room)}
                />
              </CardAction>
            </div>
          ) : (
            <CardAction className="flex flex-col items-end gap-1 flex-shrink-0">
              <Button variant="secondary" size="sm" loading={joiningId === room.id} onClick={() => handleJoinPublic(room)}>
                {t("chat.join")}
              </Button>
              <Button variant="link" size="sm" onClick={() => hideRoom(room.id)}>
                {t("chat.hide")}
              </Button>
            </CardAction>
          )}
        </div>
      </Card>
    );
  }

  const section = (title: string, list: ChatRoom[], open: boolean, toggle: () => void, empty: string) => (
    <section>
      <SectionHeader
        title={title}
        count={list.length}
        collapsible={{ collapsed: !open, onToggle: toggle, showLabel: t("home.show"), hideLabel: t("home.hide") }}
      />
      {open && (list.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {list.map((r) => <RoomRow key={r.id} room={r} />)}
        </ul>
      ) : (
        !codeResult && <EmptyState compact message={empty} />
      ))}
    </section>
  );

  return (
    <div className="flex flex-col gap-4 overflow-y-auto min-h-0 pb-2 -mx-1 px-1">
      {/* Chercher un salon OU entrer un code, et le seul bouton de création. */}
      <div className="flex items-center gap-2">
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={t("chat.searchRooms")}
          clearLabel={t("common.clear")}
          className="flex-1 min-w-0"
        />
        <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={onCreateNew} className="flex-shrink-0">
          {t("chat.newRoom")}
        </Button>
      </div>

      {/* Résultat de la recherche par code */}
      {codeResult && (
        <Card tone="plain" padding="sm" className="ring-1 ring-action/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-surface-2 flex items-center justify-center text-emphasis font-bold flex-shrink-0" aria-hidden>
              {codeResult.icon}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-title font-bold text-fg truncate">{codeResult.name}</span>
                {codeResult.isPrivate && <Lock size={12} className="text-fg-3 flex-shrink-0" role="img" aria-label={t("chat.privateLabel")} />}
              </div>
              <p className="text-caption text-fg-3">{codeResult.memberCount} {t("common.members")}</p>
            </div>
            <Button variant="primary" size="sm" onClick={handleJoinByCode} loading={joining}>
              {codeResult.isMember ? t("chat.open") : t("chat.join")}
            </Button>
          </div>
        </Card>
      )}
      {codeError && looksLikeCode && (
        <p role="status" className="text-caption text-fg-3 text-center">{codeError}</p>
      )}

      {/* Votes du jour (pick'em, F3) — repliable, au-dessus des salons. */}
      <PickemSection />

      {section(t("chat.sectionPrivate"), privateRooms, openPrivate, () => setOpenPrivate((v) => !v), t("chat.noPrivateRooms"))}
      <div>
        {section(t("chat.sectionPublic"), publicRooms, openPublic, () => setOpenPublic((v) => !v), t("chat.noPublicRooms"))}
        {openPublic && hiddenCount > 0 && (
          <div className="flex justify-center mt-2">
            <Button variant="link" size="sm" onClick={resetHidden}>
              {t("chat.showHidden", { n: hiddenCount })}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
