/**
 * MoreParlaysPage.tsx — `/parlays?date=AAAA-MM-JJ`, « Plus de parlays » (2026-10-11).
 *
 * Ouverte par le bouton sous « Best Parlay » de l'accueil, pour le MÊME jour.
 * Demande du user :
 *   • en tête, les mêmes combinés que l'accueil — tous cotés par le livre ;
 *   • puis d'autres, plus variés, qui peuvent contenir des paris SANS cote
 *     (on n'a pas les prix de tous les marchés) : 2 à 8 sélections, même
 *     match, même équipe, même type de pari, ou mélangés ;
 *   • toujours une seule journée.
 *
 * Comme la section de l'accueil, la page NE CALCULE RIEN : tout vient de
 * `GET /api/predict/more-parlays` (`bestParlays.service.ts`), probabilité
 * finale comprise. Un combiné sans cote du livre affiche la cote juste du
 * modèle (`FairOddsPill`, dans `ParlayCard`).
 *
 * RÉSERVÉE AUX PRO (demande du user, 2026-10-11). Le serveur refuse la route
 * à un non-abonné (`requirePro`) ; ici, un non-abonné voit un écran verrouillé
 * et AUCUNE requête ne part. Le temps que l'abonnement se lise, on attend
 * plutôt que d'afficher le cadenas une fraction de seconde à un Pro.
 *
 * Refonte UX du 2026-12-07 (décisions du user) :
 *   - `PageHeader` ; retour = historique, sinon l'accueil ;
 *   - le TYPE reste visible (`ChipTabs`, sous le titre), la TAILLE passe
 *     derrière un bouton « Filtres » (compteur si actif) — l'en-tête collant
 *     faisait 156 px avec deux rangées de pastilles ;
 *   - l'explication tient en une ligne, le détail derrière « En savoir plus »,
 *     et n'est pas montrée à un non-abonné (le mur Pro dit l'essentiel) ;
 *   - 2 colonnes sur téléphone (inchangé), `SectionHeader`, `EmptyState` avec
 *     « Retirer les filtres » ; plus de `theme.accent`.
 */

import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { Lock, SlidersHorizontal } from "lucide-react";
import { BottomNav } from "../components/BottomNav";
import { ErrorState } from "../components/ErrorState";
import { useAuth } from "../context/AuthContext";
import { useSubscription } from "../context/SubscriptionContext";
import { features } from "../platform";
import { useI18n } from "../i18n";
import {
  predictionApiService,
  type ApiBestParlay,
  type ApiLockedParlay,
  type MoreParlaysResponse,
  type ParlayKind,
} from "../services/predictionApiService";
import { ParlayCard, LockedCard } from "./landing/BestParlaySection";
import { Button, Card, ChipTabs, EmptyState, PageHeader, SectionHeader } from "../ui";

type Item = ApiBestParlay | ApiLockedParlay;
type Section = "featured" | Exclude<ParlayKind, "moneyline">;

const isLocked = (p: Item): p is ApiLockedParlay => p.locked === true;
const legCount = (p: Item) => (isLocked(p) ? p.legCount : p.legs.length);

/** Ordre des sections à l'écran. */
const SECTIONS: Section[] = ["featured", "same_game", "same_team", "same_market", "mixed"];
const SIZES = [2, 3, 4, 5, 6, 7, 8];

/** Ce que les jambes ont en commun, lisible : `MTL @ TOR`, `TOR`, le marché traduit. */
function groupLabel(p: Item): string | null {
  if (isLocked(p) || !p.group) return null;
  if (p.kind === "same_game") return p.group.replace("@", " @ ");
  if (p.kind === "same_market") return p.legs[0]?.marketLabel ?? p.group;
  return p.group;
}

function formatDay(day: string | null, lang: string): string {
  if (!day) return "";
  const d = new Date(`${day}T12:00:00Z`);
  return d.toLocaleDateString(lang === "fr" ? "fr-CA" : "en-US", {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
  });
}

export function MoreParlaysPage() {
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const location = useLocation();
  const { user } = useAuth();
  const { isPro, status, loading: subLoading } = useSubscription();
  // Connecté mais abonnement pas encore lu : on ne tranche pas encore.
  const subPending = !!user && status == null && subLoading;
  const blocked = !subPending && !isPro;
  const [params] = useSearchParams();
  const date = params.get("date") ?? undefined;

  const [data, setData] = useState<MoreParlaysResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [section, setSection] = useState<Section | "all">("all");
  const [size, setSize] = useState<number | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [explainOpen, setExplainOpen] = useState(false);

  useEffect(() => {
    if (!isPro) return;            // jamais de requête pour un non-abonné
    let cancelled = false;
    setError(null);
    setData(null);
    predictionApiService.getMoreParlays(date)
      .then((r) => { if (!cancelled) setData(r); })
      .catch((e) => { if (!cancelled) setError(e ?? new Error("more parlays failed")); });
    return () => { cancelled = true; };
  }, [date, reloadKey, isPro]);

  /** Combinés rangés par section, filtre de taille appliqué. */
  const bySection = useMemo(() => {
    const out = new Map<Section, Item[]>();
    if (!data) return out;
    const keep = (p: Item) => size == null || legCount(p) === size;
    out.set("featured", data.featured.filter(keep));
    for (const p of data.more) {
      if (!keep(p) || p.kind === "moneyline") continue;
      const k = p.kind as Section;
      if (!out.has(k)) out.set(k, []);
      out.get(k)!.push(p);
    }
    return out;
  }, [data, size]);

  /** Sections qui ont quelque chose, toutes tailles confondues — pour les puces. */
  const available = useMemo(() => {
    if (!data) return [] as Section[];
    const kinds = new Set<string>(data.more.map((p) => p.kind));
    return SECTIONS.filter((s) => (s === "featured" ? data.featured.length > 0 : kinds.has(s)));
  }, [data]);

  const sizes = useMemo(() => {
    if (!data) return [] as number[];
    const all = new Set([...data.featured, ...data.more].map(legCount));
    return SIZES.filter((n) => all.has(n));
  }, [data]);

  const shown = SECTIONS.filter((s) => (section === "all" || section === s) && (bySection.get(s)?.length ?? 0) > 0);
  const day = data?.meta.day ?? date ?? null;
  const total = data ? data.featured.length + data.more.length : 0;

  const sectionLabel = (s: Section) => (s === "featured" ? t("parlays.featured") : t(`parlays.kind.${s}`));
  const activeFilters = (section !== "all" ? 1 : 0) + (size != null ? 1 : 0);
  const clearFilters = () => { setSection("all"); setSize(null); };

  // Retour : la page d'avant, ou l'accueil (d'où l'on vient) si la page a été
  // ouverte directement — `navigate(-1)` faisait sortir de l'app.
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate("/");
  };

  const hasData = !!data && total > 0;

  return (
    <div className="flex flex-col min-h-screen bg-page max-w-[430px] md:max-w-5xl mx-auto w-full">
      <PageHeader
        title={t("parlays.title")}
        subtitle={<span className="first-letter:uppercase inline-block">{t("parlays.subtitle", { day: formatDay(day, lang) })}</span>}
        back={{ label: t("common.back"), onClick: goBack }}
        actions={hasData && sizes.length > 1 ? (
          <Button
            variant="secondary"
            size="sm"
            icon={<SlidersHorizontal size={14} aria-hidden />}
            aria-expanded={filtersOpen}
            aria-controls="parlays-size"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {t("chart.filters")}
            {size != null && (
              <span className="ml-0.5 text-caption font-bold tabular-nums rounded-full bg-action text-on-action px-1.5">1</span>
            )}
          </Button>
        ) : undefined}
      >
        {hasData && (
          <div className="flex flex-col gap-2">
            <ChipTabs
              label={t("parlays.typeLabel")}
              value={section}
              onChange={(v) => setSection(v as Section | "all")}
              options={[{ value: "all", label: t("parlays.all") }, ...available.map((s) => ({ value: s, label: sectionLabel(s) }))]}
            />
            {filtersOpen && (
              <div id="parlays-size">
                <ChipTabs
                  label={t("parlays.sizeLabel")}
                  value={size == null ? "any" : String(size)}
                  onChange={(v) => setSize(v === "any" ? null : Number(v))}
                  options={[{ value: "any", label: t("parlays.anySize") }, ...sizes.map((n) => ({ value: String(n), label: t("parlays.legs", { n }) }))]}
                />
              </div>
            )}
          </div>
        )}
      </PageHeader>

      <main className="flex-1 px-4 pt-2 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
        {!blocked && (
          <div className="mb-4 text-caption text-fg-3">
            <p>
              {t("parlays.explainShort")}{" "}
              <Button variant="link" size="sm" aria-expanded={explainOpen} onClick={() => setExplainOpen((o) => !o)}>
                {explainOpen ? t("parlays.explainLess") : t("parlays.explainMore")}
              </Button>
            </p>
            {explainOpen && <p className="mt-1 text-fg-2 leading-relaxed">{t("parlays.explain")}</p>}
          </div>
        )}

        {blocked ? (
          <Card className="py-10 px-6 flex flex-col items-center text-center gap-2">
            <p className="text-title font-bold text-fg flex items-center gap-1.5">
              <Lock size={14} className="text-pro" aria-hidden />{t("parlays.proTitle")}
            </p>
            <p className="text-body text-fg-2 max-w-[300px]">{t("parlays.proDesc")}</p>
            {features.proUpgrade ? (
              // Un lien (2026-12-07) : était `onClick={navigate("/pro", …)}`.
              <Button variant="primary" size="sm" className="mt-2" to="/pro" state={{ from: location.pathname + location.search }}>
                {t("pro.unlock")}
              </Button>
            ) : (
              <p className="mt-2 text-caption text-fg-3">{t("home.proOnly")}</p>
            )}
          </Card>
        ) : error ? (
          <ErrorState error={error} onRetry={() => setReloadKey((k) => k + 1)} />
        ) : data == null ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3" aria-busy="true">
            {[1, 2, 3, 4].map((i) => <div key={i} className="h-40 icy-tile rounded-xl animate-pulse" />)}
          </div>
        ) : total === 0 ? (
          <EmptyState message={data.meta.mlAvailable === false ? t("home.aiUnavailable") : t("parlays.noDay")} />
        ) : shown.length === 0 ? (
          <EmptyState
            message={t("parlays.empty")}
            action={activeFilters > 0 ? <Button variant="secondary" size="sm" onClick={clearFilters}>{t("parlays.clearFilters")}</Button> : undefined}
          />
        ) : (
          <div className="flex flex-col gap-5">
            {shown.map((s) => (
              <section key={s}>
                <SectionHeader title={sectionLabel(s)} count={bySection.get(s)!.length} />
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-start">
                  {bySection.get(s)!.map((p) => {
                    const label = groupLabel(p);
                    return (
                      <div key={p.id} className="min-w-0">
                        {label && <div className="text-caption text-fg-3 font-semibold uppercase tracking-wide mb-1 truncate">{label}</div>}
                        {isLocked(p)
                          ? <LockedCard item={p} width="w-full" />
                          : <ParlayCard parlay={p} width="w-full" />}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      <BottomNav />
    </div>
  );
}
