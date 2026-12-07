import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { IconButton } from "./IconButton";

/**
 * Dialog — une fenêtre modale (2026-12-07, refonte du Coupon).
 *
 *   <Dialog open={ok} title="Pari verrouillé !" closeLabel={t("common.close")} onClose={…}>
 *     …contenu…
 *   </Dialog>
 *
 * - Rendue dans `document.body` (createPortal) : une `Card` porte un
 *   `backdrop-filter`, qui piège tout `position: fixed` rendu dedans (la feuille
 *   « Envoyer en salle » s'ouvrait DANS la carte du coupon, 356 × 258 px).
 * - `role="dialog"`, `aria-modal`, titre relié par `aria-labelledby`.
 * - Échap et toucher le fond ferment ; Tab reste dans la fenêtre ; à
 *   l'ouverture le focus va sur l'élément `data-autofocus` (sinon le premier
 *   bouton), et il revient à l'élément d'origine à la fermeture.
 * - `placement` : "center" (défaut) ou "bottom" (feuille qui monte du bas).
 */
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

export function Dialog({
  open, title, onClose, closeLabel, children, placement = "center", className = "",
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  /** Nom du bouton ✕ pour les lecteurs d'écran (« Fermer »). */
  closeLabel: string;
  children: ReactNode;
  placement?: "center" | "bottom";
  className?: string;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  // `onClose` change à chaque rendu du parent : le lire par une ref évite de
  // rejouer l'effet (et de voler le focus) à chaque rendu.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const root = panel.current;
    const first = root?.querySelector<HTMLElement>("[data-autofocus]") ?? root?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? root)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const a = items[0], z = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  const bottom = placement === "bottom";
  return createPortal(
    <div
      className={`fixed inset-0 z-[70] flex justify-center bg-black/70 ${bottom ? "items-end" : "items-center px-6"}`}
      onClick={() => closeRef.current()}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`w-full bg-page border border-line shadow-xl shadow-black/40 outline-none ${
          bottom
            ? "max-w-[430px] rounded-t-3xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
            : "max-w-[340px] rounded-3xl p-5"
        } ${className}`}
      >
        <div className="flex items-start gap-3 mb-3">
          <h2 id={titleId} className="flex-1 min-w-0 pt-1 text-title font-bold text-fg">{title}</h2>
          <IconButton label={closeLabel} icon={<X size={14} />} size="sm" onClick={() => closeRef.current()} />
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
