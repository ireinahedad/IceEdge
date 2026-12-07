/**
 * PlayerCharts.tsx
 *
 * Extrait de ChartPage.tsx le 2026-08-10 (3106 lignes → 11 fichiers).
 * Découpage mécanique : le corps du code est identique à l'original,
 * seuls les imports et les mots-clés `export` ont été ajoutés.
 */

import { Link, useNavigate } from "react-router";
import { useEffect, useState, useRef } from "react";
import { useSport } from "../../context/SportContext";
import { useI18n } from "../../i18n";
import { nhlLogoUrl } from "../../data/teamEmoji";
import { nhlApiService } from "../../services/nhlApiService";
import type { TeamPlayerSeasons } from "../../services/nhlApiService";
import type { NHLTeamInfo } from "../../types/bet";
import { FactorPie } from "../../components/FactorPie";
import { CardsSkeleton, ChartMessage, StatsColumns, TeamSelect } from "./ChartControls";
import { useChartHeader } from "./chartHeader";
import { buildGoalieExtraMetrics, buildGoalieMetrics, buildSkaterExtraMetrics, buildSkaterMetrics } from "./chartsMetrics";
import { COMPARE_B_COLOR } from "./ChartVisuals";
import { BG_CARD, BG_CELL, int, seasonLabel, selectCls } from "./chartsTheme";

/* ── Player charts ─────────────────────────────────────────
 * Bet365-style single-player view: pick a team, then a player, and see that
 * player's current-season breakdown (Total / per-game), plus a points-share
 * pie chart. Comparing with another player happens on its own page
 * (CompareCharts.tsx), reached with the « Compare » button — the in-table
 * compare column was removed on 2026-09-29.
 *
 * `teamSpace` réutilise cette même page comme section « joueurs » de l'espace
 * d'un club (`/stats/chart/team/mtl/players`). L'équipe n'est alors plus un
 * choix mais l'espace où l'on se trouve : elle vient de l'URL, et en changer
 * fait changer d'espace. Le joueur regardé, lui, reste un choix — il vit dans
 * `?player=`, une query string plutôt qu'un segment de chemin, pour que l'URL
 * continue d'être celle du club : c'est elle qui donne à l'en-tête ses
 * couleurs et au fil d'Ariane son point de remontée.
 */
export function PlayerCharts({
  initialPlayerId,
  teamSpace,
}: {
  initialPlayerId?: string;
  teamSpace?: string;
}) {
  const { t } = useI18n();
  const { theme } = useSport();
  const navigate = useNavigate();
  const accent = theme.accent;

  const [teams, setTeams] = useState<NHLTeamInfo[]>([]);
  // DÉRIVÉE de l'URL dans l'espace d'un club : passer de Montréal à Toronto ne
  // remonte pas ce composant, un état initial resterait bloqué sur le premier.
  const scopedTeam = (teamSpace ?? "").toLowerCase();
  const [pickedTeam, setPickedTeam] = useState<string>("");
  const teamAbbr = scopedTeam || pickedTeam;
  const [playerSeasons, setPlayerSeasons] = useState<TeamPlayerSeasons | null>(null);
  const [playerId, setPlayerId] = useState<string>(initialPlayerId ?? "");
  const [season, setSeason] = useState<number | null>(null);
  const [metricKey, setMetricKey] = useState<string>("points");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState(false);

  // Team list (team picker + opponent dropdown) — fetched once.
  useEffect(() => {
    let alive = true;
    nhlApiService.getAllTeams().then((tm) => { if (alive) setTeams(tm); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Deep-link support: resolve a bare player id (e.g. from the team table) to
  // its team so the pickers populate. Runs once on mount.
  const bootRef = useRef(false);
  useEffect(() => {
    if (bootRef.current) return;
    bootRef.current = true;
    // Dans l'espace d'un club, l'équipe est déjà connue : l'aller-retour
    // serait une requête pour rien, et sa réponse écraserait l'espace courant.
    if (!initialPlayerId || scopedTeam) return;
    nhlApiService
      .getPlayer(initialPlayerId)
      .then((info) => { if (info?.teamAbbr) setPickedTeam(info.teamAbbr.toLowerCase()); })
      .catch(() => {});
  }, [initialPlayerId, scopedTeam]);

  // Roster seasons for the chosen team → drives the player + season dropdowns.
  useEffect(() => {
    if (!teamAbbr) { setPlayerSeasons(null); setSeason(null); setLoading(false); setError(false); return; }
    let alive = true;
    setLoading(true);
    setError(false);
    nhlApiService
      .getTeamPlayerSeasons(teamAbbr)
      .then((ps) => {
        if (!alive) return;
        setPlayerSeasons(ps);
        setSeason(ps.seasonIds[0] ?? null);
        // Keep the current player if they belong to this team, else default to the first.
        setPlayerId((cur) => {
          const exists = [...ps.skaters, ...ps.goalies].some((p) => p.id === cur);
          if (exists) return cur;
          const first = ps.skaters[0] ?? ps.goalies[0];
          return first ? first.id : "";
        });
      })
      .catch((e) => { console.error("PlayerCharts load error", e); if (alive) setError(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [teamAbbr]);

  // Keep the URL in sync so a chosen player is shareable / refresh-safe.
  // Dans l'espace d'un club l'URL reste CELLE DU CLUB — sinon l'en-tête
  // perdrait ses couleurs et le retour ne saurait plus où remonter.
  useEffect(() => {
    if (!playerId) return;
    navigate(
      scopedTeam
        ? `/stats/chart/team/${scopedTeam}/players?player=${playerId}`
        : `/stats/chart/player/${playerId}`,
      { replace: true },
    );
  }, [playerId, scopedTeam, navigate]);

  const skaters = playerSeasons?.skaters ?? [];
  const goalies = playerSeasons?.goalies ?? [];
  const selected = [...skaters, ...goalies].find((p) => p.id === playerId) ?? null;
  const isGoalie = !!selected && goalies.some((g) => g.id === selected.id);

  const metrics = isGoalie
    ? [...buildGoalieMetrics(t), ...buildGoalieExtraMetrics(t)]
    : [...buildSkaterMetrics(t), ...buildSkaterExtraMetrics(t)];
  const metric = metrics.find((m) => m.key === metricKey) ?? metrics[0];

  const teamOptions = [...teams].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  const abbr = (playerSeasons?.teamAbbr ?? teamAbbr ?? "").toUpperCase();

  // Selected player's current-season stat.
  const stat = selected?.seasons.find((s) => s.seasonId === season) ?? null;

  // En-tête (2026-12-06) : le nom du joueur et le lien vers sa prédiction.
  useChartHeader(selected ? {
    title: selected.name,
    predictionTo: `/stats/prediction/player/${selected.id}`,
  } : null);

  const headshot =
    selected && season != null && abbr
      ? `https://assets.nhle.com/mugs/nhl/${season}/${abbr}/${selected.id}.png`
      : "";

  return (
    <div className="flex flex-col gap-4">
      {/* Identity + team/player pickers */}
      <div
        className="rounded-2xl border border-line-strong p-4 flex items-center gap-3"
        style={{ background: BG_CARD }}
      >
        {selected ? (
          <>
            <img
              src={headshot || nhlLogoUrl(abbr)}
              alt={selected.name}
              className="w-12 h-12 rounded-full object-cover bg-black/20"
              onError={(e) => { const img = e.currentTarget as HTMLImageElement; if (img.dataset.fallback) return; img.dataset.fallback = "1"; img.src = nhlLogoUrl(abbr); /* une seule fois : si le repli échoue aussi, plus de boucle (2026-12-06) */ }}
            />
            <div className="flex-1 min-w-0">
              <p className="text-fg font-bold text-base truncate">{selected.name}</p>
              <p className="text-fg-3 text-label">
                {[selected.position, selected.number ? `#${selected.number}` : "", abbr].filter(Boolean).join(" · ")}
              </p>
            </div>
          </>
        ) : (
          <div className="flex-1 min-w-0">
            <p className="text-fg font-bold text-base">{t("chart.title")}</p>
            <p className="text-fg-3 text-label">{t("chart.choosePlayerPrompt")}</p>
          </div>
        )}
        <div className="flex flex-col gap-1.5 shrink-0">
          <TeamSelect
            value={teamAbbr}
            onChange={(next) => {
              if (!scopedTeam) { setPickedTeam(next); return; }
              navigate(next ? `/stats/chart/team/${next}/players` : "/stats/chart/all-players");
            }}
            teams={teamOptions}
          />
          <select
            value={playerId}
            onChange={(e) => setPlayerId(e.target.value)}
            disabled={!playerSeasons}
            className={selectCls}
            style={{ background: BG_CELL, color: playerId ? "var(--ui-fg-2)" : "var(--ui-fg-3)", opacity: playerSeasons ? 1 : 0.5, maxWidth: "10rem" }}
            aria-label={t("chart.player")}
          >
            <option value="">{t("chart.noPlayer")}</option>
            {skaters.length > 0 && (
              <optgroup label={t("chart.skaters")}>
                {skaters.map((p) => (
                  <option key={p.id} value={p.id}>{p.number ? `#${p.number} ` : ""}{p.name}</option>
                ))}
              </optgroup>
            )}
            {goalies.length > 0 && (
              <optgroup label={t("chart.goalies")}>
                {goalies.map((p) => (
                  <option key={p.id} value={p.id}>{p.number ? `#${p.number} ` : ""}{p.name}</option>
                ))}
              </optgroup>
            )}
          </select>
          {/* « Tous les joueurs » retiré le 2026-12-06 : le retour de l'en-tête y mène. */}
        </div>
      </div>

      {/* Vers la comparaison joueur-joueur, ce joueur déjà posé à gauche (2026-09-29).
          Pleine largeur sous la carte : dans la colonne des sélecteurs, son
          libellé écrasait le nom. Remplace l'ancienne colonne « Comparer ». */}
      <Link
        to={`/stats/chart/compare-players${playerId ? `?a=${playerId}` : ""}`}
        className={`${selectCls} w-full py-2 text-center`}
        style={{ background: BG_CELL, color: COMPARE_B_COLOR, borderColor: COMPARE_B_COLOR + "66" }}
      >
        {t("chart.compare.ctaPlayer")}
      </Link>

      {!teamAbbr ? (
        <ChartMessage large>{t("chart.choosePlayerPrompt")}</ChartMessage>
      ) : loading ? (
        <CardsSkeleton />
      ) : error || !playerSeasons ? (
        <ChartMessage>{t("chart.noData")}</ChartMessage>
      ) : !selected ? (
        <ChartMessage>{t("chart.choosePlayerPrompt")}</ChartMessage>
      ) : (
        <>
          {/* Season picker */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={season ?? ""}
              onChange={(e) => setSeason(Number(e.target.value))}
              className={selectCls}
              style={{ background: BG_CELL, color: "var(--ui-fg-2)" }}
              aria-label={t("chart.season")}
            >
              {playerSeasons.seasonIds.map((sid) => (
                <option key={sid} value={sid}>{seasonLabel(sid)}</option>
              ))}
            </select>
          </div>

          {/* Diagramme à gauche, tableau à droite sur ordinateur (2026-12-06). */}
          <StatsColumns
            tables={<>
              {/* Current-season breakdown: rows = metrics, cols = Total / per-game. */}
              <div className="rounded-2xl border border-line-strong overflow-hidden" style={{ background: BG_CARD }}>
                <div className="px-4 pt-3 pb-2 border-b border-line">
                  <h2 className="text-fg text-sm font-semibold">{t("chart.playerStats")}</h2>
                </div>
                {!stat ? (
                  <p className="px-4 py-6 text-center text-fg-3 text-sm">{t("chart.noData")}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-label">
                      <thead>
                        <tr className="text-fg-3">
                          <th className="text-left font-semibold px-4 py-2 sticky left-0 z-10" style={{ background: BG_CARD }}>
                            GP {int(stat.gp)}
                          </th>
                          <th className="font-semibold px-3 py-2 text-center">{t("chart.col.total")}</th>
                          <th className="font-semibold px-3 py-2 text-center">{t("chart.col.perGame")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {metrics.map((m) => {
                          const active = m.key === metric.key;
                          return (
                            <tr
                              key={m.key}
                              className="border-t border-line hover:bg-surface transition-colors"
                              style={active ? { background: accent + "12" } : undefined}
                            >
                              {/* Choisir la statistique : un bouton (clavier,
                                  aria-pressed) au lieu de la ligne cliquable (2026-12-06). */}
                              <td className="p-0 sticky left-0 z-10 whitespace-nowrap font-medium" style={{ background: active ? undefined : BG_CARD }}>
                                <button
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setMetricKey(m.key)}
                                  className="w-full text-left px-4 py-2.5 font-medium"
                                  style={{ color: active ? accent : "var(--ui-fg)" }}
                                >
                                  {m.label}
                                </button>
                              </td>
                              <td className="px-3 py-2.5 text-center tabular-nums text-fg">{m.total(stat)}</td>
                              <td className="px-3 py-2.5 text-center tabular-nums text-fg-2">{m.avg(stat)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {!isGoalie && (
                      <p className="px-4 py-2 border-t border-line text-fg-3 text-caption">{t("chart.mpCredit")}</p>
                    )}
                  </div>
                )}
              </div>
            </>}
            charts={!isGoalie && stat && (stat.points ?? 0) > 0 ? <>
              {/* ── Points breakdown (skaters only): share of points from goals vs assists ── */}
              {!isGoalie && stat && (stat.points ?? 0) > 0 && (
                <div className="rounded-2xl border border-line-strong p-4" style={{ background: BG_CARD }}>
                  <h2 className="text-fg text-sm font-semibold mb-3">{t("chart.pie.pointsBreakdown")}</h2>
                  <div className="rounded-xl p-3" style={{ background: BG_CELL }}>
                    <FactorPie
                      slices={[
                        { label: t("chart.m.goals"), value: stat.goals ?? 0, color: "#4ade80" },
                        { label: t("chart.m.assists"), value: stat.assists ?? 0, color: "#86d1ea" },
                      ]}
                      vertical
                      size={140}
                      thickness={20}
                      centerLabel={String(stat.points ?? 0)}
                      centerSub={t("chart.pie.pts")}
                    />
                  </div>
                </div>
              )}
            </> : null}
          />
        </>
      )}
    </div>
  );
}
