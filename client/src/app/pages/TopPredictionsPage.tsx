/**
 * TopPredictionsPage.tsx — `/stats/top`, « Top prédictions » (2026-12-17).
 *
 * Demande du user : choisir un marché (« moins de 6,5 buts », « vainqueur »…)
 * et voir les matchs de ce soir, ou jusqu'à deux jours plus tard, classés du
 * plus au moins probable. Ouverte par le bouton « Top prédictions » de la vue
 * Matchs des onglets Prédiction et Stats.
 *
 * Décisions du user (2026-12-17) : gratuite et sans compte ; marchés de MATCH
 * seulement (pas de joueurs).
 *
 * Les pourcentages sont ceux du modèle ML — exactement ceux de la page du match
 * (même paquet, voir `GET /predict/game-markets`). Le prix est celui du livre
 * quand il cote ce pari, sinon la cote équitable, en gris, comme ailleurs.
 *
 * Marché, ligne et période vivent dans l'URL (`?market=under&line=6.5&days=2`) :
 * un classement se partage, et revenir d'un match le retrouve.
 */
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Check, Plus } from "lucide-react";
import { BottomNav } from "../components/BottomNav";
import { BookPricePill, FairOddsPill } from "../components/BookPricePill";
import { ErrorState } from "../components/ErrorState";
import { TwinModeBadge } from "../components/TwinMode";
import { useBet } from "../context/BetContext";
import { minOddsFromPct, useBookmaker } from "../context/BookmakerContext";
import { etDay, weekdayShort } from "../data/gameDay";
import { nhlLogoUrl } from "../data/teamEmoji";
import { useI18n } from "../i18n";
import { loadGameOdds, priceForBet, type OddsTable } from "../services/gameOdds";
import { fetchGameMarkets, type MarketProbs } from "../services/mlSummary";
import { nhlApiService } from "../services/nhlApiService";
import type { NHLGame } from "../types/bet";
import { Button, Card, CardAction, ChipTabs, EmptyState, IconButton, PageHeader, SegmentedControl } from "../ui";
import {
  TOP_MARKETS, TOTAL_LINES, buildTopPicks, defaultLine, formatLine, hasLine, type TopMarket, type TopPick,
} from "./prediction/topPicks";

/** Dernier jour inclus : 0 = ce soir, 1 = + demain, 2 = + après-demain. */
type Days = "0" | "1" | "2";
const DAYS: Days[] = ["0", "1", "2"];

/** Encore pariable : pas commencé. L'heure compte aussi, le statut est en cache. */
function isUpcoming(g: NHLGame, now: number): boolean {
  if (g.status === "live" || g.status === "final") return false;
  const start = g.startTimeUTC ? Date.parse(g.startTimeUTC) : NaN;
  return !Number.isFinite(start) || start > now;
}

function PickRow({ pick, rank, context, price }: {
  pick: TopPick; rank: number; context: string; price: number | undefined;
}) {
  const { t } = useI18n();
  const { addLeg, removeLeg, hasLeg } = useBet();
  const inSlip = hasLeg(pick.id);
  const matchup = `${pick.game.awayTeam.abbreviation} @ ${pick.game.homeTeam.abbreviation}`;
  const logos = pick.teamAbbr ? [pick.teamAbbr] : [pick.game.awayTeam.abbreviation, pick.game.homeTeam.abbreviation];
  return (
    <Card as="li" padding="sm" to={`/stats/prediction/game/${pick.game.id}`} label={`${t("home.openGame", { matchup })} (${pick.label}, ${pick.pct} %)`}>
      <div className="flex items-center gap-3">
        <span className="w-5 shrink-0 text-center text-label font-bold text-fg-3 tabular-nums">{rank}</span>
        <span className="w-10 shrink-0 flex items-center justify-center -space-x-2">
          {logos.map((a) => (
            <img key={a} src={nhlLogoUrl(a)} alt="" className={`${logos.length > 1 ? "w-6 h-6" : "w-8 h-8"} object-contain`} />
          ))}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-fg text-body font-semibold leading-tight">{pick.label}</p>
          <p className="text-fg-3 text-caption mt-0.5">{context}</p>
        </div>
        <div className="shrink-0 flex flex-col items-end gap-0.5">
          <span className="text-ml text-emphasis font-bold tabular-nums leading-tight">{pick.pct} %</span>
          {price != null ? (
            <CardAction>
              <BookPricePill price={price} ticket={{
                match: matchup, when: context.split(" · ").slice(1).join(" · "),
                market: pick.leg.marketLabel, selection: pick.label, minOdds: minOddsFromPct(pick.pct),
              }} />
            </CardAction>
          ) : (
            <FairOddsPill pct={pick.pct} title={t("home.oddsFairHint")} />
          )}
        </div>
        <CardAction>
          <IconButton
            variant="action"
            pressed={inSlip}
            label={t(inSlip ? "home.bbRemove" : "home.bbAdd", { label: `${pick.label} (${matchup})` })}
            icon={inSlip ? <Check size={14} strokeWidth={3} /> : <Plus size={14} strokeWidth={3} />}
            onClick={() => (inSlip ? removeLeg(pick.id) : addLeg({ ...pick.leg, addedAt: new Date().toISOString() }))}
          />
        </CardAction>
      </div>
    </Card>
  );
}

export function TopPredictionsPage() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const { bookmakerId } = useBookmaker();
  const [params, setParams] = useSearchParams();

  // Une URL tapée à la main ne peut donner que des valeurs connues.
  const market = TOP_MARKETS.find((m) => m === params.get("market")) ?? "winner";
  const line = TOTAL_LINES.find((l) => l === Number(params.get("line"))) ?? defaultLine(market);
  const days = DAYS.find((d) => d === params.get("days")) ?? "0";
  const update = (next: { market?: TopMarket; line?: number; days?: Days }) => {
    const q = new URLSearchParams(params);
    // Changer de marché repart de SA ligne habituelle.
    if (next.market) { q.set("market", next.market); q.delete("line"); }
    if (next.line != null) q.set("line", String(next.line));
    if (next.days) q.set("days", next.days);
    setParams(q, { replace: true });
  };

  const [games, setGames] = useState<NHLGame[] | null>(null);
  const [probs, setProbs] = useState<Record<string, MarketProbs | null>>({});
  const [tables, setTables] = useState<Record<string, OddsTable | null>>({});
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Un match qui commence quitte la liste, page laissée ouverte comprise.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  // Les trois jours en UNE requête ; le filtre de période ne recharge rien.
  useEffect(() => {
    let alive = true;
    setGames(null); setProbs({}); setError(null);
    nhlApiService.getGamesRange(etDay(0), etDay(2))
      .then((g) => { if (alive) setGames(g); })
      .catch((e) => { if (alive) setError(e ?? new Error("games failed")); });
    return () => { alive = false; };
  }, [reloadKey]);

  const shown = useMemo(() => {
    const last = etDay(Number(days));
    return (games ?? []).filter((g) => g.gameDate.slice(0, 10) <= last && isUpcoming(g, now));
  }, [games, days, now]);

  // Chiffres ML des seuls matchs affichés, demandés une fois par match.
  const missing = shown.filter((g) => !(g.id in probs)).map((g) => g.id).join(",");
  useEffect(() => {
    if (!missing) return;
    let alive = true;
    setError(null);
    fetchGameMarkets(missing.split(","))
      .then((r) => { if (alive) setProbs((p) => ({ ...p, ...r })); })
      .catch((e) => { if (alive) setError(e ?? new Error("markets failed")); });
    return () => { alive = false; };
  }, [missing]);

  // Prix du livre : le flux de la ligue, partagé et en cache (`fetchHockeyOdds`).
  // Sans abréviations : pas de marchés supplémentaires, facturés par match.
  useEffect(() => {
    if (!games?.length) return;
    let alive = true;
    Promise.all(games.map(async (g) =>
      [g.id, (await loadGameOdds(g.homeTeam.name, g.awayTeam.name, bookmakerId)).table] as const))
      .then((r) => { if (alive) setTables(Object.fromEntries(r)); })
      .catch(() => { /* sans prix : la cote équitable s'affiche */ });
    return () => { alive = false; };
  }, [games, bookmakerId]);

  const contextOf = useMemo(() => (g: NHLGame) =>
    [`${g.awayTeam.abbreviation} @ ${g.homeTeam.abbreviation}`, weekdayShort(g.gameDate, lang), g.startTime && `${g.startTime} ${t("common.et")}`].filter(Boolean).join(" · "),
    // `t` suit `lang`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang]);
  const picks = useMemo(
    () => buildTopPicks({ games: shown, probs, market, line, lang, t, context: contextOf }),
    // `t` suit `lang`, déjà porté par `contextOf`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown, probs, market, line, lang, contextOf],
  );
  const priceOf = (p: TopPick) => priceForBet(tables[p.game.id] ?? null, p.mlProps, {
    [p.game.homeTeam.abbreviation.toUpperCase()]: p.game.homeTeam.name,
    [p.game.awayTeam.abbreviation.toUpperCase()]: p.game.awayTeam.name,
  });

  // Retour : la page d'avant, sinon l'onglet Prédiction (allumé dans la barre).
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate("/stats");
  };

  const loading = games === null || missing !== "";
  const unpriced = shown.length - picks.length;

  return (
    <div data-mode="prediction" className="flex flex-col min-h-screen bg-page max-w-[430px] md:max-w-5xl mx-auto w-full">
      <PageHeader
        title={t("top.title")}
        subtitle={<TwinModeBadge mode="prediction" />}
        back={{ label: t("common.back"), onClick: goBack }}
        accent="var(--ui-mode)"
      >
        <div className="flex flex-col gap-3">
          <ChipTabs
            label={t("top.marketLabel")}
            value={market}
            onChange={(m) => update({ market: m })}
            options={TOP_MARKETS.map((m) => ({ value: m, label: t(`top.m.${m}`) }))}
          />
          {hasLine(market) && (
            <SegmentedControl
              fullWidth
              size="md"
              label={t("top.lineLabel")}
              value={String(line)}
              onChange={(l) => update({ line: Number(l) })}
              options={TOTAL_LINES.map((l) => ({ value: String(l), label: formatLine(l, lang) }))}
            />
          )}
          <SegmentedControl
            fullWidth
            size="md"
            label={t("top.daysLabel")}
            value={days}
            onChange={(d) => update({ days: d })}
            options={DAYS.map((d) => ({ value: d, label: t(`top.days.${d}`) }))}
          />
        </div>
      </PageHeader>

      <main className="flex-1 px-4 pt-3 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
        <p className="mb-3 text-caption text-fg-3">{t("top.explain")}</p>
        {error ? (
          <ErrorState error={error} onRetry={() => setReloadKey((k) => k + 1)} />
        ) : loading ? (
          <div className="grid gap-2 lg:grid-cols-2" aria-busy="true">
            {[1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="h-16 icy-tile rounded-2xl animate-pulse" />)}
          </div>
        ) : shown.length === 0 ? (
          <EmptyState
            message={t(days === "2" ? "top.noGames" : "top.noGamesTonight")}
            action={days === "2"
              ? <Button variant="secondary" size="sm" to="/schedule">{t("home.calendarLink")}</Button>
              : <Button variant="secondary" size="sm" onClick={() => update({ days: "2" })}>{t("top.widen")}</Button>}
          />
        ) : picks.length === 0 ? (
          <EmptyState
            message={t("home.aiUnavailable")}
            action={<Button variant="secondary" size="sm" onClick={() => setReloadKey((k) => k + 1)}>{t("common.retry")}</Button>}
          />
        ) : (
          <>
            <ol aria-label={t(`top.m.${market}`)} className="grid gap-2 lg:grid-cols-2">
              {picks.map((p, i) => (
                <PickRow key={p.id} pick={p} rank={i + 1} context={contextOf(p.game)} price={priceOf(p)} />
              ))}
            </ol>
            {unpriced > 0 && (
              <p className="mt-3 text-caption text-fg-3">{t(unpriced === 1 ? "top.missingOne" : "top.missingMany", { n: unpriced })}</p>
            )}
          </>
        )}
      </main>

      <BottomNav />
    </div>
  );
}
