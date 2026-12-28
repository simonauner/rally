/**
 * The account in the browser: created automatically on the first visit, it syncs best times and ghosts
 * with the sync server (sync/) when VITE_SYNC_URL is set. Without a server the account still exists locally,
 * so the recovery key can be saved from the start. The design comes from season-o-meter.
 */

import { FULL_STAGES, STAGES } from '../physics/stages';
import { clearGhosts, loadRecord, saveRecord } from '../records';
import { loadCareer, saveCareer, saveOldCareer } from '../career/store';
import { devProfile } from '../dev';
import { TIERS } from '../career/career';
import { batches, BOARD_ERRORS, CAREER_KEY, careerOf, isSecret, marksOf, newSecret, OLD_CAREER_KEY, oldCareerOf, recordKey, recordOf, replaces, sanitize, type AccountData, type BoardError, type BoardGhost, type BoardRequest, type BoardResponse, type GhostRequest, type LeadsResponse, type Marks, type SyncRequest, type SyncResponse, type WeeklyError, type WeeklyRequest, type WeeklyResponse, WEEKLY_ERRORS } from './protocol';

/** The sync server's address. Without it nothing is synced, nor is a ready-made career on the dev server. */
export const SYNC_URL: string = devProfile ? '' : (import.meta.env.VITE_SYNC_URL ?? '');
export const syncAvailable = SYNC_URL !== '';

const STATE_KEY = 'rally.account';
/** Fetch other devices' changes this often while the game is visible. */
const PULL_INTERVAL_MS = 60_000;

interface AccountState {
  secret: string;
  /** Where the previous sync ended on the server. */
  cursor: number;
  /**
   * What the server is known to have. Missing on a new or restored account, and in browsers from before it, so
   * their next sync sends everything.
   * shortcut: a key an older server drops counts as sent, and goes again only when it changes.
   */
  sent?: Marks;
  /** When the last successful sync finished, by this device's clock. */
  syncedAt?: number;
}

type SyncPhase = 'idle' | 'syncing' | 'failed';
let phase: SyncPhase = 'idle';
/** Syncs that went through since the page loaded. */
let successes = 0;

function readState(): AccountState | null {
  try {
    const s = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as AccountState | null;
    return isSecret(s?.secret) ? s : null;
  } catch {
    return null;
  }
}

function writeState(state: AccountState) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // Private mode or full storage: the account only lasts this session.
  }
}

/** The account for this browser; created the first time. Local records are included in the first sync. */
export function account(): AccountState {
  const existing = readState();
  if (existing) return existing;
  const fresh: AccountState = { secret: newSecret(), cursor: 0 };
  writeState(fresh);
  return readState() ?? fresh;
}

export const syncStatus = () => ({ phase, syncedAt: readState()?.syncedAt ?? null });

/** Every record there can be: each stage in each car class. */
const SLOTS = () => [...STAGES, ...FULL_STAGES].flatMap((stage) => TIERS.map((tier) => [stage, tier] as const));

/**
 * What the device has that the server lacks, by the marks of what it has: the best time per stage and car class
 * (under the key for the stage's version epoch) and the career. Only these are written out, since a record with its ghost is large.
 */
function unsentData(sent: Marks) {
  const data: AccountData = {};
  const marks: Marks = {};
  const { career, updatedAt, old } = loadCareer();
  const careerKey = old ? OLD_CAREER_KEY : CAREER_KEY;
  if (updatedAt > 0 && sent[careerKey] !== updatedAt) {
    data[careerKey] = [JSON.stringify(old ?? career), updatedAt];
    marks[careerKey] = updatedAt;
  }
  for (const [stage, tier] of SLOTS()) {
    const r = loadRecord(stage, tier);
    const key = recordKey(stage, tier);
    if (r && sent[key] !== r.time) {
      data[key] = [JSON.stringify(r), Date.now()];
      marks[key] = r.time;
    }
  }
  return { data, marks };
}

/**
 * Takes in records from the server that beat the local ones, and the career if it is newer. One in the current format
 * counts as newer than any in format 4, whatever their times: only a game not yet reloaded still writes that one, and
 * it knows nothing of what the other holds.
 */
function importData(changes: AccountData) {
  const incomingCareer = changes[CAREER_KEY];
  const career = careerOf(incomingCareer);
  let local = loadCareer();
  if (incomingCareer && career && (local.old || incomingCareer[1] > local.updatedAt)) saveCareer(career, incomingCareer[1]);
  const incomingOld = changes[OLD_CAREER_KEY];
  const old = oldCareerOf(incomingOld);
  local = loadCareer();
  if (incomingOld && old && (local.old || !local.updatedAt) && incomingOld[1] > local.updatedAt) saveOldCareer(old, incomingOld[1]);
  for (const [stage, tier] of SLOTS()) {
    const key = recordKey(stage, tier);
    const incoming = changes[key];
    const local = loadRecord(stage, tier);
    const record = recordOf(incoming);
    if (incoming && record && replaces(key, incoming, local ? [JSON.stringify(local), 0] : undefined)) saveRecord(stage, tier, record);
  }
}

let running: Promise<void> | null = null;
let runAgain = false;

/** Sends what the server lacks and fetches other devices' changes. Call it after saving a record or the career. */
export function syncNow(): Promise<void> {
  if (running) {
    runAgain = true;
    return running;
  }
  running = run().finally(() => {
    running = null;
    if (runAgain) {
      runAgain = false;
      void syncNow();
    }
  });
  return running;
}

/**
 * Syncs and says whether this device now has what the account holds; true without a sync server. Ask before a change
 * the game makes by itself, such as the daily bonus: saved on top of an old career, it would replace a newer one.
 */
export async function caughtUp(timeoutMs = 3_000): Promise<boolean> {
  if (!syncAvailable) return true;
  const before = successes;
  await Promise.race([syncNow(), new Promise((r) => setTimeout(r, timeoutMs))]);
  return successes > before;
}

/** One call to /v1/sync for the account with this secret; throws if the server doesn't answer with success. */
async function post(secret: string, request: SyncRequest) {
  const { ok, status, body } = await call('/v1/sync', request, secret);
  if (!ok) throw new Error(`HTTP ${status}`);
  return body as SyncResponse;
}

async function run() {
  const state = account();
  if (!syncAvailable) return;
  phase = 'syncing';
  try {
    let since = state.cursor;
    const unsent = unsentData(state.sent ?? {});
    const parts = batches(unsent.data);
    let more = false;
    // A request per part of what is unsent, and then as many as it takes to fetch the rest.
    for (let i = 0; i < parts.length || more; i++) {
      const changes = parts[i] ?? {};
      const response = await post(state.secret, { since, changes });
      // The account may have been switched (restore) in the meantime.
      const latest = readState();
      if (latest?.secret !== state.secret) return;
      const incoming = sanitize(response.changes);
      importData(incoming);
      since = response.cursor;
      more = !!response.more;
      const sent = { ...latest.sent };
      // The career only counts as sent when the server answers with it (below): one that doesn't know its format yet drops it.
      for (const key of Object.keys(changes)) if (key !== CAREER_KEY) sent[key] = unsent.marks[key]!;
      // The answer comes last, since it is what the server holds now. Saved after each part, so a later failure doesn't send it again.
      writeState({ ...latest, cursor: since, sent: { ...sent, ...marksOf(incoming) } });
    }
    writeState({ ...readState()!, syncedAt: Date.now() });
    successes++;
    phase = 'idle';
  } catch {
    phase = 'failed';
  }
}

/**
 * Switches to the account with this secret, once the server has answered for it; false, with nothing changed, if
 * it can't be reached. Switching first would let the next change here overwrite that account's career.
 * Local records are merged with the account's, while the account's career replaces this device's.
 */
export async function restore(secret: string): Promise<boolean> {
  // All of it is fetched before anything changes, so the switch never happens with the career still on its way.
  const changes: AccountData = {};
  let cursor = 0;
  if (syncAvailable) {
    try {
      for (let more = true; more; ) {
        const response = await post(secret, { since: cursor, changes: {} });
        Object.assign(changes, response.changes);
        cursor = response.cursor;
        more = !!response.more;
      }
    } catch {
      return false;
    }
  }
  const incoming = sanitize(changes);
  // No await until the account's data is in, so closing the tab can't leave the switch half done.
  saveCareer(loadCareer().career, 0);
  writeState({ secret, cursor, sent: marksOf(incoming) });
  // The leads seen were the other account's, and would show as lost (board.ts).
  localStorage.removeItem('rally.board.leads');
  localStorage.removeItem('rally.board.weekly');
  // So were the times sent: a slower run by this account would not be sent, as if already on the board.
  localStorage.removeItem('rally.board.sent');
  importData(incoming);
  // Sends the records the account lacks.
  await syncNow();
  return true;
}

/** Keeps the device synced while the game is open. */
export function startSync() {
  account();
  if (!syncAvailable) return;
  const syncIfVisible = () => {
    if (document.visibilityState === 'visible') void syncNow();
  };
  document.addEventListener('visibilitychange', syncIfVisible);
  addEventListener('online', syncIfVisible);
  setInterval(syncIfVisible, PULL_INTERVAL_MS);
  void syncNow();
}

/** The leaderboard, or why the server refused the run; 'failed' without a server or when it could not be reached. */
export type WeeklyResult = { board: WeeklyResponse } | { error: WeeklyError | 'failed' };

/** The weekly challenge's leaderboard, after submitting a run if `time` is set. */
export async function weeklyBoard(request: WeeklyRequest): Promise<WeeklyResult> {
  if (!syncAvailable) return { error: 'failed' };
  try {
    const { ok, body } = await call('/v1/weekly', request);
    if (ok) return { board: body as WeeklyResponse };
    const error = (body as { error?: unknown }).error;
    return { error: WEEKLY_ERRORS.find((e) => e === error) ?? 'failed' };
  } catch {
    return { error: 'failed' };
  }
}

/** POSTs `body` to the sync server as this account; the answer's JSON and whether it was a success. Throws when unreachable. */
export async function call(path: string, body: unknown, secret = account().secret): Promise<{ ok: boolean; status: number; body: unknown }> {
  const res = await fetch(`${SYNC_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, status: res.status, body: await res.json() };
}

/** A stage leaderboard, or why the server refused; 'failed' without a server or when it could not be reached. */
export type BoardResult = { board: BoardResponse } | { error: BoardError | 'failed' };

/** A stage's leaderboard in a car class, after submitting a run if `run` is set. */
export async function stageBoard(request: BoardRequest): Promise<BoardResult> {
  if (!syncAvailable) return { error: 'failed' };
  try {
    const { ok, body } = await call('/v1/board', request);
    if (ok) return { board: body as BoardResponse };
    const error = (body as { error?: unknown }).error;
    return { error: BOARD_ERRORS.find((e) => e === error) ?? 'failed' };
  } catch {
    return { error: 'failed' };
  }
}

/** The keys of the leaderboards the account leads; null without a server or when it could not be reached. */
export async function boardLeads(): Promise<string[] | null> {
  if (!syncAvailable) return null;
  try {
    const { ok, body } = await call('/v1/board/leads', {});
    return ok ? (body as LeadsResponse).leads : null;
  } catch {
    return null;
  }
}

/** A ghost from a stage's leaderboard (see GhostRequest); null when there is none or the server could not be reached. */
export async function boardGhost(request: GhostRequest): Promise<BoardGhost | null> {
  if (!syncAvailable) return null;
  try {
    const { ok, body } = await call('/v1/board/ghost', request);
    return ok ? ((body as { ghost: BoardGhost | null }).ghost ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * Starts over as a new player in this browser: the account, career and records go, the settings stay. Reload the page
 * afterwards. The old account is left on the server, so its recovery key still restores it.
 */
export async function resetAccount() {
  await running;
  const progress = /^rally\.(account|career|championship|unlocks|new\.|best\.|board\.)/;
  Object.keys(localStorage)
    .filter((k) => progress.test(k))
    .forEach((k) => localStorage.removeItem(k));
  await clearGhosts();
}
