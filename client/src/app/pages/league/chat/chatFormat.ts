// pages/league/chat/chatFormat.ts
//
// Ce que le chat affiche de la même façon à plusieurs endroits (2026-12-08,
// lot B de la refonte) : l'heure d'un message, l'âge du dernier message d'un
// salon, et les étiquettes Choix / Analyse / En direct. Avant, `TAG_STYLE` et
// `TAG_LABEL` étaient copiés dans RoomChat ET MessageBubble (libellés en
// anglais, couleurs en hex) et `timeAgo` rendait « now / 2m / 2d » en dur.

import type { ChatMessage } from "../../../types/user";

/** Le salon ouvert vit dans l'URL de la Communauté (décision du user, 2026-12-08). */
export const roomSearch = (id: string) => `?tab=chat&room=${encodeURIComponent(id)}`;

type Translate = (key: string, params?: Record<string, string | number>) => string;
export type ChatTag = NonNullable<ChatMessage["tag"]>;

/** Classes de l'étiquette d'un message — tokens seulement. */
export const TAG_CLASS: Record<ChatTag, string> = {
  pick:     "bg-ok/10 text-ok border-ok/30",
  analysis: "bg-action/10 text-action border-action/30",
  hot:      "bg-live/10 text-live border-live/30",
};

export const tagLabel = (t: Translate, tag: ChatTag) => t(`chat.tag.${tag}`);

/** L'heure d'un message dans la langue de l'interface (était en-US forcé). */
export function messageTime(iso: string, lang: string): string {
  return new Date(iso).toLocaleTimeString(lang === "fr" ? "fr-CA" : "en-US", { hour: "numeric", minute: "2-digit" });
}

/** Âge court du dernier message d'un salon : « à l'instant », « 4 min », « 3 h », « 2 j ». */
export function shortAgo(iso: string | null | undefined, t: Translate): string {
  if (!iso) return "";
  const minutes = (Date.now() - new Date(iso).getTime()) / 60000;
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return t("chat.ago.now");
  if (minutes < 60) return t("chat.ago.min", { n: Math.round(minutes) });
  if (minutes < 1440) return t("chat.ago.h", { n: Math.round(minutes / 60) });
  return t("chat.ago.d", { n: Math.round(minutes / 1440) });
}
