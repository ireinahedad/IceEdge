import { useEffect, useState } from "react";
import { profileApiService } from "../../../services/userService";
import { UserRow, UserTag } from "../../../components/UserIdentity";
import { UserSheet } from "../../../components/UserSheet";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { useI18n } from "../../../i18n";
import { userErrorMessage } from "../../../services/errors";
import type { ChatRoom, ChatRoomMember } from "../../../types/user";
import { Button, Dialog } from "../../../ui";

// ─── Membres d'un salon (l'admin peut retirer / nommer admin) ─────────────────
//
// 2026-12-08 (lot B de la refonte) : `ui/Dialog` (portail, role="dialog",
// Échap, focus — c'était un `fixed` maison) ; « Demote / Make admin / Kick »
// traduits et en `ui/Button` ; tokens seulement.

export function MembersModal({ room, currentUserId, onClose }: {
  room: ChatRoom;
  currentUserId: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [members, setMembers] = useState<ChatRoomMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Toucher un membre ouvre sa fiche — c'est de là qu'on bloque quelqu'un sans
  // avoir à retrouver un de ses messages (R4.3c bis).
  const [openUser, setOpenUser] = useState<ChatRoomMember | null>(null);
  // Remplace `window.confirm("Remove this member from the room?")`, qui n'était
  // ni traduit ni cohérent avec le reste de l'app, et qui gèle le fil en
  // WKWebView.
  const [kickTarget, setKickTarget] = useState<ChatRoomMember | null>(null);
  const isAdmin = room.role === "admin";

  function load() {
    profileApiService.getRoomMembers(room.id)
      .then(setMembers)
      .catch((e) => setError(userErrorMessage(e, t("error.generic"))))
      .finally(() => setLoading(false));
  }
  useEffect(load, [room.id]);

  async function handleKick(userId: string) {
    const target = members.find((m) => m.userId === userId) ?? null;
    setKickTarget(target);
  }

  async function confirmKick() {
    const target = kickTarget;
    setKickTarget(null);
    if (!target) return;
    try { await profileApiService.kickMember(room.id, target.userId); load(); }
    catch (e: any) { setError(userErrorMessage(e, t("error.generic"))); }
  }

  async function handlePromote(userId: string, role: "admin" | "member") {
    try { await profileApiService.setMemberRole(room.id, userId, role); load(); }
    catch (e: any) { setError(userErrorMessage(e, t("error.generic"))); }
  }

  return (
    <>
      {/* Fermée le temps de la fiche d'un membre : UserSheet (partagée, z-70)
          passerait SOUS cette fenêtre, rendue plus tard dans <body>. */}
      <Dialog
        open={!openUser}
        placement="bottom"
        title={`${t("chat.membersMenu")} · ${loading ? room.memberCount : members.length}`}
        closeLabel={t("common.close")}
        onClose={onClose}
        className="max-h-[75dvh] overflow-y-auto"
      >
        {error && <p role="alert" className="text-label text-danger mb-3">{error}</p>}
        {loading ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            {[1, 2, 3].map((i) => <div key={i} className="h-12 bg-surface rounded-xl animate-pulse" />)}
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {members.map((m) => (
              <li key={m.userId} className="rounded-xl bg-surface border border-line px-3 py-2.5">
                <UserRow
                  user={m}
                  onClick={() => setOpenUser(m)}
                  badges={
                    <>
                      {m.role === "admin" && <UserTag tone="accent">{t("chat.adminBadge")}</UserTag>}
                      {m.userId === currentUserId && <UserTag>{t("league.you")}</UserTag>}
                    </>
                  }
                  actions={isAdmin && m.userId !== currentUserId ? (
                    <>
                      <Button variant="tertiary" size="sm" onClick={() => handlePromote(m.userId, m.role === "admin" ? "member" : "admin")}>
                        {m.role === "admin" ? t("chat.demote") : t("chat.makeAdmin")}
                      </Button>
                      <Button variant="destructive" size="sm" onClick={() => handleKick(m.userId)}>
                        {t("chat.kick")}
                      </Button>
                    </>
                  ) : undefined}
                />
              </li>
            ))}
          </ul>
        )}
      </Dialog>

      {openUser && (
        <UserSheet
          user={openUser}
          isSelf={openUser.userId === currentUserId}
          badges={openUser.role === "admin" ? <UserTag tone="accent">{t("chat.adminBadge")}</UserTag> : undefined}
          onClose={() => setOpenUser(null)}
        />
      )}

      <ConfirmDialog
        open={kickTarget !== null}
        title={t("chat.removeMemberTitle", { name: kickTarget?.displayName || kickTarget?.username || "" })}
        description={t("chat.removeMemberDescription")}
        confirmLabel={t("chat.removeMemberCta")}
        onConfirm={confirmKick}
        onCancel={() => setKickTarget(null)}
      />
    </>
  );
}
