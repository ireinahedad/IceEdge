import { Search, X } from "lucide-react";

/**
 * SearchField — LE champ de recherche de l'app (2026-12-06).
 * Une seule apparence partout (Prédiction, Stats, graphiques…).
 * `label` : nom pour un lecteur d'écran (par défaut, le placeholder).
 * `clearLabel` : nom du bouton ✕ qui vide le champ.
 */
export function SearchField({ value, onChange, placeholder, label, clearLabel, className = "" }: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
  clearLabel: string;
  className?: string;
}) {
  return (
    <div
      role="search"
      className={`flex items-center gap-2 rounded-xl border border-line-strong bg-surface px-3 min-h-10 transition-colors focus-within:border-action/60 ${className}`}
    >
      <Search size={15} className="text-fg-3 shrink-0" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        className="flex-1 min-w-0 bg-transparent text-fg text-body outline-none placeholder:text-fg-3 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={clearLabel}
          title={clearLabel}
          className="tap-44 w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-fg-3 hover:text-fg hover:bg-surface-2"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}
