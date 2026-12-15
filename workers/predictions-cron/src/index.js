// predictions-cron — lance à l'heure les workflows GitHub du contenu quotidien.
//
// Pourquoi : GitHub Actions retarde ses crons. ~6 h début novembre 2026, 12 à 19 h du 7 au
// 14 décembre : la vidéo prévue à 06:00 UTC partait en fin de journée, et la page
// /nhl-predictions-today affichait encore la veille. Les crons Cloudflare partent à l'heure.
//
// Ce que fait le Worker : un POST workflow_dispatch par workflow dû, rien d'autre. Chaque
// workflow est idempotent (fichier ou publication du jour déjà faits = rien), et les crons
// GitHub restent en secours.
//
// Pas de route HTTP : `workers_dev = false`, aucune URL publique.
// Secret : GITHUB_TOKEN (jeton fine-grained limité au dépôt, permission « Actions: Read and write »).

export const WORKFLOW = 'predictions-morning.yml';

/** Deux crons seulement : le plan gratuit de Cloudflare en permet cinq par compte. */
export const DAILY_CRON = '3 6,11,15,16 * * *';
export const REEL_CRON = '40 0-3,14-23 * * *';

/** Ce qui part à chaque heure UTC du cron quotidien. */
const DAILY = {
  6: { workflow: 'content-parlays.yml' },       // Short du jour, programmé pour midi ET
  11: { workflow: 'seo-gameday.yml' },          // résultats de la veille + matchs du jour
  15: { workflow: WORKFLOW },                   // fige les probabilités, puis relance seo-gameday
  16: { workflow: WORKFLOW },                   // rattrapage
};

/** Le workflow dû pour ce déclenchement, ou null. */
export function jobFor(cron, scheduledTime) {
  // Lancé à la main, instagram-reel.yml ne fait que vérifier : il faut demander « publish ».
  // Il ne publie que si un Reel attend et que l'heure visée est proche.
  if (cron === REEL_CRON) return { workflow: 'instagram-reel.yml', inputs: { action: 'publish' } };
  return DAILY[new Date(scheduledTime).getUTCHours()] ?? null;
}

/** Lance le workflow. Rend { ok, status, body } ; ne lève pas. */
export async function dispatch(env, fetchImpl = fetch, { workflow = WORKFLOW, inputs } = {}) {
  const owner = env.GITHUB_OWNER, repo = env.GITHUB_REPO, ref = env.GITHUB_REF || 'master';
  if (!env.GITHUB_TOKEN || !owner || !repo) {
    return { ok: false, status: 0, body: 'GITHUB_TOKEN, GITHUB_OWNER et GITHUB_REPO sont requis' };
  }
  const url = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'arakice-predictions-cron',
        'content-type': 'application/json',
      },
      // Pas de date : les scripts prennent « aujourd'hui, heure de l'Est ».
      body: JSON.stringify(inputs ? { ref, inputs } : { ref }),
    });
    const body = res.status === 204 ? '' : (await res.text()).slice(0, 300);
    return { ok: res.status === 204, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: String(e?.message ?? e) };
  }
}

export default {
  async scheduled(controller, env, ctx) {
    const when = new Date(controller.scheduledTime).toISOString();
    const job = jobFor(controller.cron, controller.scheduledTime);
    if (!job) throw new Error(`[predictions-cron] ${when} : aucun workflow pour « ${controller.cron} »`);
    const r = await dispatch(env, fetch, job);
    if (r.ok) console.log(`[predictions-cron] ${when} : ${job.workflow} lancé`);
    // Une exception marque l'exécution en échec dans le tableau de bord Cloudflare.
    else throw new Error(`[predictions-cron] ${when} : ${job.workflow}, échec HTTP ${r.status} ${r.body}`);
  },
};
