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
// 2026-12-08 (lot B) : la barre ne vit plus que sur Classement — voir plus bas.

import { useEffect, useState } from "react";
import { profileApiService } from "../../services/userService";
import { useAuthGate } from "../../context/AuthGateContext";
import { useI18n } from "../../i18n";
import type { LeaderboardEntry } from "../../types/user";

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

export function PlayerSearchBar({ search }: { search: PlayerSearch }) {
  const { t } = useI18n();
  const { requireAuth } = useAuthGate();
  const { query, setQuery } = search;

  function handleChange(value: string) {
    // Le portillon s'ouvre à la première frappe, pas au focus : toucher un
    // champ de recherche ne devrait pas déclencher une modale de connexion.
    if (value.length > 0 && !requireAuth("gate.searchPlayers")) return;
    setQuery(value);
  }

  // 2026-12-08 (lot B, décision du user) : la barre n'est plus posée que sur
  // Classement, où le tableau affiche DÉJÀ les résultats fusionnés à son
  // contenu. La liste déroulante de résultats (qui ne servait que sur Chat)
  // est retirée avec la prop `showResults`.
  return (
    <SearchField
      value={query}
      onChange={handleChange}
      placeholder={t("league.searchPlayer")}
      clearLabel={t("common.clear")}
    />
  );
}
