// node --test workers/predictions-cron/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { dispatch, jobFor, WORKFLOW, DAILY_CRON, REEL_CRON } from './src/index.js';

const env = { GITHUB_TOKEN: 'github_pat_test', GITHUB_OWNER: 'ireinahedad', GITHUB_REPO: 'IceEdge', GITHUB_REF: 'master' };

test('dispatch: POST workflow_dispatch au bon workflow, sur master, sans date', async () => {
  let seen;
  const r = await dispatch(env, async (url, init) => { seen = { url, init }; return new Response(null, { status: 204 }); });
  assert.deepEqual(r, { ok: true, status: 204, body: '' });
  assert.equal(seen.url, `https://api.github.com/repos/ireinahedad/IceEdge/actions/workflows/${WORKFLOW}/dispatches`);
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers.authorization, 'Bearer github_pat_test');
  assert.deepEqual(JSON.parse(seen.init.body), { ref: 'master' });
});

test('dispatch: erreur GitHub, réseau ou config → ok false, sans lever', async () => {
  const r403 = await dispatch(env, async () => new Response('{"message":"Resource not accessible"}', { status: 403 }));
  assert.equal(r403.ok, false); assert.equal(r403.status, 403); assert.match(r403.body, /not accessible/);
  const net = await dispatch(env, async () => { throw new Error('boom'); });
  assert.deepEqual([net.ok, net.status, net.body], [false, 0, 'boom']);
  const cfg = await dispatch({ ...env, GITHUB_TOKEN: '' }, async () => assert.fail('pas d’appel sans jeton'));
  assert.equal(cfg.ok, false);
});

test('scheduled: un échec fait échouer l’exécution (visible chez Cloudflare)', async () => {
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('nope', { status: 404 });
    await assert.rejects(worker.scheduled({ cron: DAILY_CRON, scheduledTime: Date.UTC(2026, 10, 7, 15, 3) }, env, {}), /HTTP 404/);
    globalThis.fetch = async () => new Response(null, { status: 204 });
    await worker.scheduled({ cron: DAILY_CRON, scheduledTime: Date.UTC(2026, 10, 7, 15, 3) }, env, {});
  } finally { globalThis.fetch = orig; }
});

test('jobFor: le bon workflow à chaque heure', () => {
  const at = (h) => jobFor(DAILY_CRON, Date.UTC(2026, 11, 15, h, 3))?.workflow;
  assert.deepEqual([6, 11, 15, 16].map(at), ['content-parlays.yml', 'seo-gameday.yml', WORKFLOW, WORKFLOW]);
  assert.equal(at(9), undefined);
  assert.deepEqual(jobFor(REEL_CRON, Date.UTC(2026, 11, 15, 15, 40)), { workflow: 'instagram-reel.yml', inputs: { action: 'publish' } });
});

test('dispatch: le workflow et ses champs partent bien', async () => {
  let seen;
  await dispatch(env, async (url, init) => { seen = { url, init }; return new Response(null, { status: 204 }); }, jobFor(REEL_CRON, 0));
  assert.match(seen.url, /workflows\/instagram-reel\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(seen.init.body), { ref: 'master', inputs: { action: 'publish' } });
});

test('wrangler.toml porte les mêmes crons que le code', () => {
  const toml = readFileSync(new URL('./wrangler.toml', import.meta.url), 'utf-8');
  assert.ok(toml.includes(`crons = ["${DAILY_CRON}", "${REEL_CRON}"]`));
});

test('chaque workflow visé existe et accepte workflow_dispatch', () => {
  for (const job of [...[6, 11, 15].map((h) => jobFor(DAILY_CRON, Date.UTC(2026, 0, 1, h))), jobFor(REEL_CRON, 0)]) {
    const yml = readFileSync(new URL(`../../.github/workflows/${job.workflow}`, import.meta.url), 'utf-8');
    assert.match(yml, /^ {2}workflow_dispatch:/m);
  }
});
