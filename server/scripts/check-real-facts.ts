/**
 * check-real-facts.ts — le bloc FAITS sur de VRAIS matchs (pas des fixtures).
 *
 * Pour un match (`--game=<id>`), construit le paquet ML, les features et le bloc
 * FAITS de plusieurs tuiles, l'affiche, et applique des contrôles de cohérence
 * (probabilités, parts, sens pour/contre, écart au marché recalculé…).
 *
 *   npx ts-node scripts/check-real-facts.ts --list=2026-10-05           # liste les matchs d'un jour avec leurs identifiants
 *   npx ts-node scripts/check-real-facts.ts --game=2026020123            # lit et contrôle
 *   npx ts-node scripts/check-real-facts.ts --game=2026020123 --freeze   # + fige dans llmEval/real/
 *   npx ts-node scripts/check-real-facts.ts --game=… --max=20 --locale=en --sens
 *   npx ts-node scripts/check-real-facts.ts --date=today --freeze        # fige tous les matchs PAS ENCORE COMMENCÉS du jour (date de New York)
 *   npx ts-node scripts/check-real-facts.ts --date=2026-12-14 --freeze
 *   npx ts-node scripts/check-real-facts.ts --date=today --freeze --refreeze   # réécrit les matchs déjà figés (s'ils n'ont pas commencé)
 *
 * `--freeze` écrit des fixtures JSON (résultat ML, features, λ) rejouées par
 * `llmEval.real.test.ts` : un vrai match devient un test de non-régression.
 * Nécessite le service ML, la base et l'API NHL (donc à lancer en local).
 *
 * ⚠ Jeu d'évaluation du RAG (doc « ArakIce — RAG pour l'Analyse IA ») : le paquet
 * ML est recalculé depuis l'état PRÉSENT, donc un match commencé ou terminé ne
 * redonne pas son avant-match. `--freeze` REFUSE un match commencé, et chaque
 * fixture porte `frozenAt` et `minutesBeforeStart`. En mode `--date`, un match
 * déjà figé n'est pas réécrit (la tâche planifiée peut tourner deux fois).
 */

import 'dotenv/config';
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { getGameMlBundle, getGameFeatures, mlBundleKey } from '../src/services/gameMlBundle';
import { buildPrematchGameMarkets } from '../src/services/nhlPredictions';
import { buildGameFacts, type BetDescriptor } from '../src/services/llmFacts';
import { computeGoalieSensitivities } from '../src/services/llmSensitivity';
import { fetchNHL } from '../src/services/nhl/core';
import { fetchGamesByDate } from '../src/services/nhl/teamsAndGames';
import { sanityCheckFacts } from '../src/services/llmEval/metrics';

const arg = (n: string): string | undefined => process.argv.find(a => a.startsWith(`--${n}=`))?.split('=')[1];
const flag = (n: string): boolean => process.argv.includes(`--${n}`);

const FREEZE_DIR = path.join(__dirname, '..', 'src', 'services', 'llmEval', 'real');

/** Date du calendrier NHL (heure de New York) : à 5 h à Bali, c'est encore la veille à New York. */
function todayET(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Un match est « commencé » dès que son statut le dit OU que l'heure de mise au jeu est passée (même règle que `applyLive`). */
function hasStarted(status: string | undefined, startTimeUTC: string | null | undefined): boolean {
  const startMs = startTimeUTC ? Date.parse(startTimeUTC) : NaN;
  return status === 'live' || status === 'final' || (Number.isFinite(startMs) && startMs <= Date.now());
}

interface CheckOptions { locale: 'fr' | 'en'; max: number; freeze: boolean; sens: boolean; startTimeUTC?: string | null }

/** Contrôle (et fige si demandé) un match. Renvoie false si le gel a été refusé. */
async function checkGame(gameId: string, opts: CheckOptions): Promise<boolean> {
  const { locale, max } = opts;
  const [bundle, features, groups] = await Promise.all([
    getGameMlBundle(gameId), getGameFeatures(gameId), buildPrematchGameMarkets(gameId),
  ]);
  const live = bundle.live?.label ?? null;
  console.log(`Match ${gameId} : ${features.home_team} (dom.) – ${features.away_team}${live ? ` · EN COURS ${live}` : ''}`);
  console.log(`λ ${bundle.lambdaHome} – ${bundle.lambdaAway} · gardiens : ${features.home_goalie ?? '?'} / ${features.away_goalie ?? '?'}\n`);

  // Garde : jamais de fixture d'« avant-match » prise pendant ou après le match.
  if (opts.freeze && live) {
    console.error(`✗ ${gameId} : match commencé (${live}) — gel REFUSÉ, les faits ne seraient plus ceux d'avant-match.`);
    return false;
  }

  // Tuiles à contrôler : les deux vainqueurs d'abord, puis les premières de chaque groupe.
  const all = groups.flatMap(g => g.options.filter(o => o.ml?.type === 'game'));
  const priority = all.filter(o => o.id === 'ml-home' || o.id === 'ml-away');
  // Par groupe, les 2 tuiles les plus proches de 50 % : la ligne qu'on joue vraiment
  // (total 5.5 / 6.5), pas la première de la liste (« Over 2.5 » à 96 %, que personne
  // ne mise et qui tombe dans une tranche sans historique). Corrigé le 2026-12-12.
  const probOf = (o: typeof all[number]): number | null => {
    const ml = o.ml!;
    const r = bundle.results[o.id] ?? bundle.byKey[mlBundleKey(ml.propType ?? 'moneyline', ml.line, ml.selection, ml.isHome !== false)];
    return r ? r.probability : null;
  };
  const rest = groups.flatMap(g => g.options
    .filter(o => o.ml?.type === 'game' && !priority.includes(o))
    .map(o => ({ o, d: Math.abs((probOf(o) ?? 0) - 50) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 2)
    .map(x => x.o));
  const picked = [...priority, ...rest].slice(0, max);

  const frozenAt = new Date().toISOString();
  const startMs = opts.startTimeUTC ? Date.parse(opts.startTimeUTC) : NaN;
  const minutesBeforeStart = Number.isFinite(startMs) ? Math.round((startMs - Date.now()) / 60_000) : null;

  const frozen: unknown[] = [];
  let bad = 0;
  for (const o of picked) {
    const ml = o.ml!;
    const bet: BetDescriptor = {
      type: 'game', label: o.label, gameId, optId: o.id,
      propType: ml.propType, line: ml.line, selection: ml.selection, isHome: ml.isHome,
    };
    const market = ml.propType ?? 'moneyline';
    const result = bundle.results[o.id]
      ?? bundle.byKey[mlBundleKey(market, ml.line, ml.selection, ml.isHome !== false)] ?? null;
    const sens = opts.sens && !live && result
      ? await computeGoalieSensitivities(features, { market, line: ml.line, selection: ml.selection, isHome: ml.isHome, optId: o.id, gameId },
          Math.round(result.probability))
      : [];
    const facts = buildGameFacts({
      bet, result, features, lambdaHome: bundle.lambdaHome, lambdaAway: bundle.lambdaAway,
      liveLabel: live, goalieSensitivities: sens, locale,
    });
    const problems = sanityCheckFacts(facts, result);
    if (problems.length) bad++;
    console.log(`── ${o.id} · ${o.label} ${problems.length ? '⚠' : '✓'}`);
    console.log(facts.text);
    if (facts.caveat) console.log(`(réserve affichée : ${facts.caveat})`);
    for (const p of problems) console.log(`  ⚠ ${p}`);
    console.log('');
    frozen.push({ id: `${gameId}:${o.id}`, bet, result, features, lambdaHome: bundle.lambdaHome, lambdaAway: bundle.lambdaAway,
                  liveLabel: live, goalieSensitivities: sens, frozenAt, minutesBeforeStart });
  }
  console.log(`${picked.length - bad}/${picked.length} tuiles sans alerte.`);

  if (opts.freeze) {
    await fs.mkdir(FREEZE_DIR, { recursive: true });
    const file = path.join(FREEZE_DIR, `${gameId}.json`);
    await fs.writeFile(file, JSON.stringify(frozen, null, 2), 'utf8');
    console.log(`Fixtures figées : ${file}${minutesBeforeStart != null ? ` (${minutesBeforeStart} min avant la mise au jeu)` : ''}`);
  }
  return true;
}

/** Mode `--date` : tous les matchs pas encore commencés du jour, un échec n'arrête pas les autres. */
async function checkDate(date: string, opts: CheckOptions): Promise<void> {
  const games = await fetchGamesByDate(date);
  if (!games.length) { console.log(`Aucun match le ${date}.`); return; }
  let done = 0, skipped = 0, failed = 0;
  for (const g of games) {
    const id = String(g.id);
    if (hasStarted(g.status, g.startTimeUTC)) { console.log(`· ${id} : déjà commencé ou terminé — ignoré.`); skipped++; continue; }
    if (opts.freeze && !flag('refreeze') && fsSync.existsSync(path.join(FREEZE_DIR, `${id}.json`))) { console.log(`· ${id} : déjà figé — ignoré.`); skipped++; continue; }
    try {
      if (await checkGame(id, { ...opts, startTimeUTC: g.startTimeUTC })) done++; else skipped++;
    } catch (e: any) {
      failed++;
      console.error(`✗ ${id} : ${e?.message ?? e}`);
    }
  }
  console.log(`\n${date} : ${done} figé(s) ou contrôlé(s), ${skipped} ignoré(s), ${failed} en échec.`);
  if (failed) process.exitCode = 1;
}

async function main(): Promise<void> {
  const list = arg('list');
  if (list) {
    const games = await fetchGamesByDate(list);
    if (!games.length) console.log(`Aucun match le ${list} (ou date hors calendrier).`);
    for (const g of games) console.log(`${g.id}  ${g.awayTeam?.abbreviation} @ ${g.homeTeam?.abbreviation}  ${g.status}  ${g.gameDate ?? ''}`);
    return;
  }
  const opts: CheckOptions = {
    locale: arg('locale') === 'en' ? 'en' : 'fr',
    // 16 au gel : 2 vainqueurs + 2 tuiles par groupe, sans couper les derniers groupes (totaux d'équipe).
    max: Number(arg('max')) || (flag('freeze') ? 16 : 12),
    freeze: flag('freeze'),
    sens: flag('sens'),
  };

  const date = arg('date');
  if (date) { await checkDate(date === 'today' ? todayET() : date, opts); return; }

  const gameId = arg('game');
  if (!gameId) { console.error('Usage : --game=<gameId> [--freeze] | --date=AAAA-MM-JJ|today [--freeze] | --list=AAAA-MM-JJ [--max=12] [--locale=fr|en] [--sens]'); process.exit(1); }

  // `fetchGameById` avale la vraie cause (réseau, 404, JSON…) sous « Game not found » :
  // on la rend visible avant de conclure que l'identifiant est faux.
  try { await fetchNHL(`v1/gamecenter/${gameId}/landing`); }
  catch (e: any) {
    console.error(`API NHL v1/gamecenter/${gameId}/landing → ${e?.message ?? e}${e?.cause ? ` (cause : ${e.cause?.code ?? e.cause?.message ?? e.cause})` : ''}`);
    console.error('Astuce : --list=AAAA-MM-JJ affiche les identifiants valides d\'un jour. NHL_USE_MOCK=true dans .env ? Le mock ne connaît que ses propres matchs.');
    process.exit(1);
  }
  if (!(await checkGame(gameId, opts))) process.exitCode = 1;
}

main().catch(err => { console.error(err); process.exit(1); });
