/**
 * HockeyLanding.tsx — page d'accueil.
 *
 * Ce fichier faisait 1468 lignes ; il a été découpé le 2026-08-10 en 5 fichiers
 * (`./landing/`) sans toucher une ligne de code — seuls les imports et les
 * `export` ont été ajoutés. Il ne reste ici que l'assemblage des sections et
 * `LazySection`, qui diffère le montage de chacune jusqu'à ce qu'elle approche
 * du viewport.
 *
 *   landingTypes.ts       DisplayGame et conversions
 *   EvSection.tsx         paris à valeur (EV), réservé aux abonnés Pro — lus au serveur
 *   BestBetsSection.tsx   Best Bets : tri, paliers de risque, cotes implicites
 *   BestParlaySection.tsx Best Parlay : combinés du serveur, repliés, chargés à l'ouverture
 *   LandingCards.tsx      en-tête de marque, pastilles de cote, cartes de match
 *   useGameSlate.ts       les matchs de la semaine, en direct compris (2026-12-06)
 *   GamesBoard.tsx        le bloc « Matchs », partagé avec l'onglet Prédiction (2026-12-06)
 *
 * `HockeyLanding` reste le seul export public : `routes.tsx` est inchangé.
 */

import { AccountButton } from "../components/AccountButton";
import { useState, useEffect, useRef } from "react";
import { useNavigationType } from "react-router";
import { Gamepad2 } from "lucide-react";
import { BottomNav } from "../components/BottomNav";
import { SectionHeader } from "../ui";
import { useSport } from "../context/SportContext";
import { useSubscription } from "../context/SubscriptionContext";
import { useI18n } from "../i18n";
import "../components/home-theme.css";
import "../components/rink-theme.css";
import { BestBetsSection } from "./landing/BestBetsSection";
import { BestParlaySection } from "./landing/BestParlaySection";
import { EvSection } from "./landing/EvSection";
import { LiveGamesRow, SportSelector } from "./landing/LandingCards";
import { GamesBoard } from "./landing/GamesBoard";
import { useGameSlate } from "./landing/useGameSlate";
import { ProUpsell } from "./landing/ProUpsell";
import { ProTopCard } from "./landing/ProTopCard";
import { useVariant } from "../experiments";
import { features } from "../platform";



// ─── Lazy section ───────────────────────────────────────────────────────────
// Defers a section's rendering (and any data-fetching it does on mount) until it
// scrolls near the viewport, so the home page reveals one section at a time
// instead of mounting and loading everything at once.
function LazySection({ children, minHeight = 200 }: { children: React.ReactNode; minHeight?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") { setShow(true); return; }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) { setShow(true); io.disconnect(); }
      },
      { rootMargin: "200px" }, // start loading just before it comes into view
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} style={show ? undefined : { minHeight }}>
      {show ? children : <div className="icy-tile rounded-2xl animate-pulse" style={{ height: minHeight }} />}
    </div>
  );
}

// ─── Navigation gardée ─────────────────────────────────────────────────────────
/**
 * Où en était le lecteur sur l'accueil (demande du user, 2026-10-06) : en
 * revenant d'un match — bouton Retour, barre du bas — il retombe sur la même
 * journée (« Matchs de demain »…) et, au Retour, à la même hauteur de page.
 *
 *   · la journée : gardée par `useGameSlate` (landing/useGameSlate.ts).
 *   · le défilement : en mémoire seulement, et rendu sur un Retour (POP)
 *     uniquement — toucher « Accueil » dans la barre du bas repart du haut.
 *
 * `sessionStorage` lève dans un onglet privé verrouillé : on retombe alors sur
 * le comportement d'avant, sans erreur.
 */
/** Hauteur de défilement de l'accueil au moment où on l'a quitté. */
let savedScrollY: number | null = null;

/** Le conteneur qui défile vraiment (celui d'`App.tsx`, pas la fenêtre). */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let n = el?.parentElement ?? null; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

// ─── Main component ────────────────────────────────────────────────────────────

export function HockeyLanding() {
  const { theme } = useSport();
  const { t } = useI18n();
  const { isPro } = useSubscription();
  // Test A/B `pro_position` (2026-11-18) : B montre une carte Pro tout en haut.
  const proPosition = useVariant("pro_position");
  const accent = theme.accent;
  // Matchs de la semaine, en direct compris (hook partagé avec l'onglet
  // Prédiction depuis le 2026-12-06).
  const slate = useGameSlate();
  const { liveGames, loading } = slate;

  // En-tête qui se réduit au défilement (2026-09-27). Ce n'est pas la fenêtre
  // qui défile mais le conteneur de `App.tsx` : on écoute donc TOUS les
  // défilements en phase de capture, et on ne garde que celui d'un ancêtre de
  // l'en-tête (le bandeau des équipes, qui défile à l'horizontale, est ignoré).
  // Deux seuils (56 / 8 px) : réduire l'en-tête remonte la page, un seuil
  // unique la ferait osciller.
  const headerRef = useRef<HTMLDivElement>(null);
  const [compactHeader, setCompactHeader] = useState(false);
  // Défilement à rendre au Retour (voir « Navigation gardée » plus haut).
  const navType = useNavigationType();
  const pendingScroll = useRef<number | null>(navType === "POP" ? savedScrollY : null);
  const lastScrollY = useRef(0);
  useEffect(() => () => { savedScrollY = lastScrollY.current; }, []);
  useEffect(() => {
    const onScroll = (e: Event) => {
      const target = e.target;
      const header = headerRef.current;
      let y: number | null = null;
      if (target === document || target === document.documentElement) y = window.scrollY || 0;
      else if (target instanceof Element && header && target.contains(header)) y = target.scrollTop;
      if (y == null) return;
      lastScrollY.current = y;
      const top = y;
      setCompactHeader((c) => (c ? top > 8 : top > 56));
    };
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);


  // Rendre la hauteur de page une fois les matchs affichés : avant, la page
  // n'a que des squelettes et le défilement serait borné trop haut.
  useEffect(() => {
    if (loading || pendingScroll.current == null) return;
    const y = pendingScroll.current;
    pendingScroll.current = null;
    requestAnimationFrame(() => {
      const el = scrollParent(headerRef.current);
      if (el) el.scrollTop = y;
      else window.scrollTo(0, y);
    });
  }, [loading]);

  // Largeur : même gabarit que StatsPage (max-w-[430px] md:max-w-5xl), qui est
  // la mesure de référence de l'app. L'accueil était la seule page à courir
  // pleine largeur — sur grand écran elle se lisait comme un autre produit.
  return (
    <div className="flex flex-col min-h-screen pb-[calc(6rem+env(safe-area-inset-bottom,0px))] max-w-[430px] md:max-w-5xl mx-auto w-full bg-page">
      {/* Le titre de la page, pour les lecteurs d'écran et les moteurs de
          recherche : à l'écran, c'est le logo qui le dit. */}
      <h1 className="sr-only">{t("home.pageTitle")}</h1>
      {/* Header — the only top padding is env(safe-area-inset-top), which is 0
          in a browser and only grows on a notched device. */}
      <div ref={headerRef} className="sticky top-0 z-40 bg-page/90"
        style={{ backdropFilter: "blur(16px)", paddingTop: "env(safe-area-inset-top, 0px)" }}>
        <div
          className="px-4 relative"
          style={{
            paddingTop: compactHeader ? 6 : 12,
            paddingBottom: compactHeader ? 6 : 12,
            transition: "padding 0.25s ease",
          }}
        >
          <SportSelector compact={compactHeader} />
          {/* L'avatar du compte, comme sur chaque écran racine (2026-12-06). */}
          <div className="absolute right-4 top-1/2 -translate-y-1/2">
            <AccountButton />
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Accueil minimaliste (2026-12-06, plan validé par le user) : UN rôle,
            « qu'est-ce qui se passe ce soir ? ». Dans l'ordre : en direct,
            matchs du jour choisi, meilleur combiné, Pro, mention légale.
            Retirés : carrousel des 32 équipes (déjà dans Stats), panneaux
            Prédiction ML (sa page répète cette liste) et Calendrier (devenu un
            lien au bout de la bande de dates), lignes bleue / rouge et cercle
            de mise au jeu. La glace de fond (`rink-ice`) reste. */}
        <div className="rink-ice">
          <div className="px-4 py-4 flex flex-col gap-8">

            {!isPro && features.proUpgrade && proPosition === "B" && <ProTopCard accent={accent} />}

            {/* En direct — en HAUT quand des matchs sont en cours : c'est ce
                qu'on vient voir pendant un match. Rien quand il n'y en a pas
                (2026-10-04), ni pendant le chargement ou en cas d'échec : la
                section des matchs porte déjà l'erreur et « Réessayer ». */}
            {liveGames.length > 0 && (
              <section>
                <SectionHeader
                  icon={<span className="w-2 h-2 rounded-full bg-live animate-pulse motion-reduce:animate-none" aria-hidden />}
                  title={t("home.liveNow")}
                  count={liveGames.length}
                />
                <LiveGamesRow games={liveGames} />
              </section>
            )}

            {/* Matchs du jour choisi — bloc partagé avec l'onglet Prédiction. */}
            <GamesBoard slate={slate} foldKey="home.games" />

            {/* Best Parlay (2026-10-04) — pour tout le monde : deux combinés
                gratuits, les autres Pro (le serveur tranche). Repliée, et sans
                aucune requête tant qu'on ne l'ouvre pas. Elle porte son propre
                `px-4`, d'où le `-mx-4`. */}
            <div className="-mx-4">
              <BestParlaySection accent={accent} date={slate.gameDays[slate.dayIdx]?.dateStr} />
            </div>

            {/* 2026-09-27 : pour un abonné, Meilleurs paris PUIS Value bets.
                Pour les autres, un rappel Pro compact (2026-12-06) — la carte
                Pro du haut porte l'appel principal. */}
            {isPro ? (
              <div className="-mx-4 flex flex-col gap-8">
                <LazySection minHeight={360}>
                  <BestBetsSection accent={accent} isLoading={loading} locked={false} date={slate.gameDays[slate.dayIdx]?.dateStr} />
                </LazySection>
                <LazySection minHeight={180}>
                  <EvSection accent={accent} />
                </LazySection>
              </div>
            ) : (
              <ProUpsell accent={accent} />
            )}

            {/* Aucun argent réel — tout en bas de la page (2026-09-28). */}
            <div className="flex justify-center">
              <p className="flex items-start gap-2 text-caption text-fg-3 max-w-[420px]">
                <Gamepad2 size={14} className="flex-shrink-0 mt-px text-action" aria-hidden />
                <span>
                  <span className="font-bold text-fg-2">{t("home.noRealMoney")}</span>{" "}
                  {t("home.noRealMoneyHint")}
                </span>
              </p>
            </div>
          </div>
        </div>
      </div>

      <BottomNav />
    </div>
  );
}

