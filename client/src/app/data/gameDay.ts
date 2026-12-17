/**
 * gameDay.ts — le JOUR d'un match, écrit pour un humain.
 *
 * `weekdayShort` : le jour de semaine sur la carte (« lun. », « Mon »).
 *
 * Le jour vient de `gameDate` (`YYYY-MM-DD`, la date que la LNH donne au
 * match), lu comme une date LOCALE à midi — jamais via `new Date("2026-09-21")`,
 * qui la lit en UTC minuit et la recule d'un jour à l'ouest de Greenwich. C'est
 * aussi la clé de regroupement : un match de 22 h à Vancouver reste dans la
 * journée où la LNH l'a mis, même s'il tombe le lendemain en heure de Bali.
 */

export type Lang = "en" | "fr" | string;

/**
 * La semaine de l'accueil : hier, aujourd'hui et les 7 jours suivants, en dates
 * `YYYY-MM-DD` (même calcul que l'accueil a toujours fait). Partagée entre
 * `HockeyLanding` et le préchargement de `main.tsx` (PERF_PLAN.md, P2.4) : les
 * deux doivent demander EXACTEMENT la même URL `/games/range`, sinon le
 * préchargement serait perdu.
 */
export function homeWeek(now = new Date()): { offset: number; d: Date; dateStr: string }[] {
  // Depuis le 2026-11-14 (demande du user) : la veille aussi (offset −1), pour
  // revenir aux matchs d'hier et à leurs scores avec la flèche de gauche.
  return Array.from({ length: 9 }, (_, i) => {
    const offset = i - 1;
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    return { offset, d, dateStr: d.toISOString().split("T")[0] };
  });
}

/**
 * `YYYY-MM-DD` du jour NHL (heure de l'Est), décalé de `n` jours — la date que
 * la LNH donne à ses matchs, où que soit le lecteur. Jumelle de `etDate` côté
 * serveur (`bestBets.service.ts`).
 */
export function etDay(n = 0, now = new Date()): string {
  const d = new Date(`${now.toLocaleDateString("en-CA", { timeZone: "America/New_York" })}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const locale = (lang: Lang) => (lang === "fr" ? "fr-CA" : "en-US");

/** `YYYY-MM-DD…` → Date locale à midi ; `null` si illisible. */
export function parseGameDay(iso?: string | null): Date | null {
  if (!iso) return null;
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 12);
}

const cap = (s: string) => (s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s);

/** « lun. » / « Mon » — le jour de semaine d'une carte de match. */
export function weekdayShort(iso: string | null | undefined, lang: Lang): string {
  const d = parseGameDay(iso);
  return d ? cap(d.toLocaleDateString(locale(lang), { weekday: "short" })) : "";
}

