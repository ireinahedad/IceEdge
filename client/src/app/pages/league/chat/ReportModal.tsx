import { useId, useState } from "react";
import { useI18n } from "../../../i18n";
import { REPORT_REASONS, type ReportReason, type ChatMessage } from "../../../types/user";
import { Button, Dialog } from "../../../ui";

import { Check } from "lucide-react";
/**
 * ReportModal — PRE_IOS_PLAN.md R4.3b.
 *
 * Feuille du bas. Un motif est OBLIGATOIRE — le serveur refuse en 400 sans lui,
 * et un signalement sans motif ne se traite pas de toute façon. La note est
 * facultative et tronquée à 500 caractères côté serveur ; on l'annonce ici
 * plutôt que de la laisser disparaître silencieusement.
 *
 * Le texte signalé est rappelé au-dessus : sur mobile la feuille couvre la
 * conversation, et sans rappel on signale de mémoire.
 *
 * 2026-12-08 (lot B de la refonte) : `ui/Dialog` (portail, role="dialog",
 * Échap, focus) ; motifs en groupe radio ; boutons `ui/Button` ; tokens.
 */

const MAX_NOTE = 500;

export function ReportModal({
  message,
  submitting,
  onSubmit,
  onCancel,
}: {
  message: ChatMessage;
  submitting: boolean;
  onSubmit: (payload: { reason: ReportReason; note?: string }) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");

  return (
    <Dialog open placement="bottom" title={t("report.title")} closeLabel={t("common.close")} onClose={onCancel}>
      <p className="text-body text-fg-2 mb-3">{t("report.subtitle")}</p>

      {/* Rappel du message visé */}
      <div className="rounded-xl bg-surface border border-line px-3 py-2 mb-4">
        <p className="text-caption font-semibold text-action mb-0.5">@{message.username}</p>
        <p className="text-label text-fg-2 line-clamp-3">{message.text}</p>
      </div>

      <div role="radiogroup" aria-label={t("report.reasonsLabel")} className="flex flex-col gap-1.5 mb-4">
        {REPORT_REASONS.map((r) => (
          <button
            type="button"
            role="radio"
            aria-checked={reason === r}
            key={r}
            onClick={() => setReason(r)}
            className={`flex items-center justify-between px-3 min-h-11 rounded-xl border text-left text-body transition-colors ${
              reason === r ? "bg-action/10 border-action/50 text-action" : "border-line text-fg"
            }`}
          >
            <span>{t(`report.reason.${r}`)}</span>
            {reason === r && <Check size={14} strokeWidth={3} aria-hidden />}
          </button>
        ))}
      </div>

      <label htmlFor={`${ids}-note`} className="block text-caption font-semibold text-fg-2 mb-1.5">{t("report.noteLabel")}</label>
      <textarea
        id={`${ids}-note`}
        value={note}
        onChange={(e) => setNote(e.target.value.slice(0, MAX_NOTE))}
        placeholder={t("report.notePlaceholder")}
        rows={3}
        className="w-full rounded-xl bg-surface border border-line-strong px-3 py-2 text-fg outline-none placeholder:text-fg-3 resize-none focus:border-action/60"
      />
      <p className="text-caption text-fg-3 text-right mt-1 mb-4 tabular-nums">{note.length}/{MAX_NOTE}</p>

      <div className="flex gap-2">
        <Button variant="tertiary" onClick={onCancel} className="flex-1">
          {t("common.cancel")}
        </Button>
        <Button
          variant="destructive"
          onClick={() => reason && onSubmit({ reason, note: note.trim() || undefined })}
          disabled={!reason}
          loading={submitting}
          className="flex-1"
        >
          {submitting ? t("report.sending") : t("report.submit")}
        </Button>
      </div>
    </Dialog>
  );
}
