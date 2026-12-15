/**
 * landingTest.ts — test A/B de la page d'accueil des visiteurs (2026-12-15).
 *
 *   A  la patinoire (IntroLanding), puis « Voir ArakIce » — comme avant
 *   B  les matchs du soir tout de suite (HockeyLanding), sans étape
 *
 * Question : la patinoire empêche-t-elle les visiteurs d'explorer et de
 * s'inscrire ? Mesuré avant le test : 37 sessions non connectées sur 258
 * cliquent « Voir ArakIce » (Clarity, 26 nov. – 15 déc.).
 *
 * Trois événements, UNE fois par navigateur, avec `variant` :
 *   landing_test_view     a vu sa variante sur `/`
 *   landing_test_explore  a ouvert une page de match, de stats ou de calendrier
 *   landing_test_signup   a créé un compte
 * Les deux derniers ne comptent que dans les 24 h qui suivent la vue : même
 * fenêtre pour tous. « Explorer » = ouvrir une AUTRE page : être posé sur les
 * matchs (B) ne suffit pas, sinon B gagnerait d'office.
 *
 * Vie privée : en Europe, sans accord, rien n'est mesurable ni déposé → la
 * personne voit A, hors test. Pas de stockage (onglet privé verrouillé) → idem.
 *
 * Se voir dans une variante : `/?exp_landing=A` ou `=B`. Ce navigateur est alors
 * EXCLU des comptes pour de bon (à faire une fois sur chaque appareil interne).
 *
 * Arrêter le test : mettre la gagnante dans `WINNER`, déployer, puis nettoyer.
 */
import { consentRequired, readConsent, trackEvent } from "./analytics";
import { isIOS } from "./platform";

export type LandingVariant = "A" | "B";

/** `null` = test en cours. « A » ou « B » = décidé, tout le monde voit celle-là. */
const WINNER: LandingVariant | null = null;

const KEY = "ae.exp.landing";
const WINDOW_MS = 24 * 60 * 60 * 1000;
const EXPLORE = /^\/(stats|schedule|nhl-predictions|parlays)(\/|$)/;

interface State {
  v: LandingVariant;
  /** Navigateur interne ou variante forcée : jamais compté. */
  excluded?: true;
  /** Instant de la première vue ; les étapes suivantes se jugent sur 24 h. */
  seenAt?: number;
  explored?: true;
  signedUp?: true;
}

function read(): State | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as State | null;
    return s && (s.v === "A" || s.v === "B") ? s : null;
  } catch { return null; }
}

function write(s: State): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; }
}

/** Mesure permise pour ce visiteur ? Avant de connaître le pays, le fuseau tranche (côté prudent). */
function measurable(): boolean {
  const c = readConsent();
  return c ? c === "granted" : !consentRequired(null);
}

/** La variante de ce navigateur, tirée au hasard à la première visite puis gardée. */
export function landingVariant(): LandingVariant {
  if (isIOS) return "A";
  const q = new URLSearchParams(window.location.search).get("exp_landing")?.toUpperCase();
  if (q === "A" || q === "B") { write({ v: q, excluded: true }); return q; }
  if (WINNER) return WINNER;
  if (!measurable()) return "A";
  const saved = read();
  if (saved) return saved.v;
  const v: LandingVariant = Math.random() < 0.5 ? "A" : "B";
  return write({ v }) ? v : "A";
}

/** Le visiteur vient de voir sa variante sur `/`. */
export function markLandingSeen(): void {
  const s = read();
  if (WINNER || !s || s.excluded || s.seenAt || !measurable()) return;
  if (write({ ...s, seenAt: Date.now() })) trackEvent("landing_test_view", { variant: s.v });
}

function step(flag: "explored" | "signedUp", event: string): void {
  const s = read();
  if (WINNER || !s?.seenAt || s.excluded || s[flag] || Date.now() - s.seenAt > WINDOW_MS || !measurable()) return;
  if (write({ ...s, [flag]: true })) trackEvent(event, { variant: s.v });
}

/** À chaque changement de page. */
export function markLandingPath(pathname: string): void {
  if (EXPLORE.test(pathname)) step("explored", "landing_test_explore");
}

/** Un compte NEUF vient d'ouvrir sa session. */
export function markLandingSignup(): void {
  step("signedUp", "landing_test_signup");
}
