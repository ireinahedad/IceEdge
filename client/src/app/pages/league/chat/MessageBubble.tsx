// pages/league/chat/MessageBubble.tsx
//
// 2026-12-08 (lot B de la refonte) : tokens seulement ; heure dans la langue de
// l'interface (était en-US forcé) ; étiquettes traduites (chatFormat.ts) ;
// tous les boutons nommés (l'avatar, qui sert à répondre, n'avait pas de nom) ;
// le menu « ⋯ » devient une feuille `ui/Dialog` — l'ancien menu flottant était
// ROGNÉ par la liste des messages (« Bloquer l'utili… », « Signaler » caché
// au-dessus) et Échap ne le fermait pas.

import { useState } from "react";
import { useI18n } from "../../../i18n";
import type { ChatMessage, SlipAttachment } from "../../../types/user";
import { legAccent } from "../../../data/teamEmoji";
import { formatChance } from "../../../data/pctScale";
import { outcomeKey, isNeutralOutcome } from "../../../services/slipOutcome";
import { Button, Dialog, IconButton } from "../../../ui";
import { TAG_CLASS, tagLabel, messageTime } from "./chatFormat";

import { Ban, Trash2, Flag, MoreHorizontal, User as UserIcon } from "lucide-react";

/**
 * Le coupon joint à un message.
 *
 * Rendu SOUS la bulle et non dedans : la bulle de ses propres messages est
 * bleu clair avec du texte foncé, une carte sombre posée à l'intérieur y
 * deviendrait illisible une fois sur deux. En dessous, elle a le même aspect
 * pour tout le monde.
 *
 * ⚠️ Instantané figé — `outcome` est celui du moment du partage, il ne se met
 * pas à jour quand le coupon est réglé. Ne pas y brancher une lecture live :
 * c'est ce qui garantit qu'un partage n'ouvre aucune fenêtre sur le compte de
 * son auteur (voir migration 036).
 *
 * 2026-12-08 : les % sont ceux du MODÈLE → violets (`text-ml`) et arrondis une
 * seule fois (`formatChance`), comme sur le Coupon ; plus d'échelle de couleur
 * maison (23 % s'affichait en rouge) ni de libellé « ARAKICE » (retiré du
 * Coupon le 2026-12-07).
 */
function SlipAttachmentCard({ slip }: { slip: SlipAttachment }) {
  const { t } = useI18n();
  // Trois lignes au maximum : la bulle fait 78 % de la largeur du salon, une
  // liste complète y serait illisible. Le compte total reste affiché en tête.
  const shown = slip.legs.slice(0, 3);
  const rest  = Math.max(0, slip.legCount - shown.length);
  const settled = slip.outcome !== "pending";
  const outcomeClass = slip.outcome === "win"
    ? "bg-ok/10 text-ok border-ok/30"
    : isNeutralOutcome(slip.outcome)
    ? "bg-surface-2 text-fg-2 border-line-strong"
    : "bg-danger/10 text-danger border-danger/30";

  return (
    <div className="rounded-2xl bg-surface border border-line w-full">
      <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1">
        <span className="text-caption font-bold uppercase tracking-wider text-fg-2">{t("chat.slipTitle")}</span>
        <div className="flex items-center gap-1.5">
          {settled && (
            <span className={`text-caption font-bold px-1.5 rounded-full border ${outcomeClass}`}>
              {t(outcomeKey(slip.outcome))}
            </span>
          )}
          <span className="text-caption text-fg-3">{t("chat.slipLegs", { n: slip.legCount })}</span>
        </div>
      </div>

      <div className="flex items-baseline gap-1.5 px-3 pb-1.5">
        <span className="font-title text-emphasis font-bold leading-none text-ml tabular-nums">
          {formatChance(slip.combinedProbability)}{slip.combinedProbability != null && "%"}
        </span>
        <span className="text-caption text-fg-3">{t("slip.combined")}</span>
      </div>

      <ul className="px-3 pb-2 flex flex-col">
        {shown.map((leg, i) => (
          <li key={i} className="flex items-center gap-2 py-1 border-t border-line first:border-0">
            {/* Couleur d'équipe : une DONNÉE. */}
            <span aria-hidden className="w-[3px] h-6 rounded-full flex-shrink-0" style={{ background: legAccent(leg) }} />
            <div className="flex-1 min-w-0">
              <p className="text-label font-semibold text-fg truncate">{leg.subjectName}</p>
              <p className="text-caption text-fg-3 truncate">{leg.selection}</p>
            </div>
            <span className="text-label font-bold flex-shrink-0 text-ml tabular-nums">{formatChance(leg.probability)}%</span>
          </li>
        ))}
        {rest > 0 && (
          <li className="text-caption text-fg-3 pt-1.5 border-t border-line">{t("chat.slipMore", { n: rest })}</li>
        )}
      </ul>
    </div>
  );
}

export function MessageBubble({
  msg,
  isOwn,
  onReact,
  onReply,
  onDelete,
  onReport,
  onBlock,
  onOpenUser,
}: {
  msg: ChatMessage;
  isOwn: boolean;
  onReact?: (msgId: string, emoji: string) => void;
  onReply?: (msg: ChatMessage) => void;
  onDelete?: (msgId: string) => void;
  /** R4.3a — signaler. Jamais passé pour ses propres messages. */
  onReport?: (msg: ChatMessage) => void;
  /** R4.3a — bloquer l'auteur. Jamais passé pour ses propres messages. */
  onBlock?: (msg: ChatMessage) => void;
  /** Ouvre la fiche de l'auteur. Remplace l'ancienne navigation directe. */
  onOpenUser?: (msg: ChatMessage) => void;
}) {
  const { t, lang } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const name = msg.displayName || msg.username;

  // R4.3a — un bouton « ⋯ », pas un appui long. L'appui long se dispute la
  // sélection de texte et le menu natif d'iOS, ne se découvre pas, et n'a
  // aucun équivalent au clavier. Il n'apparaît jamais sur ses propres
  // messages : se signaler soi-même est refusé en 400 par le serveur.
  //
  // ⚠️ Il doit rester VISIBLE SANS SURVOL. La première version copiait le style
  // de la corbeille (`text-white/30` × `opacity-40`, soit ~12 % d'opacité
  // réelle) : introuvable, et sur mobile il n'y a aucun survol pour le
  // révéler. C'est le SEUL chemin vers « signaler » et « bloquer » depuis un
  // message — les deux choses qu'un examinateur Apple cherche à l'écran. Ne
  // pas le rendre discret pour faire joli. (2026-12-08 : IconButton `neutral`,
  // fond + contour visibles.)
  const canModerate = !isOwn && (onReport || onBlock);
  const time = messageTime(msg.sentAt, lang);

  return (
    <div className={`flex gap-2 ${isOwn ? "flex-row-reverse" : ""}`}>
      {/* L'avatar sert à RÉPONDRE (geste le plus fréquent du chat) — d'où son nom. */}
      <button
        type="button"
        onClick={() => onReply?.(msg)}
        aria-label={t("chat.replyTo", { name })}
        title={t("chat.replyTo", { name })}
        /* Pas d'`overflow-hidden` : il rognait la zone tactile de `tap-44`. */
        className="tap-44 w-7 h-7 rounded-full bg-surface-2 flex items-center justify-center flex-shrink-0 self-end active:scale-95 transition-transform"
      >
        {msg.avatarUrl
          ? <img src={msg.avatarUrl} alt="" className="w-full h-full object-cover rounded-full" />
          : msg.avatar && msg.avatar !== "👤" ? <span aria-hidden>{msg.avatar}</span> : <UserIcon size={14} className="text-fg-2" />}
      </button>

      <div className={`max-w-[78%] min-w-0 flex flex-col gap-1 ${isOwn ? "items-end" : "items-start"}`}>
        {/* Nom + étiquette + heure */}
        <div className={`flex items-center gap-1.5 flex-wrap ${isOwn ? "flex-row-reverse" : ""}`}>
          {/* Le nom ouvre la FICHE de l'auteur (UserSheet, R4) : c'est de là
              qu'on peut le bloquer, et « Voir le profil complet » mène à sa page. */}
          <button
            type="button"
            onClick={() => onOpenUser?.(msg)}
            className="text-label font-bold text-fg active:opacity-60 transition-opacity"
          >
            {name}
          </button>
          {msg.tag && (
            <span className={`text-caption px-1.5 rounded-full border ${TAG_CLASS[msg.tag]}`}>
              {tagLabel(t, msg.tag)}
            </span>
          )}
          <span className="text-caption text-fg-3">{time}</span>
        </div>

        {/* Message auquel on répond */}
        {msg.replyTo && (
          <div className="bg-surface rounded-lg px-2 py-1 border-l-2 border-action max-w-full">
            <p className="text-caption font-semibold text-action">@{msg.replyTo.username}</p>
            <p className="text-caption text-fg-2 truncate">{msg.replyTo.text}</p>
          </div>
        )}

        {/* Bulle */}
        <div className={`flex items-end gap-1.5 max-w-full ${isOwn ? "flex-row-reverse" : ""}`}>
          <div
            className={`rounded-2xl px-3 py-2 min-w-0 ${
              isOwn ? "bg-action text-on-action" : "bg-surface-2 text-fg border border-line"
            }`}
          >
            <p className="text-body break-words">{msg.text}</p>
          </div>
          {isOwn && onDelete && (
            <IconButton
              variant="ghost"
              size="sm"
              label={t("chat.deleteMessage")}
              icon={<Trash2 size={13} />}
              onClick={() => onDelete(msg.id)}
              className="self-center text-fg-3"
            />
          )}
          {canModerate && (
            <IconButton
              variant="neutral"
              size="sm"
              label={t("chat.messageActions")}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              icon={<MoreHorizontal size={14} />}
              onClick={() => setMenuOpen(true)}
              className="self-center"
            />
          )}
        </div>

        {/* Coupon joint */}
        {msg.attachment?.kind === "slip" && (
          <div className="w-full max-w-[260px]">
            <SlipAttachmentCard slip={msg.attachment} />
          </div>
        )}

        {/* Réactions */}
        {msg.reactions && msg.reactions.length > 0 && (
          <div className="flex gap-1 flex-wrap">
            {msg.reactions.map((r) => (
              <button
                type="button"
                key={r.emoji}
                onClick={() => onReact?.(msg.id, r.emoji)}
                aria-pressed={r.reacted}
                className={`flex items-center gap-0.5 px-1.5 rounded-full border text-caption tabular-nums transition-colors ${
                  r.reacted ? "bg-action/15 border-action/50 text-action" : "bg-surface border-line text-fg-2"
                }`}
              >
                {r.emoji} {r.count}
              </button>
            ))}
          </div>
        )}
      </div>

      {canModerate && (
        <Dialog
          open={menuOpen}
          placement="bottom"
          title={t("chat.messageFrom", { name })}
          closeLabel={t("common.close")}
          onClose={() => setMenuOpen(false)}
        >
          {/* Rappel du message visé : la feuille couvre la conversation. */}
          <p className="text-body text-fg-2 line-clamp-3 bg-surface rounded-xl px-3 py-2 mb-3">{msg.text}</p>
          <div className="flex flex-col gap-2">
            {onReport && (
              <Button variant="tertiary" fullWidth icon={<Flag size={14} />} onClick={() => { setMenuOpen(false); onReport(msg); }}>
                {t("chat.report")}
              </Button>
            )}
            {onBlock && (
              <Button variant="destructive" fullWidth icon={<Ban size={14} />} onClick={() => { setMenuOpen(false); onBlock(msg); }}>
                {t("chat.blockUser")}
              </Button>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
