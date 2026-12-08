// pages/league/PlayerSearchBar.tsx
//
// La recherche de joueur de la page League, remontée sous les onglets pour
// qu'elle serve aux DEUX onglets. Elle vivait dans le caisson du tableau
// indicateur : on ne pouvait donc chercher quelqu'un qu'après être passé sur
// Classement, alors que le besoin naît surtout depuis le chat.
//
// ── Un seul propriétaire de la requête ──────────────────────────────────────
// `usePlayerSearch()` est le SEUL endroit qui appelle /users/search. La barre
// l'affiche, le classement en reçoit le résultat en props. Deux effets de
// recherche concurrents (un dans la barre, un dans le tableau) taperaient le
// serveur deux fois pour la même frappe et pourraient diverger.
//
// ⚠️ `/users/search` exige un JWT : pour un visiteur non connecté, la requête
// partirait en 401 silencieux et la barre resterait vide sans explication.
// D'où le passage par AuthGate à la première frappe.
//
// 2026-12-08 (lot A) : le champ est `ui/SearchField` ; un résultat est un LIEN
// vers la page du joueur (était `onClick={navigate}`).

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { profileApiService } from "../../services/userService";
import { useAuthGate } from "../../context/AuthGateContext";
import { useI18n } from "../../i18n";
import { FrozenName } from "../../components/brand/FrozenName";
import type { LeaderboardEntry } from "../../types/user";

import { User as UserIcon } from "lucide-react";
import { SearchField } from "../../ui";
/** Longueur minimale — le serveur rend [] en dessous, autant ne pas l'appeler. */
const MIN_QUERY = 2;
/** Anti-rebond : une frappe rapide ne doit produire qu'un appel. */
const DEBOUNCE_MS = 350;

export interface PlayerSearch {
  query: string;
  setQuery: (q: string) => void;
  results: LeaderboardEntry[];
  loading: boolean;
}

/** L'état de recherche, tenu par la page pour être partagé barre ↔ classement. */
export function usePlayerSearch(): PlayerSearch {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = query.trim();
    setResults([]);
    if (q.length < MIN_QUERY) { setLoading(false); return; }
    setLoading(true);
    const timer = setTimeout(() => {
      profileApiService.searchUsers(q)
        .then(setResults)
        // Volontairement muet : un 401 (invité) ou un réseau coupé ne doit pas
        // faire surgir une alerte pendant qu'on tape. La liste reste vide.
        .catch(() => {})
        .finally(() => setLoading(false));
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  return { query, setQuery, results, loading };
}

export function PlayerSearchBar({
  search,
  showResults,
}: {
  search: PlayerSearch;
  /** Sur l'onglet Classement, le tableau affiche DÉJÀ les résultats fusionnés
   *  à son propre contenu : une liste déroulante par-dessus ferait doublon. */
  showResults: boolean;
}) {
  const { t } = useI18n();
  const { requireAuth } = useAuthGate();
  const { query, setQuery, results, loading } = search;
  const [focused, setFocused] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  // Refermer la liste au clic ailleurs. `mousedown` et pas `click` : sinon le
  // clic sur un résultat démonte la liste avant que son lien ne parte.
  useEffect(() => {
    if (!focused) return;
    function onDown(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setFocused(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [focused]);

  function handleChange(value: string) {
    // Le portillon s'ouvre à la première frappe, pas au focus : toucher un
    // champ de recherche ne devrait pas déclencher une modale de connexion.
    if (value.length > 0 && !requireAuth("gate.searchPlayers")) return;
    setQuery(value);
  }

  const trimmed = query.trim();
  const open = showResults && focused && trimmed.length >= MIN_QUERY;

  return (
    <div ref={boxRef} className="relative" onFocus={() => setFocused(true)}>
      <SearchField
        value={query}
        onChange={handleChange}
        placeholder={t("league.searchPlayer")}
        clearLabel={t("common.clear")}
      />

      {open && (
        /* Liste flottante : la page ne doit pas se réorganiser sous les doigts
           à chaque lettre. z-30 la met sous l'en-tête collant (z-40). */
        <div className="absolute left-0 right-0 top-full mt-2 z-30 rounded-2xl overflow-hidden border border-line-strong bg-page/95 backdrop-blur-md shadow-xl shadow-black/50 max-h-[45vh] overflow-y-auto">
          {results.length === 0 ? (
            <p role="status" className="text-fg-3 text-caption px-4 py-3 text-center">
              {loading ? t("common.loading") : t("league.noPlayerFound")}
            </p>
          ) : (
            <ul>
              {results.map((entry) => (
                <li key={entry.userId} className="border-b border-line last:border-b-0">
                  {/* La page joueur exige un compte, et le mur Pro pour les
                      coupons d'autrui est appliqué par le serveur (402). */}
                  <Link
                    to={`/player/${entry.userId}`}
                    onClick={() => setFocused(false)}
                    className="flex items-center gap-3 px-3 py-2.5 hover:bg-surface active:bg-surface"
                  >
                    {entry.avatarUrl ? (
                      <img src={entry.avatarUrl} alt="" className="w-8 h-8 rounded-full object-cover border border-line-strong shrink-0" />
                    ) : (
                      <span className="w-8 h-8 rounded-full bg-surface-2 border border-line-strong flex items-center justify-center text-title shrink-0">
                        {entry.avatar && entry.avatar !== "👤" ? entry.avatar : <UserIcon size={14} className="text-fg-2" />}
                      </span>
                    )}
                    <span className="flex-1 min-w-0">
                      <span className="block truncate">
                        <FrozenName name={entry.displayName} score={entry.performanceScore} size={13} />
                      </span>
                      <span className="block text-fg-3 text-caption truncate">@{entry.username}</span>
                    </span>
                    <span className="scoreboard-digit text-title leading-none shrink-0">{entry.performanceScore}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
