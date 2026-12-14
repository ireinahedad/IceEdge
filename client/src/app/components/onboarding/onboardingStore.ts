/**
 * Mémoire LOCALE de l'introduction (onboarding) — par compte, sur cet appareil.
 *
 * La vérité est côté serveur (`users.onboarding_completed_at`, migration 057).
 * Ce fichier ne garde que deux choses que le serveur n'a pas besoin de savoir :
 *
 *   1. L'ÉCRAN atteint, pour reprendre au même endroit si l'app est fermée en
 *      plein milieu. On retient l'IDENTIFIANT de l'écran, pas son numéro :
 *      ajouter, retirer ou masquer un écran (Pro absent d'un build) ne fait
 *      pas atterrir quelqu'un sur le mauvais.
 *   2. « Fini sur cet appareil », posé AVANT l'appel réseau : si l'appel
 *      échoue (hors ligne), l'introduction ne revient pas pour autant, et le
 *      portier renvoie l'appel au prochain chargement.
 *
 * Clés suffixées par l'id du compte : deux comptes sur un même navigateur ne
 * partagent rien. Tout est dans un try/catch : localStorage peut lever
 * (navigation privée Safari, stockage plein) et ce n'est jamais bloquant.
 */
const STEP_KEY = "arakice_onb_step:";
const DONE_KEY = "arakice_onb_done:";

export function savedStep(userId: string): string | null {
  try { return localStorage.getItem(STEP_KEY + userId); } catch { return null; }
}

export function saveStep(userId: string, stepId: string): void {
  try { localStorage.setItem(STEP_KEY + userId, stepId); } catch { /* non bloquant */ }
}

export function isDoneLocally(userId: string): boolean {
  try { return localStorage.getItem(DONE_KEY + userId) === "1"; } catch { return false; }
}

export function markDoneLocally(userId: string): void {
  try {
    localStorage.setItem(DONE_KEY + userId, "1");
    localStorage.removeItem(STEP_KEY + userId);
  } catch { /* non bloquant */ }
}
