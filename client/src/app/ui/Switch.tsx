import { useId, type ReactNode } from "react";

/**
 * Switch — un interrupteur MARCHE / ARRÊT avec son libellé (2026-12-09, refonte
 * du Profil).
 *
 *   <Switch label="Profil public" description="…" checked={on} onChange={setOn} />
 *
 * - Un vrai `<button role="switch" aria-checked>` : nommé par son libellé
 *   (`aria-labelledby`), décrit par sa description, utilisable au clavier
 *   (Espace / Entrée).
 * - `busy` : l'enregistrement est en vol — le bouton reste dans son nouvel
 *   état mais ne se rebascule pas avant la réponse.
 * - Pour une action (ouvrir, envoyer…), c'est un `Button` ; pour choisir une
 *   vue parmi plusieurs, un `SegmentedControl`. Le Switch ne sert qu'aux
 *   réglages qui prennent effet AU TOUCHER.
 */
export function Switch({
  label, description, checked, onChange, disabled = false, busy = false, className = "",
}: {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  busy?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <div className="flex-1 min-w-0">
        <p id={`${id}-l`} className={`text-body font-semibold ${disabled ? "text-fg-3" : "text-fg"}`}>{label}</p>
        {description && <p id={`${id}-d`} className="text-caption text-fg-3 mt-0.5">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        aria-describedby={description ? `${id}-d` : undefined}
        aria-busy={busy || undefined}
        disabled={disabled || busy}
        onClick={() => onChange(!checked)}
        className={`tap-44 relative shrink-0 w-11 h-6 rounded-full border transition-colors disabled:opacity-50 ${
          checked ? "bg-action border-action" : "bg-surface-2 border-line-strong"
        }`}
      >
        <span
          aria-hidden
          className={`absolute top-0.5 left-0.5 w-[18px] h-[18px] rounded-full transition-transform motion-reduce:transition-none ${
            checked ? "translate-x-5 bg-on-action" : "translate-x-0 bg-fg-2"
          }`}
        />
      </button>
    </div>
  );
}
