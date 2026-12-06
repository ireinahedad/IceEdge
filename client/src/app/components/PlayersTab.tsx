import { useEffect, useState } from "react";
import { UITeam } from "../hooks/useNHLData";
import { nhlApiService } from "../services/nhlApiService";
import { nhlLogoUrl } from "../data/teamEmoji";
import { useI18n } from "../i18n";
import { Card, EmptyState } from "../ui";

/**
 * Joueurs par équipe (onglet Prédiction › Joueurs) : choisir un club, puis un
 * joueur de son effectif. La recherche directe d'un joueur, elle, vit dans la
 * page (`StatsPage`).
 *
 * 2026-12-06 (refonte UI) : tokens et `Card` ; chaque joueur est une carte-lien
 * vers sa prédiction. Les tuiles de club gardent le logo mais plus le fond
 * dégradé aux couleurs du club (illisible sur les clubs clairs sans voile).
 */
export function PlayersTab({ teams }: { teams: UITeam[] }) {
  const { t } = useI18n();
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- forme de l'effectif telle que renvoyée par l'API
  const [teamPlayers, setTeamPlayers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const selectedTeam = teams.find((tm) => tm.id === selectedTeamId);

  useEffect(() => {
    if (!selectedTeamId) { setTeamPlayers([]); return; }
    setLoading(true);
    setTeamPlayers([]);
    nhlApiService.getTeamRoster(selectedTeamId.toUpperCase())
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .then((roster: any[]) => setTeamPlayers(roster))
      .catch(() => setTeamPlayers([]))
      .finally(() => setLoading(false));
  }, [selectedTeamId]);

  return (
    <div className="flex flex-col gap-5">
      {/* Choix du club : une bascule par club (`aria-pressed`). */}
      <div className="flex flex-col gap-2">
        <h2 className="text-caption font-bold uppercase tracking-wider text-fg-3">{t("players.selectTeam")}</h2>
        <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
          {teams.map((team) => {
            const selected = team.id === selectedTeamId;
            return (
              <button
                key={team.id}
                type="button"
                onClick={() => setSelectedTeamId(selected ? null : team.id)}
                aria-pressed={selected}
                aria-label={team.name}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 rounded-xl border text-caption font-bold transition-colors active:scale-95 ${
                  selected ? "border-action bg-action/15 text-fg" : "border-line bg-surface text-fg-2 hover:bg-surface-2"
                }`}
              >
                <img src={team.logo} alt="" className="w-6 h-6 object-contain" />
                <span>{team.abbr}</span>
              </button>
            );
          })}
        </div>
      </div>

      {selectedTeam ? (
        <div className="flex flex-col gap-2">
          <h2 className="text-caption font-bold uppercase tracking-wider text-fg-3">
            {selectedTeam.name} · {loading ? t("players.loading") : t("players.count", { n: teamPlayers.length })}
          </h2>
          {loading ? (
            [1, 2, 3, 4, 5].map((i) => <div key={i} className="h-16 icy-tile rounded-2xl animate-pulse" />)
          ) : teamPlayers.length === 0 ? (
            <EmptyState message={t("players.none", { abbr: selectedTeam.abbr })} />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {teamPlayers.map((p) => {
                const id = String(p.id);
                const name = p.name ?? p.fullName ?? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim();
                const number = p.number ?? p.jerseyNumber ?? p.sweaterNumber ?? 0;
                return (
                  <Card key={id} to={`/stats/prediction/player/${id}`} label={t("stats.openPlayer", { name })} padding="sm">
                    <div className="flex items-center gap-3">
                      <img src={nhlLogoUrl(selectedTeam.abbr)} alt="" className="w-9 h-9 object-contain shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-fg text-title font-semibold truncate">{name}</p>
                        <p className="text-fg-3 text-caption">{selectedTeam.abbr} · #{number} · {p.position ?? "—"}</p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p className="text-action text-label font-bold">{p.points ?? 0} {t("players.ptsShort")}</p>
                        <p className="text-fg-3 text-caption">{p.goals ?? 0} {t("players.goalsShort")} · {p.assists ?? 0} {t("players.assistsShort")}</p>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : !loading && (
        <EmptyState message={t("players.pickHintPlain")} />
      )}
    </div>
  );
}
