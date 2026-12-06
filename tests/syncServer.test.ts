/**
 * The real sync server (sync/), run locally by `wrangler dev` with a database of its own. Needs `npm ci --prefix sync`.
 * Takes about half a minute, most of it waiting until the weekly board takes a second run.
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newSecret, recordKey, weekOf, type AccountData, type Stamped, type SyncResponse, type WeeklyResponse } from '../src/account/protocol';
import { stageTargets, tierOf } from '../src/career/career';
import { traceOf, weeklyChallenge } from '../src/career/weekly';
import { Stage, START_S } from '../src/physics/stage';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

const dir = fileURLToPath(new URL('../sync/', import.meta.url));
const state = mkdtempSync(join(tmpdir(), 'rally-sync-'));
const port = await freePort();
const url = `http://127.0.0.1:${port}`;
// In a process group of its own, so that wrangler's server processes stop with it.
const server = spawn(
  join(dir, 'node_modules/.bin/wrangler'),
  ['dev', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(await freePort()), '--persist-to', state],
  { cwd: dir, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' } },
);
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));
const stop = () => {
  try {
    process.kill(-server.pid!, 'SIGTERM');
  } catch {
    // Already gone.
  }
  rmSync(state, { recursive: true, force: true });
};
process.on('exit', stop);

for (const deadline = Date.now() + 60_000; ; await new Promise((r) => setTimeout(r, 200))) {
  if (await fetch(url).then(() => true, () => false)) break;
  if (server.exitCode !== null || Date.now() > deadline) throw new Error(`The sync server did not start:\n${log}`);
}

async function post<T>(path: string, secret: string | null, body: unknown) {
  const res = await fetch(`${url}${path}`, { method: 'POST', headers: secret ? { Authorization: `Bearer ${secret}` } : {}, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as T & { error?: string } };
}
const sync = (secret: string, since: number, changes: AccountData = {}) => post<SyncResponse>('/v1/sync', secret, { since, changes });

const key = recordKey({ name: 'Skogsberg', version: '1.0.0', recordsSince: '1.0.0' }, 1);
const record = (time: number, at: number): Stamped => [JSON.stringify({ time, splits: [] }), at];
const career = (money: number, at: number): Stamped => [JSON.stringify({ money, garage: {} }), at];
const timeOf = (s: Stamped | undefined) => s && (JSON.parse(s[0]) as { time: number }).time;
const moneyOf = (s: Stamped | undefined) => s && (JSON.parse(s[0]) as { money: number }).money;

// 1. Merging.
{
  const secret = newSecret();
  const first = (await sync(secret, 0, { [key]: record(90, 1), career: career(100, 5) })).body;
  await sync(secret, 0, { [key]: record(95, 2), career: career(200, 4) });
  const merged = (await sync(secret, 0)).body;
  check('lowest time and latest career win', timeOf(merged.changes[key]) === 90 && moneyOf(merged.changes.career) === 100, `${timeOf(merged.changes[key])} s, ${moneyOf(merged.changes.career)} kr`);
  await sync(secret, 0, { [key]: record(85, 3), career: career(300, 6) });
  const newer = (await sync(secret, first.cursor)).body;
  const nothing = (await sync(secret, newer.cursor)).body;
  check('changes since the cursor', timeOf(newer.changes[key]) === 85 && moneyOf(newer.changes.career) === 300 && Object.keys(nothing.changes).length === 0, `${Object.keys(newer.changes).length} new, then ${Object.keys(nothing.changes).length}`);
  const unsigned = await post('/v1/sync', null, { since: 0, changes: {} });
  check('no secret refused', unsigned.status === 401, `${unsigned.status}`);
}

// 2. A large account comes in parts. Each ghost is about 1.8 MB, close to the most one record may be.
{
  const secret = newSecret();
  const ghost = { hz: 20, frames: new Array<number>(7 * 24_000).fill(123456.789) };
  const names = ['Ett', 'Två', 'Tre', 'Fyra', 'Fem', 'Sex'].map((name) => recordKey({ name, version: '1.0.0', recordsSince: '1.0.0' }, 1));
  for (const name of names) await sync(secret, 1e9, { [name]: [JSON.stringify({ time: 90, splits: [], ghost }), 1] });
  const got: string[] = [];
  const sizes: number[] = [];
  let since = 0;
  for (let more = true; more && sizes.length < 10; ) {
    const { body } = await sync(secret, since);
    got.push(...Object.keys(body.changes));
    sizes.push(Object.keys(body.changes).length);
    since = body.cursor;
    more = !!body.more;
  }
  check('large account in parts', sizes.join() === '5,1' && got.join() === names.join(), `parts of ${sizes.join(', ')} records`);

  // The account fills up. What it already holds can still be read.
  let status = 200;
  let stored = names.length;
  while (status === 200 && stored < 45) {
    const name = recordKey({ name: `Mer ${stored}`, version: '1.0.0', recordsSince: '1.0.0' }, 1);
    status = (await sync(secret, 1e9, { [name]: [JSON.stringify({ time: 90, splits: [], ghost }), 1] })).status;
    if (status === 200) stored++;
  }
  const read = await sync(secret, 1e9);
  check('a full account takes no more', status === 413 && stored === 36 && read.status === 200, `${status} after ${stored} records, then read ${read.status}`);
}

// 3. The weekly board.
{
  const week = weekOf();
  const challenge = weeklyChallenge(week);
  const road = new Stage(challenge.stage);
  const gold = stageTargets(challenge.stage.name, tierOf(challenge.model.make().name))![0];
  /** A run along the road at a steady pace in about `time` seconds, as the game would send it. */
  const run = (time: number) => {
    const pace = (road.finish - START_S) / time;
    const frames: number[] = [];
    for (let t = 0; t <= time; t += 1 / 20) {
      const i = Math.min(road.xs.length - 1, Math.round(START_S + pace * t));
      frames.push(road.xs[i]!, 0, road.zs[i]!, 0, 0, 0, 1);
    }
    return { week, time, name: 'Testare', trace: traceOf({ hz: 20, frames }) };
  };
  const secret = newSecret();
  const best = run(gold * 1.05);
  const first = await post<WeeklyResponse>('/v1/weekly', secret, best);
  check('weekly run stored', first.status === 200 && first.body.you?.time === best.time && first.body.count === 1, `${first.status}, ${JSON.stringify(first.body.you ?? first.body.error)}`);
  const again = await post<WeeklyResponse>('/v1/weekly', secret, run(gold * 1.02));
  check('weekly: not too often', again.status === 429 && again.body.error === 'too-often', `${again.status} ${again.body.error}`);
  const tooFast = await post<WeeklyResponse>('/v1/weekly', newSecret(), run(gold * 0.4));
  check('weekly: impossible run refused', tooFast.status === 422, `${tooFast.status} ${tooFast.body.error}`);
  // The server takes one run per account every 20 s.
  await new Promise((r) => setTimeout(r, 20_500));
  const slower = await post<WeeklyResponse>('/v1/weekly', secret, run(gold * 1.2));
  check('weekly: the best time stays', slower.status === 200 && slower.body.you?.time === best.time && slower.body.top.length === 1, `${slower.status}, ${slower.body.you?.time?.toFixed(1)} s after a slower run`);
}

// 4. Too many requests from one address. Last, and from an address of its own. 250 spans two of the limit's minutes.
{
  const from = async (ip: string) => (await fetch(`${url}/v1/sync`, { method: 'POST', headers: { 'CF-Connecting-IP': ip } })).status;
  const statuses: number[] = [];
  for (let i = 0; i < 250 && statuses.at(-1) !== 429; i++) statuses.push(await from('203.0.113.9'));
  const other = await from('203.0.113.10');
  check('rate limit per address', statuses.length > 120 && statuses.at(-1) === 429 && other === 401, `429 at request ${statuses.length}, another address ${other}`);
}

if (failures) {
  console.log(`\n${failures} test(s) failed\n${log}`);
  process.exit(1);
}
console.log('\nAll sync server tests passed');
process.exit(0);
