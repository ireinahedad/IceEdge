/**
 * TeamCharts.tsx
 *
 * Extrait de ChartPage.tsx le 2026-08-10 (3106 lignes → 11 fichiers).
 * Découpage mécanique : le corps du code est identique à l'original,
 * seuls les imports et les mots-clés `export` ont été ajoutés.
 */

import { Link, useNavigate } from "react-router";
import { useEffect, useState } from "react";
import { useSport } from "../../context/SportContext";
import { useI18n } from "../../i18n";
import { nhlLogoUrl } from "../../data/teamEmoji";
import { nhlApiService } from "../../services/nhlApiService";
import type { NHLGame } from "../../types/bet";
import type { TeamPlayerSeasons, PlayerSeasons, PlayerSeasonStat, TeamOpponentSplits, TeamSeasonOfficial } from "../../services/nhlApiService";
import type { NHLTeamInfo } from "../../types/bet";
import { CardsSkeleton, ChartMessage, DivisionTag, RowsSkeleton, SortHead, StatsColumns, TeamSelect } from "./ChartControls";
import { SectionHeader, SegmentedControl } from "../../ui";
import { COMPARE_B_COLOR, PieBreakdowns, PlayerLineChart, TeamStatsTable, TeamTrendsTable } from "./ChartVisuals";
import { buildGoalieMetrics, buildSkaterMetrics } from "./chartsMetrics";
import { BG_CARD, BG_CELL, PosFilter, SortCol, SortDir, View, currentSeasonId, seasonLabel, selectCls } from "./chartsTheme";
import { formatRecord, useTeamRecords } from "./teamSpace";

/* ── 10 derniers matchs (2026-12-09, demande du user) ─────────────────────
 * Section repliable et compacte, sous la carte du club (téléphone et ordinateur).
 * Repliée par défaut : l'en-tête garde la fiche des 10 matchs et une pastille
 * par match (V vert, DP jaune, D rouge), du plus ancien au plus récent.
 *
 * Aucune nouvelle route : `/games/past` en portée « mois » (un seul calendrier
 * de club côté serveur, en cache). Le mois en cours et le précédent partent
 * ensemble ; s'il manque des matchs (début de mois après une pause), un
 * troisième mois, sans remonter avant septembre (début de la saison).
 * Les matchs préparatoires sont écartés.
 */
const LAST_N = 10;

function monthsBack(n: number): string[] {
  const d = new Date();
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

function TeamLastGames({ teamId }: { teamId: string }) {
  const { t, lang } = useI18n();
  const locale = lang === "fr" ? "fr-FR" : "en-US";
  const abbr = teamId.toUpperCase();
  const [open, setOpen] = useState(false);
  const [games, setGames] = useState<NHLGame[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    const season = String(currentSeasonId);
    const seasonStart = `${season.slice(0, 4)}-09`;
    const months = monthsBack(3).filter((m) => m >= seasonStart);
    const fetchMonth = (month: string) =>
      nhlApiService
        .getPastGames({ season, scope: "month", team: abbr, month }, ctrl.signal)
        .then((p) => p.games.filter((g) => g.gameType !== "preseason"));
    const newest = (list: NHLGame[]) =>
      [...new Map(list.map((g) => [g.id, g] as const)).values()]
        .sort((a, b) => (b.startTimeUTC ?? b.gameDate).localeCompare(a.startTimeUTC ?? a.gameDate))
        .slice(0, LAST_N);
    setGames(null);
    setError(false);
    (async () => {
      let list = (await Promise.all(months.slice(0, 2).map(fetchMonth))).flat();
      if (list.length < LAST_N && months[2]) list = list.concat(await fetchMonth(months[2]));
      return newest(list);
    })()
      .then((g) => { if (!ctrl.signal.aborted) setGames(g); })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        console.error("TeamLastGames load error", e);
        setError(true);
      });
    return () => ctrl.abort();
  }, [abbr]);

  type Res = "W" | "OTL" | "L";
  const rows = (games ?? []).map((g) => {
    const home = g.homeTeam.abbreviation.toUpperCase() === abbr;
    const us = (home ? g.homeTeam.score : g.awayTeam.score) ?? 0;
    const them = (home ? g.awayTeam.score : g.homeTeam.score) ?? 0;
    const extra = g.lastPeriodType === "OT" || g.lastPeriodType === "SO" ? g.lastPeriodType : null;
    const res: Res = us > them ? "W" : extra ? "OTL" : "L";
    return { g, home, us, them, extra, res, opp: home ? g.awayTeam : g.homeTeam };
  });
  const resCls: Record<Res, string> = { W: "bg-ok", OTL: "bg-warn", L: "bg-danger" };
  const resText: Record<Res, string> = { W: "text-ok", OTL: "text-warn", L: "text-danger" };
  const resLetter: Record<Res, string> = {
    W: t("chart.l10.w"), OTL: t("chart.l10.otl"), L: t("chart.l10.l"),
  };
  const w = rows.filter((r) => r.res === "W").length;
  const otl = rows.filter((r) => r.res === "OTL").length;
  const record = `${w}-${rows.length - w - otl}-${otl}`;
  const dayLabel = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <section className="rounded-xl border border-line-strong px-3" style={{ background: BG_CARD }}>
      <SectionHeader
        as="h2"
        className="mb-0! [&_h2]:text-label"
        title={t("chart.l10.title")}
        collapsible={{ collapsed: !open, onToggle: () => setOpen((o) => !o), showLabel: t("home.show"), hideLabel: t("home.hide") }}
        actions={rows.length > 0 ? (
          <>
            {/* Plus ancien → plus récent, de gauche à droite (lecture d'une série). */}
            <span className="flex items-center gap-[3px]" aria-hidden>
              {[...rows].reverse().map((r) => (
                <span key={r.g.id} className={`w-2 h-2 rounded-full ${resCls[r.res]}`} />
              ))}
            </span>
            <span className="text-label font-bold text-fg tabular-nums" title={t("chart.recordLegend")}>
              {record}
            </span>
          </>
        ) : null}
      />
      {open && (
        games == null && !error ? (
          <RowsSkeleton count={3} />
        ) : error ? (
          <p className="pb-2 text-caption text-fg-3">{t("chart.noData")}</p>
        ) : rows.length === 0 ? (
          <p className="pb-2 text-caption text-fg-3">{t("chart.l10.none")}</p>
        ) : (
          <ul className="pb-1 -mx-1.5 text-label">
            {rows.map(({ g, home, us, them, extra, res, opp }) => (
              <li key={g.id} className="border-t border-line first:border-t-0">
                <Link
                  to={`/stats/chart/game/${g.id}`}
                  state={{ fromTeam: teamId.toLowerCase() }}
                  className="flex items-center gap-2.5 px-1.5 py-1 rounded-md hover:bg-surface transition-colors"
                >
                  <span className="w-14 shrink-0 text-caption text-fg-3 tabular-nums">{dayLabel(g.gameDate)}</span>
                  <span className="flex-1 min-w-0 flex items-center gap-1.5">
                    <span className="text-fg-3 text-caption w-4 shrink-0 text-center">{home ? t("chart.l10.vs") : "@"}</span>
                    <img src={nhlLogoUrl(opp.abbreviation)} alt="" className="w-4 h-4 object-contain shrink-0" />
                    <span className="text-fg font-medium">{opp.abbreviation}</span>
                    <span className="text-fg-3 text-caption truncate hidden sm:inline">{opp.name}</span>
                  </span>
                  <span className={`w-8 shrink-0 text-right font-bold ${resText[res]}`}>{resLetter[res]}</span>
                  <span className="w-[4.5rem] shrink-0 text-right text-fg font-semibold tabular-nums whitespace-nowrap">
                    {us}-{them}
                    {extra && <span className="ml-1 text-caption text-fg-3 font-medium">{extra === "OT" ? t("chart.gm.ot") : t("chart.gm.so")}</span>}
                  </span>
                  <span className="text-fg-3" aria-hidden>›</span>
                </Link>
              </li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}

export function TeamCharts({ teamId }: { teamId?: string }) {
  const { t } = useI18n();
  const { theme } = useSport();
  const navigate = useNavigate();
  const accent = theme.accent;

  const [playerSeasons, setPlayerSeasons] = useState<TeamPlayerSeasons | null>(null);
  const [teams, setTeams] = useState<NHLTeamInfo[]>([]);
  const [loading, setLoading] = useState<boolean>(!!teamId);
  const [error, setError] = useState(false);

  const [view, setView] = useState<View>("skater");
  const [season, setSeason] = useState<number | null>(null);
  const [metricKey, setMetricKey] = useState<string>("points");
  const [posFilter, setPosFilter] = useState<PosFilter>("all");
  const [sortCol, setSortCol] = useState<SortCol>("total");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const [splits, setSplits] = useState<TeamOpponentSplits | null>(null);
  const [splitsLoading, setSplitsLoading] = useState(false);
  const [teamSeason, setTeamSeason] = useState<TeamSeasonOfficial | null>(null);
  // Fiche V-D-DP de la saison en cours, sous le nom du club (2026-09-29).
  const records = useTeamRecords();

  // Team list (for the picker + opponent dropdown) — fetched once.
  useEffect(() => {
    let alive = true;
    nhlApiService.getAllTeams().then((tm) => { if (alive) setTeams(tm); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Player-season history (drives the year dropdown) — only when a team is chosen.
  useEffect(() => {
    if (!teamId) { setPlayerSeasons(null); setSeason(null); setLoading(false); setError(false); return; }
    let alive = true;
    setLoading(true);
    setError(false);
    nhlApiService
      .getTeamPlayerSeasons(teamId)
      .then((ps) => { if (!alive) return; setPlayerSeasons(ps); setSeason(ps.seasonIds[0] ?? null); })
      .catch((e) => { console.error("TeamCharts load error", e); if (alive) setError(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [teamId]);

  // Official team stats (fast) — lets the stats tables render first.
  useEffect(() => {
    if (!teamId || season == null) { setTeamSeason(null); return; }
    let alive = true;
    setTeamSeason(null);
    nhlApiService.getTeamSeasonOfficial(teamId, season).then((ts) => { if (alive) setTeamSeason(ts); }).catch(() => {});
    return () => { alive = false; };
  }, [teamId, season]);

  // Opponent splits + per-game series (slow: one game-log call per player) —
  // fetched separately so the graphs load AFTER the stats are already on screen.
  useEffect(() => {
    if (!teamId || season == null) { setSplits(null); setSplitsLoading(false); return; }
    let alive = true;
    setSplits(null);
    setSplitsLoading(true);
    nhlApiService
      .getTeamOpponentSplits(teamId, season)
      .then((sp) => { if (alive) setSplits(sp); })
      .catch(() => { if (alive) setSplits(null); })
      .finally(() => { if (alive) setSplitsLoading(false); });
    return () => { alive = false; };
  }, [teamId, season]);

  const info = teams.find((x) => x.abbreviation?.toLowerCase() === (teamId ?? "").toLowerCase());
  const abbr = (playerSeasons?.teamAbbr ?? teamId ?? "").toUpperCase();
  const teamName = info?.name ?? playerSeasons?.teamAbbr ?? (teamId ? teamId.toUpperCase() : "");

  const skaterMetrics = buildSkaterMetrics(t);
  const goalieMetrics = buildGoalieMetrics(t);

  const metrics = view === "skater" ? skaterMetrics : goalieMetrics;
  const metric = metrics.find((m) => m.key === metricKey) ?? metrics[0];

  const allPlayers: PlayerSeasons[] =
    (view === "skater" ? playerSeasons?.skaters : playerSeasons?.goalies) ?? [];
  const splitGroup = (view === "skater" ? splits?.skaters : splits?.goalies) ?? [];

  const teamOptions = [...teams].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  // Filter (position) → build sortable rows → sort.
  const filtered = allPlayers.filter((p) => {
    if (view !== "skater" || posFilter === "all") return true;
    const def = p.position === "D";
    return posFilter === "defense" ? def : !def;
  });

  type Row = { p: PlayerSeasons; s: PlayerSeasonStat };
  const rows: Row[] = filtered
    .map((p) => ({ p, s: p.seasons.find((x) => x.seasonId === season) }))
    .filter((r): r is Row => !!r.s);

  const sortVal = (r: Row): number | string | null => {
    if (sortCol === "name") return r.p.name;
    if (sortCol === "total") return metric.totalNum(r.s);
    return metric.avgNum(r.s);
  };
  rows.sort((a, b) => {
    const va = sortVal(a);
    const vb = sortVal(b);
    if (typeof va === "string" || typeof vb === "string") {
      const cmp = String(va ?? "").localeCompare(String(vb ?? ""));
      return sortDir === "asc" ? cmp : -cmp;
    }
    if (va == null && vb == null) return 0;
    if (va == null) return 1; // nulls last
    if (vb == null) return -1;
    return sortDir === "asc" ? va - vb : vb - va;
  });

  const toggleSort = (col: SortCol) => {
    if (col === sortCol) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortCol(col);
      setSortDir(col === "name" ? "asc" : "desc");
    }
  };

  // Line-chart inputs: per-game series keyed by player id, and the top-8 players
  // (by the selected metric) among the currently filtered set.
  const LINE_CAP = 8;
  const seriesById = new Map(splitGroup.map((p) => [p.id, p.series] as const));
  const chartPlayers = [...rows]
    .sort((a, b) => (metric.totalNum(b.s) ?? -Infinity) - (metric.totalNum(a.s) ?? -Infinity))
    .slice(0, LINE_CAP)
    .map((r) => ({ id: r.p.id, name: r.p.name }));

  return (
    <div className="flex flex-col gap-4">
      {/* Team hero + team picker */}
      <div
        className="rounded-2xl border border-line-strong p-4 flex items-center gap-3"
        style={{ background: BG_CARD }}
      >
        {teamId ? (
          <>
            <img src={nhlLogoUrl(abbr)} alt={teamName} className="w-12 h-12 object-contain" />
            <div className="flex-1 min-w-0">
              {/* Le nom passe à la ligne au lieu d'être coupé (2026-12-06). */}
              <p className="text-fg font-bold text-base leading-tight">{teamName}</p>
              <p className="text-fg-3 text-label flex items-center gap-1.5">
                <DivisionTag abbr={abbr} />
                <span className="truncate">{t("chart.last6")}</span>
              </p>
              <p className="text-label mt-0.5 leading-snug">
                <span className="text-fg-3">{t("chart.recordSeason", { season: seasonLabel(currentSeasonId) })} </span>
                <span className="text-fg font-bold tabular-nums whitespace-nowrap">{formatRecord(records, abbr)}</span>
                <span className="text-fg-3 ml-1">{t("chart.recordLegend")}</span>
              </p>
            </div>
          </>
        ) : (
          <div className="flex-1 min-w-0">
            <p className="text-fg font-bold text-base">{t("chart.title")}</p>
            <p className="text-fg-3 text-label">{t("chart.noTeam")}</p>
          </div>
        )}
        {/* « Toutes les équipes » retiré le 2026-12-06 : le retour de l'en-tête
            y mène déjà. Le sélecteur reste : il change de club sur place. */}
        <div className="flex flex-col gap-1.5 shrink-0">
          <TeamSelect
            value={teamId ? teamId.toLowerCase() : ""}
            onChange={(abbr) => navigate(abbr ? `/stats/chart/team/${abbr}` : "/stats/chart/team")}
            teams={teamOptions}
            className="w-24"
          />
        </div>
      </div>

      {/* 10 derniers matchs — sous la carte du club (2026-12-09). */}
      {teamId && <TeamLastGames teamId={teamId} />}

      {/* Vers la comparaison équipe-équipe, ce club déjà posé à gauche (2026-09-29).
          Pleine largeur sous la carte : dans la colonne des sélecteurs, son
          libellé écrasait le nom. Remplace l'ancienne colonne « Comparer ». */}
      <Link
        to={`/stats/chart/compare-teams${teamId ? `?a=${teamId.toLowerCase()}` : ""}`}
        className={`${selectCls} w-full py-2 text-center`}
        style={{ background: BG_CELL, color: COMPARE_B_COLOR, borderColor: COMPARE_B_COLOR + "66" }}
      >
        {t("chart.compare.ctaTeam")}
      </Link>

      {!teamId ? (
        <ChartMessage large>{t("chart.choosePrompt")}</ChartMessage>
      ) : loading ? (
        <CardsSkeleton />
      ) : error || !playerSeasons ? (
        <ChartMessage>{t("chart.noData")}</ChartMessage>
      ) : (
        <>
          {/* Saison — elle pilote les tables d'équipe ET celle des joueurs.
              Patineurs/Gardiens et la position ne touchent que les joueurs :
              ils vivent dans la carte « Stats des joueurs », au-dessus des
              puces de métrique (demande du 2026-09-25). */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={season ?? ""}
              onChange={(e) => setSeason(Number(e.target.value))}
              className={selectCls}
              style={{ background: BG_CELL, color: "var(--ui-fg-2)" }}
              aria-label={t("chart.season")}
            >
              {playerSeasons.seasonIds.map((id) => (
                <option key={id} value={id}>
                  {seasonLabel(id)}
                </option>
              ))}
            </select>
          </div>

          {/* Diagrammes à gauche, tableaux à droite sur ordinateur (décision du
              user, 2026-12-06) ; sur téléphone, les tableaux d'abord, comme avant. */}
          <StatsColumns
            tables={<>
              {/* ── Team Stats table (per-game counting stats) ── */}
              <TeamStatsTable
                title={t("chart.teamStats")}
                teamSeason={teamSeason}
                accent={accent}
                t={t}
              />

              {/* ── Team Trends table (rate + record stats) ── */}
              <TeamTrendsTable
                title={t("chart.teamTrends")}
                teamSeason={teamSeason}
                accent={accent}
                t={t}
              />

              {/* ── Player Stats table (below the team tables) ── */}
              <div className="rounded-2xl border border-line-strong overflow-hidden" style={{ background: BG_CARD }}>
                <div className="px-4 pt-3 pb-2 border-b border-line">
                  <h2 className="text-fg text-sm font-semibold mb-2">{t("chart.playerStats")}</h2>
                  {/* Patineurs / Gardiens, posé AU-DESSUS des puces de métrique :
                      c'est lui qui décide quelles puces existent. */}
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <SegmentedControl<View>
                      label={t("chart.playerStats")}
                      size="md"
                      value={view}
                      onChange={setView}
                      options={[
                        { value: "skater", label: t("chart.skaters") },
                        { value: "goalie", label: t("chart.goalies") },
                      ]}
                    />
                    {view === "skater" && (
                      <select
                        value={posFilter}
                        onChange={(e) => setPosFilter(e.target.value as PosFilter)}
                        className={selectCls}
                        style={{ background: BG_CELL, color: posFilter === "all" ? "var(--ui-fg-3)" : accent }}
                        aria-label={t("chart.position")}
                      >
                        <option value="all">{t("chart.pos.all")}</option>
                        <option value="forwards">{t("chart.pos.forwards")}</option>
                        <option value="defense">{t("chart.pos.defense")}</option>
                      </select>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {metrics.map((m) => {
                      const active = m.key === metric.key;
                      return (
                        <button
                          key={m.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setMetricKey(m.key)}
                          className="px-3 py-1 rounded-full text-caption font-semibold transition-colors"
                          style={
                            active
                              ? { background: accent + "22", color: accent, border: `1px solid ${accent}66` }
                              : { background: BG_CELL, color: "var(--ui-fg-3)", border: "1px solid transparent" }
                          }
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-label">
                    <thead>
                      <tr className="text-fg-3">
                        <th className="px-4 py-2 sticky left-0 z-10" style={{ background: BG_CARD }}>
                          <SortHead label={t("chart.player")} align="left" active={sortCol === "name"} dir={sortDir} onClick={() => toggleSort("name")} accent={accent} />
                        </th>
                        <th className="px-3 py-2 whitespace-nowrap">
                          <SortHead label={metric.label} active={sortCol === "total"} dir={sortDir} onClick={() => toggleSort("total")} accent={accent} />
                        </th>
                        <th className="px-3 py-2 whitespace-nowrap">
                          <SortHead label={t("chart.col.perGame")} active={sortCol === "avg"} dir={sortDir} onClick={() => toggleSort("avg")} accent={accent} />
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ p, s }) => (
                        <tr key={p.id} className="border-t border-line hover:bg-surface transition-colors">
                          <td className="p-0 sticky left-0 z-10 whitespace-nowrap" style={{ background: BG_CARD }}>
                            {/* On est chez un club : sa fiche joueur reste chez lui
                                (`?player=`), pour garder ses onglets et un retour
                                qui remonte au club. Sans club, la fiche ligue.
                                Un lien depuis le 2026-12-06 (ligne cliquable avant). */}
                            <Link
                              to={teamId
                                ? `/stats/chart/team/${teamId.toLowerCase()}/players?player=${p.id}`
                                : `/stats/chart/player/${p.id}`}
                              className="block min-w-full w-max px-4 py-2.5"
                            >
                              <span className="text-fg font-medium">{p.name}</span>
                              <span className="text-fg-3 ml-1.5">{p.position}</span>
                              <span className="text-fg-3 ml-1.5" aria-hidden>›</span>
                            </Link>
                          </td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-fg">{metric.total(s)}</td>
                          <td className="px-3 py-2.5 text-center tabular-nums text-fg-2">{metric.avg(s)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>}
            charts={<>
              {/* ── Player line chart — loads after the stats tables ── */}
              {splitsLoading ? (
                <div className="rounded-2xl border border-line-strong p-4" style={{ background: BG_CARD }}>
                  <div className="h-4 w-40 rounded animate-pulse mb-3" style={{ background: BG_CELL }} />
                  <div className="h-[240px] rounded-xl animate-pulse" style={{ background: BG_CELL }} />
                </div>
              ) : (
                <PlayerLineChart
                  players={chartPlayers}
                  seriesById={seriesById}
                  metric={metric}
                  title={`${metric.label} ${t("chart.byGame")}`}
                  note={t("chart.cumNote", { n: chartPlayers.length })}
                />
              )}

              {/* ── Pie breakdowns (under everything) ── */}
              <PieBreakdowns
                title={t("chart.breakdowns")}
                teamSeason={teamSeason}
                skaters={playerSeasons.skaters}
                season={season}
                accent={accent}
                t={t}
              />
            </>}
          />
        </>
      )}
    </div>
  );
}
