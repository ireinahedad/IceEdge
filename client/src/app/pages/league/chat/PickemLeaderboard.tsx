/**
 * PickemLeaderboard.tsx — classement hebdomadaire du pick'em, sous les anneaux
 * de « Votes du jour ». NEWS_CONSENSUS_PLAN.md, F3 session B.
 *
 * Replié par défaut (la section doit rester compacte) et chargé seulement à
 * l'ouverture. Semaine lundi → dimanche (heure de l'Est), 10 picks réglés
 * minimum pour être classé. Trois repères côte à côte : le modèle et
 * le choix majoritaire du public sur les MÊMES matchs, et votre propre taux.
 *
 * 2026-12-08 (lot B de la refonte de la Communauté) : `SectionHeader`
 * repliable, semaines en `SegmentedControl`, une ligne = un LIEN vers la page
 * du joueur, % du modèle en violet (`text-ml`), tokens, rien sous 11 px.
 */

import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n";
import { useAuth } from "../../../context/AuthContext";
import { fetchPickemLeaderboard, type PickemLeaderboard as Board } from "../../../services/pickemService";
import { Link } from "react-router";
import { Card, SectionHeader, SegmentedControl } from "../../../ui";
import { Trophy } from "lucide-react";

type Week = "current" | "previous";

export function PickemLeaderboard() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [week, setWeek] = useState<Week>("current");
  const [board, setBoard] = useState<Board | null | undefined>(undefined); // undefined = en cours

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setBoard(undefined);
    fetchPickemLeaderboard(week, ctrl.signal).then((b) => { if (!ctrl.signal.aborted) setBoard(b); });
    return () => ctrl.abort();
  }, [open, week, user?.id]);

  const range = (b: Board) => {
    const f = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(lang === "fr" ? "fr-CA" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
    return `${f(b.weekStart)} – ${f(b.weekEnd)}`;
  };

  return (
    <Card tone="plain" padding="sm">
      <SectionHeader
        as="h3"
        title={t("pickem.board.title")}
        icon={<Trophy size={14} className="text-warn" aria-hidden />}
        collapsible={{ collapsed: !open, onToggle: () => setOpen((v) => !v), showLabel: t("home.show"), hideLabel: t("home.hide") }}
      />

      {open && (
        <div className="flex flex-col gap-2">
          <SegmentedControl
            label={t("pickem.board.week")}
            value={week}
            onChange={setWeek}
            options={[
              { value: "current", label: t("pickem.board.thisWeek") },
              { value: "previous", label: t("pickem.board.lastWeek") },
            ]}
            size="sm"
            fullWidth
          />

          {board === undefined ? (
            <div className="h-24 rounded-xl bg-surface animate-pulse" aria-busy="true" />
          ) : board === null ? (
            <p className="text-label text-fg-2">{t("pickem.error.load")}</p>
          ) : (
            <>
              <p className="text-caption text-fg-3">{range(board)}</p>

              <div className="grid grid-cols-3 gap-1.5">
                <Chip label={t("pickem.board.model")} pct={board.model.pct} sub={`${board.model.wins}/${board.model.games}`} tone="text-ml" />
                <Chip label={t("pickem.board.crowd")} pct={board.crowd.pct} sub={`${board.crowd.wins}/${board.crowd.games}`} tone="text-warn" />
                <Chip label={t("pickem.board.you")} pct={board.me?.pct ?? null}
                      sub={board.me ? `${board.me.wins}/${board.me.picks}` : "—"} tone="text-ok" />
              </div>
              <p className="text-caption text-fg-3">{t("pickem.board.sameGames")}</p>

              {board.ranked.length === 0 ? (
                <p className="text-label text-fg-2 py-1">{t("pickem.board.empty", { min: board.minPicks })}</p>
              ) : (
                <ol className="flex flex-col">
                  {board.ranked.slice(0, 10).map((r) => {
                    const me = r.userId === user?.id;
                    return (
                      <li key={r.userId} className="border-b border-line last:border-0">
                        <Link
                          to={`/player/${r.userId}`}
                          aria-current={me ? "true" : undefined}
                          className={`grid grid-cols-[1.5rem_1fr_3rem_2.5rem] items-center gap-2 min-h-9 rounded-md hover:bg-surface ${me ? "bg-surface-2" : ""}`}
                        >
                          <span className={`text-label font-bold text-center tabular-nums ${r.rank === 1 ? "text-warn" : "text-fg-3"}`}>{r.rank}</span>
                          <span className="text-label text-fg truncate">{r.displayName || r.username}</span>
                          <span aria-hidden className="relative h-1.5 rounded-full bg-surface-2 overflow-hidden">
                            <span className="absolute inset-y-0 left-0 rounded-full bg-action" style={{ width: `${r.pct}%` }} />
                          </span>
                          <span className="text-label font-bold text-fg text-right tabular-nums">{r.pct}%</span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              )}

              {board.me && (
                <p className="text-caption text-fg-2">
                  {board.me.rank != null
                    ? t("pickem.board.myRank", { ord: lang === "fr" ? (board.me.rank === 1 ? "1er" : `${board.me.rank}e`) : `#${board.me.rank}`, n: board.rankedCount })
                    : t("pickem.board.notRanked", { n: board.me.picks, min: board.minPicks })}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </Card>
  );
}

function Chip({ label, pct, sub, tone }: { label: string; pct: number | null; sub: string; tone: string }) {
  return (
    <div className="rounded-xl bg-surface border border-line px-1.5 py-1.5 flex flex-col items-center gap-0.5 min-w-0">
      <span className="text-caption uppercase tracking-wider text-fg-3 truncate max-w-full">{label}</span>
      <span className={`text-emphasis font-bold leading-none tabular-nums ${tone}`}>{pct == null ? "—" : `${pct}%`}</span>
      <span className="text-caption text-fg-3 tabular-nums">{sub}</span>
    </div>
  );
}
