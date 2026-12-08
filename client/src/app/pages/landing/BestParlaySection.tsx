/**
 * BestParlaySection.tsx — « Best Parlay » de l'accueil (2026-10-04).
 *
 * La section NE CALCULE RIEN : les combinés sont construits par le serveur
 * (`server/src/services/bestParlays.service.ts`) sur le pool de « Meilleurs
 * paris », probabilité finale comprise (le calcul du coupon, corrélations
 * d'un même match incluses). Ici on affiche.
 *
 * Repliée par défaut, et RIEN n'est demandé tant qu'elle n'a pas été ouverte :
 * la requête part à la première ouverture, une seule fois (refermer puis
 * rouvrir ne la relance pas). Depuis le 2026-10-11, plié / déplié est gardé
 * en mémoire (`useFoldState`) : laissée ouverte, elle se rouvre — et charge —
 * au retour sur l'accueil. L'en-tête reprend celui de « Value Bets »
 * (icône 13 px à la couleur d'accent, titre blanc `text-sm font-medium`), avec
 * le chevron de « Meilleurs paris » puisqu'elle se replie.
 *
 * Gratuit / Pro : c'est le serveur qui tranche. Un non-abonné reçoit les deux
 * premiers combinés en entier et, pour les autres, une coquille sans jambes ni
 * pourcentage — d'où les cartes verrouillées, qui ne montrent que la forme.
 *
 * 2026-10-04 (demande du user) : cartes étroites sur UNE rangée défilante
 * (classes et flèches de `LiveGamesRow`), sélections dans un menu déroulant
 * par carte. Puis (même jour) : sans titre ni ligne de type, sélections
 * toujours visibles — plus de menu déroulant.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router";
import { ChevronRight, ChevronLeft, Layers, Check, Plus, Lock } from "lucide-react";
import { Button, SectionHeader, EmptyState } from "../../ui";
import { useFoldState } from "../../hooks/useFoldState";
import { useI18n } from "../../i18n";
import { useBet } from "../../context/BetContext";
import { useSubscription } from "../../context/SubscriptionContext";
import { ErrorState } from "../../components/ErrorState";
import { features } from "../../platform";
import { BookPricePill, FairOddsPill } from "../../components/BookPricePill";
import {
  predictionApiService,
  type ApiBestParlay,
  type ApiLockedParlay,
  type BestParlaysResponse,
} from "../../services/predictionApiService";
import { bestBetToLeg } from "./BestBetsSection";
import { formatChance } from "../../data/pctScale";


function isLocked(p: ApiBestParlay | ApiLockedParlay): p is ApiLockedParlay {
  return p.locked === true;
}

/**
 * Une jambe, en version étroite (carte de 176 px) : le pari sur deux lignes au
 * plus, son contexte dessous, son % ML à droite.
 */
function LegRow({ leg, pct }: { leg: ReturnType<typeof bestBetToLeg>; pct: number }) {
  return (
    <div className="flex items-start gap-1.5 py-1">
      {leg.subjectLogo?.startsWith("http")
        ? <img src={leg.subjectLogo} alt="" className="w-4 h-4 object-contain flex-shrink-0 mt-px" />
        : <span className="w-4 h-4 rounded-full bg-surface flex-shrink-0 mt-px" />}
      <div className="flex-1 min-w-0">
        <div className="text-fg text-caption font-semibold leading-tight line-clamp-2">{leg.selection}</div>
        {/* « MTL @ TOR » : le contexte du serveur arrive collé (« MTL@TOR »), 2026-12-07. */}
        <div className="text-fg-3 text-caption truncate">{leg.gameInfo?.replace(/\s*@\s*/, " @ ")}</div>
      </div>
      <span className="text-ml text-caption font-semibold tabular-nums flex-shrink-0">{formatChance(pct)} %</span>
    </div>
  );
}

/** Largeur d'une carte : étroite, pour en voir près de deux à 390 px (demande du user, 2026-10-04). */
const CARD_W = "w-44";

/**
 * Un combiné, en carte étroite de la rangée : %, cote, puis ses sélections,
 * toujours visibles (2026-10-04, demande du user : plus de titre « Combiné
 * n° x », plus de ligne « type · n sélections », plus de menu déroulant).
 */
export function ParlayCard({ parlay, width = CARD_W }: {
  parlay: ApiBestParlay;
  /** Classe de largeur : étroite dans la rangée, `w-full` dans la grille de « Plus de parlays ». */
  width?: string;
}) {
  const { t } = useI18n();
  const { addLeg, removeLeg, hasLeg } = useBet();
  // Libellés retraduits au changement de langue, sans nouvelle requête.
  const legs = useMemo(() => parlay.legs.map((b) => ({ leg: bestBetToLeg(b, t), pct: b.mlPct ?? b.score })), [parlay, t]);
  const allIn = legs.every(({ leg }) => hasLeg(leg.id));

  // Les jambes partent dans le coupon avec LEUR % ML, comme depuis « Meilleurs paris ».
  const toggleSlip = () => {
    if (allIn) legs.forEach(({ leg }) => removeLeg(leg.id));
    else legs.forEach(({ leg, pct }) => { if (!hasLeg(leg.id)) addLeg({ ...leg, probability: pct }); });
  };

  return (
    <div data-parlay-card className={`${width} flex-shrink-0 icy-card rounded-xl px-2.5 py-2`}>
      <div className="flex items-end justify-between gap-1">
        {/* % du modèle : violet et arrondi comme partout (2026-12-07) — il
            était à la couleur d'accent, au dixième (« 16.9 % »). */}
        <div className="tabular-nums leading-none text-ml">
          <span className="text-emphasis font-bold">{formatChance(parlay.probability)} %</span>
          <span className="block text-caption font-medium mt-0.5">{t("home.chance")}</span>
        </div>
        {parlay.bookPrice != null
          ? <BookPricePill price={parlay.bookPrice} link={false} />
          : <FairOddsPill pct={parlay.probability} title={t("home.oddsFairHint")} />}
      </div>

      <div className="border-t border-line mt-2 pt-0.5">
        {legs.map(({ leg, pct }) => <LegRow key={leg.id} leg={leg} pct={pct} />)}
        {parlay.assumesIndependence && (
          <p className="text-fg-3 text-caption leading-snug mt-0.5">{t("parlay.indepNote")}</p>
        )}
      </div>

      {/* Bascule : l'état « dans le coupon » se voit (vert) et se défait sur place. */}
      <Button
        variant="secondary"
        size="sm"
        fullWidth
        pressed={allIn}
        className="mt-1.5"
        icon={allIn ? <Check size={12} strokeWidth={3} /> : <Plus size={12} strokeWidth={3} />}
        onClick={toggleSlip}
      >
        {allIn ? t("parlay.inSlip") : t("parlay.addShort")}
      </Button>
    </div>
  );
}

/**
 * Un combiné Pro vu par un non-abonné, dans la même rangée : la forme
 * (type, nombre de sélections) et un cadenas — aucune donnée réelle n'est
 * arrivée ici. Bouton vers /pro seulement si le build en a un (Guideline
 * 3.1.1, même règle que `ProLock`).
 */
export function LockedCard({ item, width = CARD_W }: { item: ApiLockedParlay; width?: string }) {
  const { t } = useI18n();
  const location = useLocation();
  return (
    <div data-parlay-card className={`${width} flex-shrink-0 icy-card rounded-xl px-2.5 py-2`}>
      <div className="flex items-center gap-1.5 text-fg text-label font-bold leading-tight">
        <Lock size={11} className="text-pro" aria-hidden />{t("parlay.proCard")}
      </div>
      <div className="mt-2 flex flex-col gap-1" aria-hidden style={{ filter: "blur(2px)" }}>
        {Array.from({ length: item.legCount }, (_, i) => (
          <div key={i} className="h-2.5 rounded bg-surface-2" style={{ width: `${90 - i * 12}%` }} />
        ))}
      </div>
      {features.proUpgrade ? (
        /* `state.from` : /pro ne peut pas revenir par l'historique (voir ProLock). */
        <Button
          variant="primary"
          size="sm"
          fullWidth
          className="mt-2"
          to="/pro"
          state={{ from: location.pathname + location.search }}
        >
          {t("pro.unlock")}
        </Button>
      ) : (
        <p className="mt-2 text-caption text-fg-3 leading-snug">{t("home.proOnly")}</p>
      )}
    </div>
  );
}

/**
 * La rangée : mêmes classes et mêmes flèches que les matchs en direct
 * (`LiveGamesRow`) — défilement au doigt, barre masquée, accroche par carte.
 * `items-start` : ouvrir le menu d'une carte n'étire pas les autres. Flèches
 * à hauteur du titre et repoussées dans la gouttière, pour ne couvrir aucun
 * texte de la carte.
 */
function ParlayRow({ children, count }: { children: React.ReactNode; count: number }) {
  const { t } = useI18n();
  const viewport = useRef<HTMLDivElement>(null);
  const go = (dir: -1 | 1) => {
    const el = viewport.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>("[data-parlay-card]");
    el.scrollBy({ left: dir * ((card?.offsetWidth ?? 176) + 12), behavior: "smooth" });
  };
  return (
    <div className="live-carousel -mx-4">
      <div ref={viewport} className="live-viewport">
        <div className="live-track items-start">{children}</div>
      </div>
      {count > 2 && (
        <>
          <button type="button" className="jersey-arrow jersey-arrow--prev" style={{ top: 40, left: -16 }} aria-label={t("parlay.prev")} onClick={() => go(-1)}>
            <span className="jersey-arrow-dot"><ChevronLeft size={16} /></span>
          </button>
          <button type="button" className="jersey-arrow jersey-arrow--next" style={{ top: 40, right: -16 }} aria-label={t("parlay.next")} onClick={() => go(1)}>
            <span className="jersey-arrow-dot"><ChevronRight size={16} /></span>
          </button>
        </>
      )}
    </div>
  );
}

export function BestParlaySection({ accent, date }: {
  accent: string;
  /** Jour choisi sur l'accueil (AAAA-MM-JJ) — les combinés portent sur ce jour (2026-10-11). */
  date?: string;
}) {
  const { t } = useI18n();
  const location = useLocation();
  const { isPro } = useSubscription();
  // Pliée au départ, puis gardée comme l'utilisateur l'a laissée (2026-10-11).
  const [collapsed, toggleFold] = useFoldState("home.bestParlay", true);
  const open = !collapsed;
  // Passe à vrai à la PREMIÈRE ouverture et n'y revient jamais : refermer et
  // rouvrir (même pendant le chargement) ne relance pas la requête. Seul
  // « Réessayer » (`reloadKey`) en relance une. Déjà ouverte au montage
  // (mémoire) : la requête part tout de suite.
  const [requested, setRequested] = useState(open);
  const [data, setData] = useState<BestParlaysResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!requested) return;
    let cancelled = false;
    setError(null);
    setData(null);   // changement de jour : pas les combinés de l'autre jour
    predictionApiService.getBestParlays(date)
      .then((r) => { if (!cancelled) setData(r); })
      .catch((e) => { if (!cancelled) setError(e ?? new Error("best parlays failed")); });
    return () => { cancelled = true; };
  }, [requested, reloadKey, date]);

  const toggle = () => { toggleFold(); setRequested(true); };

  const free = useMemo(() => (data?.parlays ?? []).filter((p): p is ApiBestParlay => !isLocked(p)), [data]);
  const locked = useMemo(() => (data?.parlays ?? []).filter(isLocked), [data]);

  return (
    <section className="px-4">
      {/* En-tête commun (ui/SectionHeader), comme toutes les sections de l'accueil. */}
      <SectionHeader
        icon={<Layers size={14} style={{ color: accent }} aria-hidden />}
        title={t("parlay.title")}
        count={data && data.parlays.length > 0 ? data.parlays.length : null}
        description={t("parlay.explain")}
        collapsible={{ collapsed: !open, onToggle: toggle, showLabel: t("home.show"), hideLabel: t("home.hide") }}
      />

      {open && (
        <>
          {error ? (
            <ErrorState
              compact
              error={error}
              onRetry={() => { setData(null); setReloadKey((k) => k + 1); }}
            />
          ) : data == null ? (
            <div className="flex gap-3">
              {[1, 2].map((i) => <div key={i} className={`${CARD_W} h-32 icy-tile rounded-xl animate-pulse`} />)}
            </div>
          ) : data.parlays.length === 0 ? (
            <EmptyState compact message={data.meta.mlAvailable === false ? t("home.aiUnavailable") : t("parlay.empty")} />
          ) : (
            <ParlayRow count={data.parlays.length}>
              {free.map((p) => <ParlayCard key={p.id} parlay={p} />)}
              {locked.map((p) => <LockedCard key={p.id} item={p} />)}
            </ParlayRow>
          )}
          {/* 2026-10-11 (demande du user) : l'accueil ne montre que des combinés
              cotés ; la page montre ceux-là PLUS d'autres, 2 à 8 jambes, avec
              des jambes sans cote. Même jour que l'accueil. */}
          {/* Page réservée aux Pro (2026-10-11) : un non-abonné est envoyé
              vers /pro — ou ne voit pas le bouton sur un build sans chemin
              vers Pro (Guideline 3.1.1, même règle que `ProLock`). */}
          {!error && data != null && (isPro || features.proUpgrade) && (
            <Button
              variant="secondary"
              size="md"
              fullWidth
              className="mt-2"
              to={isPro ? `/parlays${date ? `?date=${encodeURIComponent(date)}` : ""}` : "/pro"}
              state={isPro ? undefined : { from: location.pathname + location.search }}
              icon={!isPro ? <Lock size={12} className="text-pro" aria-hidden /> : undefined}
              iconEnd={<ChevronRight size={14} aria-hidden />}
            >
              {t("parlay.more")}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
