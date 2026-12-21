/**
 * Best time per stage and car class in the browser. Time and splits are in localStorage. The ghost, about 200 kB per stage, is
 * in IndexedDB, since localStorage only holds about 5 million characters in all; loadGhosts() reads the ghosts into
 * memory at startup, so reading a record stays synchronous. The account (account/sync.ts) syncs them between devices.
 */
import { isStageRecord, type StageRecord } from './account/protocol';
import { currentCarName, type Tier } from './career/career';
import type { StageDef } from './physics/stage';

/** Does a record set on `version` apply to the track in its current version? */
export function recordValid(version: string | undefined, stage: StageDef): boolean {
  if (!version) return false;
  const [major, minor, patch] = version.split('.').map(Number);
  const [curMajor] = stage.version.split('.').map(Number);
  const [sMajor, sMinor, sPatch] = stage.recordsSince.split('.').map(Number);
  if (major !== curMajor) return false;
  return major! > sMajor! || (major === sMajor && (minor! > sMinor! || (minor === sMinor && patch! >= sPatch!)));
}

const PREFIX = 'rally.best.';
const GHOSTS = 'ghosts';

/** A ghost with the run it belongs to, so it is never shown beside another run's time. */
type StoredGhost = Pick<StageRecord, 'time' | 'version' | 'ghost'>;

/** Null until loadGhosts() has run, and without IndexedDB (some private modes); the ghosts then stay in localStorage. */
let db: IDBDatabase | null = null;
/** shortcut: another tab's new ghost shows up here only after a reload. */
const ghosts = new Map<string, StoredGhost>();

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Resolves once the ghost is committed. */
const putGhost = (database: IDBDatabase, name: string, entry: StoredGhost) =>
  new Promise<void>((resolve, reject) => {
    const tx = database.transaction(GHOSTS, 'readwrite');
    tx.objectStore(GHOSTS).put(entry, name);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });

function write(name: string, record: StageRecord) {
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(record));
  } catch {
    // Private mode or full storage: the record only applies to this session.
  }
}

/** Moves a ghost to IndexedDB. It leaves localStorage only once it is safe there. */
async function moveGhost(database: IDBDatabase, name: string, record: StageRecord) {
  const { ghost, ...rest } = record;
  const entry = { time: record.time, version: record.version, ghost };
  await putGhost(database, name, entry);
  ghosts.set(name, entry);
  write(name, rest);
}

/** Call before the first record is read or synced. Never rejects. */
export async function loadGhosts() {
  try {
    const open = indexedDB.open('rally', 1);
    open.onupgradeneeded = () => open.result.createObjectStore(GHOSTS);
    const database = await done(open);
    const store = database.transaction(GHOSTS).objectStore(GHOSTS);
    const [names, entries] = await Promise.all([done(store.getAllKeys()), done(store.getAll() as IDBRequest<StoredGhost[]>)]);
    names.forEach((name, i) => ghosts.set(name as string, entries[i]!));
    db = database;
    // Ghosts from before they moved here, still in localStorage.
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.startsWith(PREFIX));
    for (const key of keys) {
      const r: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (isStageRecord(r) && r.ghost) await moveGhost(database, key.slice(PREFIX.length), r);
    }
  } catch (error) {
    // Whatever has not moved stays in localStorage and is read from there.
    console.warn('Ghosts could not be loaded or moved to IndexedDB', error);
  }
}

/**
 * A record's name in both stores, with the class (`:c1` to `:c4`; the names from before the four classes are left
 * unread); no stage name has a colon (RECORD_KEY in account/protocol.ts). An own stage's records are kept
 * under its id, since players name them as they like; they stay on the device (account/sync.ts syncs the game's stages).
 */
const slot = (stage: StageDef, tier: Tier) => {
  const name = stage.id ? `egen ${stage.id}` : stage.name;
  return `${name}:c${tier}`;
};

/** The best run on the stage in a car of this class: a faster class's time is not one to beat in a slower car. */
export function loadRecord(stage: StageDef, tier: Tier): StageRecord | null {
  const name = slot(stage, tier);
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PREFIX + name) ?? 'null');
    // Records from an older track version are overwritten by the next finished run.
    if (!isStageRecord(saved) || !recordValid(saved.version, stage)) return null;
    const r = saved.car ? { ...saved, car: currentCarName(saved.car) } : saved;
    const stored = ghosts.get(name);
    return !r.ghost && stored && stored.time === r.time && stored.version === r.version ? { ...r, ghost: stored.ghost } : r;
  } catch {
    return null;
  }
}

export function saveRecord(stage: StageDef, tier: Tier, record: StageRecord) {
  const name = slot(stage, tier);
  const full = { ...record, version: stage.version };
  const database = db;
  if (!database || !full.ghost) return write(name, full);
  const { ghost, ...rest } = full;
  const entry = { time: full.time, version: full.version, ghost };
  ghosts.set(name, entry);
  // The time first and at once, since the page may reload before IndexedDB is done.
  write(name, rest);
  // If IndexedDB refuses the ghost, keep it where it used to be.
  void putGhost(database, name, entry).catch(() => write(name, full));
}

/** Empties the ghost store; the times are cleared with the rest of the account's keys (resetAccount). */
export async function clearGhosts() {
  ghosts.clear();
  if (db) await done(db.transaction(GHOSTS, 'readwrite').objectStore(GHOSTS).clear()).catch(() => {});
}
