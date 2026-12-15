/**
 * PredictionSheet.tsx
 *
 * Extrait de PredictionPage.tsx le 2026-08-10.
 * Découpage mécanique : le corps du code est identique à l'original,
 * seuls les imports et les mots-clés `export` ont été ajoutés.
 */

import { useEffect, useId, useMemo, useRef, useState, useContext } from "react";
import { createPortal } from "react-dom";
import { predictionApiService } from "../../services/predictionApiService";
import { requestFromMLProps } from "../../services/predictionRequest";
import { useI18n } from "../../i18n";
import { ruleNote as localizeRuleNote, marketText } from "../../i18n/serverText";
import { nhlLogoUrl } from "../../data/teamEmoji";
import { useBet } from "../../context/BetContext";
import { useAuthGate } from "../../context/AuthGateContext";
import type { BetLeg, PredictionCaveat } from "../../types/bet";
import { askLLM, askExplainBet, type Analysis, type BetPayload } from "../../services/llmService";
import { AnalysisCard } from "../../components/AnalysisCard";
import { MLSection, fetchMLProbability, mlProbabilityKey, type MLProbabilityRequest } from "../../components/MLPredictionCard";
import { RuleFactorEditor } from "../../components/RuleFactorEditor";
import { FramedLabel } from "../../components/brand/FramedLabel";
import { BetOpt, MLProps, MktGroup, MktTable, RuleFactor, buildLLMDataContext, buildLLMExtraFacts, llmCacheId, loadLlmCache, saveLlmCache, scaledRulePct, settlementFields } from "./gameMarkets";
import { pctColor } from "../../data/pctScale";
import { blendFactors, getFamilyWeights } from "../../services/ruleWeightsService";
import { BetOddsCtx, GameLiveCtx, PredSection, RevealModeCtx } from "./predictionShared";
import { Button, SectionHeader } from "../../ui";
import { ProMoment } from "../../components/ProMoment";
import { priceForBet } from "../../services/gameOdds";
import { useOddsFormat } from "../../context/OddsFormatContext";
import { useBookmaker, minOddsFromPct } from "../../context/BookmakerContext";
import { useBookmakerLinks } from "../../services/sportsbookGate";
import { SportsbookDisclosure } from "../../components/ResponsibleGamblingNote";
import { fairOdds } from "../../components/BookPricePill";
import { useFoldAll, useSectionFold } from "./foldAll";
import { useRegisterTopBets } from "./topBetsRegistry";

import { Check, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { userErrorMessage } from "../../services/errors";
/* ─── Identifiant de la jambe de coupon ──────────────────────────────────────
 *
 * Il vivait DANS `PredictionSheet`, donc seule la fiche ouverte savait si un
 * pari était déjà au coupon. La tuile, elle, ne pouvait pas le savoir — et
 * c'est précisément ce qu'on veut lui faire dire (encadré vert). Recalculer la
 * même chaîne à deux endroits, c'est garantir qu'elles finiront par diverger :
 * la fiche retirerait alors une jambe que la tuile croit absente.
 *
 * ⚠️ `rulePct` entre dans l'identifiant des paris SANS `mlProps` (il n'y a rien
 * d'autre pour les distinguer). La tuile doit donc passer le MÊME `rulePct` que
 * celui qu'elle transmet à la fiche — c'est-à-dire le score pondéré par
 * l'utilisateur, pas `opt.rulePct` brut.
 */
export function betLegId(label: string, mlProps: MLProps | undefined, rulePct: number): string {
  const slug = label.replace(/\s+/g, "-").toLowerCase().slice(0, 24);
  if (!mlProps) return `rule-${slug}-${rulePct}`;
  /**
   * ⚠️ La LIGNE fait partie de l'identifiant, et doit y être.
   *
   * Sans elle, deux paris ne se distinguaient que par leur étiquette tronquée à
   * 24 caractères. Sur les tuiles de marché, l'étiquette est courte et le seuil
   * tombe toujours dans les 24 premiers caractères — ça tenait par chance.
   *
   * Les grilles de paris joueur ont supprimé cette chance : leurs étiquettes
   * commencent par le NOM du joueur (« Pierre-Olivier Joseph · 2+ Tirs
   * bloqués »), et pour un nom d'au moins 21 caractères le seuil est coupé.
   * Les trois colonnes d'une même ligne partageaient alors un seul
   * identifiant : ajouter « 2+ » marquait « 1+ » en vert, et le retirer
   * enlevait la mauvaise jambe du coupon.
   *
   * `line` est précisément ce qui sépare ces paris — c'est le seuil lui-même.
   */
  const line = mlProps.line != null ? `-${mlProps.line}` : "";
  const sel  = mlProps.selection ? `-${mlProps.selection}` : "";
  /**
   * `settleMarket` aussi, et pour la même raison que `line`.
   *
   * Deux paris peuvent partager sujet, marché ML ET ligne tout en étant des
   * questions différentes. Le cas concret : dans la grille des buts d'un match,
   * « premier buteur » et « 1+ but » sont tous deux `goals` à la ligne 0,5 —
   * seul le marché de RÈGLEMENT les sépare (`first_goal_scorer` contre
   * `anytime_goal`). Leurs étiquettes aussi, mais elles commencent par le nom
   * du joueur et sont tronquées à 24 caractères : « Pierre-Olivier Joseph · »
   * remplit la troncature à lui seul, et les deux paris se retrouvaient sous un
   * même identifiant.
   */
  const mkt = mlProps.settleMarket ? `-${mlProps.settleMarket}` : "";
  return `${mlProps.subjectId}-${mlProps.propType ?? "bet"}${mkt}${line}${sel}-${slug}`;
}

/* ─── Questions de suivi après l'Analyse LLM (2026-09-29) ───────────────────
 *
 * Une fois l'analyse affichée, la personne peut poser d'autres questions sur
 * le pari (tâche serveur `ask_followup` : même quota et même clé que
 * l'analyse, une question = une requête). Les échanges vivent dans l'état de
 * la fiche seulement : ils disparaissent à sa fermeture, contrairement à
 * l'analyse elle-même, mise en cache 3 h.
 *
 * Chaque question renvoie le contexte ENTIER (données du pari, analyse, trois
 * derniers échanges) : le serveur ne garde aucune conversation. Le tout doit
 * tenir sous `LLM_MAX_PROMPT_CHARS` (8 000 côté serveur) ; on retire d'abord
 * les échanges les plus anciens, puis les données, plutôt qu'essuyer un 413.
 */
const FOLLOWUP_MAX_CHARS = 300;
const FOLLOWUP_HISTORY = 3;
const FOLLOWUP_PROMPT_BUDGET = 7_500;

interface Followup { q: string; a: string; failed?: boolean }

/** Ce que la fiche garde d'une analyse : `saveLlmCache(id, JSON.stringify(...))`. */
interface LlmCacheV2 { v: 2; text: string; analysis?: Analysis; factsText?: string }

function decodeLlmCache(raw: string): { text: string; analysis: Analysis | null; factsText: string } {
  if (!raw) return { text: "", analysis: null, factsText: "" };
  try {
    const j = JSON.parse(raw) as LlmCacheV2;
    if (j && j.v === 2 && typeof j.text === "string") {
      return { text: j.text, analysis: j.analysis ?? null, factsText: j.factsText ?? "" };
    }
  } catch { /* texte brut d'avant la v2 */ }
  return { text: raw, analysis: null, factsText: "" };
}

/* ─── Prediction bottom sheet ───────────────── */
function PredictionSheet({ label, rulePct, serverPct, ruleNote, accent, mlProps, factors, factorGroup, pctScale, mlPreset, optId, prematch, onClose }: {
  /** Identifiant de la tuile — certaines ne se cotent qu'avec lui (voir `priceForBet`). */
  optId?: string;
  /** Partie en cours, chiffre calculé AVANT le match (tuile pâle) : la fiche le dit. */
  prematch?: boolean;
  label: string; rulePct: number; serverPct?: number; ruleNote: string; accent: string;
  mlProps?: MLProps; factors?: RuleFactor[]; factorGroup?: string; pctScale?: number;
  mlPreset?: BetOpt["mlPreset"]; onClose: () => void;
}) {
  const bookmakerLinks = useBookmakerLinks();
  const { t, lang } = useI18n();
  // L'analyse IA exige un compte (quota par compte, `/api/llm`). Un visiteur
  // voit la fenêtre « connectez-vous » au clic plutôt qu'une erreur (2026-11-25).
  const { requireAuth } = useAuthGate();
  const { odds } = useOddsFormat();
  const { table: oddsTable, bookTitle, nameByAbbr } = useContext(BetOddsCtx);
  const bookPrice = priceForBet(oddsTable, mlProps, nameByAbbr, optId);
  const llmId = llmCacheId(label, mlProps, lang);
  // Libellé AFFICHÉ (traduit). `label` reste la clé : identifiant de jambe,
  // cache IA et pondérations en dépendent, ils ne doivent pas changer avec la langue.
  const shown = marketText(label, lang);
  // Réponse en cache si déjà générée : JSON v2 (texte + analyse structurée + faits)
  // ou, pour une entrée écrite avant le 2026-10-04, texte brut.
  const cached = useMemo(() => decodeLlmCache(loadLlmCache(llmId)), [llmId]);
  const [llmText, setLlmText]     = useState(cached.text);
  const [llmAnalysis, setLlmAnalysis] = useState<Analysis | null>(cached.analysis);
  // Bloc FAITS envoyé au modèle : réutilisé tel quel par les questions de suivi.
  const [llmFacts, setLlmFacts]   = useState(cached.factsText);
  const [llmOpen, setLlmOpen]     = useState(false); // repliée par défaut pour ne pas cacher les autres cartes
  const [llmLoading, setLlmLoading] = useState(false);
  const [copied, setCopied]       = useState(false);
  const [followups, setFollowups] = useState<Followup[]>([]);
  const [question, setQuestion]   = useState("");
  const [asking, setAsking]       = useState(false);
  // Une erreur d'analyse s'affiche à la place du texte (préfixes posés plus
  // bas) : pas de question de suivi sur une analyse qui n'existe pas.
  const [llmFailed, setLlmFailed] = useState(false);
  /** Refus faute de Pro (ni abonnement ni clé perso) : l'offre s'affiche dessous. */
  const [llmNeedsPro, setLlmNeedsPro] = useState(false);
  const ruleColor = pctColor(rulePct);
  const gameLive = useContext(GameLiveCtx);

  // ── Dialogue accessible (2026-12-06) ──────────────────────────────────────
  // La fiche n'était pas déclarée comme dialogue : Échap ne la fermait pas et
  // le focus restait derrière, sur la page. Elle prend le focus à l'ouverture,
  // se ferme avec Échap, et rend le focus à la tuile qui l'a ouverte.
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  // Fall back to fetching the server prediction if the parent hasn't yet.
  const [ownServerPct, setOwnServerPct] = useState<number | undefined>(serverPct);
  // Réserve renvoyée avec la probabilité : moyenne de ligue faute de données par
  // joueur, estimateur partagé avec un autre marché, périodes supposées
  // équivalentes. Le chiffre est bon ; ce qu'il vaut n'est pas devinable en le
  // regardant, donc on l'écrit sous la carte des règles.
  const [caveat, setCaveat] = useState<PredictionCaveat | undefined>(undefined);
  // Dépendance = le CONTENU de `mlProps`, pas l'objet : les pages parentes le
  // recréent à chaque rendu (`{ ...o.mlProps, gameId }`), ce qui rejouait
  // `POST /predict/single` à chaque re-rendu tant que la carte était ouverte.
  const mlPropsKey = mlProps ? JSON.stringify(mlProps) : null;
  useEffect(() => {
    if (serverPct !== undefined) { setOwnServerPct(serverPct); return; }
    if (!mlProps) return;
    let alive = true;
    setCaveat(undefined);
    predictionApiService
      .getSinglePrediction(requestFromMLProps(mlProps))
      .then(r => { if (alive) { setOwnServerPct(r.probability); setCaveat(r.caveat); } })
      .catch(() => { /* keep undefined → falls back to rulePct */ });
    return () => { alive = false; };
  }, [serverPct, mlPropsKey]);

  /**
   * Probabilité ML envoyée à Ask LLM (2026-10-01, demande du user) — la même
   * que la carte ML de la fiche : le chiffre du conteneur s'il y en a un (paquet
   * du match, grilles joueur ; en direct, rien d'autre n'est valable), sinon
   * `fetchMLProbability`, mis en cache, donc pas d'appel de plus.
   * `null` = le modèle n'a pas de chiffre : le LLM le saura.
   */
  async function resolveMlPct(): Promise<number | null> {
    const preset = gameLive && mlPreset === undefined ? null : mlPreset;
    if (preset !== undefined) {
      const p = preset?.probability;
      return typeof p === "number" && Number.isFinite(p) ? Math.round(p) : null;
    }
    if (!mlProps) return null;
    const p = await fetchMLProbability({
      type: mlProps.type, subjectId: mlProps.subjectId, opponentId: mlProps.opponentId,
      propType: mlProps.propType, line: mlProps.line, selection: mlProps.selection, isHome: mlProps.isHome,
      ...((mlProps.type === "player" || mlProps.type === "game") && mlProps.gameId ? { gameId: mlProps.gameId } : {}),
    });
    return typeof p === "number" && Number.isFinite(p) ? Math.round(p) : null;
  }
  // Avant d'ouvrir le livre : la fiche « à chercher chez ton livre »
  // (2026-10-02). Cote minimale tirée du chiffre ML (celui du coupon), repli
  // sur le chiffre affiché ; aucune pendant un match, notre % est d'avant-match.
  const { openBetFor } = useBookmaker();
  async function goBet() {
    const pct = gameLive ? null : ((await resolveMlPct().catch(() => null)) ?? legPct);
    const team = (mlProps?.type === "player" ? mlProps.teamAbbr : mlProps?.subjectId)?.toUpperCase();
    const opp = mlProps?.opponentId?.toUpperCase();
    const isPlayer = mlProps?.type === "player";
    openBetFor({
      match: team && opp ? (mlProps?.isHome === false ? `${team} @ ${opp}` : `${opp} @ ${team}`) : shown,
      selection: isPlayer && mlProps?.playerName && !label.startsWith(mlProps.playerName)
        ? `${mlProps.playerName} · ${shown}` : shown,
      minOdds: minOddsFromPct(pct),
      shownPrice: bookPrice ?? null,
      shownBook: bookTitle ?? null,
    });
  }
  const mlPctText = (p: number | null, isFr: boolean) =>
    p != null ? `${p}%` : (isFr ? "indisponible" : "unavailable");

  // The probability stored in the coupon — identical to what the stats grid shows.
  const legPct = ownServerPct ?? rulePct;

  // Vainqueur / handicap sans prix du livre : la fiche montre la cote juste du
  // chiffre ML (2026-10-02). Même chiffre que la carte ML (cache partagé).
  const fairMarket = mlProps?.propType === "moneyline" || mlProps?.propType === "puck_line";
  const [fairMlPct, setFairMlPct] = useState<number | null>(null);
  useEffect(() => {
    if (!fairMarket || bookPrice != null) { setFairMlPct(null); return; }
    let alive = true;
    resolveMlPct().then(p => { if (alive) setFairMlPct(p); }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fairMarket, bookPrice, mlPropsKey, mlPreset]);
  const sheetFair = fairOdds(fairMlPct);

  const { addLeg, removeLeg, hasLeg } = useBet();
  const legId = betLegId(label, mlProps, rulePct);
  const inSlip = hasLeg(legId);

  async function handleSlip() {
    if (inSlip) { removeLeg(legId); return; }
    // 2026-10-02 (demande du user) : le coupon garde le chiffre ML — celui de
    // la tuile et de l'accueil. Les règles ne servent de repli que si le
    // modèle n'a pas de chiffre pour ce pari (le coupon a besoin d'un nombre).
    const mlLegPct = await resolveMlPct().catch(() => null);
    const { marketType, selectionValue } = settlementFields(mlProps);
    // Pari joueur : le coupon porte l'ÉQUIPE du joueur comme sujet, et ce qui a
    // été parié — nom compris — comme sélection. Plus jamais l'identifiant NHL.
    // Les grilles de joueurs ont déjà le nom dans l'étiquette ; les tuiles de
    // la page joueur (« Anytime Goal Scorer ») non : on le préfixe alors.
    const isPlayer = mlProps?.type === "player";
    const playerTeam = isPlayer ? (mlProps?.teamAbbr ?? "").toUpperCase() : "";
    const betText = isPlayer && mlProps?.playerName && !label.startsWith(mlProps.playerName)
      ? `${mlProps.playerName} · ${shown}`
      : shown;
    const leg: BetLeg = {
      id: legId,
      marketType: (marketType ?? mlProps?.propType ?? "moneyline") as BetLeg["marketType"],
      marketLabel: shown,
      subjectType: mlProps?.type === "player" ? "player" : mlProps?.type === "team" ? "team" : "game",
      subjectId: mlProps?.subjectId ?? legId,
      subjectName: isPlayer ? playerTeam : (mlProps?.subjectId ?? label),
      subjectLogo: isPlayer
        ? (playerTeam ? nhlLogoUrl(playerTeam) : "")
        : (mlProps?.subjectId ? nhlLogoUrl(mlProps.subjectId) : ""),
      selection: betText,
      selectionShort: betText.slice(0, 14),
      probability: mlLegPct ?? legPct,
      line: mlProps?.line,
      addedAt: new Date().toISOString(),
      // Machine-readable fields for automatic settlement — only populated when
      // the market is unambiguous (see settlementFields); otherwise the bet
      // simply stays pending instead of risking a wrong auto-settlement.
      gameId: mlProps?.gameId,
      selectionValue,
      // Nécessaires au calcul de corrélation d'un coupon multi-jambes sur un
      // même match (cf. `BetLeg.opponentId`).
      opponentId: mlProps?.opponentId,
      isHome: mlProps?.isHome,
    };
    addLeg(leg);
  }

  async function askFollowup() {
    const q = question.trim().slice(0, FOLLOWUP_MAX_CHARS);
    if (!q || asking || !llmText || llmFailed) return;
    // Réponse précédente lue dans le cache local par un visiteur déconnecté.
    if (!requireAuth("gate.askAI")) return;
    setAsking(true);
    const isFr = lang === "fr";
    try {
      const subject = mlProps?.subjectId ?? label;
      // Les faits de l'analyse (écart au marché, facteurs, statut des données)
      // d'abord : c'est ce que le modèle a lu pour l'écrire. Les stats brutes ne
      // servent qu'aux analyses d'avant la v2.
      const dataContext = llmFacts || await buildLLMDataContext(mlProps, isFr);
      const mlPct = await resolveMlPct();
      const build = (history: Followup[], data: string) =>
        (isFr
          ? `Pari : "${shown}"\n` +
            `Probabilité du modèle ML : ${mlPctText(mlPct, true)}\n` +
            (mlProps ? `Marché : ${mlProps.propType ?? "vainqueur"} · Sujet : ${subject}\n` : "")
          : `Bet: "${label}"\n` +
            `ML model probability: ${mlPctText(mlPct, false)}\n` +
            (mlProps ? `Market: ${mlProps.propType ?? "moneyline"} · Subject: ${subject}\n` : "")) +
        (data ? `\n${data}\n` : "") +
        `\n${isFr ? "Ton analyse précédente" : "Your previous analysis"} :\n${llmText}\n` +
        history.map((f) => `\nQuestion : ${f.q}\n${isFr ? "Ta réponse" : "Your answer"} : ${f.a}\n`).join("") +
        `\n${isFr ? "Nouvelle question" : "New question"} : ${q}`;

      let history = followups.filter((f) => !f.failed).slice(-FOLLOWUP_HISTORY);
      let prompt = build(history, dataContext);
      while (prompt.length > FOLLOWUP_PROMPT_BUDGET && history.length) {
        history = history.slice(1);
        prompt = build(history, dataContext);
      }
      if (prompt.length > FOLLOWUP_PROMPT_BUDGET) prompt = build([], "");

      const a = await askLLM(prompt, { taskType: "ask_followup", locale: isFr ? "fr" : "en" });
      setFollowups((fs) => [...fs, { q, a }]);
      setQuestion("");
    } catch (err: any) {
      setFollowups((fs) => [...fs, { q, a: userErrorMessage(err, t("error.ai")), failed: true }]);
    } finally {
      setAsking(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col justify-end"
      style={{ background: "rgba(0,0,0,0.75)" }}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        // `[&>*]:shrink-0` : dans une colonne flex à hauteur bornée, Safari iOS
        // comprimait les cartes (ML, Règles, réponse LLM — toutes en
        // `overflow-hidden`) au lieu de faire défiler : leur contenu débordait
        // et tout se superposait. Aucune carte ne rétrécit plus ; la fiche défile.
        // `dvh` plutôt que `vh` : 90vh dépasse l'écran visible sur iPhone.
        className="bg-page rounded-t-3xl flex flex-col gap-3 max-h-[90dvh] overflow-y-auto overscroll-contain [&>*]:shrink-0 w-full max-w-[430px] md:max-w-lg mx-auto outline-none"
        style={{ padding: "20px 16px calc(6rem + env(safe-area-inset-bottom, 0px))", WebkitOverflowScrolling: "touch" }}
        onClick={e => e.stopPropagation()}
      >
        {/* Handle */}
        <div className="w-10 h-1 bg-line-strong rounded-full mx-auto mb-1 flex-shrink-0" aria-hidden />

        {/* « + Pari » en grand, centré en haut (demande du user, 2026-09-29) :
            c'est l'action principale de la fiche, elle passe avant le titre.
            Réduit le 2026-10-01 (trop gros) : reste centré et en tête. */}
        {/* Sans match connu, le pari ne pourrait jamais être réglé : pas de bouton. */}
        {(inSlip || mlProps?.gameId) && (
          // 2026-12-06 : LE bouton principal de la fiche (ui/Button primary) ;
          // dans le coupon, il passe à l'état « pressé » vert.
          <Button
            onClick={handleSlip}
            pressed={inSlip}
            icon={inSlip ? <Check size={14} strokeWidth={3} /> : undefined}
            className="self-center w-full max-w-[180px]"
          >
            {inSlip ? t("pred.slipShort") : t("pred.slipAddShort")}
          </Button>
        )}

        {/* Title */}
        <h2 id={titleId} className="text-fg font-bold text-emphasis leading-snug text-center flex-shrink-0">{shown}</h2>

        {/* ── 💰 Le PRIX du livre, quand il en propose un ──────────────────
            Séparé de tout ce qui suit, et étiqueté du nom du livre : ce n'est
            pas une sortie de nos modèles mais une offre extérieure. Absent
            partout où le fournisseur ne cote pas le marché — c'est-à-dire
            presque partout hors vainqueur / totaux / handicap. */}
        {bookPrice != null && (
          <button
            type="button"
            disabled={!bookmakerLinks}
            onClick={goBet}
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border border-ok/25 bg-ok/[0.07] active:bg-ok/15 transition-colors disabled:active:bg-ok/[0.07]"
          >
            <span className="text-ok text-caption font-semibold uppercase tracking-wider">
              {bookTitle ?? t("pred.bookOdds")}
            </span>
            <span className="ml-auto text-ok text-lg font-black tabular-nums">
              {odds(bookPrice)}
            </span>
          </button>
        )}
        {bookPrice != null && <SportsbookDisclosure className="text-center -mt-1" />}

        {bookPrice == null && sheetFair != null && (
          <div
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border border-white/15 bg-white/[0.03]"
            title={t("home.oddsFairHint")}
          >
            <span className="text-fg-3 text-caption font-semibold uppercase tracking-wider">
              {t("pred.fairOdds")}
            </span>
            <span className="ml-auto text-fg-2 text-lg font-black tabular-nums">{odds(sheetFair)}</span>
          </div>
        )}

        {/* ── 🤖 ML — prédiction du modèle ── */}
        {mlProps ? (
          <MLSection
            type={mlProps.type}
            subjectId={mlProps.subjectId}
            opponentId={mlProps.opponentId}
            propType={mlProps.propType}
            line={mlProps.line}
            selection={mlProps.selection}
            isHome={mlProps.isHome}
            gameId={mlProps.type === "player" || mlProps.type === "game" ? mlProps.gameId : undefined}
            ruleBasedPct={rulePct}
            label={shown}
            simple
            // Match en cours : SEUL le chiffre du paquet (recalculé sur le
            // score) est valable. Sans lui, « indisponible » — jamais l'appel
            // `/predict/ml`, qui rendrait l'avant-match sous l'étiquette ML.
            preset={gameLive && mlPreset === undefined ? null : mlPreset}
          />
        ) : null}

        {/* ── ⓘ Réserve sur le chiffre, quand il y en a une ── */}
        {caveat && (
          <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl border border-warn/25 bg-warn/[0.07]">
            <span className="text-warn text-caption leading-none mt-0.5 flex-shrink-0">ⓘ</span>
            <p className="text-fg-2 text-caption leading-relaxed">{t(`ml.caveat.${caveat}`)}</p>
          </div>
        )}

        {prematch && (
          <p className="text-fg-3 text-caption px-1">{t("pred.prematchValue")}</p>
        )}

        {/* ── 📐 Règles — éditeur de facteurs par pari, ou note simple ── */}
        {factors && factors.length > 0 && factorGroup ? (
          <RuleFactorEditor factors={factors} factorGroup={factorGroup} pctScale={pctScale} label={t("pred.rules")} betKey={`${mlProps?.gameId ?? ""}|${label}`} />
        ) : (
          <div className="bg-surface border border-line rounded-2xl overflow-hidden">
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/[0.05]">
              <FramedLabel text={t("pred.rules")} />
              <div className="flex-1" />
              <span className="text-xl font-black flex-shrink-0" style={{ color: ruleColor }}>{rulePct}%</span>
            </div>
            <div className="px-4 py-3">
              <div className="w-full bg-page rounded-full h-2 mb-2.5 overflow-hidden">
                <div className="h-2 rounded-full transition-all duration-700"
                  style={{ width: `${rulePct}%`, backgroundColor: ruleColor }} />
              </div>
              <p className="text-fg-3 text-caption leading-relaxed">{localizeRuleNote(ruleNote, lang)}</p>
            </div>
          </div>
        )}

        {/* ── Ask LLM — section repliable, réponse mise en cache 3 h ── */}
        {llmText ? (
          <div className="bg-purple-500/10 border border-purple-500/30 rounded-2xl overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3">
              <span className="text-purple-300 text-xs font-semibold flex-1">{t("pred.llmAnalysis")}</span>
              {llmOpen && (
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(llmText);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    } catch { /* clipboard unavailable */ }
                  }}
                  className="text-caption font-semibold px-2 py-1 rounded-md bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 transition-colors"
                >
                  {copied ? t("pred.copied") : t("pred.copy")}
                </button>
              )}
              <button
                onClick={() => setLlmOpen((v) => !v)}
                className="text-caption text-purple-300 font-semibold px-2.5 py-1 rounded-lg border border-purple-400/30 hover:bg-purple-500/15"
              >
                {llmOpen ? "▲" : t("pred.view") + " ▼"}
              </button>
            </div>
            {llmOpen && (
              llmAnalysis && !llmFailed
                ? <AnalysisCard analysis={llmAnalysis} onPickQuestion={(q) => setQuestion(q.slice(0, FOLLOWUP_MAX_CHARS))} />
                : <p className="text-fg-2 text-xs leading-relaxed whitespace-pre-line px-4 pb-4">{llmText}</p>
            )}
            {llmOpen && llmNeedsPro && <div className="px-4 pb-4"><ProMoment where="ai" /></div>}
            {/* Questions de suivi — voir FOLLOWUP_* en tête de fichier. */}
            {llmOpen && !llmFailed && (
              <div className="flex flex-col gap-2.5 px-4 pb-4 pt-3 border-t border-purple-500/20">
                {followups.map((f, i) => (
                  <div key={i} className="flex flex-col gap-1.5">
                    <p className="self-end max-w-[85%] bg-purple-500/20 text-purple-100 text-xs leading-relaxed rounded-2xl rounded-br-md px-3 py-2 whitespace-pre-line">
                      {f.q}
                    </p>
                    <p className={`text-xs leading-relaxed whitespace-pre-line ${f.failed ? "text-warn" : "text-fg-2"}`}>
                      {f.a}
                    </p>
                  </div>
                ))}
                {/* Champ en 16 px : iOS zoome sur tout champ plus petit. */}
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => { e.preventDefault(); void askFollowup(); }}
                >
                  <input
                    className="flex-1 min-w-0 bg-surface border border-purple-400/30 rounded-2xl px-3 py-2 text-white text-base outline-none placeholder:text-fg-3 disabled:opacity-60"
                    placeholder={t("pred.followupPlaceholder")}
                    value={question}
                    maxLength={FOLLOWUP_MAX_CHARS}
                    onChange={(e) => setQuestion(e.target.value)}
                    disabled={asking}
                    enterKeyHint="send"
                    autoComplete="off"
                  />
                  <button
                    type="submit"
                    disabled={asking || !question.trim()}
                    className="tap-44 flex-shrink-0 flex items-center justify-center px-4 py-2 rounded-2xl text-sm font-bold text-white disabled:opacity-50 active:scale-95 transition-transform"
                    style={{ background: "var(--ui-ml)", color: "var(--ui-on-action)" }}
                  >
                    {asking
                      ? <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin inline-block" />
                      : t("pred.followupSend")}
                  </button>
                </form>
              </div>
            )}
          </div>
        ) : (
          <button
            disabled={llmLoading}
            onClick={async () => {
              if (!requireAuth("gate.askAI")) return;
              setLlmLoading(true);
              setLlmText("");
              try {
                const subject = mlProps?.subjectId ?? label;
                const isFr = lang === "fr";

                // Pull the real stats the app has for this bet's subject.
                const dataContext = await buildLLMDataContext(mlProps, isFr);
                const dataBlock = dataContext ? `\n${dataContext}\n` : "";
                const mlPct = await resolveMlPct();

                const userPrompt = isFr
                  ? `L'application a déjà calculé une probabilité statistique pour ce pari. ` +
                    `Donne le contexte que les chiffres ne captent pas.\n\n` +
                    `Pari : "${shown}"\n` +
                    `Probabilité du modèle ML : ${mlPctText(mlPct, true)}\n` +
                    (mlProps ? `Marché : ${mlProps.propType ?? "vainqueur"} · Sujet : ${subject}\n` : "") +
                    dataBlock +
                    `\nUtilise les « Données de l'application » ci-dessus comme des faits. ` +
                    `Énumère les facteurs clés hors statistiques et signale seulement ce que je dois vérifier avant de parier.`
                  : `The app already computed a stats-based probability for this bet. ` +
                    `Add the context the numbers DON'T capture.\n\n` +
                    `Bet: "${label}"\n` +
                    `ML model probability: ${mlPctText(mlPct, false)}\n` +
                    (mlProps ? `Market: ${mlProps.propType ?? "moneyline"} · Subject: ${subject}\n` : "") +
                    dataBlock +
                    `\nTreat the "App data" above as facts. ` +
                    `List the key off-the-stat-sheet factors and flag only what I must verify before betting.`;

                // L'invite système vit côté SERVEUR depuis le 2026-09-08
                // (`server/src/services/llmPrompts.ts`). Elle arrivait d'ici,
                // dans le corps de la requête, et le serveur la relayait telle
                // quelle : sur le chemin Pro, facturé à l'opérateur, ça faisait
                // de `/api/llm` un proxy LLM généraliste pour tout abonné. Le
                // client ne dit plus QUE la tâche et la langue.
                // Le serveur bâtit le bloc FAITS d'un pari de match (marché, facteurs
                // classés, statut des données) à partir de `bet` ; pour un pari
                // joueur / équipe, ce sont les lignes préparées ici.
                let ans: { text: string; analysis?: Analysis; factsText?: string };
                if (mlProps) {
                  const isGame = mlProps.type === "game" && !!mlProps.gameId;
                  const bet: BetPayload = {
                    type: mlProps.type, label,
                    gameId: mlProps.gameId, optId, propType: mlProps.propType, line: mlProps.line,
                    selection: mlProps.selection, isHome: mlProps.isHome,
                    subjectId: mlProps.subjectId, opponentId: mlProps.opponentId,
                    mlPct, bookOdds: bookPrice ?? null,
                    extraFacts: isGame ? undefined : await buildLLMExtraFacts(mlProps, isFr),
                  };
                  ans = await askExplainBet(userPrompt, { locale: isFr ? "fr" : "en", bet });
                } else {
                  ans = { text: await askLLM(userPrompt, { taskType: "explain_bet", locale: isFr ? "fr" : "en" }) };
                }
                const text = ans.text;
                // Sans ce `setLlmText`, la réponse n'allait QUE dans le cache :
                // il fallait fermer et rouvrir la fiche pour la voir (2026-10-11).
                setLlmText(text);
                setLlmAnalysis(ans.analysis ?? null);
                setLlmFacts(ans.factsText ?? "");
                setLlmFailed(false);
                setLlmOpen(true);            // ouvre la réponse fraîchement générée
                saveLlmCache(llmId, JSON.stringify({ v: 2, text, analysis: ans.analysis, factsText: ans.factsText } satisfies LlmCacheV2));   // persistée 3 h — pas de 2e question identique
              } catch (err: any) {
                // Plus de préfixe ❌ / ⚙️ (2026-10-01, pas d'emoji) : l'échec
                // est porté par `llmFailed`, plus déduit du texte.
                setLlmText(userErrorMessage(err, t("error.ai")));
                setLlmFailed(true);
                setLlmNeedsPro(err?.type === "no_api_key");
                setLlmOpen(true); // les erreurs ne sont pas mises en cache
              } finally {
                setLlmLoading(false);
              }
            }}
            // 2026-12-06 : action secondaire, aux couleurs du modèle (token
            // `ml`) — plus un deuxième bouton « principal » en dégradé.
            aria-busy={llmLoading || undefined}
            className="w-full py-3 rounded-xl text-title font-bold flex items-center justify-center gap-2 border border-ml/35 bg-ml/10 text-ml hover:bg-ml/15 active:scale-[0.98] transition-[transform,background-color] disabled:opacity-60"
          >
            {llmLoading
              ? <><span className="w-4 h-4 rounded-full border-2 border-ml/30 border-t-ml animate-spin motion-reduce:animate-none inline-block" aria-hidden /> {t("nhl.analyzing")}</>
              : <>{t("nhl.askLLM")}</>}
          </button>
        )}

        <Button variant="tertiary" fullWidth onClick={onClose}>
          {t("common.close")}
        </Button>
      </div>
    </div>
  );
}

/* ─── En-tête des marchés ───────────────────────────────────────────────────
 *
 * Était une bascule Règles | ML. Depuis le 2026-10-01 (demande du user), les
 * tuiles montrent TOUJOURS le modèle ML ; le score des règles ne se voit plus
 * que dans la fiche d'un pari (cartes ML, Règles et Ask LLM). */
export function PredictionsRevealBar() {
  const { t } = useI18n();
  // « Tout plier / Tout déplier » (2026-10-13) : un ordre pour toutes les
  // sections de la page — voir `foldAll.tsx`.
  // 2026-12-06 : titre « Paris » (« Marchés » doublonnait l'onglet
  // « Équipes / Match ») en `SectionHeader` ; c'est le titre de la colonne
  // des paris sur ordinateur.
  const { allCollapsed, foldAll } = useFoldAll();
  return (
    <SectionHeader
      title={t("pred.betsLabel")}
      className="mb-0!"
      actions={<>
        <Button
          variant="tertiary"
          size="sm"
          onClick={() => foldAll(!allCollapsed)}
          icon={allCollapsed ? <ChevronsUpDown size={13} aria-hidden /> : <ChevronsDownUp size={13} aria-hidden />}
        >
          {allCollapsed ? t("pred.unfoldAll") : t("pred.foldAll")}
        </Button>
        <span className="text-caption font-bold text-ml" title={t("pred.mlBadgeHint")}>ML</span>
      </>}
    />
  );
}

/**
 * Pari TRANCHÉ pendant le match : son chiffre recalculé sur l'état du match
 * (`live`) vaut exactement 0 ou 100 — c'est arrivé, ou ça ne peut plus
 * arriver. Il n'y a plus rien à parier : la tuile disparaît (case vide dans un
 * tableau, ligne retirée si toute la ligne l'est, groupe retiré s'il ne reste
 * rien). N'est appelé que pendant un match en cours (`GameLiveCtx`) : un match
 * terminé garde son état final à l'écran.
 *
 * Exactement 0 ou 100 n'arrive qu'au tranché : les chiffres en direct encore
 * ouverts ont un plancher à 1 et un plafond à 99 (`pctLive` côté serveur,
 * `livePct` dans les grilles joueur). Le chiffre des RÈGLES fait foi quand il
 * est en direct ; sinon celui du modèle, s'il l'est. Un chiffre d'avant-match
 * (pâle) ne masque jamais rien.
 */
export function isDecidedLive(opt: BetOpt): boolean {
  if (opt.live) return opt.rulePct === 0 || opt.rulePct === 100;
  const ml = opt.mlPreset;
  if (!ml?.live || typeof ml.probability !== "number") return false;
  return ml.probability === 0 || ml.probability === 100;
}

/* ─── BetOption ─────────────────────────────────────────────────────────────
 *
 * `compact` rend la MÊME tuile, en case de tableau : sans l'étiquette (la
 * grille la porte déjà en en-tête de colonne et en tête de ligne) et sans
 * hauteur minimale. Tout le reste est identique — état coupon, bascule
 * Règles/ML, prix du livre, fiche à l'ouverture — parce qu'une case de grille
 * EST un pari, et qu'un second composant qui se contenterait d'y ressembler
 * finirait par diverger sur l'un de ces quatre points.
 */
export function BetOption({ opt, accent, compact = false, dense = false }: { opt: BetOpt; accent: string; compact?: boolean; /** Tuile réduite avec étiquette (Top 90 %+, 3 par rangée sur mobile). */ dense?: boolean }) {
  const { t, lang } = useI18n();
  const shownLabel = marketText(opt.label, lang);
  const mode = useContext(RevealModeCtx);
  const { odds } = useOddsFormat();
  const { table: oddsTable, nameByAbbr } = useContext(BetOddsCtx);
  const { hasLeg } = useBet();
  const [sheet, setSheet] = useState(false);

  // Score de règles de la tuile = celui que la carte ouverte affichera, donc
  // pondération de l'utilisateur comprise. Sans ça, la tuile montrait le blend
  // par défaut et la carte le blend réglé : deux chiffres pour un même pari.
  // `sheet` est dans les dépendances exprès : refermer la carte après avoir
  // enregistré de nouveaux poids recalcule la tuile.
  //
  // `pctScale` : une tuile qui pose une question plus étroite que ses facteurs
  // (« gagne en temps réglementaire » vs « gagne ») en porte la fraction. Sans
  // elle, repondérer les facteurs ramenait la tuile réglementaire à
  // P(victoire, prolongations comprises) — le chiffre du marché voisin.
  const rulePct = useMemo(() => (
    opt.factors?.length && opt.factorGroup
      ? scaledRulePct(blendFactors(opt.factors, getFamilyWeights(opt.factorGroup, opt.factors)), opt.pctScale)
      : opt.rulePct
  ), [opt.factors, opt.factorGroup, opt.rulePct, opt.pctScale, sheet]);

  // Ce pari est-il DÉJÀ au coupon ? La tuile le dit d'un liseré vert, pour
  // qu'on le voie sans ouvrir la fiche — c'est toute la question quand on
  // parcourt cinquante marchés d'affilée.
  //
  // ⚠️ `rulePct` (pondéré) et non `opt.rulePct` : l'identifiant d'un pari sans
  // `mlProps` en dépend, et la fiche reçoit cette même valeur. Voir `betLegId`.
  const inSlip = hasLeg(betLegId(opt.label, opt.mlProps, rulePct));

  // Le prix du livre, s'il en cote un pour ce marché. Presque toujours absent :
  // le fournisseur ne sert que vainqueur, totaux et handicap.
  const bookPrice = priceForBet(oddsTable, opt.mlProps, nameByAbbr, opt.id);

  // Predictions are always shown. The toggle picks the source: ML model % when
  // "ml" is selected, otherwise the rule-based %.
  const source: "rules" | "ml" = mode === "ml" ? "ml" : "rules";

  // ML % is fetched lazily, only while ML mode is active on this tile.
  //
  // Trois valeurs, trois sens distincts — c'est tout l'objet de ce state :
  //   `undefined` → requête en cours ;
  //   `null`      → le modèle n'a pas répondu, la tuile n'a PAS de chiffre ML ;
  //   un nombre   → une vraie probabilité du modèle.
  //
  // `null` valait « en attente » ici, et `fetchMLProbability` ne renvoyait
  // jamais rien d'autre qu'un nombre : hors ligne, elle fabriquait `rulePct ± 3`
  // et la tuile l'affichait comme une sortie de modèle. Retomber en silence sur
  // `rulePct` serait le même mensonge, simplement plus discret : en mode ML on
  // montre « — », et l'utilisateur peut basculer sur les règles pour un chiffre.
  const [mlPct, setMlPct] = useState<number | null | undefined>(undefined);
  // ⚠️ Dépendances = `source` + une CLÉ texte, jamais l'objet `opt.mlProps` :
  // GamePrediction / PlayerPrediction recréent cet objet à chaque rendu, donc
  // l'effet repartait sur toutes les tuiles à chaque re-rendu de la page. Le
  // cache de `fetchMLProbability` absorbe en plus les retours Règles → ML et
  // les tuiles qui demandent la même chose (mesuré le 2026-09-16 : 31 appels
  // par bascule sur une page de match, 429 dès le premier aller-retour).
  const mlReq: MLProbabilityRequest | null = opt.mlProps
    ? { type: opt.mlProps.type, subjectId: opt.mlProps.subjectId, opponentId: opt.mlProps.opponentId, propType: opt.mlProps.propType, line: opt.mlProps.line, selection: opt.mlProps.selection, isHome: opt.mlProps.isHome,
        ...((opt.mlProps.type === "player" || opt.mlProps.type === "game") && opt.mlProps.gameId ? { gameId: opt.mlProps.gameId } : {}) }
    : null;
  const mlKey = mlReq ? mlProbabilityKey(mlReq) : null;
  useEffect(() => {
    if (source !== "ml" || !mlReq) return;
    // Chiffre ML fourni avec la tuile (grilles joueur) : aucun appel.
    if (opt.mlPreset !== undefined) {
      setMlPct(opt.mlPreset === null ? null : opt.mlPreset.probability);
      return;
    }
    if (opt.mlExternal) { setMlPct(undefined); return; }
    let alive = true;
    setMlPct(undefined);
    fetchMLProbability(mlReq).then(p => { if (alive) setMlPct(p); });
    return () => { alive = false; };
  }, [source, mlKey, opt.mlPreset, opt.mlExternal]);

  // En mode ML, une tuile SANS question pour le modèle (pas de `mlProps`)
  // n'a pas de chiffre : « — », jamais le score des règles en repli.
  const mlMode      = source === "ml";
  const loadingMl   = mlMode && !!opt.mlProps && mlPct === undefined;
  const mlMissing   = mlMode && (!opt.mlProps || mlPct === null);
  const shownPct    = mlMode ? (mlPct ?? rulePct) : rulePct;
  // Tuile sans chiffre : grise, pour qu'elle ne se lise pas comme une prédiction
  // faible (un « — » coloré en rouge dirait quelque chose, et on ne sait rien).
  const shownColor  = mlMissing ? "var(--ui-fg-3)" : pctColor(shownPct);
  // « <3% » plutôt qu'un plancher qui rendrait tous les petits paris égaux.
  const below       = opt.belowFloor != null && shownPct < opt.belowFloor;
  const shownText   = below ? `<${opt.belowFloor}%` : `${shownPct}%`;

  // ── Match en cours : en direct ou d'avant-match ? ─────────────────────────
  // Un chiffre RECALCULÉ sur l'état du match (`live`, posé par le serveur ou la
  // grille joueur) s'affiche en blanc opaque. Tout le reste — chiffre calculé
  // avant le match, prix du livre (le flux ne cote que l'avant-match) — plus
  // pâle. Une note en haut de la page explique la différence.
  const gameLive    = useContext(GameLiveCtx);
  const fresh       = mlMode ? !!opt.mlPreset?.live : !!opt.live;
  const liveStyle   = gameLive && fresh && !mlMissing;
  const paleStyle   = gameLive && !liveStyle;
  const pillStyle   = liveStyle
    ? { background: "var(--ui-surface-2)", color: "var(--ui-fg)", border: "1px solid var(--ui-line-strong)" }
    : { background: `color-mix(in srgb, ${shownColor} 13%, transparent)`, color: shownColor, border: `1px solid color-mix(in srgb, ${shownColor} 33%, transparent)` };

  // Cote juste (100 / %) sous la tuile quand le livre ne cote pas : vainqueur
  // et handicap seulement, et seulement avec un vrai chiffre ML.
  const ODDS_MARKETS = new Set(["moneyline", "puck_line"]);
  const showFair = mlMode && !loadingMl && !mlMissing && !below
    && ODDS_MARKETS.has(opt.mlProps?.propType ?? "");

  // Pari déjà tranché pendant le match : plus rien à afficher (après tous les
  // hooks, dont l'ordre doit rester stable d'un rendu à l'autre).
  if (gameLive && isDecidedLive(opt)) return null;

  return (
    <>
      <button
        onClick={() => setSheet(true)}
        aria-pressed={inSlip}
        aria-label={compact ? shownLabel : undefined}
        title={compact ? shownLabel : undefined}
        className={`relative flex flex-col items-center justify-between border transition-all active:scale-[0.97] w-full ${compact ? "rounded-lg px-0.5 py-1 sm:p-1.5" : dense ? "rounded-lg px-1 py-1.5" : "rounded-xl p-3"}`}
        style={inSlip
          // Vert franc et fond teinté : à côté d'une tuile ordinaire bordée de
          // la couleur du pourcentage, un vert pâle ne se lirait pas comme un
          // état mais comme une nuance de plus.
          ? { minHeight: compact || dense ? 0 : 64, background: "color-mix(in srgb, var(--ui-ok) 12%, var(--ui-page))", borderColor: "var(--ui-ok)", borderWidth: 2 }
          : { minHeight: compact || dense ? 0 : 64, background: "var(--ui-page)", borderColor: liveStyle ? "var(--ui-line-strong)" : `color-mix(in srgb, ${shownColor} 33%, transparent)` }}
      >
        {/* La coche dit CE QUE le vert veut dire. Un liseré seul se devine ;
            une couleur seule ne se voit pas non plus en vision daltonienne. */}
        {inSlip && (
          <span
            aria-hidden
            className="absolute top-1 right-1.5 text-ok text-caption font-black leading-none"
          >
            <Check size={10} strokeWidth={3.5} />
          </span>
        )}
        {/* En grille, l'étiquette est portée par la ligne et la colonne — la
            répéter dans chaque case rendrait le tableau illisible. Elle reste
            accessible par `aria-label` et l'infobulle. */}
        {!compact && (
          <span className={`text-white font-medium text-center leading-tight ${dense ? "text-caption line-clamp-2" : "text-caption"}`}>{shownLabel}</span>
        )}
        <span
          className={`${compact ? "px-1 text-caption sm:text-xs" : dense ? "mt-1 px-1.5 text-caption" : "mt-2 px-3 text-xs"} py-0.5 rounded-full font-bold tabular-nums whitespace-nowrap ${paleStyle ? "opacity-40" : ""}`}
          data-compact={compact || undefined}
          style={pillStyle}
          title={mlMissing ? t("ml.unavailable") : paleStyle ? t("pred.prematchValue") : undefined}
        >
          {loadingMl ? "…" : mlMissing ? "—" : shownText}
        </span>
        {/* Le prix du livre, sous le pourcentage et visiblement à part : ce
            sont deux choses différentes — notre estimation, et une offre. Rien
            ne s'affiche quand le livre ne cote pas ce marché ; pas de tiret,
            qui ferait croire à une donnée manquante alors que c'est l'état
            normal de la quasi-totalité des marchés. */}
        {bookPrice != null ? (
          <span className={`mt-1 text-ok text-caption font-bold tabular-nums leading-none ${gameLive ? "opacity-40" : ""}`}>
            {odds(bookPrice)}
          </span>
        ) : showFair && fairOdds(shownPct) != null && (
          /* Vainqueur / handicap sans prix du livre : la cote juste du % ML,
             en gris — jamais confondue avec un prix (demande du user, 2026-10-02). */
          <span
            className={`mt-1 text-fg-3 text-caption font-semibold tabular-nums leading-none ${paleStyle ? "opacity-40" : ""}`}
            title={t("home.oddsFairHint")}
          >
            {odds(fairOdds(shownPct)!)}
          </span>
        )}
      </button>
      {/* Portail vers <body> (2026-12-06) : la tuile vit dans une `Card` en
          verre givré, et un `backdrop-filter` devient le bloc conteneur des
          éléments `fixed` — sans portail, la fiche s'ouvrait DANS la carte. */}
      {sheet && createPortal(
        <PredictionSheet
          label={opt.label} rulePct={rulePct} ruleNote={opt.ruleNote} optId={opt.id}
          accent={accent} mlProps={opt.mlProps} factors={opt.factors} factorGroup={opt.factorGroup}
          pctScale={opt.pctScale}
          mlPreset={opt.mlPreset !== undefined ? opt.mlPreset : opt.mlExternal ? null : undefined}
          prematch={paleStyle}
          onClose={() => setSheet(false)}
        />,
        document.body,
      )}
    </>
  );
}

/* ─── MarketGroup ───────────────────────────── */
export function MarketGroup({ group, accent }: { group: MktGroup; accent: string }) {
  const { lang } = useI18n();
  // Pliage mémorisé et soumis au « tout plier » de la page (2026-10-13).
  const [collapsed, toggle] = useSectionFold(`grp.${group.id}`);
  // Ses paris comptent pour le « Top 90% + », même groupe plié.
  useRegisterTopBets(`grp:${group.id}`, group.options);
  const gameLive = useContext(GameLiveCtx);
  // Pendant le match, les paris tranchés disparaissent ; un groupe qui n'a
  // plus que ça disparaît avec eux plutôt que de rester en titre vide.
  const options = gameLive ? group.options.filter(o => !isDecidedLive(o)) : group.options;
  if (!options.length) return null;
  const tables = gameLive
    ? (group.tables ?? []).filter(tb => tb.rows.some(r => r.cells.some(id => id && options.some(o => o.id === id))))
    : group.tables;
  // 2026-12-06 : en-tête commun `PredSection` (était ▲▼ en texte).
  return (
    <PredSection title={marketText(group.title, lang)} fold={[collapsed, toggle]} padding="sm">
      {tables?.length ? (
        <div className="flex flex-col gap-3">
          {tables.map((tb, i) => (
            <MarketTableView key={i} table={tb} options={group.options} accent={accent} />
          ))}
        </div>
      ) : (
        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${group.cols}, minmax(0, 1fr))` }}
        >
          {options.map(opt => (
            <BetOption key={opt.id} opt={opt} accent={accent} />
          ))}
        </div>
      )}
    </PredSection>
  );
}

/* ─── MarketTableView ────────────────────────────────────────────────────────
 *
 * Un groupe mis en tableau : une ligne par seuil (« 5.5 », « 2+ », « 3-1 »),
 * une colonne par côté (Over | Under, Yes | No, une équipe…). Chaque case est
 * la MÊME tuile `BetOption` qu'ailleurs, en version compacte — état coupon,
 * bascule Règles/ML, prix du livre et fiche à l'ouverture compris.
 *
 * Les cases pointent vers `options` par identifiant : une case dont l'option
 * n'existe pas (marché absent de la réponse) reste vide plutôt que de casser la
 * grille.
 */
function MarketTableView({ table, options, accent }: { table: MktTable; options: BetOpt[]; accent: string }) {
  const { lang } = useI18n();
  const byId = useMemo(() => new Map(options.map(o => [o.id, o] as const)), [options]);
  const gameLive = useContext(GameLiveCtx);
  // Pendant le match : une case tranchée reste vide (la grille garde ses
  // colonnes), une ligne dont aucune case n'est plus pariable disparaît.
  const rows = gameLive
    ? table.rows.filter(r => r.cells.some(id => { const o = id ? byId.get(id) : undefined; return o && !isDecidedLive(o); }))
    : table.rows;
  const hasRowLabels = table.rows.some(r => r.label) || !!table.rowHeader;
  return (
    <div>
      {table.title && (
        <p className="text-fg-3 text-caption font-semibold uppercase tracking-wider mb-1.5 px-0.5">{marketText(table.title, lang)}</p>
      )}
      <table className="w-full border-collapse text-xs table-fixed">
        <thead>
          {table.columnGroups && (
            <tr className="text-fg-2">
              {hasRowLabels && <th />}
              {table.columnGroups.map((g, i) => (
                <th key={i} colSpan={g.span} className="font-bold px-1 pt-0.5 text-center border-b border-white/[0.06]">
                  {marketText(g.label, lang)}
                </th>
              ))}
            </tr>
          )}
          <tr className="text-fg-3">
            {hasRowLabels && (
              <th className="text-left font-semibold px-1 py-1.5 w-14">{marketText(table.rowHeader ?? "", lang)}</th>
            )}
            {table.columns.map((c, i) => (
              <th key={i} className="font-semibold px-1 py-1.5 text-center whitespace-nowrap overflow-hidden text-ellipsis">{marketText(c, lang)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri} className={ri > 0 ? "border-t border-white/[0.04]" : undefined}>
              {hasRowLabels && (
                <td className="px-1 py-1 text-white font-semibold tabular-nums whitespace-nowrap">{marketText(r.label, lang)}</td>
              )}
              {r.cells.map((id, ci) => {
                const opt = id ? byId.get(id) : undefined;
                return (
                  <td key={ci} className="px-1 py-1 align-middle">
                    {opt ? <BetOption opt={opt} accent={accent} compact /> : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ─── Tableau d'effectif — RETIRÉ le 2026-09-19 ──────────────────────────────
 *
 * `PlayersStatsTable`, `GamePlayersTable`, `TeamPlayersTable` et
 * `PlayerRowActions` fermaient les pages de prédiction d'un match et d'une
 * équipe avec la ligne de saison de chaque joueur.
 *
 * Ils partent parce que la page a désormais mieux au même endroit :
 * `PlayerPropGrid` montre les mêmes joueurs, classés par la statistique qui
 * nous intéresse, et chaque case y EST un pari. L'ancien tableau ne donnait que
 * des nombres à lire ; pour miser sur les buts d'un joueur, il fallait toucher
 * sa ligne, ouvrir sa page, y retrouver le bon groupe de marchés — et la
 * comparaison entre coéquipiers, qui est la raison même de regarder un
 * effectif, se perdait au premier changement d'écran.
 *
 * Les lignes de saison complètes n'ont pas disparu du produit : elles vivent
 * sur la page Statistiques (`/stats/chart/...`), vers laquelle les deux pages
 * pointent maintenant par un bouton en pied de page.
 *
 * Aucun autre appelant : `grep` sur les quatre noms ne rend plus que ce
 * commentaire.
 */
