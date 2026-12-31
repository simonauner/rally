/**
 * Sync server for rally-sim. One Durable Object per account holds the account's data in SQLite and merges
 * changes from devices according to `replaces` in src/account/protocol.ts: for records the lowest
 * time wins, for the career the latest change. Requests carry the account's secret, but the account is stored under
 * its SHA-256 and the secret itself is never stored.
 * The design comes from season-o-meter (sync/ there).
 */

import { DurableObject } from 'cloudflare:workers';
import { latestMonth, validMonth, type MonthlyResponse } from '../../src/account/monthly';
import { monthlyBoard, PAGE_SIZE, type Run } from './monthly';
import { accountIdFor, isDriverName, isRecordKey, isRunTime, isSecret, MAX_BODY_BYTES, replaces, sanitize, weekOf, type AccountData, type BoardEntry, type BoardGhost, type BoardResponse, type BoardRun, type LeadsResponse, type Stamped, type SyncResponse, type WeeklyResponse } from '../../src/account/protocol';
import { boardRules, boardStage, checkBoardRun } from '../../src/career/board';
import { currentCarName } from '../../src/career/career';
import { tierOf } from '../../src/career/career';
import { checkRun, weeklyChallenge } from '../../src/career/weekly';
import { isStageId } from '../../src/custom/protocol';
import { isRoomCode, parseClientMessage, POSE_HZ, type ServerMessage } from '../../src/party/protocol';
import { newRoomState, Room as RoomRules, type RoomState } from '../../src/party/room';
import { hasLidar, parseBox, proxyData, stageBody, stagesOf, type StageEnv } from './stages';

export { CustomStages } from './stages';

/** Far more tracks than the game has, but stops an account from growing without bound. */
const MAX_ENTRIES = 1000;
/** The most an account's values may hold together: about three times every track's record with its ghost. */
const MAX_ACCOUNT_LENGTH = 64 * 1024 * 1024;
/**
 * An answer stops growing here, since all of an account's ghosts together can outgrow the 32 MiB a Durable Object
 * can answer with. It stops only between two syncs' entries, so it can go over by one request's worth.
 */
const ANSWER_LENGTH = MAX_BODY_BYTES;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Row = { key: string; value: string; updated_at: number };

const toData = (rows: Iterable<Row>): AccountData => Object.fromEntries([...rows].map((r) => [r.key, [r.value, r.updated_at]]));

export class Account extends DurableObject<Env> {
  private get sql() {
    return this.ctx.storage.sql;
  }

  private lastSeq() {
    const [{ last }] = this.sql.exec<{ last: number | null }>('SELECT MAX(seq) AS last FROM entries').toArray();
    return last ?? 0;
  }

  /** The entries written since `since`, oldest first, up to about ANSWER_LENGTH; `more` if that was not all. */
  private changesSince(since: number): SyncResponse {
    const rows: Row[] = [];
    let length = 0;
    let cursor = since;
    for (const row of this.sql.exec<Row & { seq: number }>('SELECT key, value, updated_at, seq FROM entries WHERE seq > ? ORDER BY seq', since)) {
      // Entries with the same seq are never split: the cursor could not point between them.
      if (row.seq !== cursor && length >= ANSWER_LENGTH) return { cursor, changes: toData(rows), more: true };
      rows.push(row);
      length += row.value.length;
      cursor = row.seq;
    }
    return { cursor: this.lastSeq(), changes: toData(rows) };
  }

  /** Merges the device's data and returns what has changed since `since`. */
  sync(since: number, changes: AccountData): SyncResponse {
    return this.ctx.storage.transactionSync(() => {
      // The table is created only on the first sync, so a read of an unknown account stores nothing.
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS entries (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          -- Incremented on every write, so devices can ask for what is new.
          seq INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS entries_seq ON entries (seq);
      `);
      const seq = this.lastSeq() + 1;
      let written = false;
      for (const [key, incoming] of Object.entries(changes)) {
        const [row] = this.sql.exec<Row>('SELECT key, value, updated_at FROM entries WHERE key = ?', key).toArray();
        const existing: Stamped | undefined = row ? [row.value, row.updated_at] : undefined;
        if (!replaces(key, incoming, existing)) continue;
        this.sql.exec(
          `INSERT INTO entries (key, value, updated_at, seq) VALUES (?, ?, ?, ?)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, seq = excluded.seq`,
          key,
          incoming[0],
          incoming[1],
          seq,
        );
        written = true;
      }
      // Only after a write, since it reads every value.
      if (written) {
        const [{ count, length }] = this.sql.exec<{ count: number; length: number }>('SELECT COUNT(*) AS count, SUM(LENGTH(value)) AS length FROM entries').toArray();
        // A throw rolls back the transaction.
        if (count > MAX_ENTRIES || length > MAX_ACCOUNT_LENGTH) throw new HttpError(413, 'Account full');
      }
      return this.changesSince(since);
    });
  }
}

/** How many leaderboard rows are sent. */
const TOP = 50;
/** The shortest time between two submitted runs from one account; no stage is this short. */
const MIN_SUBMIT_GAP_MS = 20_000;

/** One week's leaderboard for the weekly challenge, one row per account with its best time. Runs are checked before they get here. */
export class Weekly extends DurableObject<Env> {
  private runs() {
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS runs (account TEXT PRIMARY KEY, name TEXT NOT NULL, time REAL NOT NULL, submitted_at INTEGER NOT NULL)');
  }

  /** Internal RPC only. Seal the finished week before its first page, including empty weeks. */
  monthPage(week: number, after: string, close: boolean): Run[] {
    this.runs();
    if (close && !this.ctx.storage.kv.get('sealed')) {
      if (weekOf() <= week) throw new Error('Round still open');
      this.ctx.storage.kv.put('sealed', true);
    }
    return this.ctx.storage.sql.exec<Run>('SELECT account, name, time FROM runs WHERE account > ? ORDER BY account LIMIT ?', after, PAGE_SIZE).toArray();
  }

  /** Month objects use a disjoint name from the numeric week objects. */
  monthly(month: string, account: string): Promise<MonthlyResponse> {
    return monthlyBoard(this.ctx.storage, month, account, Date.now(), (week, after, close) =>
      this.env.WEEKLY.get(this.env.WEEKLY.idFromName(String(week))).monthPage(week, after, close));
  }

  /** The leaderboard, after storing `run` if given; 'too-often' if the account submitted a run just before. */
  board(week: number, account: string, run?: { time: number; name: string }): WeeklyResponse | 'too-often' | 'week-over' {
    const sql = this.ctx.storage.sql;
    return this.ctx.storage.transactionSync(() => {
      this.runs();
      if (run) {
        const now = Date.now();
        // Recheck at the write, since validation and the RPC can straddle Monday midnight.
        if (weekOf(now) !== week || this.ctx.storage.kv.get('sealed')) return 'week-over';
        const [last] = sql.exec<{ submitted_at: number }>('SELECT submitted_at FROM runs WHERE account = ?', account).toArray();
        if (last && now - last.submitted_at < MIN_SUBMIT_GAP_MS) return 'too-often';
        sql.exec(
          `INSERT INTO runs (account, name, time, submitted_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (account) DO UPDATE SET name = excluded.name, time = MIN(time, excluded.time), submitted_at = excluded.submitted_at`,
          account,
          run.name,
          run.time,
          now,
        );
      }
      const top = sql.exec<{ name: string; time: number }>('SELECT name, time FROM runs ORDER BY time LIMIT ?', TOP).toArray();
      const [{ count }] = sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM runs').toArray();
      const [mine] = sql.exec<{ time: number }>('SELECT time FROM runs WHERE account = ?', account).toArray();
      const you = mine ? { time: mine.time, place: sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM runs WHERE time < ?', mine.time).one().n + 1 } : null;
      return { week, top, count, you };
    });
  }
}

/**
 * One stage's leaderboard in one car class (the record's key, recordKey), one row per account with its best time, the
 * car and the ghost, which others can race against. Runs are checked before they get here.
 */
export class Board extends DurableObject<Env> {
  private get sql() {
    const sql = this.ctx.storage.sql;
    // set_at: when the time was set; submitted_at: when the account last sent a run, also a slower one.
    sql.exec(`CREATE TABLE IF NOT EXISTS runs (
      account TEXT PRIMARY KEY, name TEXT NOT NULL, time REAL NOT NULL, car TEXT NOT NULL, splits TEXT NOT NULL, ghost TEXT NOT NULL,
      submitted_at INTEGER NOT NULL, set_at INTEGER NOT NULL
    ); CREATE INDEX IF NOT EXISTS runs_time ON runs (time);
    CREATE TABLE IF NOT EXISTS reported (account TEXT NOT NULL);`);
    // Boards from before set_at was kept: their times count as set when last sent.
    if (!sql.exec<{ name: string }>('PRAGMA table_info(runs)').toArray().some((c) => c.name === 'set_at'))
      sql.exec('ALTER TABLE runs ADD COLUMN set_at INTEGER NOT NULL DEFAULT 0; UPDATE runs SET set_at = submitted_at');
    // Runs from before the build was kept, and from older games since, have none: the model's own class.
    if (!sql.exec<{ name: string }>('PRAGMA table_info(runs)').toArray().some((c) => c.name === 'parts'))
      sql.exec('ALTER TABLE runs ADD COLUMN parts TEXT; ALTER TABLE runs ADD COLUMN rules INTEGER');
    return sql;
  }

  /**
   * The leaderboard, after storing `run` if given; 'too-often' if the account submitted a run just before. A slower run
   * than the account's best changes only the name shown, so a ghost always belongs to its time.
   */
  async board(key: string, account: string, run?: BoardRun): Promise<BoardResponse | 'too-often'> {
    const sql = this.sql;
    const answer = this.ctx.storage.transactionSync(() => {
      if (run) {
        const now = Date.now();
        const [last] = sql.exec<{ submitted_at: number; time: number }>('SELECT submitted_at, time FROM runs WHERE account = ?', account).toArray();
        if (last && now - last.submitted_at < MIN_SUBMIT_GAP_MS) return 'too-often';
        if (last && last.time <= run.time) sql.exec('UPDATE runs SET name = ?, submitted_at = ? WHERE account = ?', run.name, now, account);
        else
          sql.exec(
            `INSERT INTO runs (account, name, time, car, splits, ghost, submitted_at, set_at, parts, rules) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (account) DO UPDATE SET name = excluded.name, time = excluded.time, car = excluded.car,
               splits = excluded.splits, ghost = excluded.ghost, submitted_at = excluded.submitted_at, set_at = excluded.set_at,
               parts = excluded.parts, rules = excluded.rules`,
            account,
            run.name,
            run.time,
            run.car,
            JSON.stringify(run.splits),
            JSON.stringify(run.ghost),
            now,
            now,
            run.parts ? JSON.stringify(run.parts) : null,
            run.rules ?? null,
          );
      }
      const top = sql.exec<{ name: string; time: number; car: string; at: number }>('SELECT name, time, car, set_at AS at FROM runs ORDER BY time LIMIT ?', TOP).toArray() satisfies BoardEntry[];
      const [{ count }] = sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM runs').toArray();
      const [mine] = sql.exec<{ time: number }>('SELECT time FROM runs WHERE account = ?', account).toArray();
      const you = mine ? { time: mine.time, place: sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM runs WHERE time < ?', mine.time).one().n + 1 } : null;
      return { top, count, you };
    });
    // Before answering, so an account that sees itself first here is also first in Leaders.
    if (answer !== 'too-often') await this.report(key);
    return answer;
  }

  /** The reports in order, each with the leader as it is when it runs, so the last one sent is the current leader. */
  private reporting: Promise<void> = Promise.resolve();

  /**
   * Tells Leaders who leads under `key` (this board's) if that changed since it was last told (`reported`). A board from
   * before Leaders tells it on its next read. Rejects if Leaders can't be reached, and the next read tries again.
   */
  private report(key: string) {
    const done = this.reporting.then(async () => {
      const sql = this.sql;
      // The earliest set of two equal times leads.
      const [leader] = sql.exec<{ account: string }>('SELECT account FROM runs ORDER BY time, set_at LIMIT 1').toArray();
      const [told] = sql.exec<{ account: string }>('SELECT account FROM reported').toArray();
      if (!leader || leader.account === told?.account) return;
      await leadersOf(this.env).set(key, leader.account);
      sql.exec('DELETE FROM reported; INSERT INTO reported (account) VALUES (?)', leader.account);
    });
    this.reporting = done.catch(() => {});
    return done;
  }

  /**
   * The fastest run, or with `ahead` the slowest one faster than the account's: its time on the board, or `time` if it
   * has none there. Never the account's own run with `ahead`; null when there is none.
   */
  ghost(account: string, ahead: boolean, time?: number): BoardGhost | null {
    const sql = this.sql;
    type Row = { name: string; time: number; car: string; at: number; splits: string; ghost: string; parts: string | null; rules: number | null };
    let row: Row | undefined;
    if (ahead) {
      const [mine] = sql.exec<{ time: number }>('SELECT time FROM runs WHERE account = ?', account).toArray();
      const own = mine?.time ?? time ?? Infinity;
      [row] = sql.exec<Row>('SELECT name, time, car, set_at AS at, splits, ghost, parts, rules FROM runs WHERE account != ? AND time < ? ORDER BY time DESC LIMIT 1', account, own).toArray();
    } else [row] = sql.exec<Row>('SELECT name, time, car, set_at AS at, splits, ghost, parts, rules FROM runs ORDER BY time LIMIT 1').toArray();
    if (!row) return null;
    const build = row.parts && row.rules !== null ? { parts: JSON.parse(row.parts) as Record<string, number>, rules: row.rules } : {};
    return { name: row.name, time: row.time, car: row.car, at: row.at, splits: JSON.parse(row.splits) as number[], ghost: JSON.parse(row.ghost) as BoardGhost['ghost'], ...build };
  }
}

const leadersOf = (env: Env) => env.LEADERS.get(env.LEADERS.idFromName('all'));

/**
 * Who leads each stage leaderboard, so the boards an account leads take one call: one object for every board, told by
 * each Board when its leader changes. A board's leader never goes away, since runs are never removed.
 */
export class Leaders extends DurableObject<Env> {
  private get sql() {
    const sql = this.ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS leads (key TEXT PRIMARY KEY, account TEXT NOT NULL); CREATE INDEX IF NOT EXISTS leads_account ON leads (account)');
    return sql;
  }

  set(key: string, account: string) {
    this.sql.exec('INSERT INTO leads (key, account) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET account = excluded.account', key, account);
  }

  /** The keys of the boards `account` leads. */
  of(account: string): string[] {
    return this.sql.exec<{ key: string }>('SELECT key FROM leads WHERE account = ?', account).toArray().map((r) => r.key);
  }
}

/** An empty room is forgotten after this, so its code can be used again. Long enough to outlast a reload. */
const EMPTY_ROOM_MS = 60 * 60_000;

/** Who a socket belongs to once it has said hello. Kept on the socket, so it survives hibernation. */
type Attachment = { token: string; id: number };

/**
 * One party room per code: the players' WebSockets (hibernatable, so an idle room costs nothing) and
 * the rules in src/party/room.ts, whose state is stored after every change.
 */
export class Room extends DurableObject<Env> {
  /** When each socket last sent a position; in memory only, so it starts over after hibernation. */
  private lastPose = new Map<WebSocket, number>();
  /** The room once read, so that the many positions don't each read it; gone when the object sleeps. */
  private loaded?: RoomRules;

  /** Read from storage after waking. It only changes when the rules say so, and every such change is saved. */
  private load(): RoomRules {
    return (this.loaded ??= new RoomRules(
      this.ctx.storage.kv.get<RoomState>('state') ?? newRoomState(this.ctx.storage.kv.get<string>('code')!, (Math.random() * 2 ** 31) | 0),
    ));
  }

  private save(room: RoomRules, now: number) {
    this.ctx.storage.kv.put('state', room.state);
    const at = room.alarmAt(now);
    const empty = this.ctx.storage.kv.get<number>('emptySince');
    const cleanup = empty === undefined ? null : empty + EMPTY_ROOM_MS;
    const next = [at, cleanup].filter((t): t is number => t !== null);
    if (next.length) void this.ctx.storage.setAlarm(Math.min(...next));
    else void this.ctx.storage.deleteAlarm();
  }

  private sockets() {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const a = ws.deserializeAttachment() as Attachment | null;
      return a ? [{ ws, ...a }] : [];
    });
  }

  private broadcast(room: RoomRules, now: number) {
    const view = room.view(now);
    for (const { ws, id } of this.sockets()) send(ws, { t: 'room', room: view, you: id });
  }

  async fetch(request: Request): Promise<Response> {
    const code = new URL(request.url).pathname.split('/').pop()!;
    // The code is stored with the state on the first hello; until then the room is just a name.
    this.ctx.storage.kv.put('code', code);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server!);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const m = typeof data === 'string' ? parseClientMessage(data) : null;
    if (!m) return send(ws, { t: 'error', error: 'bad-message' });
    const now = Date.now();
    const room = this.load();
    const me = ws.deserializeAttachment() as Attachment | null;
    if (m.t === 'hello') {
      if (me) return;
      const id = room.join(m.token, m.name, m.create, now);
      if (typeof id !== 'number') {
        send(ws, { t: 'error', error: id });
        return ws.close(4000, id);
      }
      // A reconnect: the old socket may not have noticed yet that it is gone.
      for (const s of this.sockets()) if (s.token === m.token) s.ws.close(4001, 'replaced');
      ws.serializeAttachment({ token: m.token, id } satisfies Attachment);
      this.ctx.storage.kv.delete('emptySince');
      this.save(room, now);
      return this.broadcast(room, now);
    }
    if (!me) return;
    if (m.t === 'pose') {
      // Twice the intended rate leaves room for jitter; more than that is dropped.
      if (now - (this.lastPose.get(ws) ?? 0) < 500 / POSE_HZ) return;
      this.lastPose.set(ws, now);
    }
    const { changed, relay } = room.receive(me.token, m, now);
    if (relay) for (const s of this.sockets()) if (s.ws !== ws) send(s.ws, relay);
    if (changed) {
      this.save(room, now);
      this.broadcast(room, now);
    }
  }

  async webSocketClose(ws: WebSocket, code?: number) {
    // Answer the close, or the browser waits about 10 s before it gives up on the socket and reconnects.
    try {
      ws.close(code === 1005 || code === 1006 || code === undefined ? 1000 : code);
    } catch {
      // Already closed.
    }
    this.lastPose.delete(ws);
    const me = ws.deserializeAttachment() as Attachment | null;
    const others = this.sockets().filter((s) => s.ws !== ws);
    if (!others.length) this.ctx.storage.kv.put('emptySince', Date.now());
    const now = Date.now();
    const room = this.load();
    // Replaced by a newer socket for the same player: they are still here.
    const gone = !!me && !others.some((s) => s.token === me.token) && room.disconnect(me.token, now);
    // Saved either way, so an empty room gets its cleanup alarm.
    this.save(room, now);
    if (gone) this.broadcast(room, now);
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    const now = Date.now();
    const empty = this.ctx.storage.kv.get<number>('emptySince');
    if (empty !== undefined && now >= empty + EMPTY_ROOM_MS && !this.sockets().length) {
      this.loaded = undefined;
      return this.ctx.storage.deleteAll();
    }
    const room = this.load();
    if (room.tick(now)) this.broadcast(room, now);
    this.save(room, now);
  }
}

function send(ws: WebSocket, m: ServerMessage) {
  try {
    ws.send(JSON.stringify(m));
  } catch {
    // Already closed; its close handler tidies up.
  }
}

function corsHeaders(request: Request, env: Env): HeadersInit {
  const origin = request.headers.get('Origin');
  const allowed = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range',
    'Access-Control-Expose-Headers': 'Content-Range',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY_BYTES) throw new HttpError(413, 'Body too large');
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, 'Body too large');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Body is not JSON');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new HttpError(400, 'Body is not a JSON object');
  return body as Record<string, unknown>;
}

function secretOf(request: Request) {
  const secret = request.headers.get('Authorization')?.replace(/^Bearer /, '');
  if (!isSecret(secret)) throw new HttpError(401, 'Missing secret');
  return secret;
}

async function handle(request: Request, env: Env): Promise<unknown> {
  const { pathname } = new URL(request.url);
  if (pathname === '/v1/sync' && request.method === 'POST') {
    const secret = secretOf(request);
    const body = await readJson(request);
    const since = typeof body.since === 'number' && Number.isInteger(body.since) && body.since >= 0 ? body.since : 0;
    const id = await accountIdFor(secret);
    return env.ACCOUNTS.get(env.ACCOUNTS.idFromName(id)).sync(since, sanitize(body.changes));
  }
  if (pathname === '/v1/monthly' && request.method === 'POST') {
    const secret = secretOf(request);
    const body = await readJson(request);
    const latest = latestMonth(Date.now());
    const month = body.month === undefined ? latest : body.month;
    if (!validMonth(month) || month > latest || Object.keys(body).some(k => k !== 'month')) throw new HttpError(400, 'Bad month');
    const id = env.WEEKLY.idFromName('monthly-v1-' + month);
    return env.WEEKLY.get(id).monthly(month, await accountIdFor(secret));
  }
  if (pathname === '/v1/weekly' && request.method === 'POST') {
    const secret = secretOf(request);
    const body = await readJson(request);
    const week = body.week;
    const current = weekOf();
    if (!(typeof week === 'number' && Number.isInteger(week) && week >= 0 && week <= current)) throw new HttpError(400, 'Bad week');
    let run: { time: number; name: string } | undefined;
    if (body.time !== undefined) {
      if (week !== current) throw new HttpError(409, 'week-over');
      if (!isRunTime(body.time) || !isDriverName(body.name)) throw new HttpError(400, 'Bad run');
      const challenge = weeklyChallenge(week);
      const verdict = checkRun(challenge.stage, tierOf(challenge.model.make().name), body.time, body.trace);
      if (verdict !== 'ok') throw new HttpError(422, verdict);
      run = { time: body.time, name: body.name };
    }
    const id = await accountIdFor(secret);
    const board = await env.WEEKLY.get(env.WEEKLY.idFromName(String(week))).board(week, id, run);
    if (board === 'week-over') throw new HttpError(409, board);
    if (board === 'too-often') throw new HttpError(429, 'too-often');
    return board;
  }
  // A stage's leaderboard in a car class, and a ghost from it.
  if (pathname === '/v1/board' && request.method === 'POST') {
    const secret = secretOf(request);
    const body = await readJson(request);
    const found = isRecordKey(body.key) ? boardStage(body.key) : null;
    if (!found) throw new HttpError(404, 'unknown-stage');
    let run: BoardRun | undefined;
    if (body.run !== undefined) {
      const verdict = checkBoardRun(found.stage, found.tier, body.run);
      if (verdict === 'bad-run') throw new HttpError(400, verdict);
      if (verdict !== 'ok') throw new HttpError(422, verdict);
      // Only what was checked is stored.
      const r = body.run as BoardRun;
      run = { name: r.name, time: r.time, car: r.car, splits: r.splits, ghost: { hz: r.ghost.hz, frames: r.ghost.frames }, ...(r.parts && { parts: r.parts, rules: boardRules(currentCarName(r.car), found.tier, r)! }) };
    }
    const board = await env.BOARDS.get(env.BOARDS.idFromName(body.key as string)).board(body.key as string, await accountIdFor(secret), run);
    if (board === 'too-often') throw new HttpError(429, 'too-often');
    return board;
  }
  if (pathname === '/v1/board/leads' && request.method === 'POST') {
    return { leads: await leadersOf(env).of(await accountIdFor(secretOf(request))) } satisfies LeadsResponse;
  }
  if (pathname === '/v1/board/ghost' && request.method === 'POST') {
    const secret = secretOf(request);
    const body = await readJson(request);
    if (!(isRecordKey(body.key) && boardStage(body.key))) throw new HttpError(404, 'unknown-stage');
    const time = isRunTime(body.time) ? body.time : undefined;
    return { ghost: await env.BOARDS.get(env.BOARDS.idFromName(body.key)).ghost(await accountIdFor(secret), body.ahead === true, time) };
  }
  // Own stages: what is left of the day's quota, the account's stages and deleting one, a build ticket for the map
  // data, and saving the built stage.
  if (pathname === '/v1/stages/quota' && request.method === 'POST') {
    return stagesOf(env).quota(await accountIdFor(secretOf(request)));
  }
  if (pathname === '/v1/stages/mine' && request.method === 'POST') {
    return { stages: await stagesOf(env).mine(await accountIdFor(secretOf(request))) };
  }
  if (pathname === '/v1/stages/delete' && request.method === 'POST') {
    const secret = secretOf(request);
    const { id } = await readJson(request);
    if (!isStageId(id)) throw new HttpError(400, 'Bad id');
    if (!(await stagesOf(env).remove(await accountIdFor(secret), id))) throw new HttpError(404, 'Not found');
    return { deleted: id };
  }
  if (pathname === '/v1/stages/ticket' && request.method === 'POST') {
    const secret = secretOf(request);
    const box = parseBox((await readJson(request)).box);
    if (!box) throw new HttpError(400, 'Bad box');
    const answer = await stagesOf(env).ticket(await accountIdFor(secret), box, hasLidar(env as StageEnv));
    if (answer === 'limit' || answer === 'busy') throw new HttpError(429, answer);
    return answer;
  }
  if (pathname === '/v1/stages' && request.method === 'POST') {
    const secret = secretOf(request);
    const json = await readJson(request);
    const stage = stageBody(json.stage);
    if (!stage || typeof json.ticket !== 'string') throw new HttpError(400, 'Bad stage');
    const saved = await stagesOf(env).save(await accountIdFor(secret), json.ticket, stage.body, stage.ground);
    if (saved === 'limit') throw new HttpError(429, 'limit');
    return saved;
  }
  throw new HttpError(404, 'Not found');
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    const { pathname } = new URL(request.url);
    // The map data for a build: limited per ticket instead of per address (DATA in wrangler.jsonc).
    const data = pathname.match(/^\/v1\/data\/([^/]+)\/(slu|lm)\/(.+)$/);
    if (data && request.method !== 'OPTIONS') return proxyData(request, env, data[1]!, data[2]!, data[3]!, cors);
    if (request.method !== 'OPTIONS') {
      const { success } = await env.REQUESTS.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' });
      if (!success) return Response.json({ error: 'rate-limited' }, { status: 429, headers: cors });
    }
    // A party room: a WebSocket, which has no CORS, so the origin is checked here instead.
    const party = new URL(request.url).pathname.match(/^\/v1\/party\/([^/]+)$/);
    if (party) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      if (!('Access-Control-Allow-Origin' in cors)) return new Response('Origin not allowed', { status: 403 });
      if (!isRoomCode(party[1])) return new Response('Bad room code', { status: 400 });
      return env.ROOMS.get(env.ROOMS.idFromName(party[1])).fetch(request);
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    // A shared own stage: public and never changed once saved, but its builder may delete it, so cached only a while.
    const shared = pathname.match(/^\/v1\/stages\/([^/]+)$/);
    if (shared && request.method === 'GET') {
      const body = isStageId(shared[1]) ? await stagesOf(env).load(shared[1]) : null;
      if (!body) return Response.json({ error: 'Not found' }, { status: 404, headers: cors });
      return new Response(body, { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });
    }
    try {
      return Response.json(await handle(request, env), { headers: { ...cors, 'Cache-Control': 'no-store' } });
    } catch (error) {
      // Errors thrown in a Durable Object lose their class on the way.
      const status = error instanceof HttpError ? error.status : /Account full/.test(String(error)) ? 413 : 500;
      if (status === 500) console.error(error);
      return Response.json({ error: status === 500 ? 'Server error' : (error as Error).message }, { status, headers: cors });
    }
  },
} satisfies ExportedHandler<Env>;
