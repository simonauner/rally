/**
 * The stage leaderboards in the browser: runs that count are sent to the board of their stage and car class, and a
 * ghost from the board can be raced instead of the own one. Free drive never counts, since its tuning panel changes
 * the car. A run without a driver name, or one the server could not take just then, waits here as long as it is still
 * the stage's own record, and is sent once there is a name (askName) or the next time a stage screen opens.
 */

import { syncAvailable, stageBoard, type BoardResult } from './account/sync';
import type { BoardResponse, BoardRun } from './account/protocol';
import { boardKey, checkBoardRun } from './career/board';
import type { Tier } from './career/career';
import { loadCareer } from './career/store';
import type { StageDef } from './physics/stage';
import { stageByName } from './physics/stages';
import { loadRecord } from './records';

/** Which ghost to race on a single stage: the own best, the run just faster than it on the leaderboard, the fastest, or none. */
export type GhostChoice = 'own' | 'ahead' | 'top' | 'off';
/** The leaderboard's ghosts only with a sync server. */
export const GHOST_CHOICES: GhostChoice[] = syncAvailable ? ['own', 'ahead', 'top', 'off'] : ['own', 'off'];

const CHOICE_KEY = 'rally.ghostChoice';
/** Per leaderboard key, the account's time there as last seen, so a slower run is not sent. */
const SENT_KEY = 'rally.board.sent';
/** The leaderboard keys the account was first on when last read. */
const LEADS_KEY = 'rally.board.leads';
/** The week whose weekly challenge the account led when its leaderboard was last read here, if it did. */
const WEEKLY_LEAD_KEY = 'rally.board.weekly';
/** Per leaderboard key, a record waiting to be sent: the stage, the class and the record's time. */
const PENDING_KEY = 'rally.board.pending';

type Pending = Record<string, { stage: string; tier: Tier; time: number }>;

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or full storage: it lasts this session only.
  }
}

/** The ghost chosen for single stages; the own one when the choice is not offered (a leaderboard's without a sync server). */
export function ghostChoice(): GhostChoice {
  const c = read<string>(CHOICE_KEY, 'own');
  return GHOST_CHOICES.includes(c as GhostChoice) ? (c as GhostChoice) : 'own';
}

export const setGhostChoice = (c: GhostChoice) => write(CHOICE_KEY, c);

/** Remembers the account's time on a board just read, so slower runs need not be sent, and whether it leads there. */
export function noteBoard(key: string, board: BoardResponse) {
  const sent = read<Record<string, number>>(SENT_KEY, {});
  if (board.you && sent[key] !== board.you.time) write(SENT_KEY, { ...sent, [key]: board.you.time });
  const led = leads();
  if (led.has(key) !== (board.you?.place === 1)) write(LEADS_KEY, board.you?.place === 1 ? [...led, key] : [...led].filter((k) => k !== key));
}

/** The leaderboard keys the account leads, as last seen in this browser: from the server (takeLeads) or a board read since. */
export const leads = () => new Set(read<string[]>(LEADS_KEY, []));

/**
 * Takes the server's leads (`now`, from boardLeads) as the ones seen, and returns the keys led when last seen here but
 * not now: lost to someone since. So each loss is returned once in this browser.
 */
export function takeLeads(now: string[]): string[] {
  const lost = [...leads()].filter((k) => !now.includes(k));
  write(LEADS_KEY, now);
  return lost;
}

function setPending(key: string, entry: Pending[string] | null) {
  const { [key]: _, ...rest } = read<Pending>(PENDING_KEY, {});
  write(PENDING_KEY, entry ? { ...rest, [key]: entry } : rest);
}

/**
 * Notes the account's place (null: not on it) on week `week`'s weekly challenge leaderboard just read, and says whether
 * it led that week when last read here but no longer does: lost to someone since. So each loss is told once.
 */
export function weeklyLeadLost(week: number, place: number | null): boolean {
  const led = read<number | null>(WEEKLY_LEAD_KEY, null) === week;
  if (led !== (place === 1)) write(WEEKLY_LEAD_KEY, place === 1 ? week : null);
  return led && place !== 1;
}

/** What became of a run for the leaderboard: the board after it, 'no-name' when it waits for a driver name, or null when not sent. */
export type Submitted = BoardResult | 'no-name' | null;

/**
 * Sends a run that counts to its stage's leaderboard. `record` says it is also the stage's own record now, so it can
 * wait and be sent later if it cannot go now. A run no faster than the account's time on the board is not sent, but
 * the board is still read for the finish screen.
 */
export async function submitRun(stage: StageDef, tier: Tier, run: Omit<BoardRun, 'name'>, record: boolean): Promise<Submitted> {
  const key = boardKey(stage, tier);
  if (!key || !syncAvailable) return null;
  const sent = read<Record<string, number>>(SENT_KEY, {})[key];
  if (sent !== undefined && sent <= run.time) {
    const result = await stageBoard({ key });
    if ('board' in result) noteBoard(key, result.board);
    // Already there, as after an answer that was lost.
    if (record) setPending(key, null);
    return result;
  }
  // Marked as waiting before it is sent, so a run whose sending a reload cuts off (a championship's next stage) goes later.
  if (record) setPending(key, { stage: stage.name, tier, time: run.time });
  const name = loadCareer().career.driver;
  if (!name) return 'no-name';
  const result = await stageBoard({ key, run: { ...run, name } });
  if ('board' in result) noteBoard(key, result.board);
  // Refused by a server older than this game, which knows neither its cars' parts nor its newest stages, a run that passes
  // the check here waits too. A record taken or refused for good does not; another run leaves a waiting record as it is.
  const waits = 'error' in result && (result.error === 'failed' || result.error === 'too-often' || checkBoardRun(stage, tier, { ...run, name }) === 'ok');
  if (record && !waits) setPending(key, null);
  return result;
}

let flushing: Promise<void> | null = null;

/** Sends the records waiting for a name or the server, if they are still the stage's own records. Never rejects. */
export function flushPending(): Promise<void> {
  // Cleared from outside: with nothing waiting sendPending is done before it is assigned, and would never run again.
  return (flushing ??= sendPending().finally(() => (flushing = null)));
}

async function sendPending() {
  if (!syncAvailable || !loadCareer().career.driver) return;
  for (const [key, p] of Object.entries(read<Pending>(PENDING_KEY, {}))) {
    const stage = stageByName(p.stage);
    const r = stage && loadRecord(stage, p.tier);
    // Beaten since by a run that does not count, e.g. in free drive, or from another stage version.
    if (!stage || boardKey(stage, p.tier) !== key || !r?.ghost || !r.car || r.time !== p.time) {
      setPending(key, null);
      continue;
    }
    await submitRun(stage, p.tier, { time: r.time, splits: r.splits, car: r.car, ghost: r.ghost, ...(r.parts && { parts: r.parts, rules: r.rules }) }, true);
  }
}
