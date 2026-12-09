/**
 * ProfileParts.tsx
 *
 * Extrait de ProfilePage.tsx le 2026-08-10.
 *
 * 2026-12-09 (refonte du Profil) : `ToggleSwitch`, `InputBox` et `DotLoader`
 * (copies d'Uiverse) sont retirés — `ui/Switch`, des champs à tokens et
 * `ui/Spinner` les remplacent dans SettingsTab. L'avatar cliquable est un vrai
 * bouton (atteignable au clavier, nommé), son appareil photo est TOUJOURS
 * visible (il n'apparaissait qu'au survol : jamais sur téléphone). « N paris »
 * est un lien vers le Coupon (était `onClick={navigate}`). Tokens seulement.
 */

import type { ReactNode } from "react";
import { Link } from "react-router";
import type { UserProfile, UserBettingStats } from "./../../types/user";
import { ScoreRing, HitRateChart, MarketBreakdown } from "./ProfileComponents";
import { FrozenName } from "../../components/brand/FrozenName";
import { useI18n } from "../../i18n";
import { Card, SectionHeader, Spinner } from "../../ui";

import { User as UserIcon, Camera, ChevronRight } from "lucide-react";

export type Tab = "overview" | "settings";

export function Skeleton({ className }: { className: string }) {
  return <div className={`bg-surface border border-line rounded-2xl animate-pulse ${className}`} />;
}

export function UserAvatar({
  avatarUrl,
  avatar,
  size = "lg",
  onClick,
  uploading,
  label,
}: {
  avatarUrl?: string | null;
  avatar?: string;
  size?: "sm" | "lg";
  onClick?: () => void;
  uploading?: boolean;
  /** Obligatoire avec `onClick` : ce que lit un lecteur d'écran (« Changer la photo »). */
  label?: string;
}) {
  const dim = size === "lg" ? "w-16 h-16 text-3xl" : "w-8 h-8 text-base";

  const inner = avatarUrl ? (
    <img src={avatarUrl} alt="" className={`${dim} rounded-2xl object-cover border border-line-strong`} />
  ) : (
    <div className={`${dim} rounded-2xl bg-surface-2 border border-line-strong flex items-center justify-center`}>
      {avatar && avatar !== "👤" ? <span aria-hidden>{avatar}</span> : <UserIcon size={20} className="text-fg-2" />}
    </div>
  );

  if (!onClick) return inner;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={uploading}
      aria-label={label}
      title={label}
      aria-busy={uploading || undefined}
      className="relative rounded-2xl shrink-0 active:scale-95 transition-transform disabled:opacity-70"
    >
      {inner}
      {/* Pastille toujours visible : sur téléphone, il n'y a pas de survol. */}
      <span aria-hidden className="absolute -top-1.5 -left-1.5 w-6 h-6 rounded-full bg-action text-on-action flex items-center justify-center border-2 border-page">
        {uploading ? <Spinner size={12} /> : <Camera size={12} />}
      </span>
    </button>
  );
}

/** Petite case chiffrée. `to` = la case mène quelque part (lien). */
function MiniStat({ label, value, tone, className = "", to }: {
  label: string; value: ReactNode; tone?: string; className?: string; to?: string;
}) {
  const cls = `rounded-xl bg-surface-2 border border-line px-2 py-1.5 flex flex-col items-center justify-center gap-1 min-w-[52px] ${className}`;
  const inner = (
    <>
      <span className={`text-title font-bold leading-none tabular-nums ${tone ?? "text-fg"}`}>{value}</span>
      <span className="text-caption text-fg-3 uppercase tracking-wide text-center leading-none flex items-center gap-0.5">
        {label}
        {to && <ChevronRight size={11} aria-hidden />}
      </span>
    </>
  );
  return to
    ? <Link to={to} className={`${cls} hover:border-action/50 active:scale-95 transition-transform`}>{inner}</Link>
    : <div className={cls}>{inner}</div>;
}

export function ProfileHeader({
  profile,
  stats,
  onAvatarClick,
  avatarUploading,
}: {
  profile: UserProfile;
  stats: UserBettingStats;
  onAvatarClick?: () => void;
  avatarUploading?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Card>
      {/* Identité — l'avatar reste toujours dans la même colonne que le nom */}
      <div className="flex items-center gap-4 mb-4">
        <div className="relative shrink-0">
          <UserAvatar
            avatarUrl={profile.avatarUrl}
            avatar={profile.avatar}
            size="lg"
            onClick={onAvatarClick}
            uploading={avatarUploading}
            label={t("profile.changePhoto")}
          />
          {profile.favoriteTeam && (
            <span className="absolute -bottom-1.5 -right-1.5 bg-action text-on-action text-caption font-bold px-1.5 rounded-full pointer-events-none">
              {profile.favoriteTeam}
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <FrozenName name={profile.displayName} score={profile.performanceScore} size={16} />
          <p className="text-label text-fg-2 mt-1.5 truncate">@{profile.username}</p>
        </div>

        <ScoreRing score={profile.performanceScore} />
      </div>

      {/* Chiffres — toujours à l'horizontale, quelle que soit la largeur */}
      <div className="flex items-stretch gap-2">
        <MiniStat className="flex-1" label={t("profile.st.hitRate")} value={`${stats.hitRate}%`} />
        <MiniStat className="flex-1" label={t("profile.st.bets")} value={`${stats.totalBets}`} to="/bet?tab=slips" />
        <MiniStat className="flex-1" label={t("profile.st.wl")} value={`${stats.wins}-${stats.losses}`} tone={stats.wins > stats.losses ? "text-ok" : undefined} />
        <MiniStat className="flex-1" label={t("profile.st.best")} value={t("profile.st.streak", { n: String(stats.longestWinStreak) })} />
      </div>

      {profile.bio && (
        <p className="text-body text-fg-2 border-t border-line pt-3 mt-4">{profile.bio}</p>
      )}
    </Card>
  );
}

export function OverviewTab({ profile, stats }: { profile: UserProfile; stats: UserBettingStats }) {
  const { t, lang } = useI18n();
  const total = stats.parlayRecord.wins + stats.parlayRecord.losses;
  return (
    <div className="flex flex-col gap-3">
      <Card>
        <SectionHeader title={t("profile.parlayRecord")} />
        <div className="grid grid-cols-3 gap-2">
          <MiniStat label={t("profile.parlayWins")} value={`${stats.parlayRecord.wins}`} tone="text-ok" />
          <MiniStat label={t("profile.parlayLosses")} value={`${stats.parlayRecord.losses}`} tone="text-danger" />
          <MiniStat label={t("profile.parlayRate")} value={`${total > 0 ? Math.round((stats.parlayRecord.wins / total) * 100) : 0}%`} />
        </div>
      </Card>
      <HitRateChart stats={stats} />
      <MarketBreakdown stats={stats} />
      <p className="text-center text-caption text-fg-3 py-2">
        {t("profile.memberSince", { date: new Date(profile.joinedAt).toLocaleDateString(lang === "fr" ? "fr-CA" : "en-US", { month: "long", year: "numeric" }) })}
      </p>
    </div>
  );
}
