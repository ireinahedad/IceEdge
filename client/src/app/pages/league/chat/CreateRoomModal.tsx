import { useId, useState } from "react";
import { toast } from "../../../toast";
import { profileApiService } from "../../../services/userService";
import { useI18n } from "../../../i18n";
import type { ChatRoom } from "../../../types/user";
import { userErrorMessage } from "../../../services/errors";
import { Button, Dialog, SegmentedControl } from "../../../ui";

// ─── Créer un salon ───────────────────────────────────────────────────────────
//
// 2026-12-08 (lot B de la refonte) : `ui/Dialog` (portail, role="dialog",
// Échap, focus — c'était un `fixed` maison) ; Public | Privé en
// SegmentedControl (était un interrupteur sans nom) ; vraies étiquettes de
// champ ; pastilles de couleur nommées ; la copie du code est confirmée par
// un toast ; plus de description par défaut « Community chat » en anglais
// (le champ est facultatif côté serveur).

// Couleurs proposées pour un salon — des DONNÉES : la couleur choisie est
// enregistrée avec le salon et réaffichée telle quelle.
const ROOM_COLORS = ["#90c9f0", "#22ff00", "#f2994a", "#eb5757", "#bb6bd9", "#f2c94c", "#2d9cdb", "#6fcf97"];

const FIELD = "w-full rounded-xl bg-surface border border-line-strong px-3 py-2.5 text-fg outline-none placeholder:text-fg-3 focus:border-action/60 transition-colors";
const LABEL = "block text-caption font-semibold uppercase tracking-wider text-fg-2 mb-1.5";

export function CreateRoomModal({ onClose, onCreate }: {
  onClose: () => void;
  onCreate: (room: ChatRoom) => void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [color, setColor] = useState(ROOM_COLORS[0]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdRoom, setCreatedRoom] = useState<ChatRoom | null>(null);

  async function handleCreate() {
    if (!name.trim()) {
      setError(t("chat.roomNameRequired"));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const room = await profileApiService.createRoom({
        name: name.trim(),
        icon: name.trim().charAt(0).toUpperCase() || "#",
        description: desc.trim(),
        isPrivate,
        color,
      });
      if (room.isPrivate && room.joinCode) {
        // Montrer le code avant de fermer, pour que le créateur le partage.
        setCreatedRoom(room);
      } else {
        onCreate(room);
        onClose();
      }
    } catch (e: any) {
      const message = userErrorMessage(e, t("chat.createFailed"));
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  async function copyCode(code: string) {
    try {
      if (!navigator.clipboard) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(code);
      toast.success(t("chat.codeCopied"));
    } catch {
      toast.error(t("chat.codeCopyFailed", { code }));
    }
  }

  if (createdRoom) {
    const finish = () => { onCreate(createdRoom); onClose(); };
    return (
      <Dialog open placement="bottom" title={t("chat.privateCreated")} closeLabel={t("common.close")} onClose={finish}>
        <p className="text-body text-fg-2 mb-3">{t("chat.shareCode")}</p>
        <p className="rounded-2xl bg-surface border border-action/40 py-4 mb-4 text-center font-title text-display font-bold tracking-[0.3em] text-action">
          {createdRoom.joinCode}
        </p>
        <div className="flex flex-col gap-2">
          <Button variant="secondary" fullWidth onClick={() => copyCode(createdRoom.joinCode ?? "")}>
            {t("chat.copyCode")}
          </Button>
          <Button variant="primary" fullWidth onClick={finish} data-autofocus>
            {t("chat.openRoom")}
          </Button>
        </div>
      </Dialog>
    );
  }

  const nameMissing = !!error && !name.trim();
  return (
    <Dialog open placement="bottom" title={t("chat.createTitle")} closeLabel={t("common.close")} onClose={onClose}>
      <form
        noValidate
        onSubmit={(e) => { e.preventDefault(); void handleCreate(); }}
        className="flex flex-col gap-4"
      >
        <div>
          <label htmlFor={`${ids}-name`} className={LABEL}>
            {t("chat.roomName")} <span className="text-danger" aria-hidden>*</span>
          </label>
          <input
            id={`${ids}-name`}
            data-autofocus
            value={name}
            onChange={(e) => { setName(e.target.value); if (error) setError(null); }}
            placeholder={t("chat.namePlaceholder")}
            maxLength={32}
            required
            aria-required="true"
            aria-invalid={nameMissing || undefined}
            className={`${FIELD} ${nameMissing ? "border-danger/60" : ""}`}
          />
        </div>

        <div>
          <label htmlFor={`${ids}-desc`} className={LABEL}>{t("chat.description")}</label>
          <input
            id={`${ids}-desc`}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder={t("chat.descPlaceholder")}
            maxLength={64}
            className={FIELD}
          />
        </div>

        <div role="radiogroup" aria-labelledby={`${ids}-color`}>
          <p id={`${ids}-color`} className={LABEL}>{t("chat.roomColor")}</p>
          <div className="flex items-center gap-3 flex-wrap">
            {ROOM_COLORS.map((c, i) => (
              <button
                type="button"
                role="radio"
                aria-checked={color === c}
                key={c}
                onClick={() => setColor(c)}
                aria-label={t("chat.colorN", { n: i + 1 })}
                className={`tap-44 w-7 h-7 rounded-full transition-transform ${color === c ? "ring-2 ring-fg ring-offset-2 ring-offset-page scale-110" : ""}`}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>

        <div>
          <SegmentedControl
            label={t("chat.visibility")}
            value={isPrivate ? "private" : "public"}
            onChange={(v) => setIsPrivate(v === "private")}
            options={[
              { value: "public", label: t("chat.publicRoom") },
              { value: "private", label: t("chat.private") },
            ]}
            fullWidth
          />
          <p className="text-caption text-fg-3 mt-1.5">{isPrivate ? t("chat.privateHint") : t("chat.publicHint")}</p>
        </div>

        {error && <p role="alert" className="text-label text-danger">{error}</p>}

        <div className="flex gap-2">
          <Button variant="tertiary" onClick={onClose} className="flex-1">
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={!name.trim()} loading={loading} className="flex-1">
            {t("chat.create")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
