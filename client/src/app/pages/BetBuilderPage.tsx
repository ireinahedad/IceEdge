/**
 * BetBuilderPage.tsx — coquille du constructeur de coupon.
 *
 * Ce fichier faisait 739 lignes ; il a été découpé le 2026-08-10 en 3 fichiers.
 * Il ne reste ici que les onglets et l'assemblage.
 *
 *   bet/betParts.tsx    ProbabilityGauge, SlipNotices, LegCard, EmptySlip,
 *                       LockSlipCTA, formatChance
 *   bet/MySlipsTab.tsx  SlipCard + l'onglet historique des coupons
 *
 * Refonte UX du 2026-12-07 (décisions du user) :
 *   - `PageHeader`, h1 « Coupon » traduit (« Bet Slip » et « Clear » étaient
 *     en dur, en anglais) ; la rondelle reste, ses deux onglets sont des LIENS
 *     (`?tab=slips`, `replace`, `aria-current`) — l'URL est la seule source ;
 *   - ≥ 768 px, onglet Créer en deux colonnes : jauge et avertissements à
 *     gauche, paris + bloc « Verrouiller » à droite ;
 *   - % du modèle en violet (`text-ml`), cote en vert (`text-ok`) ;
 *   - la carte « Comment fonctionne la probabilité » est retirée ;
 *   - « Pari verrouillé » est une vraie boîte de dialogue (`ui/Dialog`) ;
 *   - le mode clair propre à la page (`readMode`, `.bet-light`, `bet-theme.css`)
 *     est retiré : il n'était jamais actif (`LIGHT_MODE_ENABLED = false`) et le
 *     thème passe par les tokens (`ui/tokens.css`).
 *
 * `BetBuilderPage` reste le seul export public : `routes.tsx` est inchangé.
 */

import { AccountButton } from "../components/AccountButton";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Plus, Trash2, Radio, CheckCircle2 } from "lucide-react";
import { useBet } from "../context/BetContext";
import { useAuth } from "../context/AuthContext";
import { MarketSelectorSheet } from "../components/MarketSelectorSheet";
import { SlipCommandLauncher } from "../components/SlipCommandSheet";
import { ScanSlipLauncher } from "../components/ScanSlipSheet";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { BottomNav } from "../components/BottomNav";
import { getMySlips, submitSlip } from "../services/slipApiService";
import { isRequestTimeout } from "../services/http";
import { useSport } from "../context/SportContext";
import { useI18n } from "../i18n";
import { toast } from "../toast";
import { MySlipsTab } from "./bet/MySlipsTab";
import "../components/rink-theme.css";
import { ProMoment } from "../components/ProMoment";
import { EmptySlip, LegCard, LockSlipCTA, ProbabilityGauge, SlipNotices, bookParlayPrice, decimalToAmericanLabel } from "./bet/betParts";
import { useNHLData } from "../hooks/useNHLData";
import { useOddsFormat } from "../context/OddsFormatContext";
import { fetchLegPrices } from "../services/oddsApiService";
import { userErrorMessage } from "../services/errors";
import { Button, Dialog, Notice, PageHeader, SectionHeader } from "../ui";


// ─── Main page ─────────────────────────────────────────────────────────────────

type PageTab = "build" | "slips";

export function BetBuilderPage() {
  const { legs, removeLeg, clearSlip, combinedProbability, slipAnalysis } = useBet();
  const { user } = useAuth();
  const { sport } = useSport();
  const { t } = useI18n();
  const { odds } = useOddsFormat();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // L'onglet VIT dans l'URL (`?tab=slips`, 2026-10-06) : toucher une sélection
  // d'un coupon ouvre son match, et le bouton Retour doit retomber sur « Mes
  // paris ». Depuis le 2026-12-07 les onglets sont des liens `replace` : plus
  // d'état React en double de l'URL.
  const tab: PageTab = searchParams.get("tab") === "slips" ? "slips" : "build";
  const [showSheet, setShowSheet] = useState(false);
  // Vrais prix DraftKings des jambes, par id — voir `POST /api/odds/legs`.
  const [legPrices, setLegPrices] = useState<Record<string, { price: number; bookTitle: string }>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  // `message` vient du serveur ; il était jeté à la réception puis lu au rendu,
  // donc le sous-titre de l'écran de succès était vide depuis toujours.
  const [submitResult, setSubmitResult] = useState<{ slipId: string; message?: string } | null>(null);
  // ⚠️ Cet état était ÉCRIT et jamais LU (2026-09-14) : un verrouillage raté
  // laissait l'écran comme avant le clic. Il est passé à `LockSlipCTA`, là où
  // le pouce se trouve déjà, ET doublé d'un toast.
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  // ── Matchs déjà commencés ─────────────────────────────────────────────────
  // Pas de pari en direct : le serveur refuse le coupon (`GAME_STARTED`). On
  // le dit AVANT le clic, jambe par jambe, au lieu de le découvrir au refus.
  // Même règle que le serveur : mise au jeu passée (ou statut live/final).
  const { getGameById } = useNHLData();
  const startedLegIds = new Set(
    legs.filter((l) => {
      const g = l.gameId ? getGameById(l.gameId) : undefined;
      if (!g) return false;
      if (g.status === "live" || g.status === "final") return true;
      const ms = g.startTimeUTC ? new Date(g.startTimeUTC).getTime() : NaN;
      return Number.isFinite(ms) && ms <= Date.now();
    }).map((l) => l.id),
  );

  // ── Vrais prix des jambes ─────────────────────────────────────────────────
  // Rechargés quand la COMPOSITION du coupon change (pas à chaque rendu). Un
  // échec rend `{}` : les jambes restent sans prix, rien d'autre ne bouge.
  const legsKey = legs.map((l) => `${l.id}|${l.gameId ?? ""}|${l.selectionValue ?? ""}|${l.line ?? ""}`).join(",");
  useEffect(() => {
    let alive = true;
    fetchLegPrices(legs.map((l) => ({
      id: l.id, gameId: l.gameId ?? "", marketType: l.marketType,
      selectionValue: l.selectionValue ?? "", line: l.line ?? null,
    }))).then((p) => { if (alive) setLegPrices(p); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legsKey]);

  // Cote combinée RÉELLE : produit des prix, mais seulement si TOUTES les
  // jambes sont cotées et portent sur des matchs DIFFÉRENTS. Deux jambes du
  // même match sont corrélées, et un livre ne paie pas leur produit — il
  // refuserait ou reprixerait le combiné. Dans ce cas, rien plutôt qu'un faux.
  const bookCombined = legs.length < 2
    ? null
    : bookParlayPrice(legs.map((l) => ({ gameId: l.gameId, bookPrice: legPrices[l.id]?.price })));

  // Cote affichée sous la jauge : prix du livre de la jambe seule, ou le
  // combiné du livre. `null` = le livre ne cote pas ce coupon.
  const bookOdds = legs.length === 1 ? (legPrices[legs[0].id]?.price ?? null) : bookCombined;

  // ── Nombre de coupons EN COURS, affiché sur l'onglet « Mes paris » ─────────
  // La page le lit elle-même : `MySlipsTab` n'est monté que lorsque son onglet
  // est ouvert, or c'est justement depuis l'onglet « Créer » qu'on a besoin du
  // chiffre. Une fois l'onglet ouvert, c'est `MySlipsTab` qui le tient à jour
  // (règlement, rechargement) via `onPendingCount` — pas de second appel.
  // `null` = inconnu (déconnecté, ou chargement raté) : pas de pastille plutôt
  // qu'un « 0 » faux.
  const [pendingCount, setPendingCount] = useState<number | null>(null);
  // Incrémenté après un verrouillage réussi : un coupon de plus est en cours.
  const [slipsVersion, setSlipsVersion] = useState(0);

  useEffect(() => {
    if (!user) { setPendingCount(null); return; }
    let alive = true;
    getMySlips(100)
      .then((all) => { if (alive) setPendingCount(all.filter((s) => s.outcome === "pending").length); })
      .catch(() => { /* la pastille reste sur sa dernière valeur connue */ });
    return () => { alive = false; };
    // `user?.id` et non `user` : même raison que dans MySlipsTab.
  }, [user?.id, slipsVersion]);

  // ── Marge basse sous le bloc « prêts à verrouiller » ────────────────────────
  // Ce bloc est `fixed` : il ne pousse rien et recouvrait la fin de l'onglet
  // Build (la carte « comment on calcule »), qu'aucun défilement ne pouvait
  // faire remonter. On MESURE sa hauteur plutôt que de la coder en dur : elle
  // change avec la langue et avec la largeur de l'écran, et le 160px figé
  // d'avant était déjà trop court en anglais.
  const ctaRef = useRef<HTMLDivElement | null>(null);
  // Valeur de départ ~ la hauteur réelle, pour qu'il n'y ait pas de saut entre
  // la première peinture et la première mesure.
  const [ctaHeight, setCtaHeight] = useState(150);

  useLayoutEffect(() => {
    const el = ctaRef.current;
    if (!el) return;
    // Sur ordinateur (≥ 768 px, 2026-12-07) le bloc est DANS le flux (colonne
    // de droite, `sticky`) : rien à réserver. On lit sa position réelle plutôt
    // que de recopier le point de rupture ici.
    const measure = () =>
      setCtaHeight(getComputedStyle(el).position === "fixed" ? el.getBoundingClientRect().height : 0);
    measure();
    window.addEventListener("resize", measure);
    // Le contenu du bloc bouge tout seul (l'erreur de verrouillage, le texte
    // qui passe à la ligne) : un observateur, pas une mesure unique.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => { window.removeEventListener("resize", measure); ro?.disconnect(); };
  }, [tab, legs.length]);

  // 68px = l'écart entre le bas de l'écran et le bloc (`bottom-[68px]`, il
  // laisse passer BottomNav), 16px = de l'air sous le dernier élément.
  // L'inset du bas s'ajoute à tout ça : la nav et le bloc CTA sont eux-mêmes
  // remontés de `env(safe-area-inset-bottom)`.
  const buildPaddingBottom =
    legs.length > 0 && ctaHeight > 0
      ? `calc(${Math.ceil(ctaHeight) + 68 + 16}px + env(safe-area-inset-bottom, 0px))`
      : "calc(112px + env(safe-area-inset-bottom, 0px))";

  async function handleLock() {
    if (!user) {
      navigate("/login?returnTo=/bet");
      return;
    }
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const slipLegs = legs.map((l) => {
        // Vrai prix du livre au verrouillage (décision du user, 2026-09-30).
        // Pas de prix → pas d'`oddsLabel` : le ROI dev compte la jambe comme
        // « sans prix » au lieu d'un chiffre inventé.
        const bookPrice = legPrices[l.id]?.price;
        return {
        marketType:     l.marketType,
        subjectId:      l.subjectId,
        subjectName:    l.subjectName,
        subjectLogo:    l.subjectLogo,
        selection:      l.selection,
        line:           l.line,
        probability:    l.probability,
        ...(bookPrice ? { oddsLabel: decimalToAmericanLabel(bookPrice), bookPrice } : {}),
        // Machine-readable fields — without these the slip can never be
        // auto-settled and stays "pending" forever, even for simple markets.
        gameId:         l.gameId,
        selectionValue: l.selectionValue,
      };
      });
      const { slipId, message } = await submitSlip(slipLegs, sport, combinedProbability);
      setSubmitResult({ slipId, message });
      clearSlip();
      setSlipsVersion((v) => v + 1);
    } catch (err: any) {
      // Un délai dépassé n'est pas un refus : le coupon n'est pas invalide, le
      // serveur a simplement mis trop longtemps. Le dire évite qu'on retire des
      // paris en croyant que c'est le coupon qui pose problème.
      // Un match du coupon est TERMINÉ : le serveur refuse (résultat connu).
      // Les matchs commencés sont acceptés depuis le 2026-11-22.
      const message = isRequestTimeout(err)
        ? t("slip.lockTimeout")
        : err?.code === "GAME_FINISHED"
        ? t("slip.gameFinished")
        : (userErrorMessage(err, t("slip.lockFailed")));
      setSubmitError(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  const subtitle = tab === "build"
    ? (legs.length === 0 ? t("slip.buildHint") : legs.length === 1 ? t("slip.legsCountOne") : t("slip.legsCount", { n: legs.length }))
    : t("slip.lockedList");
  const tabs: [PageTab, string][] = [["build", t("slip.build")], ["slips", t("slip.mySlips")]];

  return (
    <div className="relative flex flex-col min-h-screen bg-page max-w-[430px] md:max-w-5xl mx-auto w-full">
      <PageHeader
        title={t("nav.slip")}
        subtitle={subtitle}
        actions={
          <>
            {tab === "build" && legs.length > 0 && (
              <Button variant="destructive" size="sm" icon={<Trash2 size={14} aria-hidden />} onClick={() => setShowClearConfirm(true)}>
                {t("slip.clearConfirm")}
              </Button>
            )}
            {/* L'avatar du compte, sur chaque écran racine (2026-12-06). */}
            <AccountButton />
          </>
        }
      >
        {/* La rondelle patine d'un onglet à l'autre (`.puck-tabs`,
            rink-theme.css — identité de l'app). Les onglets sont des liens
            depuis le 2026-12-07 ; `replace` : changer d'onglet ne s'empile pas
            dans l'historique. */}
        <nav
          aria-label={t("slip.tabsLabel")}
          className="puck-tabs"
          style={{ "--puck-count": 2, "--puck-index": tab === "build" ? 0 : 1 } as CSSProperties}
        >
          <span className="puck-tabs-thumb" aria-hidden />
          {tabs.map(([key, label]) => (
            <Link
              key={key}
              to={{ search: key === "slips" ? "?tab=slips" : "" }}
              replace
              aria-current={tab === key ? "page" : undefined}
              className={`puck-tab${tab === key ? " is-active" : ""} flex items-center justify-center min-h-9`}
            >
              {label}
              {key === "slips" && pendingCount != null && pendingCount > 0 && (
                <>
                  <span aria-hidden className="ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-action text-on-action text-caption font-bold leading-none tabular-nums tracking-normal">
                    {pendingCount}
                  </span>
                  <span className="sr-only">{t("slip.pendingCount", { n: pendingCount })}</span>
                </>
              )}
            </Link>
          ))}
        </nav>
      </PageHeader>

      {/* Onglet Créer */}
      {tab === "build" && (
        <main className="flex-1 px-4 pt-2" style={{ paddingBottom: buildPaddingBottom }}>
          {legs.length === 0 ? (
            <EmptySlip />
          ) : (
            /* Ordinateur : ce que dit le modèle à gauche, les paris et le
               verrouillage à droite (décision du user, 2026-12-07). Téléphone :
               le même ordre empilé qu'avant. */
            <div className="flex flex-col md:grid md:grid-cols-5 md:gap-6 md:items-start">
              <div className="md:col-span-2 md:sticky md:top-36">
                <div className="flex flex-col items-center pt-4 pb-6">
                  <ProbabilityGauge pct={combinedProbability ?? 0} size={180} />
                  <p className="text-caption text-fg-3 text-center mt-2 max-w-[240px]">
                    {legs.length === 1
                      ? t("slip.individualProb")
                      : combinedProbability == null
                      ? t("pred.unavailableParlay")
                      : t("slip.allHit", { n: String(legs.length) })}
                  </p>
                  {/* Cote = VRAI prix du livre (décision du user, 2026-09-30) :
                      le prix de la jambe seule, ou le produit des prix pour un
                      combiné sur des matchs différents (`bookCombined`). */}
                  {bookOdds != null ? (
                    <p className="mt-2 px-4 py-1.5 rounded-full bg-ok/10 border border-ok/20 text-ok">
                      <span className="text-title font-bold tabular-nums">{odds(bookOdds)}</span>
                      <span className="text-caption font-medium ml-1.5">{t("slip.oddsWord")}</span>
                    </p>
                  ) : (
                    <p className="mt-2 text-caption text-fg-3 text-center max-w-[240px]">{t("slip.noBookCombined")}</p>
                  )}
                </div>

                {/* Juste sous la jauge et AVANT les cartes : c'est là qu'on lit
                    le chiffre, donc là qu'il faut dire ce qui l'a produit. */}
                <SlipNotices analysis={slipAnalysis} />

                {startedLegIds.size > 0 && (
                  <Notice tone="warn" icon={<Radio size={14} />} title={t("slip.liveTitle")} className="mb-4">
                    {t("slip.liveBody")}
                  </Notice>
                )}
              </div>

              <section className="md:col-span-3" aria-label={t("slip.predictions")}>
                <SectionHeader
                  title={t("slip.predictions")}
                  count={legs.length}
                  actions={
                    <>
                      <SlipCommandLauncher variant="pill" />
                      <ScanSlipLauncher variant="pill" />
                      <Button variant="secondary" size="sm" icon={<Plus size={14} aria-hidden />} onClick={() => setShowSheet(true)}>
                        {t("slip.add")}
                      </Button>
                    </>
                  }
                />
                <div className="flex flex-col gap-2">
                  {legs.map((leg, i) => (
                    <LegCard key={leg.id} leg={leg} index={i} onRemove={() => removeLeg(leg.id)}
                      bookPrice={legPrices[leg.id]?.price} started={startedLegIds.has(leg.id)} />
                  ))}
                </div>
                {/* Offre Pro sous les paris, jamais avant eux (2026-12-15). */}
                <div className="mt-3"><ProMoment where="slip" /></div>
                <LockSlipCTA
                  legs={legs}
                  combinedProbability={combinedProbability}
                  onLock={handleLock}
                  isSignedIn={!!user}
                  isSubmitting={isSubmitting}
                  error={submitError}
                  panelRef={ctaRef}
                />
              </section>
            </div>
          )}
        </main>
      )}

      {/* Onglet Mes paris */}
      {tab === "slips" && (
        <main className="flex-1 px-4 pt-2" style={{ paddingBottom: "calc(112px + env(safe-area-inset-bottom, 0px))" }}>
          <MySlipsTab user={user} onPendingCount={setPendingCount} />
        </main>
      )}

      {/* Pari verrouillé — boîte de dialogue (2026-12-07). Elle garde les
          décisions d'avant : le bouton mène aux paris en cours (le ticket y
          est en tête), le ✕ reste sur le coupon (vide) au lieu de basculer. */}
      <Dialog
        open={submitResult != null}
        title={t("slip.locked")}
        closeLabel={t("common.close")}
        onClose={() => setSubmitResult(null)}
      >
        <div className="flex flex-col items-center text-center gap-3">
          <CheckCircle2 size={48} className="text-ok" aria-hidden />
          {submitResult?.message && <p className="text-body text-fg-2">{submitResult.message}</p>}
          <Button variant="primary" fullWidth to={{ search: "?tab=slips" }} replace data-autofocus onClick={() => setSubmitResult(null)}>
            {t("slip.seeActive")}
          </Button>
        </div>
      </Dialog>

      {/* Confirmation avant de vider le coupon. */}
      <ConfirmDialog
        open={showClearConfirm}
        title={t("slip.clearTitle")}
        description={t("slip.clearBody")}
        confirmLabel={t("slip.clearConfirm")}
        onConfirm={() => { clearSlip(); setShowClearConfirm(false); }}
        onCancel={() => setShowClearConfirm(false)}
      />

      {/* Market selector sheet */}
      {showSheet && (
        <MarketSelectorSheet onClose={() => setShowSheet(false)} />
      )}

      <BottomNav />
    </div>
  );
}
