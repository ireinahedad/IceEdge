import { useRef, type KeyboardEvent } from "react";

/**
 * SegmentedControl — choisir UNE vue parmi 2 à 4 (« Vainqueur | Handicap »,
 * « Tous | Sûrs | Équilibrés »). Change ce qui est affiché, pas la page.
 *
 * Pour des onglets de PAGE (changer d'URL), garder `.puck-tabs` (la rondelle).
 * Accessibilité : groupe radio, flèches ← → pour changer de choix.
 */
export function SegmentedControl<T extends string>({
  options, value, onChange, label, size = "sm", fullWidth = false, className = "",
}: {
  options: { value: T; label: string; color?: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Nom du groupe pour un lecteur d'écran (« Marché affiché »). */
  label: string;
  size?: "sm" | "md";
  fullWidth?: boolean;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + options.length) % options.length;
    onChange(options[n].value);
    refs.current[n]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`${fullWidth ? "flex" : "inline-flex"} icy-tile rounded-full p-0.5 gap-0.5 ${className}`}
    >
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={`${fullWidth ? "flex-1" : ""} rounded-full font-semibold whitespace-nowrap transition-colors ${
              size === "sm" ? "text-caption px-3 py-1" : "text-label px-4 py-1.5"
            } ${active ? "bg-surface-2 text-fg" : "text-fg-3 hover:text-fg-2"}`}
            style={o.color ? { color: active ? o.color : `${o.color}99` } : undefined}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
