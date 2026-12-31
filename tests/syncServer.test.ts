/**
 * The real sync server (sync/), run locally by `wrangler dev` with a database of its own. Needs `npm ci --prefix sync`.
 * Takes about half a minute, most of it waiting until the weekly board takes a second run.
 */

import { isMonthly, latestMonth, type MonthlyResponse } from '../src/account/monthly';
import { monthCalendar } from '../src/career/monthly';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pack } from '../src/custom/ground';
import type { CustomStage } from '../src/custom/protocol';
import { accountIdFor, CAREER_KEY, CAREER_VERSION, newSecret, OLD_CAREER_KEY, recordKey, weekOf, type AccountData, type BoardGhost, type BoardResponse, type LeadsResponse, type Stamped, type SyncResponse, type WeeklyResponse } from '../src/account/protocol';
import { stageTargets, tierOf } from '../src/career/career';
import { fullBuild, SAVES } from './garageSaves';
import { CLASS_RULES } from '../src/career/carClass';
import { traceOf, weeklyChallenge } from '../src/career/weekly';
import { Stage, stageByName, START_S } from '../src/physics/stage';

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
  ['dev', '../tests/syncServer.worker.js', '--config', 'wrangler.jsonc', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(await freePort()), '--persist-to', state],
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
  if (!res.headers.get('Content-Type')?.includes('application/json')) throw new Error(`Unexpected ${res.status} from ${path}\n${log.slice(-2500)}`);
  return { status: res.status, body: (await res.json()) as T & { error?: string } };
}
const sync = (secret: string, since: number, changes: AccountData = {}) => post<SyncResponse>('/v1/sync', secret, { since, changes });

const key = recordKey({ name: 'Skogsberg', version: '1.0.0', recordsSince: '1.0.0' }, 1);
const record = (time: number, at: number): Stamped => [JSON.stringify({ time, splits: [] }), at];
const career = (money: number, at: number): Stamped => [JSON.stringify({ version: CAREER_VERSION, money, garage: {} }), at];
const timeOf = (s: Stamped | undefined) => s && (JSON.parse(s[0]) as { time: number }).time;
const moneyOf = (s: Stamped | undefined) => s && (JSON.parse(s[0]) as { money: number }).money;

// 1. Merging.
{
  const secret = newSecret();
  const first = (await sync(secret, 0, { [key]: record(90, 1), [CAREER_KEY]: career(100, 5) })).body;
  await sync(secret, 0, { [key]: record(95, 2), [CAREER_KEY]: career(200, 4) });
  const merged = (await sync(secret, 0)).body;
  check('lowest time and latest career win', timeOf(merged.changes[key]) === 90 && moneyOf(merged.changes[CAREER_KEY]) === 100, `${timeOf(merged.changes[key])} s, ${moneyOf(merged.changes[CAREER_KEY])} kr`);
  await sync(secret, 0, { [key]: record(85, 3), [CAREER_KEY]: career(300, 6) });
  const newer = (await sync(secret, first.cursor)).body;
  const nothing = (await sync(secret, newer.cursor)).body;
  check('changes since the cursor', timeOf(newer.changes[key]) === 85 && moneyOf(newer.changes[CAREER_KEY]) === 300 && Object.keys(nothing.changes).length === 0, `${Object.keys(newer.changes).length} new, then ${Object.keys(nothing.changes).length}`);
  const unsigned = await post('/v1/sync', null, { since: 0, changes: {} });
  check('no secret refused', unsigned.status === 401, `${unsigned.status}`);
}

// 1b. A whole build survives the server, and a game that only knows format 4 can't touch it.
{
  const secret = newSecret();
  const built = JSON.stringify(fullBuild());
  await sync(secret, 0, { [OLD_CAREER_KEY]: [JSON.stringify(SAVES.bothDiffs), 5] });
  await sync(secret, 0, { [CAREER_KEY]: [built, 10] });
  await sync(secret, 0, { [OLD_CAREER_KEY]: [JSON.stringify({ ...SAVES.bothDiffs, money: 1 }), 99] });
  const second = (await sync(secret, 0)).body.changes;
  check('a whole build comes back as sent', second[CAREER_KEY]?.[0] === built && second[CAREER_KEY][1] === 10, `${built.length} characters`);
  check('an older game writes beside it', moneyOf(second[OLD_CAREER_KEY]) === 1, 'under its own key');
  const broken = { ...fullBuild(), garage: { 'Kvarn 240 GL': { owned: [], fitted: { reardiff: 'lsd' } } } };
  await sync(secret, 0, { [CAREER_KEY]: [JSON.stringify(broken), 20] });
  check('a build with a part not owned is refused', (await sync(secret, 0)).body.changes[CAREER_KEY]?.[1] === 10, 'the one before is kept');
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
  // Current weekly objects also feed the monthly read-only endpoint.
  const unsigned = await post('/v1/monthly', null, {});
  const bad = await post('/v1/monthly', secret, { place: 1 });
  const future = await post('/v1/monthly', secret, { month: '9999-12' });
  check('monthly: account required, client places and future months rejected',
    unsigned.status === 401 && bad.status === 400 && future.status === 400, [unsigned.status, bad.status, future.status].join(', '));
  const other = newSecret();
  const [backup, tied] = await Promise.all([
    post<WeeklyResponse>('/v1/weekly', other, { ...best, name: 'Another' }),
    post<WeeklyResponse>('/v1/weekly', newSecret(), { ...best, name: 'Third' }),
  ]);
  const late = await post('/v1/weekly', other, { ...best, week: week - 1 });
  check('weekly: simultaneous verified ties and late run', backup.body.you?.place === 1 && tied.body.you?.place === 1 && late.status === 409, String(late.status));
  const live = await post<MonthlyResponse>('/v1/monthly', secret, {});
  const month = latestMonth(Date.now());
  const fifth = monthCalendar(Date.parse(month + '-01T00:00:00Z')).rounds.every(r => r.week !== week);
  check('monthly: verified times, shared places, fifth week excluded, no provisional trophies',
    live.status === 200 && isMonthly(live.body) && live.body.month === month && live.body.trophy === null &&
    (fifth ? !live.body.you && live.body.final : live.body.count === 3 && live.body.you?.points === 25 && !live.body.final),
    JSON.stringify(live.body).slice(0, 200));
  check('monthly: no private identifiers', !JSON.stringify(live.body).includes(secret) && !JSON.stringify(live.body).includes(await accountIdFor(secret)) && !JSON.stringify(live.body).includes('account'), String(live.body.count));
  const simulate = (mode: string, key = secret) => post<MonthlyResponse>('/test/month', key, { mode });
  const five = await simulate('five');
  check('monthly: fifth Monday leaves the four-round November trophy intact',
    isMonthly(five.body) && five.body.trophy?.id === 'monthly-v1-2027-11' && five.body.you?.rounds.length === 4, String(five.status));
  const provisional = await simulate('live');
  const interrupted = await simulate('fail');
  check('monthly: no claim before midnight or on a partial read',
    provisional.status === 200 && !provisional.body.final && !provisional.body.trophy && interrupted.status === 503, String(interrupted.status));
  const [phone, laptop] = await Promise.all([simulate('final'), simulate('final')]);
  // A delayed save from an old game cannot erase a final trophy or add a second weekly payout.
  const overwritten = await sync(secret, 0, { [CAREER_KEY]: career(1500, 123) });
  const recovered = await simulate('archived');
  const unchanged = await sync(secret, 0);
  check('monthly: loading a trophy leaves an older client save unchanged',
    moneyOf(unchanged.body.changes[CAREER_KEY]) === 1500 && unchanged.body.cursor === overwritten.body.cursor, String(unchanged.body.cursor));
  const stranger = await simulate('archived', newSecret());
  check('monthly: paged full field, missed round, ties, renamed driver, one durable award across devices',
    isMonthly(phone.body) && phone.body.final && phone.body.you?.name === 'Renamed' && phone.body.count === 514 &&
    phone.body.top.length === 10 && phone.body.top[1]?.place === 1 && phone.body.you.points === 75 && phone.body.you.rounds[2] === null &&
    phone.body.trophy?.id === 'monthly-v1-2027-12' && phone.body.trophy.place === 1 &&
    JSON.stringify(phone.body) === JSON.stringify(laptop.body) && JSON.stringify(phone.body) === JSON.stringify(recovered.body) &&
    stranger.status === 200 && stranger.body.trophy === null && stranger.body.you === null, JSON.stringify(recovered.body.trophy));
  // The server takes one run per account every 20 s.
  await new Promise((r) => setTimeout(r, 20_500));
  const slower = await post<WeeklyResponse>('/v1/weekly', secret, run(gold * 1.2));
  check('weekly: the best time stays', slower.status === 200 && slower.body.you?.time === best.time && slower.body.top.length === 3, `${slower.status}, ${slower.body.you?.time?.toFixed(1)} s after a slower run`);
}

// 3b. The stage leaderboards, with their ghosts. From addresses of their own, so they don't count against the other tests' limit.
{
  let ip = 0;
  const call = async <T>(path: string, secret: string, body: unknown) => {
    const res = await fetch(`${url}${path}`, { method: 'POST', headers: { 'CF-Connecting-IP': `203.0.113.${ip++ % 250}`, Authorization: `Bearer ${secret}` }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as T & { error?: string } };
  };
  const stage = stageByName('Grinsbol')!;
  const road = new Stage(stage);
  const gold = stageTargets(stage.name, 1)![0];
  const key = recordKey(stage, 1);
  const run = (time: number, name: string, car = 'Kvarn 240 GL') => {
    const pace = (road.finish - START_S) / time;
    const frames: number[] = [];
    for (let t = 0; t <= time; t += 1 / 20) {
      const i = Math.min(road.xs.length - 1, Math.round(START_S + pace * t));
      frames.push(road.xs[i]!, 0, road.zs[i]!, 0, 0, 0, 1);
    }
    return { name, time, splits: [time / 2], car, ghost: { hz: 20, frames } };
  };
  const [slow, fast] = [newSecret(), newSecret()];
  const unknown = await call<BoardResponse>('/v1/board', slow, { key: 'best:Grinsbol:99:1.0.0' });
  check('board: unknown stage', unknown.status === 404 && unknown.body.error === 'unknown-stage', `${unknown.status} ${unknown.body.error}`);
  const first = await call<BoardResponse>('/v1/board', slow, { key, run: run(gold * 1.2, 'Långsam') });
  const setAt = first.body.top?.[0]?.at ?? 0;
  check(
    'board: run stored, with when it was set',
    first.status === 200 && first.body.you?.place === 1 && first.body.count === 1 && first.body.top[0]?.car === 'Kvarn 240 GL' && Math.abs(setAt - Date.now()) < 60_000,
    `${first.status}, ${JSON.stringify(first.body.you ?? first.body.error)}, set ${new Date(setAt).toISOString()}`,
  );
  const leadsOf = async (secret: string) => (await call<LeadsResponse>('/v1/board/leads', secret, {})).body.leads?.join() ?? 'none';
  const ledFirst = await leadsOf(slow);
  const wrongClass = await call<BoardResponse>('/v1/board', fast, { key, run: run(gold * 1.1, 'Snabb', 'Kaze 1.8 R') });
  check('board: a car of another class is refused', wrongClass.status === 400 && wrongClass.body.error === 'bad-run', `${wrongClass.status} ${wrongClass.body.error}`);
  const second = await call<BoardResponse>('/v1/board', fast, { key, run: run(gold * 1.1, 'Snabb') });
  check('board: a faster driver leads', second.status === 200 && second.body.you?.place === 1 && second.body.count === 2 && second.body.top.map((e) => e.name).join() === 'Snabb,Långsam', `${second.status}, ${second.body.top?.map((e) => e.name).join()}`);
  const [slowLeads, fastLeads] = [await leadsOf(slow), await leadsOf(fast)];
  check('board: leads follow the leader', ledFirst === key && slowLeads === '' && fastLeads === key, `slow ${ledFirst} then '${slowLeads}', fast '${fastLeads}'`);
  const again = await call<BoardResponse>('/v1/board', fast, { key, run: run(gold * 1.05, 'Snabb') });
  check('board: not too often', again.status === 429 && again.body.error === 'too-often', `${again.status} ${again.body.error}`);
  const top = await call<{ ghost: BoardGhost | null }>('/v1/board/ghost', slow, { key });
  const ahead = await call<{ ghost: BoardGhost | null }>('/v1/board/ghost', slow, { key, ahead: true });
  const leader = await call<{ ghost: BoardGhost | null }>('/v1/board/ghost', fast, { key, ahead: true });
  const stranger = await call<{ ghost: BoardGhost | null }>('/v1/board/ghost', newSecret(), { key, ahead: true, time: gold * 1.15 });
  check(
    'board: ghosts',
    top.body.ghost?.name === 'Snabb' && top.body.ghost.at > 0 && top.body.ghost.ghost.frames.length === run(gold * 1.1, '').ghost.frames.length && top.body.ghost.splits.length === 1 && ahead.body.ghost?.name === 'Snabb' && leader.body.ghost === null && stranger.body.ghost?.name === 'Snabb',
    `top ${top.body.ghost?.name}, ahead of the slow ${ahead.body.ghost?.name}, ahead of the leader ${leader.body.ghost}, ahead of ${(gold * 1.15).toFixed(0)} s ${stranger.body.ghost?.name}`,
  );
  check('board: a car as sold has no parts', top.body.ghost?.parts === undefined && top.body.ghost?.rules === undefined, 'none');

  // A built car: the server works its class out itself, whatever the run says, and keeps the parts for the ghost.
  const built = newSecret();
  const parts = { airfilter: 1, rallytyres: 1, cams: 1, exhaust: 1, racecat: 1, stripped: 1 };
  const key2 = recordKey(stage, 2);
  const low = await call<BoardResponse>('/v1/board', built, { key, run: { ...run(gold * 1.1, 'Byggd', 'Ljung 1600 S'), parts, tier: 1, rules: 99 } });
  const right = await call<BoardResponse>('/v1/board', built, { key: key2, run: { ...run(gold * 1.1, 'Byggd', 'Ljung 1600 S'), parts, tier: 1, rules: 99 } });
  check('board: a built car only in the class its parts give', low.status === 400 && low.body.error === 'bad-run' && right.status === 200 && right.body.you?.place === 1, `class 1 ${low.status}, class 2 ${right.status}`);
  const kept = await call<{ ghost: BoardGhost | null }>('/v1/board/ghost', slow, { key: key2 });
  check('board: its parts and the server\'s own rules come with the ghost', JSON.stringify(kept.body.ghost?.parts) === JSON.stringify(parts) && kept.body.ghost?.rules === CLASS_RULES, `rules ${kept.body.ghost?.rules}`);
  const arashi = { ...run(gold * 1.1, 'Arashi', 'Arashi III 2.0 Turbo'), parts: { gravelslicks: 1 } };
  const key4 = recordKey(stage, 4);
  const old = await call<BoardResponse>('/v1/board', newSecret(), { key: key4, run: { ...arashi, rules: 2 } });
  const ghost = await call<{ ghost: BoardGhost | null }>('/v1/board/ghost', slow, { key: key4 });
  const wrong = await call<BoardResponse>('/v1/board', newSecret(), { key: key4, run: { ...arashi, rules: CLASS_RULES } });
  const current = await call<BoardResponse>('/v1/board', newSecret(), { key: recordKey(stage, 3), run: { ...arashi, rules: CLASS_RULES } });
  check('board: a frozen Arashi keeps class 4, new entries use class 3', old.status === 200 && ghost.body.ghost?.rules === 2 && wrong.status === 400 && current.status === 200, [old.status, ghost.body.ghost?.rules, wrong.status, current.status].join(', '));
  // The same result sent twice, as after an answer that was lost.
  const resent = await call<BoardResponse>('/v1/board', built, { key: key2, run: { ...run(gold * 1.1, 'Byggd', 'Ljung 1600 S'), parts } });
  const after = await call<BoardResponse>('/v1/board', built, { key: key2 });
  check('board: the same run twice is one entry', after.body.count === 1 && after.body.you?.place === 1, `${resent.status}, ${after.body.count} on the board`);
  const turbo = { ...run(gold * 1.1, 'Turbo', 'Kvarn 240 GL'), parts: { turbokit: 2 }, rules: CLASS_RULES };
  const under = await call<BoardResponse>('/v1/board', newSecret(), { key, run: turbo });
  const lifted = await call<BoardResponse>('/v1/board', newSecret(), { key: key2, run: turbo });
  check('board: GL on mild boost must enter class 2', under.status === 400 && lifted.status === 200, [under.status, lifted.status].join(', '));
}

// 4. Own stages: the day's quota, build tickets and the map data proxy's checks, saving, sharing, listing and
// deleting. From an address of its own, so the requests don't count against the other tests' limit.
{
  let ip = 0;
  const call = async <T>(path: string, secret: string | null, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'CF-Connecting-IP': `198.51.100.${ip++ % 250}`, ...(secret ? { Authorization: `Bearer ${secret}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as T & { error?: string } };
  };
  const box = [59.9, 14.9, 60.0, 15.1];
  // A straight 2 km stage.
  const stage: CustomStage = {
    v: 1,
    name: 'Provsträckan',
    season: 'winter',
    light: 'day',
    start: { lat: 60, lon: 15 },
    finish: { lat: 60.018, lon: 15 },
    road: Array.from({ length: 101 }, (_, i) => [0, i * 20, 0, 6]),
    surfaces: 'g'.repeat(101),
    spurs: [],
    landmarks: [],
    lidar: true,
    ground: { near: pack([[0, 0], [1, 0], [0, 2]], [0, 0.5, -1], 0.1) },
  };
  const me = newSecret();
  const q0 = await call<{ tickets: number; saves: number; left: number; total: number }>('/v1/stages/quota', me, {});
  check('a new account may build today', q0.status === 200 && q0.body.saves === 1 && q0.body.tickets === 3 && q0.body.left === 10 && q0.body.total === 10, JSON.stringify(q0.body));
  const noTicket = await call('/v1/stages', me, { stage, ticket: 'f'.repeat(32) });
  check('no stage is saved without a build ticket', noTicket.status === 429, `${noTicket.status} ${noTicket.body?.error}`);
  const badBox = await call('/v1/stages/ticket', me, { box: [50, 10, 60, 20] });
  check('a build ticket only for a small box', badBox.status === 400, `${badBox.status} ${badBox.body?.error}`);
  const pass = await call<{ ticket: string; lidar: boolean }>('/v1/stages/ticket', me, { box });
  check('a build ticket', pass.status === 200 && /^[0-9a-f]{32}$/.test(pass.body.ticket) && pass.body.lidar === false, `lidar ${pass.body.lidar} without a Lantmäteriet login`);
  const data = (path: string, range = 'bytes=0-15') => call(`/v1/data/${path}`, null, undefined, { Range: range });
  const bad = await Promise.all([
    data(`${'0'.repeat(32)}/slu/slu_forest_map/2018/data/Gran_andel.tif`),
    data(`${pass.body.ticket}/slu/etc/passwd`),
    data(`${pass.body.ticket}/slu/slu_forest_map/2018/data/Gran_andel.tif`, 'bytes=0-99999999'),
    data(`${pass.body.ticket}/lm/66_50/m668_505.tif`),
  ]);
  check('the data proxy refuses what a ticket does not allow', bad.map((r) => r.status).join() === '403,400,416,503', `unknown ticket, another file, a huge range, laser data without a login: ${bad.map((r) => r.status).join(', ')}`);
  const broken = await call('/v1/stages', me, { stage: { ...stage, road: stage.road.slice(0, 20), surfaces: 'g'.repeat(20) }, ticket: pass.body.ticket });
  check('a stage under 1 km is refused', broken.status === 400, `${broken.status} ${broken.body?.error}`);
  const saved = await call<{ id: string }>('/v1/stages', me, { stage, ticket: pass.body.ticket });
  const shared = await call<CustomStage>(`/v1/stages/${saved.body.id}`, null);
  check(
    'a stage is saved and shared by its id, with its ground',
    saved.status === 200 && shared.status === 200 && shared.body.name === stage.name && shared.body.road.length === 101 && JSON.stringify(shared.body.ground) === JSON.stringify(stage.ground),
    `${saved.body.id}: ${shared.body?.name}, ground ${JSON.stringify(shared.body?.ground)}`,
  );
  type Mine = { stages: { id: string; name: string; season: string; light: string; length: number; created: number }[] };
  const mine = await call<Mine>('/v1/stages/mine', me, {});
  const notMine = await call<Mine>('/v1/stages/mine', newSecret(), {});
  const first = mine.body.stages?.[0];
  check(
    "an account lists its own stages, and no one else's",
    mine.status === 200 && mine.body.stages.length === 1 && first?.id === saved.body.id && first.name === stage.name && first.season === 'winter' && first.length === 2000 && Date.now() - first.created < 600_000 && notMine.status === 200 && notMine.body.stages.length === 0,
    `${first?.name}, ${first?.length} m, ${first?.season}; another account ${notMine.body.stages?.length}`,
  );
  const anonymous = await call('/v1/stages/mine', null, {});
  check('the list needs an account', anonymous.status === 401, String(anonymous.status));
  const byOther = await call('/v1/stages/delete', newSecret(), { id: saved.body.id });
  const stillThere = await call(`/v1/stages/${saved.body.id}`, null);
  const deleted = await call('/v1/stages/delete', me, { id: saved.body.id });
  const gone = await call(`/v1/stages/${saved.body.id}`, null);
  const afterDelete = await call<Mine>('/v1/stages/mine', me, {});
  const twice = await call('/v1/stages/delete', me, { id: saved.body.id });
  const quotaAfter = await call<{ saves: number }>('/v1/stages/quota', me, {});
  check(
    'only its builder deletes a stage, and its link stops working',
    byOther.status === 404 && stillThere.status === 200 && deleted.status === 200 && gone.status === 404 && afterDelete.body.stages.length === 0 && twice.status === 404 && quotaAfter.body.saves === 0,
    `another account ${byOther.status}, the builder ${deleted.status}, then the link ${gone.status}, again ${twice.status}, today's stage still used`,
  );
  const again = await call('/v1/stages/ticket', me, { box });
  const q1 = await call<{ saves: number; left: number }>('/v1/stages/quota', me, {});
  check("one stage per account and day", again.status === 429 && again.body.error === 'limit' && q1.body.saves === 0 && q1.body.left === 9, `${again.status} ${again.body?.error}, ${q1.body.left} left for everyone`);
  // Nine more players reserve the rest of the day's ten; the next is told to come back tomorrow.
  const others = await Promise.all(Array.from({ length: 9 }, () => call<{ ticket: string }>('/v1/stages/ticket', newSecret(), { box })));
  const late = newSecret();
  const tooLate = await call('/v1/stages/ticket', late, { box });
  const lateQuota = await call<{ left: number }>('/v1/stages/quota', late, {});
  check('ten stages a day for everyone', others.every((r) => r.status === 200) && tooLate.status === 429 && tooLate.body.error === 'busy' && lateQuota.body.left === 0, `the 11th: ${tooLate.status} ${tooLate.body?.error}, ${lateQuota.body.left} left`);
  const missing = await call('/v1/stages/abcdefgh23', null);
  check('an unknown stage', missing.status === 404, String(missing.status));
}

// 5. Too many requests from one address. Last, and from an address of its own. 250 spans two of the limit's minutes.
{
  const from = async (ip: string) => (await fetch(`${url}/v1/sync`, { method: 'POST', headers: { 'CF-Connecting-IP': ip } })).status;
  const statuses: number[] = [];
  for (let i = 0; i < 250 && statuses.at(-1) !== 429; i++) statuses.push(await from('192.0.2.9'));
  const other = await from('192.0.2.10');
  check('rate limit per address', statuses.length > 120 && statuses.at(-1) === 429 && other === 401, `429 at request ${statuses.length}, another address ${other}`);
}

if (failures) {
  console.log(`\n${failures} test(s) failed\n${log}`);
  process.exit(1);
}
console.log('\nAll sync server tests passed');
process.exit(0);
