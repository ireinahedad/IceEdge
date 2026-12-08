// pages/league/FullLeaderBoard.tsx
//
// Le classement de la Communauté, au format du tableau indicateur de l'aréna
// (`.arena-scoreboard`, identité de la page, gardée — décision du user,
// 2026-12-08).
//
// Lot A de la refonte (2026-12-08, décisions du user) :
//   - toucher un joueur (ligne ou podium) ouvre SA PAGE (`/player/:id`) : chaque
//     ligne est un lien. La fenêtre maison `UserProfileModal` (stats + 6
//     coupons + bouton vers la page) est retirée — une seule façon de voir un
//     joueur. Le non-Pro voit le mur Pro sur la page, comme avant pour ses
//     coupons ;
//   - au tri par score et hors recherche, le podium porte les rangs 1 à 3 et la
//     liste commence au 4e (elle les répétait juste en dessous) ;
//   - les médailles ne restent que sur le podium ; « HR » est traduit ;
//     textes ≥ 11 px, tokens ;
//   - ≥ 768 px : le podium à gauche, la liste à droite.

import { useState } from "react";
import { Link } from "react-router";
import { Medal } from "lucide-react";
import { FrozenName } from "../../components/brand/FrozenName";
import { useI18n } from "../../i18n";
import type { LeaderboardEntry } from "../../types/user";

// Initiales quand un compte n'a pas de photo (pas d'avatars emoji).
function initials(name: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Photo, ou initiales si elle manque ou ne charge pas (une seule fois : l'état ne revient pas). */
function Avatar({ entry, className }: { entry: LeaderboardEntry; className: string }) {
  const [broken, setBroken] = useState(false);
  return entry.avatarUrl && !broken
    ? <img src={entry.avatarUrl} alt="" onError={() => setBroken(true)} className={`${className} rounded-full object-cover border border-action/30 shrink-0`} />
    : <span aria-hidden className={`${className} rounded-full bg-surface-2 border border-action/25 flex items-center justify-center font-bold text-fg-2 shrink-0`}>{initials(entry.displayName)}</span>;
}

type LeaderboardFilter = "score" | "hitrate" | "volume";

export function FullLeaderboard({ entries, search = "", remoteResults = [] }: {
  entries: LeaderboardEntry[];
  /** La requête tapée dans la barre de la page (`PlayerSearchBar`). */
  search?: string;
  /** Les joueurs trouvés côté serveur pour cette requête — y compris hors du
   *  top 50 affiché. Fournis par `usePlayerSearch`, seul appelant de
   *  /users/search. */
  remoteResults?: LeaderboardEntry[];
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<LeaderboardFilter>("score");

  const q = search.trim().toLowerCase();
  const localFiltered = entries.filter(
    (e) => !q || e.displayName.toLowerCase().includes(q) || e.username.toLowerCase().includes(q),
  );
  const merged = q
    ? [...localFiltered, ...remoteResults.filter((r) => !localFiltered.some((l) => l.userId === r.userId))]
    : entries;

  const sorted = [...merged]
    .sort((a, b) => {
      if (filter === "score") return b.performanceScore - a.performanceScore;
      if (filter === "hitrate") return b.hitRate - a.hitRate;
      return b.totalBets - a.totalBets;
    })
    .map((e, i) => ({ ...e, displayRank: i + 1 }));

  // Le podium ne veut rien dire sur un autre tri, ni pendant une recherche.
  const showPodium = filter === "score" && !q && sorted.length >= 3;
  const podium = sorted.slice(0, 3);
  // Top 50, mais tous les résultats pendant une recherche ; sans les 3 du
  // podium quand il est affiché (ils y sont déjà).
  const visibleRows = (q ? sorted : sorted.slice(0, 50)).slice(showPodium ? 3 : 0);

  const filterButtons: { key: LeaderboardFilter; label: string }[] = [
    { key: "score", label: t("league.score") },
    { key: "hitrate", label: t("league.hitRate") },
    { key: "volume", label: t("league.volume") },
  ];
  const valueHeader = filter === "score" ? t("league.score") : filter === "hitrate" ? t("league.hitRate") : t("league.bets");

  // Un joueur du podium, affiché comme un score de match : la médaille, la
  // photo, le nom, puis la valeur. `first` distingue le 1er des deux autres.
  function PodiumSlot({ entry, place }: { entry: LeaderboardEntry; place: 1 | 2 | 3 }) {
    const first = place === 1;
    const tier: MedalTier = place === 1 ? "gold" : place === 2 ? "silver" : "bronze";
    return (
      <Link
        to={`/player/${entry.userId}`}
        aria-label={t("league.openPlayer", { name: entry.displayName, rank: place })}
        className={`flex flex-col items-center gap-1 px-1 ${first ? "pb-1" : "pb-3"} rounded-xl hover:bg-surface active:scale-95 transition-transform min-w-0`}
      >
        <MedalIcon tier={tier} size={first ? 18 : 14} />
        <Avatar entry={entry} className={first ? "w-12 h-12 text-title" : "w-9 h-9 text-caption"} />
        <span className="max-w-full truncate">
          <FrozenName name={entry.displayName} score={entry.performanceScore} size={first ? 13 : 11} />
        </span>
        <span className={`scoreboard-digit ${first ? "text-2xl" : "text-lg"} leading-none mt-1`}>
          {entry.performanceScore}
        </span>
      </Link>
    );
  }

  return (
    /* Le classement EST le tableau indicateur de l'aréna. Le cadre tient la
       hauteur de la page ; c'est la dalle, à l'intérieur, qui défile. */
    <div className="arena-scoreboard arena-scoreboard--full w-full">
      <div className="arena-scoreboard-screen">

        {/* Bandeau de commande — fixe en haut de la dalle */}
        <div className="flex-shrink-0 px-3 pt-3 pb-2.5 border-b border-action/15">
          <div className="flex gap-1" role="group" aria-label={t("league.sortLabel")}>
            {filterButtons.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={`scoreboard-tab scoreboard-tab--sm${filter === f.key ? " is-active" : ""}`}
                aria-pressed={filter === f.key}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Ordinateur : le podium à gauche, la liste à droite. */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {showPodium && (
            <div className="scoreboard-podium flex-shrink-0 px-3 pt-3 pb-2 md:w-2/5 md:border-r md:border-action/15 md:pt-6">
              <p className="scoreboard-label text-caption text-center mb-2">{t("league.podium")}</p>
              <div className="grid grid-cols-3 items-end gap-1">
                <PodiumSlot entry={podium[1]} place={2} />
                <PodiumSlot entry={podium[0]} place={1} />
                <PodiumSlot entry={podium[2]} place={3} />
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 flex flex-col">
            {/* En-têtes de colonnes */}
            <div className="flex-shrink-0 flex items-center px-3 py-1.5 border-b border-action/15 bg-black/30" aria-hidden>
              <span className="scoreboard-label text-caption w-8">#</span>
              <span className="scoreboard-label text-caption flex-1">{t("league.player")}</span>
              <span className="scoreboard-label text-caption min-w-20 text-right">{valueHeader}</span>
            </div>

            {/* La liste, seule partie qui défile */}
            <ol className="flex-1 min-h-0 overflow-y-auto">
              {visibleRows.map((entry) => {
                const mainValue =
                  filter === "score" ? entry.performanceScore :
                  filter === "hitrate" ? `${entry.hitRate}%` :
                  entry.totalBets;
                return (
                  <li key={entry.userId}>
                    <Link
                      to={`/player/${entry.userId}`}
                      aria-label={t("league.openPlayer", { name: entry.displayName, rank: entry.displayRank })}
                      className={`scoreboard-row w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-surface ${
                        entry.isCurrentUser ? "scoreboard-row--me" : ""
                      }`}
                    >
                      <span className="w-8 shrink-0 text-center scoreboard-digit scoreboard-digit--cool text-label">{entry.displayRank}</span>
                      <Avatar entry={entry} className="w-7 h-7 text-caption" />
                      <span className="flex-1 min-w-0 py-1 flex items-center gap-1.5">
                        <span className="min-w-0 truncate"><FrozenName name={entry.displayName} score={entry.performanceScore} size={13} /></span>
                        {entry.isCurrentUser && (
                          <span className="text-caption text-warn border border-warn/40 rounded-full px-1.5 shrink-0">{t("league.you")}</span>
                        )}
                      </span>
                      <span className="min-w-20 text-right shrink-0 whitespace-nowrap">
                        <span className="scoreboard-digit text-title">{mainValue}</span>
                        {filter === "score" && (
                          <span className="block scoreboard-label text-caption mt-0.5">{entry.hitRate}% {t("league.hitRateShort")}</span>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Médailles (icône, plus d'emoji depuis le 2026-10-01) ─────────────────── */
type MedalTier = "gold" | "silver" | "bronze";
/** Or / argent / bronze : des couleurs de DONNÉES (le palier), pas des rôles d'interface. */
const MEDAL_COLOR: Record<MedalTier, string> = { gold: "#F5C451", silver: "#C0C7CE", bronze: "#CD7F32" };
function MedalIcon({ tier, size }: { tier: MedalTier; size: number }) {
  return <Medal size={size} className="shrink-0" style={{ color: MEDAL_COLOR[tier] }} aria-hidden />;
}
