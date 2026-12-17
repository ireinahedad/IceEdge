/**
 * topPicks.ts — le classement de la page « Top prédictions » (2026-12-17).
 *
 * Logique pure, sans React : à partir des matchs et de leurs chiffres ML
 * (`GET /predict/game-markets`), une liste triée du plus au moins probable pour
 * UN marché. Un match = une ligne : pour un pari d'équipe (vainqueur,
 * handicap), c'est son camp le plus probable — montrer aussi l'autre ne ferait
 * qu'ajouter en bas de liste le complément de ce qui est en haut.
 *
 * Les jambes du coupon portent les mêmes champs que celles de la fiche d'un
 * pari (`PredictionSheet`) : sujet = équipe, adversaire, côté, `selectionValue`
 * lisible par le règlement.
 */
import { nhlLogoUrl } from "../../data/teamEmoji";
import type { BetLeg, NHLGame } from "../../types/bet";
import type { MarketProbs } from "../../services/mlSummary";
import { mlBundleKey, settlementFields, type MLProps } from "./gameMarkets";

export type TopMarket = "winner" | "under" | "over" | "minus" | "plus" | "btts" | "ot";
export const TOP_MARKETS: TopMarket[] = ["winner", "under", "over", "minus", "plus", "btts", "ot"];

/** Lignes proposées pour « Plus de » / « Moins de » (celles des livres, voir la route). */
export const TOTAL_LINES = [4.5, 5.5, 6.5, 7.5];
export const defaultLine = (m: TopMarket): number => (m === "over" ? 5.5 : 6.5);
export const hasLine = (m: TopMarket): boolean => m === "under" || m === "over";

type TFn = (key: string, params?: Record<string, string | number>) => string;

export interface TopPick {
  id: string;
  game: NHLGame;
  /** Équipe sur laquelle porte le pari ; `null` pour un pari sur le match entier. */
  teamAbbr: string | null;
  label: string;
  /** Entier affiché — le même arrondi que la page du match. */
  pct: number;
  /** Valeur exacte, pour départager deux lignes au même entier. */
  exact: number;
  mlProps: MLProps;
  leg: BetLeg;
}

/** Les questions à poser au modèle pour ce marché, une par camp (ou une seule). */
function candidates(m: TopMarket, line: number, home: string, away: string, gameId: string) {
  const side = (isHome: boolean, propType: string, l?: number, selection?: string): MLProps => ({
    type: "game", gameId, isHome, propType, line: l, selection,
    subjectId: isHome ? home : away, opponentId: isHome ? away : home,
  });
  switch (m) {
    case "winner": return [
      { team: home, idPart: "ml-home", props: side(true, "moneyline") },
      { team: away, idPart: "ml-away", props: side(false, "moneyline") },
    ];
    case "minus": return [
      { team: home, idPart: "pl-home", props: side(true, "puck_line", -1.5) },
      { team: away, idPart: "pl-away", props: side(false, "puck_line", -1.5) },
    ];
    // « +1.5 » = l'adversaire ne couvre PAS −1.5 : même déclaration que la
    // tuile du serveur (`nhlPredictions.ts`), c'est elle que lit le règlement.
    case "plus": return [
      { team: home, idPart: "pl-home-p", props: side(false, "puck_line", -1.5, "no") },
      { team: away, idPart: "pl-away-p", props: side(true, "puck_line", -1.5, "no") },
    ];
    case "under": return [{ team: null, idPart: `u${line}`, props: side(true, "total_goals_under", line) }];
    case "over":  return [{ team: null, idPart: `o${line}`, props: side(true, "total_goals_over", line) }];
    case "btts":  return [{ team: null, idPart: "btts", props: side(true, "both_teams_score", undefined, "yes") }];
    case "ot":    return [{ team: null, idPart: "ot", props: side(true, "game_to_ot", undefined, "yes") }];
  }
}

function labelOf(m: TopMarket, team: string | null, line: string, t: TFn): string {
  switch (m) {
    case "winner": return t("bb.teamWin", { abbr: team ?? "" });
    case "minus":  return t("bb.puckLine", { abbr: team ?? "" });
    case "plus":   return t("top.plusLabel", { abbr: team ?? "" });
    case "under":  return t("bb.under", { line });
    case "over":   return t("bb.over", { line });
    case "btts":   return t("top.bttsLabel");
    case "ot":     return t("top.otLabel");
  }
}

/** « 6,5 » en français, « 6.5 » en anglais. */
export const formatLine = (line: number, lang: string): string =>
  lang === "fr" ? String(line).replace(".", ",") : String(line);

export function buildTopPicks({ games, probs, market, line, lang, t, context }: {
  games: NHLGame[];
  probs: Record<string, MarketProbs | null | undefined>;
  market: TopMarket;
  line: number;
  lang: string;
  t: TFn;
  /** « MTL @ TOR · ven. · 19:00 » — sert à la ligne et au coupon. */
  context: (g: NHLGame) => string;
}): TopPick[] {
  const out: TopPick[] = [];
  for (const g of games) {
    const p = probs[g.id];
    if (!p) continue;
    const home = g.homeTeam.abbreviation.toUpperCase();
    const away = g.awayTeam.abbreviation.toUpperCase();
    const cands = candidates(market, line, home, away, g.id)
      .map((c) => ({ ...c, exact: p[mlBundleKey(c.props.propType!, c.props.line, c.props.selection, c.props.isHome !== false)] }))
      .filter((c): c is typeof c & { exact: number } => typeof c.exact === "number" && Number.isFinite(c.exact));
    if (cands.length === 0) continue;
    // À égalité, le domicile (premier de la liste).
    const best = cands.reduce((a, b) => (b.exact > a.exact ? b : a));
    // Vainqueur : le visiteur est le complément du domicile, comme sur la page
    // du match — deux arrondis séparés y afficheraient 49 % + 52 %.
    const homeWin = p[mlBundleKey("moneyline", null, null, true)];
    const pct = market === "winner" && best.team === away && typeof homeWin === "number"
      ? 100 - Math.round(homeWin)
      : Math.round(best.exact);

    const label = labelOf(market, best.team, formatLine(line, lang), t);
    const { marketType, selectionValue } = settlementFields(best.props);
    // `bb-…-ml-home`, `bb-…-pl-home` : les identifiants de « Meilleurs paris »
    // (bestBets.service.ts) — le même pari ajouté là-bas est déjà coché ici.
    const id = `bb-${g.id}-${best.idPart}`;
    out.push({
      id, game: g, teamAbbr: best.team, label, pct, exact: best.exact, mlProps: best.props,
      leg: {
        id,
        marketType: marketType as BetLeg["marketType"],
        marketLabel: t(`market.${marketType}`),
        subjectType: "game",
        subjectId: best.props.subjectId,
        subjectName: `${away} @ ${home}`,
        subjectLogo: best.team ? nhlLogoUrl(best.team) : "",
        selection: label,
        selectionShort: market === "plus" ? `${best.team} +1.5` : label.slice(0, 14),
        probability: pct,
        line: best.props.line,
        gameInfo: context(g),
        addedAt: new Date().toISOString(),
        gameId: g.id,
        selectionValue,
        opponentId: best.props.opponentId,
        isHome: best.props.isHome,
      },
    });
  }
  return out.sort((a, b) => b.pct - a.pct || b.exact - a.exact);
}
