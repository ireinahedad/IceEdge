/**
 * MatchNews.tsx — dernières nouvelles des deux équipes, sur la page d'un match.
 * NEWS_CONSENSUS_PLAN.md, F1. Rien n'est affiché tant qu'il n'y a aucune nouvelle :
 * une carte vide n'apprend rien à l'utilisateur.
 *
 * Pliable (demande du user, 2026-10-23), REPLIÉE par défaut comme le Top 90 % :
 * l'en-tête montre déjà le nombre de nouvelles et d'alertes gardien / alignement,
 * de quoi savoir s'il vaut la peine d'ouvrir. Soumise au « Tout plier » de la page.
 *
 * 2026-12-06 (décision du user, refonte UX) : DÉPLIÉE par défaut, mais courte —
 * les 3 plus récentes, puis « Voir les N autres ». En-tête commun `PredSection`.
 */

import { useEffect, useState } from "react";
import { useI18n } from "../../i18n";
import { Button } from "../../ui";
import { useSectionFold } from "./foldAll";
import { PredSection } from "./predictionShared";

/** Nouvelles visibles avant « Voir les N autres ». */
const FIRST = 3;
import { fetchMatchNews, type NewsItem } from "../../services/newsService";

function ago(iso: string, lang: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 60) return lang === "fr" ? `il y a ${min} min` : `${min}m ago`;
  const h = Math.round(min / 60);
  return lang === "fr" ? `il y a ${h} h` : `${h}h ago`;
}

/**
 * Les 6 nouvelles affichées : les plus récentes, mais au plus 2 par auteur et
 * sans doublon exact. Sur le fil réel du 2026-10-24, les 6 cases de TOR–EDM
 * étaient toutes à Daily Faceoff Edmonton, surtout de la promo (étape 1).
 */
export function pickShown(items: NewsItem[], max = 6, perAuthor = 2): NewsItem[] {
  const out: NewsItem[] = [];
  const byAuthor = new Map<string, number>();
  const seen = new Set<string>();
  for (const n of items) {
    const k = n.excerpt.trim().toLowerCase();
    const c = byAuthor.get(n.author) ?? 0;
    if (seen.has(k) || c >= perAuthor) continue;
    seen.add(k);
    byAuthor.set(n.author, c + 1);
    out.push(n);
    if (out.length >= max) break;
  }
  return out;
}

/** `accent` n'est plus utilisé (tokens à la place) ; gardé pour l'appelant. */
export function MatchNews({ home, away }: { home: string; away: string; accent?: string }) {
  const { t, lang } = useI18n();
  const [items, setItems] = useState<NewsItem[] | null>(null);
  // Clé `news2` : la préférence « pliée » enregistrée sous `news` venait de
  // l'ancien défaut (replié) ; le nouveau défaut doit s'appliquer à tous.
  const fold = useSectionFold("news2", false);
  const [all, setAll] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchMatchNews([home, away], ctrl.signal).then((r) => { if (!ctrl.signal.aborted) setItems(r); });
    return () => ctrl.abort();
  }, [home, away]);

  if (!items || items.length === 0) return null;

  const shown = pickShown(items);
  const alerts = shown.filter((n) => n.flags.includes("goalie") || n.flags.includes("lineup")).length;
  const visible = all ? shown : shown.slice(0, FIRST);

  return (
    <PredSection
      title={t("news.title")}
      fold={fold}
      actions={alerts > 0 ? (
        <span className="text-caption font-bold px-1.5 py-0.5 rounded bg-warn/15 text-warn" title={t("news.alertsHint")}>
          {t("news.alerts", { n: alerts })}
        </span>
      ) : undefined}
    >
      <div className="flex flex-col gap-3">
        {visible.map((n) => (
          <a
            key={n.id}
            href={n.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-col gap-1 border-t border-line pt-3 first-of-type:border-t-0 first-of-type:pt-0 rounded-sm active:opacity-70"
          >
            <div className="flex items-center gap-2 flex-wrap">
              {n.flags.includes("goalie") && (
                <span className="text-caption font-bold px-1.5 py-0.5 rounded bg-action/15 text-action">{t("news.flag.goalie")}</span>
              )}
              {n.flags.includes("lineup") && (
                <span className="text-caption font-bold px-1.5 py-0.5 rounded bg-warn/15 text-warn" title={t("news.alertsHint")}>{t("news.flag.lineup")}</span>
              )}
              <span className="text-fg-2 text-caption font-semibold">{n.author}</span>
              <span className="text-fg-3 text-caption">· {ago(n.postedAt, lang)}</span>
            </div>
            <p className="text-fg text-label leading-relaxed">{n.excerpt}</p>
          </a>
        ))}
        {shown.length > FIRST && (
          <Button variant="link" size="sm" onClick={() => setAll((v) => !v)} className="self-start" aria-expanded={all}>
            {all ? t("news.less") : t("news.more", { n: shown.length - FIRST })}
          </Button>
        )}
        <p className="text-fg-3 text-caption">{t("news.sourceNote")}</p>
      </div>
    </PredSection>
  );
}
