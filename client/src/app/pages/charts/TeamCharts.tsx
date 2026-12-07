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
import type { TeamPlayerSeasons, PlayerSeasons, PlayerSeasonStat, TeamOpponentSplits, TeamSeasonOfficial } from "../../services/nhlApiService";
import type { NHLTeamInfo } from "../../types/bet";
import { CardsSkeleton, ChartMessage, DivisionTag, SortHead, StatsColumns, TeamSelect } from "./ChartControls";
import { SegmentedControl } from "../../ui";
import { COMPARE_B_COLOR, PieBreakdowns, PlayerLineChart, TeamStatsTable, TeamTrendsTable } from "./ChartVisuals";
import { buildGoalieMetrics, buildSkaterMetrics } from "./chartsMetrics";
import { BG_CARD, BG_CELL, PosFilter, SortCol, SortDir, View, currentSeasonId, seasonLabel, selectCls } from "./chartsTheme";
import { formatRecord, useTeamRecords } from "./teamSpace";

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
