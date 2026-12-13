/**
 * Players' own stages (src/custom/): storing them, a daily quota per account, and a proxy for the map data a build reads
 * in the browser. SLU's forest maps send no CORS headers and Lantmäteriet's terrain model needs our login, so their
 * bytes pass through here, range by range, for whoever holds a build ticket. A ticket allows only the files and the
 * area of one build for an hour; an account gets TICKETS_PER_DAY of them and may save SAVES_PER_DAY stages a day,
 * and all players together STAGES_PER_DAY_ALL.
 */

import { DurableObject } from 'cloudflare:workers';
import { sweref } from '../../src/custom/geo';
import { isStageId, newStageId, parseCustomStage, roadLength, type CustomStage, type OwnStageSummary } from '../../src/custom/protocol';

/** Builds a day per account: one stage, with room for a build that failed half-way. */
const TICKETS_PER_DAY = 3;
const SAVES_PER_DAY = 1;
/**
 * Stages a day for all players together (UTC days). Kept low on purpose: when the day's are gone, come back tomorrow.
 * A build ticket reserves one of them until it is used or runs out, so a build that has started can always be saved.
 */
const STAGES_PER_DAY_ALL = 10;
const TICKET_MS = 60 * 60_000;
/** The largest box a build may read (degrees), with room for a 10 km stage that winds. */
const MAX_BOX = 0.2;
/** The largest range one request may ask for: an SLU strip or a terrain block is well under it. */
const MAX_RANGE = 8 * 1024 * 1024;
/** The most of an account's stages listed: more than a year of one a day. */
const MINE = 500;

type Box = [number, number, number, number];
type TicketAnswer = { ticket: string; lidar: boolean } | 'limit' | 'busy';
/** What is left today: the account's builds and stage, and the stages left for everyone. */
type Quota = { tickets: number; saves: number; left: number; total: number };

const today = () => Math.floor(Date.now() / 86_400_000);

/** One object for all own stages: the stages, the build tickets and the day's counts per account. */
export class CustomStages extends DurableObject<Env> {
  private get sql() {
    const sql = this.ctx.storage.sql;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS stages (id TEXT PRIMARY KEY, owner TEXT NOT NULL, created_at INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS grounds (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, owner TEXT NOT NULL, day INTEGER NOT NULL, expires INTEGER NOT NULL, used INTEGER NOT NULL, box TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS daily (day INTEGER NOT NULL, owner TEXT NOT NULL, tickets INTEGER NOT NULL, saves INTEGER NOT NULL, PRIMARY KEY (day, owner));
      CREATE INDEX IF NOT EXISTS stages_owner ON stages (owner, created_at);
    `);
    return sql;
  }

  private counts(owner: string) {
    const [row] = this.sql.exec<{ tickets: number; saves: number }>('SELECT tickets, saves FROM daily WHERE day = ? AND owner = ?', today(), owner).toArray();
    return row ?? { tickets: 0, saves: 0 };
  }

  private bump(owner: string, column: 'tickets' | 'saves') {
    this.sql.exec(
      `INSERT INTO daily (day, owner, tickets, saves) VALUES (?, ?, ?, ?)
       ON CONFLICT (day, owner) DO UPDATE SET ${column} = ${column} + 1`,
      today(),
      owner,
      column === 'tickets' ? 1 : 0,
      column === 'saves' ? 1 : 0,
    );
  }

  /** The stages saved today plus those reserved by tickets still running, for everyone. */
  private taken(): number {
    const day = today();
    const [{ saved }] = this.sql.exec<{ saved: number | null }>('SELECT SUM(saves) AS saved FROM daily WHERE day = ?', day).toArray();
    const [{ live }] = this.sql.exec<{ live: number }>('SELECT COUNT(*) AS live FROM tickets WHERE day = ? AND used = 0 AND expires > ?', day, Date.now()).toArray();
    return (saved ?? 0) + live;
  }

  /** What is left today. */
  quota(owner: string): Quota {
    const c = this.counts(owner);
    const mine = this.sql.exec('SELECT 1 FROM tickets WHERE owner = ? AND day = ? AND used = 0 AND expires > ?', owner, today(), Date.now()).toArray().length;
    return {
      tickets: Math.max(0, TICKETS_PER_DAY - c.tickets),
      saves: Math.max(0, SAVES_PER_DAY - c.saves),
      // The account's own reservation counts as left for it.
      left: Math.max(0, STAGES_PER_DAY_ALL - this.taken() + mine),
      total: STAGES_PER_DAY_ALL,
    };
  }

  /**
   * A new build ticket for the box, reserving one of the day's stages, unless the account has built or tried enough
   * today ('limit') or the day's stages are taken ('busy'). A new ticket ends the account's earlier ones.
   */
  ticket(owner: string, box: Box, lidar: boolean): TicketAnswer {
    return this.ctx.storage.transactionSync(() => {
      const c = this.counts(owner);
      if (c.tickets >= TICKETS_PER_DAY || c.saves >= SAVES_PER_DAY) return 'limit';
      this.sql.exec('UPDATE tickets SET used = 1 WHERE owner = ? AND used = 0', owner);
      if (this.taken() >= STAGES_PER_DAY_ALL) return 'busy';
      this.bump(owner, 'tickets');
      this.sql.exec('DELETE FROM tickets WHERE day < ?', today() - 1);
      this.sql.exec('DELETE FROM daily WHERE day < ?', today() - 2);
      const id = crypto.randomUUID().replaceAll('-', '');
      this.sql.exec('INSERT INTO tickets (id, owner, day, expires, used, box) VALUES (?, ?, ?, ?, 0, ?)', id, owner, today(), Date.now() + TICKET_MS, JSON.stringify(box));
      return { ticket: id, lidar };
    });
  }

  /** The box and expiry of a ticket still running, or null. */
  check(ticket: string): { box: Box; expires: number } | null {
    const [row] = this.sql.exec<{ box: string; expires: number }>('SELECT box, expires FROM tickets WHERE id = ?', ticket).toArray();
    return row && row.expires > Date.now() ? { box: JSON.parse(row.box) as Box, expires: row.expires } : null;
  }

  /**
   * Stores a checked stage under a new id with the account's running, unused ticket; 'limit' without one. Its ground
   * (half a megabyte for a long stage) is kept apart, so listing an account's stages never reads it.
   */
  save(owner: string, ticket: string, body: string, ground?: string): { id: string } | 'limit' {
    return this.ctx.storage.transactionSync(() => {
      const [t] = this.sql.exec<{ id: string }>('SELECT id FROM tickets WHERE id = ? AND owner = ? AND used = 0 AND expires > ?', ticket, owner, Date.now()).toArray();
      if (!t || this.counts(owner).saves >= SAVES_PER_DAY) return 'limit';
      this.sql.exec('UPDATE tickets SET used = 1 WHERE id = ?', ticket);
      this.bump(owner, 'saves');
      let id = newStageId();
      while (this.sql.exec('SELECT 1 FROM stages WHERE id = ?', id).toArray().length) id = newStageId();
      this.sql.exec('INSERT INTO stages (id, owner, created_at, body) VALUES (?, ?, ?, ?)', id, owner, Date.now(), body);
      if (ground) this.sql.exec('INSERT INTO grounds (id, body) VALUES (?, ?)', id, ground);
      return { id };
    });
  }

  /** The account's own stages, newest first, at most MINE. */
  mine(owner: string): OwnStageSummary[] {
    return this.sql
      .exec<{ id: string; created_at: number; body: string }>('SELECT id, created_at, body FROM stages WHERE owner = ? ORDER BY created_at DESC LIMIT ?', owner, MINE)
      .toArray()
      .map(({ id, created_at, body }) => {
        const s = JSON.parse(body) as CustomStage;
        return { id, name: s.name, season: s.season, light: s.light, length: Math.round(roadLength(s.road)), created: created_at };
      });
  }

  /** Deletes one of the account's own stages; false if it has none by that id. The day's count stays as it was. */
  remove(owner: string, id: string): boolean {
    if (!this.sql.exec('DELETE FROM stages WHERE id = ? AND owner = ?', id, owner).rowsWritten) return false;
    this.sql.exec('DELETE FROM grounds WHERE id = ?', id);
    return true;
  }

  /** The stage as it was sent, with its ground. */
  load(id: string): string | null {
    const [row] = this.sql.exec<{ body: string; ground: string | null }>('SELECT s.body, g.body AS ground FROM stages s LEFT JOIN grounds g ON g.id = s.id WHERE s.id = ?', id).toArray();
    return row ? (row.ground ? `${row.body.slice(0, -1)},"ground":${row.ground}}` : row.body) : null;
  }
}

/** The worker's view of the stages object. */
export const stagesOf = (env: Env) => env.STAGES.get(env.STAGES.idFromName('all'));

/** A box [S, W, N, E] in degrees no larger than one build needs, or null. */
export function parseBox(v: unknown): Box | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) return null;
  const [S, W, N, E] = v as Box;
  return S >= -90 && N <= 90 && W >= -180 && E <= 180 && S < N && W < E && N - S <= MAX_BOX && E - W <= MAX_BOX * 2 ? [S, W, N, E] : null;
}

export type StageEnv = Env & { LM_USER?: string; LM_PASS?: string };
export const hasLidar = (env: StageEnv) => !!env.LM_USER && !!env.LM_PASS;

/** The files a build may read, by source. */
const SLU = /^(slu_skogliga_grunddata\/SGD2\/data\/SGD2_(Vegkvot|P95)|slu_forest_map\/2018\/data\/(Gran|Tall|Contorta|Bjork|OvrLov|Ek|Bok)_andel)\.tif$/;
const LM = /^(\d{1,3})_(\d{1,3})\/m(\d{2,4})_(\d{2,3})\.tif$/;

/** A terrain tile (10 km units of SWEREF 99 TM) touches the box, with a kilometre around it. */
function tileInBox(te: number, tn: number, [S, W, N, E]: Box) {
  const corners = [sweref(S, W), sweref(S, E), sweref(N, W), sweref(N, E)];
  const e0 = Math.min(...corners.map((c) => c[0])) - 1000, e1 = Math.max(...corners.map((c) => c[0])) + 1000;
  const n0 = Math.min(...corners.map((c) => c[1])) - 1000, n1 = Math.max(...corners.map((c) => c[1])) + 1000;
  return te * 10000 < e1 && (te + 1) * 10000 > e0 && tn * 10000 < n1 && (tn + 1) * 10000 > n0;
}

/** Tickets already checked by this worker instance, so a build's many ranges ask the object once. */
const known = new Map<string, { box: Box; expires: number }>();

/**
 * GET /v1/data/<ticket>/<slu|lm>/<path>: one range of one of the allowed files, passed through with CORS. Answers
 * 403 for an unknown ticket or a file outside its box, 404 where the file doesn't exist (a terrain tile at sea).
 */
export async function proxyData(request: Request, env: StageEnv, ticket: string, source: string, path: string, cors: HeadersInit): Promise<Response> {
  const fail = (status: number, error: string) => Response.json({ error }, { status, headers: cors });
  if (request.method !== 'GET') return fail(405, 'GET only');
  let t = known.get(ticket);
  if (!t || t.expires < Date.now()) {
    known.delete(ticket);
    t = (/^[0-9a-f]{32}$/.test(ticket) && ((await stagesOf(env).check(ticket)) as { box: Box; expires: number } | null)) || undefined;
    if (!t) return fail(403, 'bad-ticket');
    if (known.size > 1000) known.clear();
    known.set(ticket, t);
  }
  const { success } = await env.DATA.limit({ key: ticket });
  if (!success) return fail(429, 'rate-limited');
  const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get('Range') ?? '');
  if (!range || Number(range[2]) < Number(range[1]) || Number(range[2]) - Number(range[1]) + 1 > MAX_RANGE) return fail(416, 'bad-range');
  let upstream: string;
  const headers: Record<string, string> = { Range: range[0], 'User-Agent': 'rally-sim-stage-builder/1.0' };
  if (source === 'slu' && SLU.test(path)) upstream = `https://gis.slu.se/data/${path}`;
  else if (source === 'lm') {
    const m = LM.exec(path);
    if (!m || !hasLidar(env)) return fail(m ? 503 : 400, m ? 'no-lidar' : 'bad-path');
    const [tn, te] = [Number(m[3]), Number(m[4])];
    if (Math.floor(tn / 10) !== Number(m[1]) || Math.floor(te / 10) !== Number(m[2]) || !tileInBox(te, tn, t.box)) return fail(403, 'outside-box');
    upstream = `https://dl1.lantmateriet.se/hojd/data/grid/mhm/${path}`;
    headers.Authorization = `Basic ${btoa(`${env.LM_USER}:${env.LM_PASS}`)}`;
  } else return fail(400, 'bad-path');
  const res = await fetch(upstream, { headers }).catch(() => null);
  if (!res) return fail(502, 'upstream unreachable');
  if (res.status === 404) return fail(404, 'missing');
  if (res.status !== 206) return fail(502, `upstream ${res.status}`);
  return new Response(res.body, {
    status: 206,
    headers: { ...cors, 'Content-Type': 'application/octet-stream', 'Content-Range': res.headers.get('Content-Range') ?? '', 'Cache-Control': 'no-store' },
  });
}

/** Checks a stage sent to POST /v1/stages; the body to store and its ground apart from it, or null. */
export function stageBody(v: unknown): { body: string; ground?: string } | null {
  const stage = parseCustomStage(v);
  if (!stage) return null;
  const { ground, ...rest } = stage;
  return { body: JSON.stringify(rest), ...(ground ? { ground: JSON.stringify(ground) } : {}) };
}
