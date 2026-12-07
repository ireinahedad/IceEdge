/**
 * ChartControls.tsx
 *
 * Extrait de ChartPage.tsx le 2026-08-10 (3106 lignes → 11 fichiers).
 * Découpage mécanique : le corps du code est identique à l'original,
 * seuls les imports et les mots-clés `export` ont été ajoutés.
 */

import { useEffect, useState, type ReactNode } from "react";
import { ChipTabs, SearchField } from "../../ui";
import { useI18n } from "../../i18n";
import { nhlApiService } from "../../services/nhlApiService";
import type { NHLTeamInfo, NHLPlayerInfo } from "../../types/bet";
import { BG_CARD, BG_CELL, SortDir, currentSeasonId, seasonLabel, selectCls } from "./chartsTheme";
import { DIVISIONS, divisionLabelKey, divisionOf, divisionShortKey, type Division } from "../../data/nhlDivisions";

/** Sortable column header. */
export function SortHead({
  label,
  active,
  dir,
  onClick,
  align = "center",
  accent,
}: {
  label: ReactNode;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
  align?: "left" | "center";
  accent: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`w-full flex items-center gap-1 ${align === "left" ? "justify-start" : "justify-center"}`}
      style={{ color: active ? accent : undefined }}
    >
      <span className="font-semibold">{label}</span>
      <span className="text-caption w-2">{active ? (dir === "asc" ? "▲" : "▼") : ""}</span>
    </button>
  );
}

/* ── Player search box ─────────────────────────────────────
 * Debounced league-wide player lookup. Used on the charts pages to jump
 * straight to someone's stats without going through their team first.
 */
export function PlayerSearchBox({
  placeholder,
  onPick,
  filter,
}: {
  placeholder: string;
  onPick: (p: NHLPlayerInfo) => void;
  /** Garde seulement certains résultats (comparaison : même type de joueur). */
  filter?: (p: NHLPlayerInfo) => boolean;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NHLPlayerInfo[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults([]); setSearching(false); return; }
    let alive = true;
    setSearching(true);
    const handle = setTimeout(() => {
      nhlApiService
        .searchPlayers(q)
        .then((res) => { if (alive) setResults(res); })
        .catch(() => { if (alive) setResults([]); })
        .finally(() => { if (alive) setSearching(false); });
    }, 300);
    return () => { alive = false; clearTimeout(handle); };
  }, [query]);

  // Filtré au rendu et non dans l'effet : `filter` change d'identité à chaque
  // rendu de l'appelant, il relancerait la recherche en boucle.
  const shown = filter ? results.filter(filter) : results;

  return (
    <div className="relative">
      <SearchInput value={query} onChange={setQuery} placeholder={placeholder} />

      {query.trim().length >= 2 && (
        <div
          className="absolute left-0 right-0 top-full mt-1 z-20 max-h-60 overflow-y-auto rounded-xl border border-line-strong shadow-xl"
          style={{ background: BG_CARD }}
        >
          {searching ? (
            <p className="text-fg-3 text-caption text-center py-3">…</p>
          ) : shown.length > 0 ? (
            shown.map((p) => (
              <button
                key={String(p.id)}
                onClick={() => { onPick(p); setQuery(""); setResults([]); }}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-surface-2 transition-colors"
              >
                <span className="text-fg text-label font-medium truncate">{p.name}</span>
                <span className="text-fg-3 text-caption flex-shrink-0">
                  {String((p as unknown as { teamId?: string }).teamId ?? "").toUpperCase()} · {p.position}
                </span>
              </button>
            ))
          ) : (
            <p className="text-fg-3 text-caption text-center py-3">{t("chart.noResults")}</p>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Champ de recherche (loupe + effacer) ─────────────────── */
export function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  // 2026-12-06 : un seul champ de recherche dans l'app (`ui/SearchField`).
  // Cette enveloppe garde la signature d'origine pour ses appelants.
  const { t } = useI18n();
  return <SearchField value={value} onChange={onChange} placeholder={placeholder} clearLabel={t("search.clear")} />;
}

/** Les six dernières saisons, en remontant depuis la saison courante. */
const RECENT_SEASONS = Array.from({ length: 6 }, (_, i) => {
  const y = Math.floor(currentSeasonId / 10000) - i;
  return Number(`${y}${y + 1}`);
});

/* ── Sélecteur de saison (pages « toutes les équipes / tous les joueurs ») ── */
export function SeasonSelect({ season, onChange }: { season: number; onChange: (season: number) => void }) {
  const { t } = useI18n();
  return (
    <select
      value={season}
      onChange={(e) => onChange(Number(e.target.value))}
      className={selectCls}
      style={{ background: BG_CELL, color: "var(--ui-fg-2)" }}
      aria-label={t("chart.season")}
    >
      {RECENT_SEASONS.map((sid) => (
        <option key={sid} value={sid}>{seasonLabel(sid)}</option>
      ))}
    </select>
  );
}

/* ── Pastilles de tri au-dessus d'un tableau ──────────────── */
export function MetricChips({
  metrics,
  activeKey,
  dir,
  onToggle,
  accent,
}: {
  metrics: { key: string; label: ReactNode }[];
  activeKey: string;
  dir: SortDir;
  onToggle: (key: string) => void;
  accent: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {metrics.map((m) => {
        const isActive = m.key === activeKey;
        return (
          <button
            key={m.key}
            onClick={() => onToggle(m.key)}
            className="px-3 py-1 rounded-full text-caption font-semibold transition-colors"
            style={
              isActive
                ? { background: accent + "22", color: accent, border: `1px solid ${accent}66` }
                : { background: BG_CELL, color: "var(--ui-fg-3)", border: "1px solid transparent" }
            }
          >
            {m.label}
            {isActive && <span className="ml-1 text-caption">{dir === "asc" ? "▲" : "▼"}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ── Squelettes de chargement ─────────────────────────────── */
export function RowsSkeleton({ count }: { count: number }) {
  return (
    <div className="px-4 py-6 flex flex-col gap-2">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="h-6 rounded animate-pulse" style={{ background: BG_CELL }} />
      ))}
    </div>
  );
}

/** Emplacement du graphique à barres empilées pendant le chargement. */
export function BarSkeleton() {
  return (
    <div className="rounded-2xl border border-line-strong p-4" style={{ background: BG_CARD }}>
      <div className="h-4 w-40 rounded animate-pulse mb-3" style={{ background: BG_CELL }} />
      <div className="h-[280px] rounded-xl animate-pulse" style={{ background: BG_CELL }} />
    </div>
  );
}

/* ── Sélecteur d'équipe (graphiques joueur et équipe) ─────── */
export function TeamSelect({
  value,
  onChange,
  teams,
  className = "",
}: {
  value: string;
  onChange: (abbrLower: string) => void;
  teams: NHLTeamInfo[];
  /** Ex. une largeur fixe : sinon le menu prend la largeur de sa plus longue option. */
  className?: string;
}) {
  const { t } = useI18n();
  const opt = (x: NHLTeamInfo) => (
    <option key={x.abbreviation} value={x.abbreviation?.toLowerCase()}>
      {x.abbreviation?.toUpperCase()}
    </option>
  );
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${selectCls} ${className}`}
      style={{ background: BG_CELL, color: value ? "var(--ui-fg-2)" : "var(--ui-fg-3)" }}
      aria-label={t("chart.team")}
    >
      <option value="">{t("chart.noTeam")}</option>
      {/* Regroupées par division (2026-09-25), dans l'ordre de `DIVISIONS` ; un
          club absent de la table (abréviation inattendue) reste choisissable. */}
      {DIVISIONS.map((d) => {
        const inDiv = teams.filter((x) => divisionOf(x.abbreviation) === d.key);
        if (inDiv.length === 0) return null;
        return (
          <optgroup key={d.key} label={t(divisionLabelKey(d.key))}>
            {inDiv.map(opt)}
          </optgroup>
        );
      })}
      {teams.filter((x) => !divisionOf(x.abbreviation)).map(opt)}
    </select>
  );
}

/** Carte de message centrée (invite à choisir, aucune donnée…). */
export function ChartMessage({ children, large = false }: { children: ReactNode; large?: boolean }) {
  return (
    <div className={`rounded-2xl border border-line ${large ? "p-8" : "p-6"} text-center`} style={{ background: BG_CARD }}>
      <p className="text-fg-3 text-sm">{children}</p>
    </div>
  );
}

/** Trois cartes fantômes pendant le chargement d'une page de graphiques. */
export function CardsSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {[1, 2, 3].map((i) => (
        <div key={i} className="h-24 rounded-2xl animate-pulse" style={{ background: BG_CARD }} />
      ))}
    </div>
  );
}

/* ── Filtre par division ───────────────────────────────────
 * Accueil Statistiques et « toutes les équipes » (2026-09-25). `null` = toutes.
 * Les puces suivent l'ordre de `DIVISIONS` : Est (ATL, MÉT) puis Ouest (CEN,
 * PAC), un léger écart entre les deux conférences.
 */
export function DivisionFilter({
  value,
  onChange,
}: {
  value: Division | null;
  onChange: (d: Division | null) => void;
  /** Plus utilisé (couleurs du système) ; gardé pour les appelants. */
  accent?: string;
}) {
  // 2026-12-07 : `ui/ChipTabs` (flèches du clavier, aria-checked), le même
  // sélecteur que la bande de dates de l'accueil, au lieu de puces maison.
  const { t } = useI18n();
  return (
    <ChipTabs<string>
      label={t("div.filter")}
      value={value ?? "all"}
      onChange={(v) => onChange(v === "all" ? null : (v as Division))}
      options={[
        { value: "all", label: t("div.all") },
        ...DIVISIONS.map((d) => ({ value: d.key, label: t(divisionLabelKey(d.key)) })),
      ]}
    />
  );
}

/** Étiquette de division à côté d'un club — affichée quand aucune division n'est filtrée. */
export function DivisionTag({ abbr }: { abbr?: string }) {
  const { t } = useI18n();
  const d = divisionOf(abbr);
  if (!d) return null;
  return (
    <span
      className="inline-block rounded px-1 py-px text-caption font-bold tracking-wider leading-none border border-line-strong text-fg-3 align-middle"
      title={t(divisionLabelKey(d))}
    >
      {t(divisionShortKey(d))}
    </span>
  );
}

/* Cellule-lien d'un tableau (nom d'un joueur, d'un club, d'un match) :
 * `block min-w-full w-max`. Sans `w-max`, la table comprimait la colonne sous
 * la largeur de son contenu et le texte passait sous la colonne voisine
 * (« MTL @ TOR » chevauché par la date, vu le 2026-12-07). */

/* ── Deux colonnes : diagrammes à gauche, tableaux à droite ───────────────────
 * Décision du user (2026-12-06) : sur ordinateur (md, 768 px et plus), les
 * diagrammes de stats vont à GAUCHE et les tableaux à droite. Sur téléphone,
 * une colonne ; `chartsFirst` dit si les diagrammes passent avant les
 * tableaux (match : oui ; club, joueur, comparaison : les tableaux d'abord,
 * comme avant la refonte).
 */
export function StatsColumns({ charts, tables, chartsFirst = false }: {
  /** `null` = aucun diagramme : les tableaux prennent toute la largeur. */
  charts: ReactNode;
  tables: ReactNode;
  chartsFirst?: boolean;
}) {
  if (charts == null || charts === false) return <div className="flex flex-col gap-4">{tables}</div>;
  return (
    <div className="flex flex-col gap-4 md:grid md:grid-cols-2 md:items-start">
      <div className={`flex flex-col gap-4 min-w-0 ${chartsFirst ? "" : "order-2 md:order-1"}`}>{charts}</div>
      <div className={`flex flex-col gap-4 min-w-0 ${chartsFirst ? "" : "order-1 md:order-2"}`}>{tables}</div>
    </div>
  );
}
