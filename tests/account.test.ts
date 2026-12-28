import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createServer } from 'vite';
import { accountIdFor, batches, CAREER_KEY, careerOf, CAREER_VERSION, OLD_CAREER_KEY, type OldCareerState, isCareerState, isSecret, newSecret, recordKey, replaces, sanitize, type AccountData, type Stamped, type StageRecord, type SyncRequest } from '../src/account/protocol';
import { recoveryKey, secretFromKey } from '../src/account/recoveryKey';
import { fullBuild, SAVES } from './garageSaves';
import { stageTargets, TIERS } from '../src/career/career';
import { Stage, START_S, type StageDef } from '../src/physics/stage';
import { FULL_STAGES, stageByName, STAGES } from '../src/physics/stages';
import { loadGhosts, loadRecord, saveRecord } from '../src/records';
import { visibleNews } from '../src/news';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}

// 1. Secret, account id and recovery key.
{
  const secret = newSecret();
  const id = await accountIdFor(secret);
  check('secret and id', isSecret(secret) && isSecret(id) && id !== secret && id === (await accountIdFor(secret)), `${secret} → ${id}`);
  const key = recoveryKey(secret);
  const back = secretFromKey(key.toLowerCase().replace(/1/g, 'l').replace(/0/g, 'o'));
  check('recovery key round trip', /^([0-9A-Z]{4}-){6}[0-9A-Z]{4}$/.test(key) && back === secret, key);
  // Change one character: the check bits should reject almost all typos.
  let accepted = 0;
  for (let i = 0; i < key.length; i++) {
    if (key[i] === '-') continue;
    for (const c of '0123456789ABCDEFGHJKMNPQRSTVWXYZ') {
      if (c !== key[i] && secretFromKey(key.slice(0, i) + c + key.slice(i + 1))) accepted++;
    }
  }
  check('mistyped key rejected', accepted < 5, `${accepted} of ${28 * 31} single-character errors accepted`);
  check('garbage rejected', secretFromKey('hej') === null && secretFromKey('') === null, 'ok');
}

// News: new since the last visit, or under three days old.
{
  const news = ['2026-12-01', '2026-12-05', '2026-12-07'].map((date) => ({ date, sv: date, en: date }));
  const shown = (last: string, now: string) => visibleNews(news, Date.parse(last), Date.parse(now)).map((n) => n.date).join(' ');
  check('news since last visit', shown('2026-11-30', '2026-12-10') === '2026-12-01 2026-12-05 2026-12-07', shown('2026-11-30', '2026-12-10'));
  check('news under three days old', shown('2026-12-07T12:00', '2026-12-07T13:00') === '2026-12-05 2026-12-07', shown('2026-12-07T12:00', '2026-12-07T13:00'));
}

// 2. Merging: lowest time wins, regardless of order.
{
  const rec = (time: number, at: number): Stamped => [JSON.stringify({ time, splits: [time / 3, (2 * time) / 3] }), at];
  const fast = rec(88.5, 1);
  const slow = rec(91.2, 2);
  const k = recordKey({ name: 'Skogsberg', version: '1.0.0', recordsSince: '1.0.0' }, 1);
  check('lowest time wins', replaces(k, fast, slow) && !replaces(k, slow, fast) && replaces(k, slow, undefined) && !replaces(k, fast, fast), 'faster replaces slower, not the other way round');
  const key = recordKey({ name: 'Skogsberg', version: '1.2.3', recordsSince: '1.2.0' }, 1);
  const clean = sanitize({
    [key]: fast,
    'best:Skogsberg': fast, // without version epoch
    'best:Skogsberg:1:1.2.0': fast, // without class, from before the four classes
    'best:Skogsberg:1:1.2.0:2': fast,
    [`${key}x`]: fast,
    [recordKey({ name: 'Skogsberg', version: '2.0.0', recordsSince: '2.0.0' }, 1)]: [JSON.stringify({ time: -1, splits: [] }), 1],
    other: ['x', 1],
  });
  check('sanitizing', Object.keys(clean).join() === key && key === 'best:Skogsberg:1:1.2.0:c1', Object.keys(clean).join() || 'empty');
  check('broken data', Object.keys(sanitize(null)).length === 0 && Object.keys(sanitize([1, 2])).length === 0 && Object.keys(sanitize({ [key]: ['{', 1] })).length === 0, 'ok');
}

// 2b. Every stage's record gets through: a key the sanitizing refuses is dropped without a word, and never syncs.
{
  const all = [...STAGES, ...FULL_STAGES];
  const dropped = all.filter((s) => TIERS.some((tier) => !Object.keys(sanitize({ [recordKey(s, tier)]: [JSON.stringify({ time: 100, splits: [] }), 1] })).length));
  check('every stage syncs in every class', dropped.length === 0, dropped.map((s) => s.name).join(', ') || `${all.length} stages`);
  const keys = TIERS.map((tier) => recordKey(all[0]!, tier));
  check('a key per car class', new Set(keys).size === 4 && keys.every((k, i) => k.endsWith(`:c${i + 1}`)), keys.join(', '));
}

// 2c. The career's experience and achievements: optional, bounded, and an old career without them still passes.
{
  const old = { version: CAREER_VERSION, money: 100, garage: { 'Kvarn 240 GL': { owned: [], fitted: {} } } };
  const stats = { m: 52_300, stages: 11, gold: 3, silver: 2, bronze: 1, clean: 4, champs: 1, wins: 1 };
  const full = { ...old, cars: { 'Kvarn 240 GL': stats }, achievements: { 'km-100': 1_765_000_000_000, 'gold-1': 1 }, counts: { weeks: 3, podiums: 1 } };
  check('career: old without the new fields', isCareerState(old), 'accepted');
  check('career: with stats, achievements and counts', isCareerState(full) && Object.keys(sanitize({ [CAREER_KEY]: [JSON.stringify(full), 1] })).length === 1, 'accepted and synced');
  const broken = [
    { ...full, cars: { 'Kvarn 240 GL': { ...stats, m: -1 } } },
    { ...full, cars: { 'Kvarn 240 GL': { ...stats, gold: 1.5 } } },
    { ...full, cars: { 'Kvarn 240 GL': { m: 1 } } },
    { ...full, cars: { '<b>': stats } },
    { ...full, cars: [stats] },
    { ...full, cars: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`Bil ${i}`, stats])) },
    { ...full, achievements: { 'KM 100': 1 } },
    { ...full, achievements: { 'km-100': 'yes' } },
    { ...full, achievements: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`a-${i}`, 1])) },
    { ...full, counts: { weeks: -2 } },
    { ...full, counts: { ['x'.repeat(31)]: 1 } },
    { ...full, counts: null },
  ];
  const passed = broken.filter((c) => isCareerState(c));
  check('career: broken or too large stats are rejected', passed.length === 0, `${broken.length - passed.length} of ${broken.length} rejected`);
  // The game has 18 championships in four classes, results kept per championship and class.
  const ids = Array.from({ length: 120 }, (_, i) => `mastarskap-${i}:${(i % 4) + 1}`);
  const many = { ...old, wonOn: Object.fromEntries(ids.map((id) => [id, ['easy', 'hard']])) };
  const tooMany = Array.from({ length: 201 }, (_, i) => `m-${i}:1`);
  check('career: room for many championships won', isCareerState(many) && !isCareerState({ ...old, wonOn: Object.fromEntries(tooMany.map((id) => [id, ['easy']])) }), '120 accepted, 201 rejected');
}

// 3. Syncing in parts, so every stage's ghost together stays under the server's body limit.
{
  const data: AccountData = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`k${i}`, ['x'.repeat(100), i] as Stamped]));
  const parts = batches(data, 250);
  const sizes = parts.map((p) => Object.keys(p).length);
  check('sync in parts', sizes.join() === '2,2,2,1' && JSON.stringify(Object.assign({}, ...parts)) === JSON.stringify(data), sizes.join());
  check('nothing to send still syncs', batches({}).length === 1, `${batches({}).length} part`);
}

// 4. Records in the browser: time in localStorage, ghost in IndexedDB. Both are faked.
{
  const local = new Map<string, string>();
  const idb = new Map<string, unknown>();
  Object.assign(globalThis, {
    // Its keys are listed as its own, as in a browser.
    localStorage: new Proxy({
      getItem: (k: string) => local.get(k) ?? null,
      setItem: (k: string, v: string) => void local.set(k, v),
      removeItem: (k: string) => void local.delete(k),
      clear: () => local.clear(),
      key: (i: number) => [...local.keys()][i] ?? null,
      get length() {
        return local.size;
      },
    }, { ownKeys: () => [...local.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }),
  });
  const stage = (name: string) => ({ name, version: '1.0.0', recordsSince: '1.0.0' }) as StageDef;
  const run = (time: number): StageRecord => ({ time, splits: [], ghost: { hz: 20, frames: [time, 0, 0, 0, 0, 0, 1] } });
  const inLocal = (name: string) => JSON.parse(local.get(`rally.best.${name}:c1`)!) as StageRecord;

  saveRecord(stage('A'), 1, run(90));
  check('without IndexedDB', !!inLocal('A').ghost && loadRecord(stage('A'), 1)?.ghost?.frames[0] === 90, 'ghost stays in localStorage');

  const answer = (result: unknown) => {
    const request = { result, onsuccess: () => {} };
    queueMicrotask(() => request.onsuccess());
    return request;
  };
  let refuse = false;
  const database = {
    transaction() {
      const tx = {
        error: null,
        oncomplete: () => {},
        onabort: () => {},
        objectStore: () => ({
          getAllKeys: () => answer([...idb.keys()]),
          getAll: () => answer([...idb.values()]),
          put: (value: unknown, key: string) => void (refuse || idb.set(key, structuredClone(value))),
        }),
      };
      queueMicrotask(() => (refuse ? tx.onabort() : tx.oncomplete()));
      return tx;
    },
  };
  Object.assign(globalThis, { indexedDB: { open: () => answer(database) } });
  idb.set('B:c1', { time: 80, version: '1.0.0', ghost: run(80).ghost });
  local.set('rally.best.B:c1', JSON.stringify({ time: 80, splits: [], version: '1.0.0' }));
  await loadGhosts();
  check('old ghost moved', idb.has('A:c1') && !inLocal('A').ghost && inLocal('A').time === 90 && loadRecord(stage('A'), 1)?.ghost?.frames[0] === 90, 'out of localStorage, still loaded');
  check('ghost read at startup', loadRecord(stage('B'), 1)?.ghost?.frames[0] === 80, 'from IndexedDB');

  saveRecord(stage('C'), 1, run(70));
  check('new ghost', !inLocal('C').ghost && idb.has('C:c1') && loadRecord(stage('C'), 1)?.ghost?.frames[0] === 70, 'only the time in localStorage');
  saveRecord(stage('C'), 2, run(50));
  check('a faster class', loadRecord(stage('C'), 1)?.ghost?.frames[0] === 70 && loadRecord(stage('C'), 2)?.ghost?.frames[0] === 50, 'leaves the class 1 record and ghost alone');
  local.set('rally.best.C:c1', JSON.stringify({ time: 69, splits: [], version: '1.0.0' }));
  check("another run's ghost", loadRecord(stage('C'), 1)?.time === 69 && !loadRecord(stage('C'), 1)?.ghost, 'not shown');

  refuse = true;
  saveRecord(stage('D'), 1, run(60));
  await new Promise((r) => setTimeout(r, 0));
  check('IndexedDB refuses', !!inLocal('D').ghost, 'ghost kept in localStorage');
}

// 5. A sync sends only what the server lacks. sync.ts reads Vite's env, so Vite loads it; the server is faked,
// but merges with the real rules.
{
  const server = new Map<string, { stamped: Stamped; seq: number }>();
  let seq = 0;
  let offline = false;
  /** A key the server doesn't know, and so drops. */
  let dropped = '';
  /** How many more requests are answered before the server goes quiet. */
  let answers = Infinity;
  /** The most entries in one answer; entries from the same request stay together, as on the real server. */
  let perAnswer = Infinity;
  let sentKeys: string[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    if (offline || answers-- <= 0) throw new Error('offline');
    const { since, changes } = JSON.parse(init.body as string) as SyncRequest;
    sentKeys.push(...Object.keys(changes));
    seq++;
    for (const [k, v] of Object.entries(changes)) if (k !== dropped && replaces(k, v, server.get(k)?.stamped)) server.set(k, { stamped: v, seq });
    const newer = [...server].filter(([, e]) => e.seq > since).sort((a, b) => a[1].seq - b[1].seq);
    let end = Math.min(perAnswer, newer.length);
    while (end < newer.length && newer[end]![1].seq === newer[end - 1]![1].seq) end++;
    const more = end < newer.length;
    return Response.json({ cursor: more ? newer[end - 1]![1].seq : seq, changes: Object.fromEntries(newer.slice(0, end).map(([k, e]) => [k, e.stamped])), more });
  }) as typeof fetch;

  process.env.VITE_SYNC_URL = 'http://sync.test';
  const vite = await createServer({ configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, ws: false, watch: null } });
  const { syncNow, restore, resetAccount, syncStatus, caughtUp } = (await vite.ssrLoadModule('/src/account/sync.ts')) as typeof import('../src/account/sync');

  const [first, second] = STAGES;
  const whole = FULL_STAGES[0]!;
  const store = (stage: StageDef, time: number) => localStorage.setItem(`rally.best.${stage.name}:c1`, JSON.stringify({ time, splits: [], version: stage.version }));
  const storeCareer = (updatedAt: number) => localStorage.setItem('rally.career-5', JSON.stringify({ career: { version: CAREER_VERSION, money: 100, garage: {} }, updatedAt }));
  /** The keys one sync sends. */
  const sync = async (run: () => Promise<unknown> = syncNow) => {
    sentKeys = [];
    await run();
    return sentKeys.sort().join();
  };
  const keys = (...k: string[]) => k.sort().join();
  const all = keys(CAREER_KEY, recordKey(first!, 1), recordKey(whole, 1));
  const expect = (name: string, got: string, want: string) => check(name, got === want, got || 'nothing');

  store(first!, 90);
  store(whole, 500);
  storeCareer(5);
  // As saved by earlier versions, which counted everything as sent.
  localStorage.setItem('rally.account', JSON.stringify({ secret: newSecret(), cursor: 0, changedAt: 1, pushedAt: 1 }));
  expect('first sync after the update sends all', await sync(), all);
  expect('nothing changed', await sync(), '');
  storeCareer(6);
  expect('only the career', await sync(), CAREER_KEY);

  store(first!, 85);
  offline = true;
  await sync();
  check('offline', syncStatus().phase === 'failed', syncStatus().phase);
  offline = false;
  expect('sent when back online', await sync(), recordKey(first!, 1));

  localStorage.setItem(`rally.best.${first!.name}:c2`, JSON.stringify({ time: 60, splits: [], version: first!.version }));
  expect('a class 2 record', await sync(), recordKey(first!, 2));
  check('beats no class 1 record', (JSON.parse(server.get(recordKey(first!, 1))!.stamped[0]) as StageRecord).time === 85, 'both kept on the server');

  // The daily bonus waits for this: saved on an old career, it would replace a newer one on the server.
  offline = true;
  const behind = await caughtUp();
  offline = false;
  const upToDate = await caughtUp();
  check('caught up only when the server answers', !behind && upToDate, `offline ${behind}, online ${upToDate}`);

  server.set(recordKey(second!, 1), { stamped: [JSON.stringify({ time: 70, splits: [], version: second!.version }), 1], seq: ++seq });
  await sync();
  check("another device's record", !!localStorage.getItem(`rally.best.${second!.name}:c1`), 'imported');
  expect('not sent back', await sync(), '');

  // A career saved by a device whose clock is ahead: what is earned here afterwards must still win on the server.
  const { loadCareer, saveCareer } = (await vite.ssrLoadModule('/src/career/store.ts')) as typeof import('../src/career/store');
  server.set(CAREER_KEY, { stamped: [JSON.stringify({ version: CAREER_VERSION, money: 5000, garage: { 'Kvarn 240 GL': { owned: [], fitted: {} } } }), Date.now() + 2 * 3600_000], seq: ++seq });
  await sync();
  saveCareer({ ...loadCareer().career, money: 9000 });
  await sync();
  const kept = (JSON.parse(server.get(CAREER_KEY)!.stamped[0]) as { money: number }).money;
  check('a change beats a career from a clock ahead', kept === 9000 && loadCareer().career.money === 9000, `${kept} kr on the server`);

  // A restore the server doesn't answer changes nothing. Had it switched, the next change here would overwrite that account's career.
  const stored = () => `${localStorage.getItem('rally.account')} ${localStorage.getItem('rally.career-5')}`;
  const before = stored();
  offline = true;
  const offlineResult: unknown = await restore(newSecret());
  offline = false;
  check('restore offline changes nothing', offlineResult === false && stored() === before, offlineResult === false ? 'same account and career' : `returned ${offlineResult}`);

  // The restored account's career replaces this device's, so only the records go.
  server.clear();
  expect('restore sends the records', await sync(() => restore(newSecret())), keys(recordKey(first!, 1), recordKey(first!, 2), recordKey(second!, 1), recordKey(whole, 1)));
  server.clear();
  server.set(CAREER_KEY, { stamped: [JSON.stringify({ version: CAREER_VERSION, money: 999, garage: {} }), 3], seq: ++seq });
  storeCareer(50);
  localStorage.setItem('rally.board.sent', JSON.stringify({ k: 200 }));
  const sentOnRestore = await sync(() => restore(newSecret()));
  const money = (JSON.parse(localStorage.getItem('rally.career-5')!) as { career: { money: number } }).career.money;
  check("restore takes the account's career", money === 999 && !sentOnRestore.split(',').includes(CAREER_KEY), `${money} kr, sent ${sentOnRestore || 'nothing'}`);
  check("restore forgets the other account's sent times", localStorage.getItem('rally.board.sent') === null, "its runs go to the leaderboards");

  // A large account comes in parts; the career, often the latest change, comes last.
  const third = STAGES[2]!;
  const put = (key: string, value: unknown) => server.set(key, { stamped: [JSON.stringify(value), 3], seq: ++seq });
  server.clear();
  put(recordKey(third, 1), { time: 75, splits: [], version: third.version });
  put(CAREER_KEY, { version: CAREER_VERSION, money: 555, garage: {} });
  perAnswer = 1;
  storeCareer(50);
  const untouched = stored();
  answers = 1;
  const cutOff = await restore(newSecret());
  answers = Infinity;
  check('restore cut off between parts changes nothing', !cutOff && stored() === untouched, cutOff ? 'switched' : 'same account and career');
  await restore(newSecret());
  const restored = (JSON.parse(localStorage.getItem('rally.career-5')!) as { career: { money: number } }).career.money;
  check('restore fetches every part', restored === 555 && !!localStorage.getItem(`rally.best.${third.name}:c1`), `${restored} kr`);

  const fourth = STAGES[3]!;
  put(recordKey(fourth, 1), { time: 76, splits: [], version: fourth.version });
  put(CAREER_KEY, { version: CAREER_VERSION, money: 556, garage: {} });
  server.get(CAREER_KEY)!.stamped[1] = Date.now() + 1000;
  await syncNow();
  const synced = (JSON.parse(localStorage.getItem('rally.career-5')!) as { career: { money: number } }).career.money;
  check('one sync fetches every part', synced === 556 && !!localStorage.getItem(`rally.best.${fourth.name}:c1`), `${synced} kr`);
  perAnswer = Infinity;

  // Format 4: read and synced as it is until something changes, and never over a career in the current format.
  {
    const own = () => localStorage.getItem('rally.career-5');
    const legacy = (career: OldCareerState, updatedAt: number) => {
      localStorage.removeItem('rally.career-5');
      localStorage.setItem('rally.career-4', JSON.stringify({ career, updatedAt }));
    };
    /** Another device: its storage is empty, and it restores the account. */
    const secondDevice = async () => {
      const { secret } = JSON.parse(localStorage.getItem('rally.account')!) as { secret: string };
      localStorage.clear();
      await restore(secret);
    };
    const old = SAVES.bothHandbrakes;
    server.clear();
    localStorage.removeItem('rally.account');
    legacy(old, 100);
    expect('format 4 is sent as it is', (await sync()).split(',').filter((k) => k.startsWith('career')).join(), OLD_CAREER_KEY);
    check('format 4 is left alone until a change', own() === null && server.get(OLD_CAREER_KEY)!.stamped[0] === JSON.stringify(old) && loadCareer().career.garage['Kvarn 240 GL']!.owned.length === 2, 'read, not saved');
    await secondDevice();
    check('format 4 restored on a second device', own() === null && loadCareer().updatedAt === 100 && loadCareer().career.garage['Kvarn 240 GL']!.fitted.handbrake === 'hydrohandbrake1', 'migrated there too');

    // The first change saves the current format; the old career stays behind.
    saveCareer(fullBuild());
    const at = loadCareer().updatedAt;
    expect('a change is sent in the current format', await sync(), CAREER_KEY);
    check('the career from before the migration is kept', localStorage.getItem('rally.career-4') === JSON.stringify({ career: old, updatedAt: 100 }), 'as it was');
    const built = JSON.stringify(fullBuild());
    await secondDevice();
    check('the whole build on a second device', JSON.stringify(loadCareer().career) === built && loadCareer().updatedAt === at, `${built.length} characters`);
    expect('and it sends nothing back', await sync(), '');

    // A device still on an older game, whose clock and career are ahead, then loads this one.
    server.set(OLD_CAREER_KEY, { stamped: [JSON.stringify({ ...old, money: 1 }), at + 1e6], seq: ++seq });
    await sync();
    check('an older game elsewhere changes nothing', JSON.stringify(loadCareer().career) === built, 'its career is left unread');
    legacy({ ...old, money: 2 }, at + 2e6);
    localStorage.setItem('rally.account', JSON.stringify({ ...JSON.parse(localStorage.getItem('rally.account')!), cursor: 0, sent: {} }));
    await sync();
    check('a later format 4 career gives way to the current format', JSON.stringify(loadCareer().career) === built && JSON.stringify(careerOf(server.get(CAREER_KEY)!.stamped)) === built, 'here and on the server');

    // A server from before the format drops the career: it is sent again until the server has it.
    dropped = CAREER_KEY;
    saveCareer({ ...fullBuild(), money: 77 });
    await sync();
    const again = await sync();
    dropped = '';
    const after = await sync();
    check('a career an older server drops is sent again', again === CAREER_KEY && after === CAREER_KEY && (await sync()) === '' && careerOf(server.get(CAREER_KEY)!.stamped)?.money === 77, 'until it is stored');

    // Signing out: neither format is left to start from.
    await resetAccount();
    check('signing out leaves no career', own() === null && localStorage.getItem('rally.career-4') === null && loadCareer().updatedAt === 0 && !loadCareer().old, 'both formats gone');
    await restore(newSecret());
    check('the account restores after signing out', loadCareer().career.money === 77 && loadCareer().career.garage['Kvarn 240 GL']!.builds!.length === 2, 'whole build');
  }

  // The leads behind Enstaka lopp's laurel wreaths follow the boards as read.
  const { flushPending, leads, noteBoard, submitRun, takeLeads, weeklyLeadLost } = (await vite.ssrLoadModule('/src/board.ts')) as typeof import('../src/board');
  const read = (place: number | null) => noteBoard('k', { top: [], count: 3, you: place ? { place, time: 90 } : null });
  read(1);
  const led = leads().has('k');
  read(2);
  check('leads follow the board', led && !leads().has('k'), `${led} then ${leads().has('k')}`);
  read(1);
  const lost = takeLeads(['m']).join();
  const twice = takeLeads(['m']).join();
  check('a lost lead is told once', lost === 'k' && twice === '' && [...leads()].join() === 'm', `'${lost}' then '${twice}'`);
  // The weekly challenge: led in week 5, then passed; a new week starts over.
  const weekly = [weeklyLeadLost(5, 1), weeklyLeadLost(5, 2), weeklyLeadLost(5, 3), weeklyLeadLost(5, 1), weeklyLeadLost(6, null)];
  check('a lost weekly lead is told once, not across weeks', weekly.join() === 'false,true,false,false,false', weekly.join());

  // A built car's record sent without a connection waits with its parts, and is sent once, in the class it was driven in.
  const parts = { airfilter: 1, rallytyres: 1, cams: 1, exhaust: 1, racecat: 1, stripped: 1 };
  const built = { time: 80, splits: [40], car: 'Ljung 1600 S', ghost: { hz: 20, frames: [80, 0, 0, 0, 0, 0, 1] }, parts };
  localStorage.setItem(`rally.best.${first!.name}:c2`, JSON.stringify({ ...built, rules: 2, version: first!.version }));
  saveCareer({ ...loadCareer().career, driver: 'Testare' });
  const runs: { key: string; run?: { parts?: unknown } }[] = [];
  let down = true;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    if (down) throw new Error('offline');
    runs.push(JSON.parse(init.body as string));
    return Response.json({ top: [], count: 1, you: { place: 1, time: 80 } });
  }) as typeof fetch;
  const failed = await submitRun(first!, 2, built, true);
  down = false;
  await Promise.all([flushPending(), flushPending()]);
  await flushPending();
  check('a built record waits out a lost connection, and is sent once', !!failed && typeof failed === 'object' && 'error' in failed && runs.length === 1 && runs[0]!.key === recordKey(first!, 2) && JSON.stringify(runs[0]!.run?.parts) === JSON.stringify(parts), `${runs.length} sent, to ${runs[0]?.key}`);

  // The queue outlives a server older than the game, and a flush with nothing to send. The run is one the check here passes.
  {
    const stage = stageByName('Grinsbol')!;
    const road = new Stage(stage);
    const time = stageTargets(stage.name, 1)![0] * 1.2;
    const frames = Array.from({ length: Math.ceil(time * 20) }, (_, i) => {
      const at = Math.min(road.xs.length - 1, Math.round(START_S + ((road.finish - START_S) * i) / 20 / time));
      return [road.xs[at]!, 0, road.zs[at]!, 0, 0, 0, 1];
    }).flat();
    // The check above has sent a faster one to the same board.
    localStorage.removeItem('rally.board.sent');
    const lifted = { time, splits: [time / 2], car: 'Ljung 1600 S', ghost: { hz: 20, frames }, parts };
    localStorage.setItem(`rally.best.${stage.name}:c2`, JSON.stringify({ ...lifted, version: stage.version }));
    const waiting = () => Object.keys(JSON.parse(localStorage.getItem('rally.board.pending') ?? '{}')).length;
    let answer = () => Response.json({ error: 'bad-run' }, { status: 400 });
    let sends = 0;
    globalThis.fetch = (async () => (sends++, answer())) as typeof fetch;
    await flushPending();
    await submitRun(stage, 2, lifted, true);
    const refused = waiting();
    await submitRun(stage, 1, lifted, true);
    check('a run only an older server refuses waits', refused === 1 && waiting() === 1, `${refused} waiting, and a run the game itself refuses is dropped`);
    answer = () => Response.json({ top: [], count: 1, you: { place: 1, time } });
    sends = 0;
    await flushPending();
    check('sent to the updated server, also after a flush with nothing to send', sends === 1 && waiting() === 0, `${sends} sent, ${waiting()} waiting`);

    // The answer was lost and the board has been read since: the run is there, so nothing is left to send.
    localStorage.setItem('rally.board.pending', JSON.stringify({ [recordKey(stage, 2)]: { stage: stage.name, tier: 2, time } }));
    await flushPending();
    sends = 0;
    await flushPending();
    check('a run already on the board stops waiting', sends === 0 && waiting() === 0, `${sends} more requests`);
  }
  await vite.close();
}

// 6. The service worker serves the game's files even when the browser's storage is full or can't be opened.
{
  const full = () => Promise.reject(new DOMException('full', 'QuotaExceededError'));
  const served = async (open: () => Promise<unknown>) => {
    let onFetch = (_: unknown) => {};
    const self = {
      addEventListener: (type: string, f: typeof onFetch) => void (type === 'fetch' && (onFetch = f)),
      location: new URL('https://rally.test/sw.js'),
      registration: { scope: 'https://rally.test/' },
    };
    runInNewContext(readFileSync('public/sw.js', 'utf8'), { self, caches: { open }, fetch: async () => new Response('file'), URL });
    let answer: Promise<Response> | undefined;
    onFetch({ request: new Request('https://rally.test/assets/main.js'), respondWith: (r: Promise<Response>) => void (answer = r) });
    return answer!.then((r) => r.text(), (e: Error) => e.name);
  };
  const noRoom = await served(async () => ({ match: async () => undefined, put: full }));
  const noCache = await served(full);
  check('files with full storage', noRoom === 'file' && noCache === 'file', `${noRoom}, ${noCache}`);
}

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nAll account tests passed');
