/**
 * betParts.tsx
 *
 * Extrait de BetBuilderPage.tsx le 2026-08-10.
 *
 * Migré vers `ui/` le 2026-12-07 (refonte du Coupon) : tokens de couleur et
 * de texte, `Card`, `Button`, `IconButton`, `Notice`, `EmptyState`.
 */

import { useState, useEffect, type CSSProperties, type Ref } from "react";
import { Plus, X, Lock, ChevronRight, AlertCircle, Info, Radio } from "lucide-react";
import { Button, Card, EmptyState, IconButton, Notice } from "../../ui";
import type { BetLeg } from "../../types/bet";
import type { SlipAnalysis } from "../../context/BetContext";
import { useBookmakerLinks } from "../../services/sportsbookGate";
import { SportsbookDisclosure } from "../../components/ResponsibleGamblingNote";
import { useBookmaker, minOddsFromPct } from "../../context/BookmakerContext";
import { useOddsFormat } from "../../context/OddsFormatContext";
import { useI18n } from "../../i18n";
import { SlipCommandLauncher } from "../../components/SlipCommandSheet";
import { ScanSlipLauncher } from "../../components/ScanSlipSheet";


// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * 🎨 Couleurs du coupon — décision du user du 2026-12-07 (remplace celle du
 * 2026-09-30, qui mettait le % en bleu) : le % du modèle est VIOLET
 * (`text-ml`, `bg-ml`), comme partout dans l'app, et la cote du livre VERTE
 * (`text-ok`, la couleur des pastilles de prix `BookPricePill`). Le bleu
 * (`action`) reste réservé à ce qui se touche. Les anciennes constantes
 * `PROB_COLOR` / `ODDS_COLOR` sont retirées.
 */

/**
 * Un % de chance, arrondi de la même façon partout sur la page (2026-12-07 :
 * la jauge disait « 12 % » et le bloc « Verrouiller » « 12.4 % » pour le même
 * coupon). Sous 1 % : « <1 », jamais un « 0 » trompeur. `null` : « — ».
 */
export function formatChance(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return "—";
  if (p > 0 && p < 1) return "<1";
  return String(Math.round(p));
}

/**
 * Prix décimal du livre → prix américain FIGÉ (« -150 », « +120 »), pour le
 * champ `oddsLabel` archivé avec le pari. Depuis le 2026-09-30 (décision du
 * user), `oddsLabel` porte le VRAI prix du livre au moment du verrouillage, et
 * plus la cote déduite du modèle — le ROI du tableau de bord dev
 * (`americanToProfit`) se calcule donc enfin sur un prix réel.
 */
export function decimalToAmericanLabel(decimal: number): string {
  if (!(decimal > 1)) return "";
  return decimal >= 2
    ? `+${Math.round((decimal - 1) * 100)}`
    : `-${Math.round(100 / (decimal - 1))}`;
}

/**
 * Cote combinée du LIVRE : produit des prix, seulement si TOUTES les jambes
 * sont cotées et portent sur des matchs DIFFÉRENTS (deux jambes d'un même
 * match sont corrélées : un livre ne paie pas leur produit). Une seule jambe
 * cotée → son prix. `null` sinon : rien plutôt qu'un faux.
 */
export function bookParlayPrice(legs: { gameId?: string; bookPrice?: number | null }[]): number | null {
  if (legs.length === 0) return null;
  const games = new Set(legs.map((l) => l.gameId));
  if (legs.length > 1 && (games.size !== legs.length || games.has(undefined))) return null;
  let prod = 1;
  for (const l of legs) {
    if (!l.bookPrice || !(l.bookPrice > 1)) return null;
    prod *= l.bookPrice;
  }
  return Math.round(prod * 100) / 100;
}

// ─── Probability gauge ────────────────────────────────────────────────────────

export function ProbabilityGauge({ pct, size = 180 }: { pct: number; size?: number }) {
  const { t } = useI18n();
  const [displayed, setDisplayed] = useState(0);
  const radius = (size - 24) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - displayed / 100);

  useEffect(() => {
    setDisplayed(0);
    let current = 0;
    const target = Math.min(pct, 100);
    const step = () => {
      current = Math.min(current + 1.5, target);
      setDisplayed(Math.round(current));
      if (current < target) requestAnimationFrame(step);
    };
    const t = setTimeout(() => requestAnimationFrame(step), 80);
    return () => clearTimeout(t);
  }, [pct]);

  const label =
    pct === 0 ? t("slip.gaugeAddLegs") :
    pct >= 65 ? t("slip.gaugeStrong") :
    pct >= 45 ? t("slip.gaugeModerate") :
    pct >= 25 ? t("slip.gaugeRisky") : t("slip.gaugeLongShot");

  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--ui-surface-2)" strokeWidth={14} />
        {pct > 0 && (
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none"
            stroke="var(--ui-ml)" strokeWidth={14} strokeLinecap="round"
            strokeDasharray={circumference} strokeDashoffset={offset}
            style={{ transition: "stroke-dashoffset 0.04s linear" }}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        {pct > 0 ? (
          <>
            {/* Toujours en % : c'est la probabilité du modèle, pas un prix. */}
            <span className="text-display font-bold leading-none text-ml tabular-nums">
              {pct < 1 ? formatChance(pct) : displayed}<span className="text-emphasis">%</span>
            </span>
            <span className="text-caption mt-1 font-medium text-ml">{t("slip.chance")}</span>
            <span className="text-caption mt-0.5 font-medium text-fg-2">{label}</span>
          </>
        ) : (
          <>
            <span className="text-fg-3 text-display font-bold">--</span>
            <span className="text-fg-3 text-caption mt-1 text-center px-4 leading-snug">{t("slip.addToSee")}</span>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Ce que la combinaison a changé ───────────────────────────────────────────
/**
 * Les trois faits que `parlay.ts` établissait sans que personne les montre.
 *
 * Sans ce bloc, le coupon mentait par omission dans deux cas :
 *
 *  • deux paris incompatibles affichaient une jauge à **0 %** et pas un mot —
 *    indiscernable d'un bug, et la seule action utile (retirer un pari) n'était
 *    suggérée nulle part ;
 *  • un doublon — ou un pari déjà contenu dans un autre — sortait du calcul
 *    **en silence**, donc le total ne correspondait plus aux cartes affichées
 *    juste en dessous.
 *
 * Le troisième cas est l'inverse : le chiffre est là, mais on sait qu'il est
 * approximatif (jambes d'un même match multipliées sans lien connu). Le dire
 * coûte une ligne ; le taire, c'est vendre une précision qu'on n'a pas.
 *
 * ⚠️⚠️ **RÈGLE DU USER (2026-09-15)** : deux paris ont le DROIT de se
 * contredire. On doit pouvoir faire ici ce qu'on fait chez un bookmaker —
 * poser les deux et décider ensuite. Ce bloc INFORME, il n'interdit rien et il
 * ne demande rien : pas de blocage de « Verrouiller », pas de rouge d'erreur,
 * et surtout aucune injonction à retirer un pari. Une première version disait
 * « retires-en un » : c'est exactement ce qu'il ne faut pas écrire.
 */
export function SlipNotices({ analysis }: { analysis: SlipAnalysis }) {
  const { t } = useI18n();
  const { impossible, redundantLegs, assumesIndependence } = analysis;
  if (!impossible && redundantLegs === 0 && !assumesIndependence) return null;

  return (
    <div className="flex flex-col gap-2 mb-4">
      {/* Ambre et `role="status"` (poli) : la ligne doit se remarquer, pas
          dire « interdit » — le rouge reste réservé à l'échec de verrouillage. */}
      {impossible && (
        <Notice tone="warn" icon={<AlertCircle size={14} />} title={t("slip.impossibleTitle")}>
          {t("slip.impossibleBody")}
        </Notice>
      )}
      {redundantLegs > 0 && (
        <Notice icon={<Info size={14} />}>
          {redundantLegs === 1 ? t("slip.redundantOne") : t("slip.redundantMany", { n: redundantLegs })}
        </Notice>
      )}
      {assumesIndependence && (
        <Notice icon={<Info size={14} />}>{t("slip.sameGameApprox")}</Notice>
      )}
    </div>
  );
}

// ─── Single leg card (builder) ────────────────────────────────────────────────

export function LegCard({ leg, index, onRemove, bookPrice, started }: {
  leg: BetLeg; index: number; onRemove: () => void;
  /** Vrai prix DraftKings de cette jambe, si le livre la cote. */
  bookPrice?: number;
  /** Le match de cette jambe a commencé : le serveur refusera le coupon. */
  started?: boolean;
}) {
  const bookmakerLinks = useBookmakerLinks();
  const { t } = useI18n();
  const { bookmaker, openBetFor } = useBookmaker();
  const { odds } = useOddsFormat();
  // Ce qu'il faut chercher chez son livre (2026-10-02) : Bet365 n'ouvre pas un
  // pari précis. Match commencé → pas de cote minimale, notre % est d'avant-match.
  const goBet = () => openBetFor({
    match: leg.gameInfo ?? leg.subjectName,
    market: leg.marketLabel,
    selection: leg.selection,
    minOdds: started ? null : minOddsFromPct(leg.probability),
    shownPrice: bookPrice ?? null,
  });

  return (
    <Card padding="md" className={started ? "ring-1 ring-warn/40" : ""}>
      <div className="flex items-start gap-3">
        <div className="flex flex-col items-center gap-1.5 shrink-0">
          <span className="w-7 h-7 rounded-full bg-surface-2 border border-line-strong flex items-center justify-center text-caption font-bold text-fg-2" aria-hidden>
            {index + 1}
          </span>
          {leg.subjectLogo?.startsWith("http")
            ? <img src={leg.subjectLogo} alt="" className="w-6 h-6 object-contain" />
            : <span className="w-6 h-6 rounded-full bg-surface" />}
        </div>
        <div className="flex-1 min-w-0">
          {leg.subjectType === "player" ? (
            // Pari joueur : ce qui a été parié en tête, puis l'équipe du joueur
            // — son seul « sujet » affiché (voir MLProps.teamAbbr). Le libellé
            // de marché n'est pas répété quand il EST déjà la sélection.
            <>
              <p className="text-label font-bold text-fg">{leg.selection}</p>
              {leg.marketLabel && !leg.selection.includes(leg.marketLabel) && (
                <p className="text-caption font-medium text-fg-2">{leg.marketLabel}</p>
              )}
              {leg.subjectName && !/^\d+$/.test(leg.subjectName) && (
                <p className="text-caption text-fg-3 mt-0.5">{leg.subjectName.toUpperCase()}</p>
              )}
            </>
          ) : (
            <>
              <p className="text-label font-bold text-fg">{leg.subjectName}</p>
              <p className="text-caption font-medium text-fg-2">{leg.marketLabel}</p>
              <p className="text-caption text-fg-2 mt-0.5 leading-relaxed">{leg.selection}</p>
            </>
          )}
          {leg.gameInfo && <p className="text-caption text-fg-3 mt-0.5">{leg.gameInfo}</p>}
          <div className="mt-2 flex items-center gap-2">
            <div className="flex-1 bg-surface-2 rounded-full h-1.5" aria-hidden>
              <div className="h-1.5 rounded-full bg-ml transition-all duration-500" style={{ width: `${leg.probability}%` }} />
            </div>
            <span className="text-label font-bold text-ml shrink-0 tabular-nums">
              {formatChance(leg.probability)}% <span className="text-caption font-medium">{t("slip.chance")}</span>
            </span>
            {/* Cote = VRAI prix du livre (DraftKings), plus la cote tirée
                du modèle (décision du user, 2026-09-30). Pas de prix → on le
                dit, sans inventer de chiffre. */}
            {bookPrice != null ? (
              <span className="text-caption font-bold text-ok shrink-0 tabular-nums">
                {odds(bookPrice)} <span className="font-medium">{t("slip.oddsWord")}</span>
              </span>
            ) : (
              <span className="text-caption text-fg-3 shrink-0">{t("slip.noBookOdds")}</span>
            )}
          </div>
          {started && (
            <p className="mt-1.5 flex items-center gap-1 text-caption font-medium text-warn">
              <Radio size={12} aria-hidden /> {t("slip.legLive")}
            </p>
          )}
          {/* APPLE_PLAN §4 — Guideline 5.3: the leg keeps its price, the link out
              to the sportsbook does not ship on iOS. */}
          {bookmakerLinks && (
            <div className="mt-2 flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={goBet}
              // Couleurs du livre choisi (services/bookmakers.ts) : des DONNÉES,
              // pas des tokens. Le survol passe par une variable CSS : une
              // couleur inline ne peut pas porter `:hover`.
              className="tap-44 inline-flex items-center gap-1.5 bg-[var(--book-bg)] hover:bg-[var(--book-bg-hover)] text-caption font-bold px-2.5 py-1.5 rounded-lg transition-colors"
              style={{
                "--book-bg": bookmaker.colors.bg,
                "--book-bg-hover": bookmaker.colors.bgHover,
                color: bookmaker.colors.fg,
              } as CSSProperties}
              title={`${bookmaker.label} — ${t("slip.placeBet")}`}
            >
              <span
                className="rounded px-1 py-0.5 text-caption font-black leading-none"
                style={{ background: bookmaker.colors.badgeBg, color: bookmaker.colors.badgeFg }}
              >{bookmaker.badge}</span>
              {t("slip.placeBet", { book: bookmaker.label })}
            </button>
            <SportsbookDisclosure className="w-full" />
            </div>
          )}
        </div>
        {/* Retirer : avait une icône seule SANS nom (2026-12-07). */}
        <IconButton label={t("slip.removeLeg", { bet: leg.selection })} icon={<X size={14} />} size="sm" onClick={onRemove} />
      </div>
    </Card>
  );
}

// ─── Empty builder state ──────────────────────────────────────────────────────

/**
 * Le bouton mène à l'onglet Prédiction (`/stats`), pas à la feuille de
 * sélection des marchés.
 *
 * Un coupon vide n'est pas un formulaire à remplir : la personne ne sait pas
 * encore SUR QUOI parier. La feuille de sélection suppose l'inverse — elle
 * demande de choisir un match puis un marché sans jamais montrer un chiffre.
 * Le point d'entrée honnête est donc l'écran qui porte les données ; la feuille
 * reste accessible par « Ajouter » une fois qu'il y a au moins une jambe.
 * C'est un LIEN depuis le 2026-12-07 (était `onClick={navigate}`).
 */
export function EmptySlip() {
  const { t } = useI18n();
  return (
    <EmptyState
      icon={
        <span className="w-20 h-20 rounded-full icy-card flex items-center justify-center mb-2">
          <span className="w-8 h-8 rounded-full bg-surface-2 border border-line-strong flex items-center justify-center">
            <span className="w-3 h-3 rounded-full bg-fg-3" />
          </span>
        </span>
      }
      message={
        <>
          <span className="block font-title text-emphasis font-bold uppercase text-fg mb-1">{t("slip.empty")}</span>
          <span className="block max-w-[240px] mx-auto">{t("slip.emptyHint")}</span>
        </>
      }
      action={
        // « Bet builder IA » au-dessus de « Browse markets » (décision du user, 2026-09-28).
        <div className="w-full max-w-[280px] flex flex-col items-center gap-2 mt-2">
          <SlipCommandLauncher variant="block" />
          <ScanSlipLauncher variant="block" />
          <Button variant="primary" to="/stats" icon={<Plus size={16} aria-hidden />}>{t("slip.browse")}</Button>
        </div>
      }
    />
  );
}

// ─── Lock CTA ─────────────────────────────────────────────────────────────────

/**
 * Le bloc « Verrouiller ».
 *
 * Téléphone : `fixed` au-dessus de la barre du bas (la page MESURE sa hauteur
 * pour se réserver autant de marge, voir `BetBuilderPage`). Ordinateur
 * (≥ 768 px, 2026-12-07) : dans la colonne de droite, sous les paris, collé au
 * bas de l'écran (`sticky`) — il ne flotte plus sur 1 024 px de large.
 */
export function LockSlipCTA({
  legs, combinedProbability, onLock, isSubmitting, error, panelRef, isSignedIn,
}: {
  legs: BetLeg[]; combinedProbability: number | null;
  onLock: () => void; isSubmitting: boolean;
  /** Connecté : on ne rappelle pas « connexion requise ». */
  isSignedIn: boolean;
  /** Pourquoi le dernier verrouillage a échoué. Affiché ICI, contre le bouton
   *  qui vient d'être touché (cf. `BetBuilderPage.tsx`). */
  error?: string | null;
  /** Posé sur le bloc pour que la page puisse MESURER sa hauteur et se
   *  réserver autant de marge basse quand il flotte (téléphone). */
  panelRef?: Ref<HTMLDivElement>;
}) {
  const { t } = useI18n();
  if (legs.length === 0) return null;

  return (
    <div
      ref={panelRef}
      className="fixed bottom-[calc(68px+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 max-w-[430px] w-full px-4 z-40 md:sticky md:left-auto md:translate-x-0 md:max-w-none md:px-0 md:mt-3 md:z-10 md:bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))]"
    >
      <Card padding="sm" className="shadow-xl shadow-black/40">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-surface-2 border border-line text-fg-2 shrink-0" aria-hidden>
              <Lock size={14} />
            </span>
            <div className="min-w-0">
              <p className="text-label font-bold text-fg">{t("slip.legsReady", { n: legs.length })}</p>
              {!isSignedIn && <p className="text-caption text-fg-3">{t("slip.signinRequired")}</p>}
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className="text-caption text-fg-3">{t("slip.combined")}</p>
            <p className={`text-emphasis font-bold leading-tight tabular-nums ${combinedProbability != null ? "text-ml" : "text-fg-3"}`}>
              {formatChance(combinedProbability)}{combinedProbability != null && "%"}
              {combinedProbability != null && <span className="text-caption font-medium ml-1">{t("slip.chance")}</span>}
            </p>
          </div>
        </div>
        {error && (
          <Notice tone="danger" icon={<AlertCircle size={14} />} className="mb-2.5">{error}</Notice>
        )}
        {/* « Add Leg » retiré (décision du user, 2026-09-30) : « Ajouter »
            existe déjà au-dessus des cartes. */}
        <Button
          variant="primary"
          fullWidth
          loading={isSubmitting}
          onClick={onLock}
          iconEnd={<ChevronRight size={16} aria-hidden />}
        >
          {t("slip.lockSlip")}
        </Button>
      </Card>
    </div>
  );
}
