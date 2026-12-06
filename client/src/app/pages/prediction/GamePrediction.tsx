/**
 * GamePrediction.tsx
 *
 * Extrait de PredictionPage.tsx le 2026-08-10.
 * Découpage mécanique : le corps du code est identique à l'original,
 * seuls les imports et les mots-clés `export` ont été ajoutés.
 */

import { Link, useNavigate } from "react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { nhlApiService } from "../../services/nhlApiService";
import { useSport } from "../../context/SportContext";
import { useI18n } from "../../i18n";
import { MatchNews } from "./MatchNews";
import { MatchPickem } from "./MatchPickem";
import { nhlLogoUrl } from "../../data/teamEmoji";
import { MarketGroup, PredictionsRevealBar } from "./PredictionSheet";
import { PlayerPropGrid } from "./PlayerPropGrid";
import { TopBetsSection } from "./topBets";
import { BetTabs } from "./betTabs";
import { LiveGameView, MLProps, MktGroup, mlBundleKey } from "./gameMarkets";
import { fetchGameMlBundle, fetchGameLive, type GameMlBundle } from "../../services/mlApi";
import type { NHLGame } from "../../types/bet";
import { BetOddsCtx, GameLiveCtx, HeadToHead, NotFound, PredictionLayout, RevealMode, RevealModeCtx, ServerGroupsPending, SkeletonBlocks, StatsBanner, useGameOdds, usePredictionTitle, useServerGroups } from "./predictionShared";
import { mainTotalLine } from "../../services/gameOdds";
import { Button, Card } from "../../ui";

/**
 * Rythme des rappels pendant un match : celui de la feuille de match côté
 * serveur. En fin de match, le paquet ML annonce un rythme plus rapide (10 s,
 * `live.refreshMs`) : un chiffre en retard y coûte cher (`ml/EXPLICATION_ML.md` §10.2).
 */
const LIVE_POLL_MS = 30_000;
/** Paquet ML en direct non rafraîchi depuis ce délai : ses chiffres s'affichent pâles. */
const ML_STALE_MS = 90_000;


export function GamePrediction({ gameId }: { gameId: string }) {
  const { theme } = useSport();
  const { t } = useI18n();
  // `navigate` ne sert plus qu'à la redirection d'un match terminé (2026-12-06).
  const navigate = useNavigate();
  // ⚠️ `accent` reste passé aux tuiles (BetOption, grilles) : elles migreront
  // avec la fiche, voir ui/LEGACY.md.
  const accent = theme.accent;
  // Carries the game along, so the team page opens on THIS match rather than
  // defaulting to the club's next one. Un lien depuis le 2026-12-06.
  const teamHref = (abbr: string) => `/stats/prediction/team/${abbr.toLowerCase()}?game=${gameId}`;
  const [gameView, setGameView] = useState<LiveGameView | null>(null);
  // Rythme annoncé par le serveur pour CE match (`refreshMs` de l'en-tête :
  // 30 s, 10 s en fin de match — `server/src/services/nhl/liveRefresh.ts`).
  const [headerRefreshMs, setHeaderRefreshMs] = useState<number | undefined>(undefined);
  // Match EN COURS selon le statut reçu. (`!!gameView.period` servait avant de
  // test, mais `period` est aussi renseignée pour un match terminé.)
  const isLive = gameView?.status === "live";
  // Marchés du moteur de règles, calculés par le serveur — les SEULS pourcentages
  // « règles » de la page. `null` = pas encore là (ou échec, voir `apiFailed`).
  // Pendant un match, redemandés toutes les 30 s : ils partent du score actuel
  // et du temps restant (voir `computeGameMarkets`, serveur).
  // En direct, une réponse de repli du serveur (vieux score) est refusée, et
  // passé 90 s sans rafraîchissement (`staleSince`) les chiffres affichés
  // perdent leur drapeau `live` : ils restent à l'écran, mais pâles.
  //
  // PERF_PLAN.md P2.3 (2026-10-24) : EN DIRECT, ce rappel est le SEUL de la page.
  // Il passe par `GET /predict/game/:id/live`, qui rend aussi l'en-tête (score,
  // période, rythme) et le paquet ML — avant, trois minuteries rappelaient trois
  // routes à chaque tick. Avant-match, rien ne change : un seul chargement.
  const [mlBundle, setMlBundle] = useState<GameMlBundle | null | undefined>(undefined);
  const [mlStale, setMlStale] = useState(false);
  const mlLastOk = useRef(Date.now());
  // Le plus rapide des deux rythmes annoncés (paquet ML, en-tête du match).
  const pollMs = Math.min(
    mlBundle?.live && !mlBundle.live.final && mlBundle.live.refreshMs ? mlBundle.live.refreshMs : LIVE_POLL_MS,
    headerRefreshMs ?? LIVE_POLL_MS,
  );
  /** Un tick du direct : applique en-tête et paquet ML, rend les marchés (ou lève). */
  const loadLive = async (): Promise<MktGroup[]> => {
    const s = await fetchGameLive<NHLGame, MktGroup>(gameId);
    const g = s.game;
    if (g) {
      setHeaderRefreshMs(g.status === "live" ? g.refreshMs : undefined);
      setGameView(v => v && {
        ...v,
        status: g.status,
        period: g.period ? g.period + "P • " + g.clock : undefined,
        home: { ...v.home, score: g.homeTeam.score },
        away: { ...v.away, score: g.awayTeam.score },
      });
    }
    // Un échec du paquet garde les derniers chiffres ; au-delà de 90 s, pâles.
    if (s.bundle) { mlLastOk.current = Date.now(); setMlBundle(s.bundle); setMlStale(false); }
    else if (Date.now() - mlLastOk.current >= ML_STALE_MS) setMlStale(true);
    // Marchés absents : `useServerGroups` garde les derniers et le signale (`staleSince`).
    if (!s.markets) throw new Error("live markets unavailable");
    return s.markets.groups;
  };
  const { groups: apiGroups, failed: apiFailed, retry: retryApi, staleSince } =
    useServerGroups(() => (isLive ? loadLive() : nhlApiService.getGamePredictions(gameId, false)), gameId,
                    isLive ? pollMs : undefined);
  const [loading, setLoading] = useState(true);
  // 2026-10-01 : ML partout ; les règles ne se voient que dans la fiche d'un pari.
  const revealMode: RevealMode = "ml";

  // Prédictions ML de TOUTES les tuiles du match, en une requête. `undefined` =
  // pas encore là, `null` = indisponible. Voir `fetchGameMlBundle`. Pendant un
  // match, la suite arrive par `loadLive` (même paquet, recalculé par le serveur
  // à partir du score et du temps restant).
  useEffect(() => {
    if (revealMode !== "ml") return;
    let alive = true;
    fetchGameMlBundle(gameId).then(b => {
      if (!alive) return;
      if (b) { mlLastOk.current = Date.now(); setMlBundle(b); setMlStale(false); }
      else setMlBundle(prev => (prev === undefined ? null : prev));
    });
    return () => { alive = false; };
  }, [revealMode, gameId]);

  // L'en-tête (score, période, horloge) du direct est rafraîchi par `loadLive`,
  // au rythme des marchés ; au coup de sifflet final, `status` passe à "final"
  // et la redirection ci-dessous prend le relais.

  // Match TERMINÉ : la page prédiction n'a plus d'objet — tous les paris sont
  // décidés. On la remplace par la page Statistiques du match (score final,
  // feuille de match, stats d'équipe et de joueurs). `replace` : la flèche
  // retour de la page Statistiques ramène là d'où l'on venait, pas ici (qui
  // redirigerait aussitôt). Vaut pour un match déjà fini à l'ouverture comme
  // pour un match qui se termine sous nos yeux — le rappel de l'en-tête
  // ci-dessus fait passer `status` à "final".
  const isFinal = gameView?.status === "final";
  useEffect(() => {
    if (isFinal) navigate(`/stats/chart/game/${gameId}`, { replace: true });
  }, [isFinal, gameId, navigate]);

  useEffect(() => {
    async function load() {
      setLoading(true);
      // Branche « données statiques » supprimée le 2026-08-29 : `hockeyData`
      // n'expose plus que des tableaux vides depuis le passage au backend, donc
      // `getGameById` rendait toujours `undefined`. Le code était mort et
      // portait deux erreurs de type que rien ne pouvait déclencher.
      // Plus de `POST /predict/single` (moteur de RÈGLES) ici — décision du
      // 2026-10-24, « ML partout » (PERF_PLAN.md P2.2) : le bandeau
      // « prédiction indisponible » lit la victoire ML du paquet du match, déjà
      // chargé pour les tuiles. Un appel non cacheable de moins par page.
      try {
        const nhlGame = await nhlApiService.getGame(gameId);
        if (!alive) return;
        setHeaderRefreshMs(nhlGame.status === "live" ? nhlGame.refreshMs : undefined);
        setGameView({
          id: gameId,
          home: {
            abbr: nhlGame.homeTeam.abbreviation, name: nhlGame.homeTeam.name,
            logo: nhlLogoUrl(nhlGame.homeTeam.abbreviation),
            score: nhlGame.homeTeam.score, winPct: undefined,
          },
          away: {
            abbr: nhlGame.awayTeam.abbreviation, name: nhlGame.awayTeam.name,
            logo: nhlLogoUrl(nhlGame.awayTeam.abbreviation),
            score: nhlGame.awayTeam.score, winPct: undefined,
          },
          period: nhlGame.period ? nhlGame.period + "P • " + nhlGame.clock : undefined,
          time: nhlGame.startTime,
          status: nhlGame.status,
        });
      } catch (e) {
        console.error("GamePrediction fetch error", e);
      }
      if (alive) setLoading(false);
    }
    let alive = true;
    load();
    return () => { alive = false; };
  }, [gameId]);

  // ⚠️ Mémoïsé : `groups` porte les `mlProps` de chaque tuile. Recalculé à
  // chaque rendu, il donnait à chaque tuile un nouvel objet, et tout re-rendu de
  // la page relançait les prédictions de toutes les tuiles (audit du
  // 2026-09-16). Placé AVANT les retours anticipés : c'est un hook.
  const groups: MktGroup[] = useMemo(() => {
    if (!gameView) return [];
    // ── Marché ML de chaque tuile : celui que le SERVEUR annonce ─────────────
    //
    // Le serveur annonce le marché de chaque tuile (`option.ml`) — avant-match
    // et en direct, imposé par `nhlPredictions.test.ts`. L'ancien repli par
    // identifiant sur un constructeur local (`buildGameGroups`, dont les
    // `rulePct` étaient des constantes) a été retiré le 2026-10-05 : il
    // n'apportait plus aucune tuile.
    const mergedGroups = apiGroups
      ? apiGroups.map(g => ({
          ...g,
          options: g.options.map(o => ({ ...o, mlProps: (o as { ml?: MLProps }).ml })),
        }))
      : [];
    // Stamp the game id onto every option's mlProps — without it, a bet placed
    // from this page can never be looked up for automatic settlement.
    //
    // Chiffre ML : celui du PAQUET du match, jamais un appel par tuile
    // (`mlExternal`). Tuile absente du paquet — repli client avant la réponse
    // du serveur, ou marché que le modèle ne price pas — → « — ».
    //
    // Chiffres plus rafraîchis depuis 90 s (règles : `staleSince`, ML :
    // `mlStale`) : ils perdent leur drapeau `live` et s'affichent pâles.
    const mlPresetFor = (id: string) => {
      if (mlBundle === undefined) return undefined;
      if (mlBundle === null) return null;
      const r = mlBundle.byId[id] ?? null;
      return r && mlStale && r.live ? { ...r, live: false } : r;
    };
    const stamped = mergedGroups.map(g => ({
      ...g,
      options: g.options.map(o => ({
        ...o,
        ...(o.mlProps ? { mlProps: { ...o.mlProps, gameId } } : {}),
        ...(staleSince != null ? { live: false } : {}),
        mlExternal: true,
        mlPreset: mlPresetFor(o.id),
      })),
    }));
    // Moneyline (ajouté le 2026-09-27) : les deux équipes totalisent 100 %,
    // en règles comme en ML. Le serveur recale déjà les règles ; le chiffre ML
    // du visiteur est le complément de celui du domicile — deux arrondis
    // indépendants pourraient sinon afficher 49 % + 52 %.
    return stamped.map(g => {
      if (g.id !== "moneyline") return g;
      const h = g.options.find(o => o.id === "mw-home");
      if (!h) return g;
      return {
        ...g,
        options: g.options.map(o => o.id !== "mw-away" ? o : {
          ...o,
          rulePct: 100 - h.rulePct,
          mlPreset: h.mlPreset && o.mlPreset
            ? { ...o.mlPreset, probability: 100 - h.mlPreset.probability }
            : o.mlPreset,
        }),
      };
    });
  }, [gameView, apiGroups, gameId, mlBundle, mlStale, staleSince]);

  // Cotes du livre réglé, chargées une fois pour toute la page et distribuées
  // par contexte : le flux est servi PAR MATCH, donc une requête par tuile
  // serait cinquante appels pour une seule réponse.
  //
  // ⚠️ Avant les retours anticipés : c'est un hook.
  const odds = useGameOdds(
    gameView ? { abbr: gameView.home.abbr, name: gameView.home.name } : undefined,
    gameView ? { abbr: gameView.away.abbr, name: gameView.away.name } : undefined,
  );
  // Titre de la page : l'affiche (2026-12-06). Avant les retours anticipés.
  usePredictionTitle(gameView ? `${gameView.away.abbr} @ ${gameView.home.abbr}` : null);

  // Match terminé : squelette le temps de la redirection (voir plus haut), au
  // lieu d'afficher une image des marchés pendant une fraction de seconde.
  if (loading || isFinal) return <SkeletonBlocks count={4} className="h-16" />;
  if (!gameView) return <NotFound />;

  const { home, away } = gameView;
  // Victoire domicile selon le modèle ML (paquet du match). `undefined` = paquet
  // encore en route : pas de bandeau tant qu'on ne sait pas.
  const mlHomeWin = mlBundle === undefined ? undefined
    : mlBundle === null ? null
    : (mlBundle.byKey[mlBundleKey("moneyline", null, null, true)]?.probability ?? null);
  const finalPct = mlHomeWin === undefined ? undefined
    : mlHomeWin == null ? null : Math.min(85, Math.max(15, mlHomeWin));
  // Total de buts : la VRAIE ligne du livre réglé, ou rien (décision du user,
  // 2026-12-06). Avant : « O/U 5.5 » écrit en dur, le même pour tous les matchs.
  const ouLine = mainTotalLine(odds.table);
  const sides = [{ key: "home", abbr: home.abbr, name: home.name }, { key: "away", abbr: away.abbr, name: away.name }];

  /** Un club de l'en-tête : lien vers sa page de prédiction, sur CE match. */
  const teamSide = (team: typeof home) => (
    <Link
      to={teamHref(team.abbr)}
      className="flex flex-col items-center gap-1.5 flex-1 min-w-0 rounded-xl py-1 active:scale-95 transition-transform motion-reduce:transition-none"
    >
      <img src={team.logo} alt="" className="w-12 h-12 object-contain" />
      <span className="text-fg text-title font-bold text-center leading-tight underline decoration-line-strong underline-offset-4">{team.name}</span>
      {team.score !== undefined && <span className="text-fg text-display font-black tabular-nums">{team.score}</span>}
    </Link>
  );

  const context = (
    <>
      {/* Partie en cours : ce que veulent dire le blanc et le pâle. */}
      {isLive && (
        <Card padding="sm" className="flex items-start gap-2">
          <span className="mt-1 w-1.5 h-1.5 rounded-full bg-live animate-pulse motion-reduce:animate-none flex-shrink-0" aria-hidden />
          <p className="text-fg-2 text-caption leading-relaxed">{t("pred.liveNote")}</p>
        </Card>
      )}
      {finalPct === null && (
        <div role="status" className="rounded-2xl border border-warn/30 bg-warn/10 px-3 py-2">
          <p className="text-warn text-caption font-semibold">{t("pred.unavailable")}</p>
          <p className="text-fg-2 text-caption mt-0.5">{t("pred.unavailableHint")}</p>
        </div>
      )}
      {/* ── Match header ── */}
      <Card as="section">
        {isLive && (
          <div className="flex items-center justify-center gap-1.5 mb-3">
            <span className="w-1.5 h-1.5 rounded-full bg-live animate-pulse motion-reduce:animate-none" aria-hidden />
            <span className="text-live text-caption font-semibold uppercase tracking-widest">{gameView.period}</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          {teamSide(away)}
          <div className="flex flex-col items-center gap-1 px-1 flex-shrink-0">
            {!isLive && <span className="text-fg-3 text-label">
              {gameView.status === "final" ? t("chart.gm.final") : gameView.time ?? t("pred.today")}
            </span>}
            <span className="text-fg-3 font-bold text-title" aria-hidden>@</span>
            {ouLine != null && (
              <span className="text-fg-3 text-caption tabular-nums" title={odds.bookTitle ?? undefined}>O/U {ouLine}</span>
            )}
          </div>
          {teamSide(home)}
        </div>
      </Card>

      {/* Statistiques : bannière ici et bouton en bas des paris — les deux
          gardés (décision du user, 2026-12-06), tous deux des liens. */}
      <StatsBanner type="game" id={gameId} />

      {/* Contexte d'avant-match, déplié (décision du user, 2026-12-06) :
          confrontations, nouvelles, vote — même carte, même en-tête. */}
      <HeadToHead
        home={{ abbr: home.abbr, logo: home.logo }}
        away={{ abbr: away.abbr, logo: away.logo }}
      />
      <MatchNews home={home.abbr} away={away.abbr} />
      <MatchPickem gameId={gameId} home={home.abbr} away={away.abbr} />
    </>
  );

  const bets = (
    <>
      <PredictionsRevealBar />
      <GameLiveCtx.Provider value={isLive}>
      <BetOddsCtx.Provider value={odds}>
        <RevealModeCtx.Provider value={revealMode}>
          {/* Les paris de la page à 90 % ML ou plus (2026-10-13). */}
          <TopBetsSection accent={accent} />
          {/* Paris en deux onglets (2026-10-14) : joueurs d'abord, puis
              équipes / match. Le Top 90% + reste au-dessus : il couvre les deux.
              Grilles joueur : chaque case est le pari (elles ont remplacé le
              tableau de stats qui fermait la page). Arrêts : SEULEMENT le
              gardien qui joue ce match. */}
          <BetTabs
            scope="game"
            players={<>
              {(["goals", "assists", "points", "shots", "blocks", "hits", "saves"] as const).map(metric => (
                <PlayerPropGrid key={metric} metric={metric} sides={sides} gameId={gameId} accent={accent} />
              ))}
            </>}
            markets={<>
              {apiGroups == null
                ? <ServerGroupsPending failed={apiFailed} onRetry={retryApi} />
                : groups.map(g => <MarketGroup key={g.id} group={g} accent={accent} />)}
            </>}
          />
        </RevealModeCtx.Provider>
      </BetOddsCtx.Provider>
      </GameLiveCtx.Provider>

      {/* Les lignes de saison complètes vivent sur la page Statistiques, qui
          est faite pour ça — pas un tableau de plus en bas des paris. */}
      <Button variant="secondary" fullWidth to={`/stats/chart/game/${gameId}`}>
        {t("pred.viewRoster")}
      </Button>
    </>
  );

  return <PredictionLayout context={context} bets={bets} />;
}
