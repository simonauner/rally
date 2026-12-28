import { hasStands } from './forestStand';
import { packLandscape, restoreLandscape, type Landscape, type Scenery, type Tile } from './landscapeData';
import type { StageDef } from '../physics/stage';

// Bump when the grid, its colours or the stored attributes change independently of stage versions.
const FORMAT = 4;
const LIMIT = 200 * 1024 * 1024;
const MAX_AGE = 14 * 86_400_000;
// The winter grid bakes in the colour of the snowbank. Keep the other seasons' cache keys intact.
const SNOW_BANK = 'snow-2';
export const groundKey = (def: StageDef) => JSON.stringify([FORMAT, def.name, def.version, def.winter ? SNOW_BANK : false, !!def.autumn, ...(hasStands(def) ? ['stands-1'] : [])]);

interface Entry {
  key: string;
  used: number;
  bytes: number;
  count: number;
}

export function evictions(entries: Entry[], current: Set<string>, now: number, reserved = 0): string[] {
  const remove: string[] = [];
  let bytes = reserved;
  for (const e of entries.sort((a, b) => b.used - a.used)) {
    if (!current.has(e.key) || now - e.used >= MAX_AGE) {
      remove.push(e.key);
      continue;
    }
    bytes += e.bytes;
    if (bytes > LIMIT) remove.push(e.key);
  }
  return remove;
}

// Each tile is a separate record to stay below browser limits on individual values.
// Metadata and tiles are always updated together, including eviction across concurrent tabs.
const range = (key: string, groundOnly = false) => IDBKeyRange.bound([key, 0], [key, Infinity], false, groundOnly);

function update(db: IDBDatabase, current: Set<string>, entry?: Entry, data?: Tile[], scenery?: Scenery) {
  const tx = db.transaction(['entries', 'tiles'], 'readwrite');
  const entries = tx.objectStore('entries');
  const tiles = tx.objectStore('tiles');
  const all = entries.getAll();
  all.onsuccess = () => {
    const old = (all.result as Entry[]).filter((e) => e.key !== entry?.key);
    for (const key of evictions(old, current, Date.now(), entry?.bytes)) {
      entries.delete(key);
      tiles.delete(range(key));
    }
    if (entry && data) {
      tiles.delete(range(entry.key));
      data.forEach((tile, i) => tiles.put(tile, [entry.key, i]));
      if (scenery) tiles.put(scenery, [entry.key, Infinity]);
      entries.put(entry);
    }
  };
}

export function groundCache(stages: StageDef[]) {
  const current = new Set(stages.map(groundKey));
  const ready = new Promise<IDBDatabase | null>((resolve) => {
    const open = indexedDB.open('rally-terrain', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('entries', { keyPath: 'key' });
      open.result.createObjectStore('tiles');
    };
    open.onblocked = open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => db.close();
      resolve(db);
      update(db, current);
    };
  }).catch(() => null);

  return {
    /** Whether a stage's landscape is kept, without reading it. */
    async has(def: StageDef): Promise<boolean> {
      const key = groundKey(def);
      if (def.id || !current.has(key)) return false;
      const db = await ready;
      if (!db) return false;
      return new Promise<boolean>((resolve, reject) => {
        const meta = db.transaction('entries').objectStore('entries').get(key);
        meta.onsuccess = () => resolve(!!meta.result?.count && Date.now() - meta.result.used < MAX_AGE);
        meta.onerror = () => reject(meta.error);
      }).catch(() => false);
    },

    async read(def: StageDef, far = false, groundOnly = false): Promise<Landscape | undefined> {
      const key = groundKey(def);
      if (def.id || !current.has(key)) return;
      const db = await ready;
      if (!db) return;
      return new Promise<Landscape | undefined>((resolve) => {
        const tx = db.transaction(['entries', 'tiles'], 'readwrite');
        const entries = tx.objectStore('entries');
        const meta = entries.get(key);
        // The last record holds the ring and lakes. Exclude it for ground-only benchmarks.
        const tiles = tx.objectStore('tiles').getAll(range(key, groundOnly));
        tx.onabort = () => resolve(undefined);
        tiles.onsuccess = () => {
          const entry: Entry | undefined = meta.result;
          if (!entry?.count || Date.now() - entry.used >= MAX_AGE || entry.count + (groundOnly ? 0 : 1) !== tiles.result.length) return resolve(undefined);
          try {
            const scenery = groundOnly ? undefined : tiles.result.pop();
            if (!groundOnly && !scenery) return resolve(undefined);
            const result = restoreLandscape(tiles.result, scenery, far);
            if (!result) return resolve(undefined);
            entries.put({ ...entry, used: Date.now() });
            resolve(result);
          } catch {
            resolve(undefined);
          }
        };
      }).catch(() => undefined);
    },

    async write(def: StageDef, { ground, lakes, ring }: Landscape) {
      const key = groundKey(def);
      if (def.id || !current.has(key)) return;
      const db = await ready;
      if (!db || !ring || !lakes || !ground.length) return;
      const { bytes, tiles, scenery } = packLandscape({ ground, lakes, ring });
      if (bytes <= LIMIT) update(db, current, { key, bytes, used: Date.now(), count: tiles.length }, tiles, scenery);
    },
  };
}
