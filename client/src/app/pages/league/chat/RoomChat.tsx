import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { toast } from "../../../toast";
import { MessageBubble } from "./MessageBubble";
import { MembersModal } from "./MembersModal";
import { ReportModal } from "./ReportModal";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { UserSheet } from "../../../components/UserSheet";
import { profileApiService } from "../../../services/userService";
import { useChatSocket } from "../../../hooks/useChatSocket";
import { useAuthGate } from "../../../context/AuthGateContext";
import { useBlocks } from "../../../context/BlockContext";
import { useI18n } from "../../../i18n";
import type { ChatRoom, ChatMessage, UserProfile, ReportReason } from "../../../types/user";

import { Lock, Copy, Pin, Users, ClipboardList, LogOut, Trash2, X, ArrowLeft, ArrowUp, MoreHorizontal } from "lucide-react";
import { userErrorMessage } from "../../../services/errors";
import { Button, Dialog, EmptyState, IconButton, Notice } from "../../../ui";
import { TAG_CLASS, tagLabel } from "./chatFormat";

// ─── Salon ouvert ─────────────────────────────────────────────────────────────
//
// 2026-12-08 (lot B de la refonte) :
//   • La page fait la hauteur de l'écran sur l'onglet Chat (LeaguePage) : la
//     liste des messages défile EN ELLE-MÊME, s'ouvre en bas, et la saisie
//     reste au-dessus de la barre du bas.
//   • En-tête : retour, nom, statut, options — boutons nommés (←, ⋯ et ↑
//     n'avaient pas de nom). Le retour est caché ≥ 1024 px (liste à côté).
//   • Options du salon dans une feuille `ui/Dialog` (Échap, focus) ; « Règles »
//     est un lien (était `navigate("/terms")`).
//   • Plus de « 0 en ligne » quand le socket n'est pas connecté : « Connexion… ».
//   • Étiquettes traduites, bascules `pressed` ; tokens seulement.

/**
 * Plafond de longueur d'un message.
 *
 * ⚠️ **Doit rester égal à `MAX_TEXT_LENGTH` de `server/src/services/chat.service.ts`**
 * (et donc à `chatSendMessageSchema`). Le serveur refusait déjà au-delà ; le
 * client, lui, ne le disait nulle part : on pouvait taper 3 000 caractères et
 * ne l'apprendre qu'au moment de l'envoi, message perdu de vue dans un bandeau
 * rouge. Un plafond qu'on ne découvre qu'en le heurtant est vécu comme une
 * panne — c'est le même raisonnement que le compteur de quota IA.
 */
const MAX_MESSAGE_CHARS = 1000;
/** À partir d'ici le compteur s'affiche. Avant, il ne serait que du bruit. */
const COUNTER_FROM = 900;

export function RoomChat({ room, currentUserId, me, onBack, onUpdate, onLeft, onDeleted, onPinToggle }: {
  room: ChatRoom;
  currentUserId: string;
  me: UserProfile | null;
  onBack: () => void;
  onUpdate: (updated: ChatRoom) => void;
  onLeft: (roomId: string) => void;
  onDeleted: (roomId: string) => void;
  onPinToggle: (room: ChatRoom) => void;
}) {
  const { t } = useI18n();
  const { requireAuth } = useAuthGate();
  const { isBlocked, ensureLoaded, block } = useBlocks();
  const {
    messages, onlineCount, connected,
    mergeMessages, appendOptimistic, confirmMessage, removeMessage,
    resyncKey, authError, roomError,
  } = useChatSocket(room.id);
  const [input, setInput] = useState("");
  const [tag, setTag] = useState<"pick" | "analysis" | undefined>();
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<ChatMessage | null>(null);
  const [reporting, setReporting] = useState(false);
  const [blockTarget, setBlockTarget] = useState<ChatMessage | null>(null);
  /**
   * La confirmation générique qui remplace les trois `window.confirm()`.
   *
   * UN seul état pour trois gestes destructifs plutôt qu'un booléen par geste :
   * les trois posent exactement la même question à l'utilisateur (« es-tu
   * sûr ? »), seul le texte et l'action changent. Trois états auraient aussi
   * permis d'en ouvrir deux à la fois, ce que `window.confirm()` rendait
   * impossible par construction.
   *
   * ⚠️ `run` est appelée APRÈS la fermeture : une action qui démonte ce
   * composant (quitter ou supprimer le salon) laisserait sinon un `setState`
   * sur un composant démonté.
   */
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description?: string;
    cta: string;
    run: () => void;
  } | null>(null);
  const [sheetUser, setSheetUser] = useState<ChatMessage | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  /**
   * L'utilisateur est-il collé au bas de la liste ?
   *
   * Une `ref` et non un `state` : la valeur est lue dans un effet et mise à
   * jour à chaque événement de défilement — en faire un état re-rendrait toute
   * la liste des messages à chaque pixel défilé.
   */
  const atBottomRef = useRef(true);
  /** Le tout premier positionnement doit être instantané, pas animé. */
  const firstScrollDoneRef = useRef(false);
  const isAdmin = room.role === "admin";

  // R4.3d — la liste de blocage, chargée une fois quand on ouvre un salon.
  useEffect(() => { ensureLoaded(); }, [ensureLoaded]);

  /**
   * R4.3d — le SEUL filtre de blocage du chat, appliqué au rendu.
   *
   * Le serveur filtre déjà l'historique en SQL (R4.2f), mais PAS le direct : il
   * diffuse à toute la salle (R4.2g), donc le message d'une personne bloquée
   * arrive quand même ici. Filtrer à l'affichage couvre les deux chemins d'un
   * coup, au lieu d'un filtre dans le hook de socket plus un autre à
   * l'historique — et surtout, débloquer quelqu'un fait revenir ses messages
   * immédiatement, sans rappeler le serveur.
   */
  const visibleMessages = useMemo(
    () => messages.filter((m) => !isBlocked(m.userId)),
    [messages, isBlocked],
  );

  /**
   * L'historique HTTP — au montage, puis à chaque fois que le hook réclame une
   * resynchronisation (`resyncKey` : reconnexion du socket, ou retour au
   * premier plan).
   *
   * Une resynchro ne se comporte PAS comme un montage :
   *   • elle FUSIONNE (`mergeMessages`) au lieu d'écraser — sinon un message
   *     optimiste encore en vol disparaît, et tout ce qui précède la fenêtre
   *     d'historique aussi ;
   *   • elle ne repasse pas l'écran en « chargement », qui clignoterait à
   *     chaque retour au premier plan ;
   *   • elle n'affiche pas son échec : on est déjà en train de récupérer d'une
   *     coupure, un bandeau rouge de plus n'aide personne. Le prochain
   *     `visibilitychange` réessaiera.
   */
  useEffect(() => {
    const isResync = resyncKey > 0;
    if (!isResync) setLoadingMessages(true);
    profileApiService.getRoomMessages(room.id)
      // Toujours fusionner, jamais remplacer — même au montage : le socket peut
      // avoir livré un message pendant que cette requête était en vol.
      .then(mergeMessages)
      .catch((e) => { if (!isResync) setErrorMsg(userErrorMessage(e, t("chat.loadFailed"))); })
      .finally(() => { if (!isResync) setLoadingMessages(false); });
  }, [room.id, resyncKey]);

  /**
   * Les deux pannes que le socket sait nommer, dans le bandeau qui existait
   * déjà. Sans ça, une session expirée ou un accès refusé se traduisaient par
   * un salon qui ne reçoit plus rien, sans un mot.
   */
  useEffect(() => {
    if (authError) setErrorMsg(t("chat.sessionExpired"));
    else if (roomError) {
      setErrorMsg(roomError === "Access denied" ? t("chat.accessDenied") : t("chat.roomJoinFailed"));
    }
  }, [authError, roomError, t]);

  /**
   * Défilement automatique — mais seulement si on y était déjà.
   *
   * Avant : `bottomRef.scrollIntoView({behavior:"smooth"})` à chaque nouveau
   * message. Deux défauts, tous les deux visibles au doigt :
   *
   *   1. **Remonter lire l'historique était impossible** dans un salon actif :
   *      chaque message arrivant renvoyait l'utilisateur en bas, au milieu de
   *      sa lecture.
   *   2. `scrollIntoView` fait défiler **tous les conteneurs ancêtres** sur
   *      iOS, pas seulement la liste — la page entière bougeait sous la barre
   *      de navigation. `scrollTo` sur le conteneur ne touche que lui.
   *
   * Le seuil de 80 px est la marge d'« il est en bas » : un pouce qui effleure
   * ne doit pas désarmer le suivi.
   */
  function markAtBottom() {
    const el = listRef.current;
    if (!el) return;
    atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  function scrollToBottom(smooth = true) {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    atBottomRef.current = true;
  }

  useEffect(() => {
    if (!visibleMessages.length) return;
    if (!firstScrollDoneRef.current) {
      // Arrivée dans le salon : on se pose en bas sans animation. Une
      // animation ferait défiler tout l'historique sous les yeux.
      firstScrollDoneRef.current = true;
      scrollToBottom(false);
      return;
    }
    if (atBottomRef.current) scrollToBottom();
  }, [visibleMessages.length]);

  // Changer de salon remet le suivi à zéro : on entre toujours par le bas.
  useEffect(() => {
    firstScrollDoneRef.current = false;
    atBottomRef.current = true;
  }, [room.id]);

  async function sendMessage() {
    const text = input.trim();
    if (!text) return;
    if (!requireAuth("gate.sendMessage")) return;

    // Capturés AVANT que les champs ne soient vidés : le `catch` plus bas doit
    // pouvoir tout remettre en place, réponse et étiquette comprises.
    const sentTag     = tag;
    const sentReplyTo = replyTo;

    setInput("");
    // Unique même pour deux envois dans la même milliseconde (double tap) :
    // `Date.now()` seul donnait deux bulles à la même clé React, et le retrait
    // de l'une en cas d'échec retirait les deux. `randomUUID` exige un
    // contexte sécurisé (https, localhost) — repli sur un suffixe aléatoire.
    const tempId = `optimistic_${globalThis.crypto?.randomUUID?.()
      ?? `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;

    // Optimistic: show immediately using the user's REAL profile
    const optimistic: ChatMessage = {
      id: tempId,
      userId: currentUserId,
      username: me?.username ?? "",
      displayName: me?.displayName ?? me?.username ?? "",
      avatar: me?.avatar ?? "",
      avatarUrl: me?.avatarUrl ?? null,
      tier: me?.tier ?? "rookie",
      text,
      sentAt: new Date().toISOString(),
      reactions: [],
      tag,
      replyTo: replyTo ? { username: replyTo.username, text: replyTo.text } : undefined,
    };
    appendOptimistic(optimistic);
    // Envoyer, c'est vouloir voir son message : on redescend même si on était
    // remonté dans l'historique.
    scrollToBottom();
    setTag(undefined);
    setReplyTo(null);

    try {
      // Confirm with server — socket will broadcast to others, we replace the optimistic copy
      const confirmed = await profileApiService.sendMessage(room.id, {
        text,
        tag,
        replyTo: replyTo ? { username: replyTo.username, text: replyTo.text } : undefined,
      });
      confirmMessage(tempId, confirmed);
      onUpdate({ ...room, lastMessage: text, lastMessageAt: confirmed.sentAt, unread: 0 });
    } catch (e: any) {
      /**
       * L'échec doit DÉFAIRE l'optimisme, sinon il ment.
       *
       * Avant, le `catch` ne faisait que poser le bandeau : la bulle restait à
       * l'écran comme un message envoyé, et le texte était perdu — l'input
       * ayant été vidé au départ. L'utilisateur croyait avoir écrit quelque
       * chose que personne n'a jamais reçu, et n'avait aucun moyen de le
       * récupérer. `removeMessage` existait déjà et n'était pas appelé ici.
       *
       * Pas de file de renvoi : le texte revient dans la zone de saisie avec sa
       * réponse et son étiquette, donc renvoyer, c'est appuyer sur Envoyer. Une
       * file demanderait un état de persistance qui n'a pas sa place la veille
       * d'un gel.
       */
      removeMessage(tempId);
      setInput(text);
      setTag(sentTag);
      setReplyTo(sentReplyTo);
      setErrorMsg(userErrorMessage(e, t("chat.sendFailed")));
    }
  }

  async function handleReact(msgId: string, emoji: string) {
    if (!requireAuth("gate.react")) return;
    // Optimistic toggle handled inside MessageBubble via local state
    try { await profileApiService.toggleReaction(room.id, msgId, emoji); } catch { /* non-blocking */ }
  }

  function handleDeleteMessage(msgId: string) {
    if (!requireAuth("gate.deleteMessage")) return;
    setConfirmAction({
      title: t("chat.deleteMessageConfirm"),
      cta: t("chat.deleteMessageConfirmCta"),
      run: async () => {
        removeMessage(msgId); // optimistic
        try {
          await profileApiService.deleteMessage(room.id, msgId);
        } catch (e: any) {
          setErrorMsg(userErrorMessage(e, t("chat.deleteFailed")));
        }
      },
    });
  }

  /**
   * Copie du code d'accès du salon.
   *
   * L'appel était `navigator.clipboard?.writeText(...)` et rien d'autre : le
   * menu se fermait, **aucun retour visuel**, et on ne savait pas si ça avait
   * marché. Sur iOS ça compte double — `writeText` échoue en dehors d'un geste
   * utilisateur ou hors contexte sécurisé, et le `?.` avalait aussi le cas où
   * l'API n'existe pas du tout, sans un mot. `sonner` était déjà branché dans
   * ce fichier.
   */
  async function copyJoinCode() {
    const code = room.joinCode ?? "";
    setMenuOpen(false);
    if (!code) return;
    try {
      if (!navigator.clipboard) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(code);
      toast.success(t("chat.codeCopied"));
    } catch {
      // Le code reste affiché dans le menu : le dire permet de le recopier à la
      // main plutôt que de se demander pourquoi le collage ne donne rien.
      toast.error(t("chat.codeCopyFailed", { code }));
    }
  }

  async function handleReport(payload: { reason: ReportReason; note?: string }) {
    const target = reportTarget;
    if (!target) return;
    setReporting(true);
    try {
      const res = await profileApiService.reportMessage(room.id, target.id, payload);
      setReportTarget(null);
      toast.success(res.alreadyReported ? t("report.already") : t("report.sent"));
      // Le serveur dit si CE signalement est celui qui a fait basculer le
      // masquage automatique : dans ce cas le message n'est plus servi à
      // personne, autant le retirer tout de suite plutôt qu'au rechargement.
      if (res.hidden) removeMessage(target.id);
    } catch (e: any) {
      toast.error(userErrorMessage(e, t("report.failed")));
    } finally {
      setReporting(false);
    }
  }

  async function handleBlock() {
    const target = blockTarget;
    if (!target) return;
    setBlockTarget(null);
    try {
      await block({
        id: target.userId,
        username: target.username,
        displayName: target.displayName,
        avatar: target.avatar,
        avatarUrl: target.avatarUrl,
      });
      toast.success(t("block.done", { name: target.displayName || target.username }));
    } catch (e: any) {
      toast.error(userErrorMessage(e, t("block.failed")));
    }
  }

  function handleLeave() {
    if (!requireAuth("gate.leaveRoom")) return;
    setConfirmAction({
      title: t("chat.leaveRoomTitle", { name: room.name }),
      description: t("chat.leaveRoomDescription"),
      cta: t("chat.leaveRoomCta"),
      run: async () => {
        try {
          await profileApiService.leaveRoom(room.id);
          onLeft(room.id);
        } catch (e: any) {
          setErrorMsg(userErrorMessage(e, t("chat.leaveFailed")));
        }
      },
    });
  }

  function handleDelete() {
    if (!requireAuth("gate.deleteRoom")) return;
    setConfirmAction({
      title: t("chat.deleteRoomTitle", { name: room.name }),
      description: t("chat.deleteRoomDescription"),
      cta: t("chat.deleteRoomCta"),
      run: async () => {
        try {
          await profileApiService.deleteRoom(room.id);
          onDeleted(room.id);
        } catch (e: any) {
          setErrorMsg(userErrorMessage(e, t("chat.deleteRoomFailed")));
        }
      },
    });
  }

  const menuItem = "w-full flex items-center justify-between gap-3 px-3 min-h-11 rounded-xl text-left text-body text-fg hover:bg-surface active:bg-surface";

  return (
    <div className="relative flex flex-col h-full w-full min-h-0">
      {/* En-tête du salon */}
      <div className="flex items-center gap-3 mb-3 flex-shrink-0 rounded-2xl bg-surface border border-line px-2 py-1.5">
        <IconButton
          label={t("chat.backToRooms")}
          icon={<ArrowLeft size={16} />}
          onClick={onBack}
          className="lg:hidden"
        />
        <div
          aria-hidden
          className="w-9 h-9 rounded-xl flex items-center justify-center text-title font-bold text-white bg-surface-2 flex-shrink-0"
          style={room.color ? { background: room.color } : undefined}
        >
          {room.icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-title font-bold text-fg truncate m-0">{room.name}</h2>
            {room.isPrivate && <Lock size={12} className="text-fg-3 flex-shrink-0" role="img" aria-label={t("chat.privateLabel")} />}
            {isAdmin && (
              <span className="text-caption text-action border border-action/40 rounded-full px-1.5 flex-shrink-0">{t("chat.adminBadge")}</span>
            )}
            {room.isLive && <span className="w-1.5 h-1.5 rounded-full bg-live animate-pulse flex-shrink-0" aria-hidden />}
          </div>
          {/* Le nombre en ligne ne vient QUE du socket : déconnecté, on le dit
              au lieu d'afficher « 0 en ligne ». */}
          <p className="flex items-center gap-1 text-caption text-fg-3" aria-live="polite">
            <span aria-hidden className={`w-1.5 h-1.5 rounded-full ${connected ? "bg-ok" : "bg-fg-3"}`} />
            {connected ? `${onlineCount} ${t("common.online")}` : t("chat.connecting")}
          </p>
        </div>
        <IconButton
          label={t("chat.roomOptions")}
          icon={<MoreHorizontal size={16} />}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        />
      </div>

      {/* Options du salon */}
      <Dialog
        open={menuOpen}
        placement="bottom"
        title={room.name}
        closeLabel={t("common.close")}
        onClose={() => setMenuOpen(false)}
      >
        <div className="flex flex-col">
          {room.joinCode && (
            <button type="button" onClick={() => { void copyJoinCode(); }} className={menuItem}>
              <span>{t("chat.joinCode")}</span>
              <span className="flex items-center gap-1.5 text-action font-bold tracking-[0.2em]">{room.joinCode} <Copy size={13} aria-hidden /></span>
            </button>
          )}
          <button
            type="button"
            aria-pressed={!!room.isPinned}
            onClick={() => { onPinToggle(room); setMenuOpen(false); }}
            className={menuItem}
          >
            <span>{room.isPinned ? t("chat.unpinRoom") : t("chat.pinRoom")}</span>
            <Pin size={14} className={room.isPinned ? "text-action" : "text-fg-3"} aria-hidden />
          </button>
          <button type="button" onClick={() => { setShowMembers(true); setMenuOpen(false); }} className={menuItem}>
            <span>{t("chat.membersMenu")}</span>
            <span className="flex items-center gap-1 text-fg-3">{room.memberCount} <Users size={14} aria-hidden /></span>
          </button>
          {/* R4.3f — les règles de la communauté atteignables DEPUIS le chat. */}
          <Link to="/terms" onClick={() => setMenuOpen(false)} className={menuItem}>
            <span>{t("chat.guidelines")}</span>
            <ClipboardList size={14} className="text-fg-3" aria-hidden />
          </Link>
          <div className="flex flex-col gap-2 mt-3">
            <Button variant="destructive" fullWidth icon={<LogOut size={14} />} onClick={() => { setMenuOpen(false); handleLeave(); }}>
              {t("chat.leaveRoom")}
            </Button>
            {isAdmin && (
              <Button variant="destructive" fullWidth icon={<Trash2 size={14} />} onClick={() => { setMenuOpen(false); handleDelete(); }}>
                {t("chat.deleteRoom")}
              </Button>
            )}
          </div>
        </div>
      </Dialog>

      {errorMsg && (
        <Notice tone="danger" className="mb-2 flex-shrink-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-label text-danger">{errorMsg}</p>
            <IconButton variant="ghost" size="sm" label={t("common.close")} icon={<X size={14} />} onClick={() => setErrorMsg(null)} />
          </div>
        </Notice>
      )}

      {/* Messages — la liste défile en elle-même (la page a la hauteur de l'écran). */}
      <div
        ref={listRef}
        onScroll={markAtBottom}
        className="flex-1 overflow-y-auto overscroll-contain flex flex-col gap-3 py-1 min-h-0"
      >
        {loadingMessages ? (
          <div aria-busy="true" className="flex flex-col gap-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className={`flex gap-2 ${i % 2 === 0 ? "flex-row-reverse" : ""}`}>
                <div className="w-7 h-7 rounded-full bg-surface-2 animate-pulse flex-shrink-0" />
                <div className={`h-10 bg-surface rounded-2xl animate-pulse ${i % 2 === 0 ? "w-48" : "w-56"}`} />
              </div>
            ))}
          </div>
        ) : (
          <>
            {visibleMessages.length === 0 && (
              <EmptyState
                icon={<span aria-hidden className="text-display">{room.icon}</span>}
                message={<>{room.description && <>{room.description}<br /></>}{t("chat.beFirst")}</>}
              />
            )}
            {visibleMessages.map((msg) => (
              <MessageBubble
                key={msg.id}
                msg={msg}
                isOwn={msg.userId === currentUserId}
                onReact={handleReact}
                onReply={setReplyTo}
                onDelete={msg.userId === currentUserId ? handleDeleteMessage : undefined}
                onReport={(m) => { if (requireAuth("gate.report")) setReportTarget(m); }}
                onBlock={(m) => { if (requireAuth("gate.block")) setBlockTarget(m); }}
                onOpenUser={setSheetUser}
              />
            ))}
          </>
        )}
      </div>

      {/* Réponse en cours */}
      {replyTo && (
        <div className="flex items-center gap-2 bg-surface border border-line rounded-xl pl-3 pr-1 py-1.5 mt-2 flex-shrink-0">
          <div className="flex-1 min-w-0">
            <p className="text-caption font-semibold text-action">{t("chat.replyingTo")} @{replyTo.username}</p>
            <p className="text-caption text-fg-2 truncate">{replyTo.text}</p>
          </div>
          <IconButton variant="ghost" size="sm" label={t("chat.cancelReply")} icon={<X size={14} />} onClick={() => setReplyTo(null)} />
        </div>
      )}

      {/* Étiquette + saisie */}
      <div className="flex-shrink-0 mt-2">
        <div role="group" aria-label={t("chat.tagsLabel")} className="flex gap-2 mb-2">
          {(["pick", "analysis"] as const).map((tg) => (
            <button
              type="button"
              key={tg}
              aria-pressed={tag === tg}
              onClick={() => setTag(tag === tg ? undefined : tg)}
              className={`px-2.5 min-h-7 rounded-full text-caption font-semibold border transition-colors ${
                tag === tg ? TAG_CLASS[tg] : "text-fg-2 border-line-strong"
              }`}
            >
              {tagLabel(t, tg)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 bg-surface border border-line-strong rounded-2xl pl-3 pr-1.5 py-1.5 focus-within:border-action/60">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={MAX_MESSAGE_CHARS}
            aria-label={`${t("chat.message")} ${room.name}`}
            // `!e.shiftKey` retiré : c'est un `<input>` d'une seule ligne, où
            // Maj+Entrée n'insère rien. La condition ne faisait qu'AVALER un
            // envoi quand Maj traînait sous le doigt — un clavier tactile qui
            // vient d'écrire une majuscule est exactement ce cas-là.
            onKeyDown={(e) => e.key === "Enter" && sendMessage()}
            placeholder={`${t("chat.message")} ${room.name}…`}
            className="flex-1 min-w-0 bg-transparent text-body text-fg outline-none placeholder:text-fg-3"
          />
          {/* Le compteur n'apparaît que dans les 100 derniers caractères, et
              passe au rouge sur la limite atteinte — `maxLength` bloque déjà la
              frappe à ce moment-là, donc sans lui la touche cesserait de
              répondre sans explication. */}
          {input.length >= COUNTER_FROM && (
            <span
              aria-live="polite"
              className={`text-caption tabular-nums flex-shrink-0 ${input.length >= MAX_MESSAGE_CHARS ? "text-danger" : "text-fg-3"}`}
            >
              {t("chat.charsLeft", { n: String(MAX_MESSAGE_CHARS - input.length) })}
            </span>
          )}
          {/* L'action principale du salon : pleine (bg-action) dès qu'il y a
              quelque chose à envoyer, inactive sinon. */}
          <button
            type="button"
            onClick={sendMessage}
            disabled={!input.trim()}
            aria-label={t("chat.send")}
            title={t("chat.send")}
            className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 bg-action text-on-action transition-opacity disabled:bg-surface-2 disabled:text-fg-3"
          >
            <ArrowUp size={16} />
          </button>
        </div>
      </div>

      {showMembers && (
        <MembersModal room={room} currentUserId={currentUserId} onClose={() => setShowMembers(false)} />
      )}

      {sheetUser && (
        <UserSheet
          user={{
            userId: sheetUser.userId,
            username: sheetUser.username,
            displayName: sheetUser.displayName,
            avatar: sheetUser.avatar,
            avatarUrl: sheetUser.avatarUrl,
          }}
          isSelf={sheetUser.userId === currentUserId}
          onClose={() => setSheetUser(null)}
        />
      )}

      {reportTarget && (
        <ReportModal
          message={reportTarget}
          submitting={reporting}
          onSubmit={handleReport}
          onCancel={() => setReportTarget(null)}
        />
      )}

      {/* R4.3c — la formulation dit ce que fait un blocage, dans les deux sens,
          et qu'il se défait. Apple vérifie qu'un blocage est réversible. */}
      <ConfirmDialog
        open={blockTarget !== null}
        title={t("block.title", { name: blockTarget?.displayName || blockTarget?.username || "" })}
        description={t("block.description")}
        confirmLabel={t("block.confirm")}
        onConfirm={handleBlock}
        onCancel={() => setBlockTarget(null)}
      />

      {/* Les trois gestes destructifs du salon. On ferme AVANT d'exécuter :
          `run` peut démonter ce composant (quitter, supprimer). */}
      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmAction?.title ?? ""}
        description={confirmAction?.description}
        confirmLabel={confirmAction?.cta}
        onConfirm={() => { const a = confirmAction; setConfirmAction(null); a?.run(); }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
