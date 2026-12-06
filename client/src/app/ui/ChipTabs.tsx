import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

/**
 * ChipTabs — une rangée défilante de pastilles dont UNE est choisie
 * (la bande de dates de l'accueil : Hier · Ce soir · Demain · mar. 9 …).
 *
 * Toutes les options sont visibles d'un coup d'œil, la choisie est pleine ;
 * c'est la convention des apps sportives, plus lisible que des flèches ‹ ›
 * qui ne disent ni combien d'options il y a, ni où l'on est.
 * `trailing` : un élément en bout de rangée (ex. le lien « Calendrier › »).
 */
export function ChipTabs<T extends string>({
  options, value, onChange, label, trailing, className = "",
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  trailing?: ReactNode;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  // La pastille choisie reste visible (bande plus large que l'écran).
  // Pas de `.tap-44` ici : la rangée défile, son pseudo-élément serait rogné.
  // Les pastilles font 36 px de haut, et toute leur largeur.
  useEffect(() => {
    refs.current[idx]?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [idx]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = Math.min(options.length - 1, Math.max(0, i + d));
    onChange(options[n].value);
    refs.current[n]?.focus();
  };
  return (
    <div className={`flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-4 px-4 ${className}`}>
      <div role="radiogroup" aria-label={label} className="flex items-center gap-1.5">
        {options.map((o, i) => {
          const active = i === idx;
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
              className={`shrink-0 min-h-9 rounded-full px-3.5 text-label font-semibold whitespace-nowrap transition-colors ${
                active ? "bg-action text-on-action" : "border border-line-strong text-fg-2 hover:text-fg"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      {trailing && <div className="shrink-0 flex items-center">{trailing}</div>}
    </div>
  );
}
