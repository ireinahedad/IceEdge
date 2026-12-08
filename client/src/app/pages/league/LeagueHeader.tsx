// pages/league/LeagueHeader.tsx
//
// Refonte UX du 2026-12-07/08 (lot A de la Communauté, décisions du user) :
//   - `PageHeader` : h1 « Communauté », sous-titre traduit (était en dur),
//     l'avatar du compte (le Profil s'ouvre d'ici, 2026-12-06) ;
//   - la rondelle (`.puck-tabs`, identité de l'app) reste, mais ses deux onglets
//     sont des LIENS (`?tab=chat`, `replace`, `aria-current`) : l'onglet vit dans
//     l'URL, donc un retour depuis la page d'un joueur retombe sur le bon ;
//   - la pastille de non-lus est collée au mot « Chat » (elle flottait au bord
//     droit de l'écran) ;
//   - plus de `theme.accent` ni de badge de sport (mono-sport).

import type { CSSProperties } from "react";
import { Link } from "react-router";
import { AccountButton } from "../../components/AccountButton";
import { useI18n } from "../../i18n";
import { PageHeader } from "../../ui";
import "../../components/rink-theme.css";
import "./league-theme.css";

export type LeagueTab = "leaderboard" | "chat";

export function LeagueHeader({ tab, totalUnread = 0 }: { tab: LeagueTab; totalUnread?: number }) {
  const { t } = useI18n();
  const tabs: { key: LeagueTab; label: string }[] = [
    { key: "leaderboard", label: t("league.rankings") },
    { key: "chat", label: t("league.chat") },
  ];

  return (
    <PageHeader title={t("nav.league")} subtitle={t("league.subtitle")} actions={<AccountButton />}>
      <nav
        aria-label={t("league.tabsLabel")}
        className="puck-tabs"
        style={{ "--puck-count": tabs.length, "--puck-index": tab === "leaderboard" ? 0 : 1 } as CSSProperties}
      >
        <span className="puck-tabs-thumb" aria-hidden />
        {tabs.map((tb) => (
          <Link
            key={tb.key}
            to={{ search: tb.key === "chat" ? "?tab=chat" : "" }}
            replace
            aria-current={tab === tb.key ? "page" : undefined}
            className={`puck-tab${tab === tb.key ? " is-active" : ""} flex items-center justify-center gap-1.5 min-h-9`}
          >
            {tb.label}
            {tb.key === "chat" && totalUnread > 0 && tab !== "chat" && (
              <>
                <span aria-hidden className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-live text-white text-caption font-bold leading-none tabular-nums tracking-normal">
                  {totalUnread > 9 ? "9+" : totalUnread}
                </span>
                <span className="sr-only">{t("league.unread", { n: totalUnread })}</span>
              </>
            )}
          </Link>
        ))}
      </nav>
    </PageHeader>
  );
}
