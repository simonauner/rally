import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { hasStands } from '../physics/forestStand';
import type { StageDef } from '../physics/stage';

// Bump when the grid, its colours or the stored attributes change independently of stage versions.
const FORMAT = 7;
const LIMIT = 200 * 1024 * 1024;
const MAX_AGE = 14 * 86_400_000;
// Snowbank and forest floor colours are baked into separate seasonal grids.
const SNOW_BANK = 'snow-2';
export const groundKey = (def: StageDef) => JSON.stringify([FORMAT, def.name, def.version, def.winter ? SNOW_BANK : 'floor-3', !!def.autumn, ...(hasStands(def) ? ['stands-2'] : [])]);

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

export interface RingData {
  far: boolean;
  index: Int32Array;
  positions: Float64Array;
  colors: Float32Array;
  field?: Float32Array;
  idx: Uint32Array;
  /** One array per tile, seven numbers per tree (x, y, z, scale, height, colour, species). */
  trees: Float64Array[];
}

export interface Landscape {
  ground: BufferGeometry[];
  ring?: RingData;
  lakes?: BufferGeometry[];
}

interface Scenery {
  ring: RingData;
  lakes: Tile[];
}

interface Tile {
  attributes: Record<string, Float32Array>;
  index: Uint16Array | Uint32Array;
}

function restore({ attributes, index }: Tile, lake = false): BufferGeometry {
  const n = attributes.position.length / 3;
  if (!n || !Number.isInteger(n) || !(index instanceof Uint16Array || index instanceof Uint32Array) || !index.length || index.length % 3) {
    throw Error('Invalid terrain tile');
  }
  const geo = new BufferGeometry();
  const add = (name: string, size: number) => {
    const data = attributes[name];
    if (!(data instanceof Float32Array) || data.length !== size * n) throw Error('Invalid terrain attribute');
    geo.setAttribute(name, new BufferAttribute(data, size));
  };
  add('position', 3);
  if (lake) add('treeline', 1);
  else {
    add('color', 3);
    add('wet', 1);
    if (attributes.fieldWeight) add('fieldWeight', 1);
    if (attributes.gravel) add('gravel', 1);
  }
  add('normal', 3);
  geo.setIndex(new BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  return geo;
}

export function packLandscape({ ground, lakes, ring }: Required<Landscape>) {
  let bytes = ring.index.byteLength + ring.positions.byteLength + ring.colors.byteLength + ring.idx.byteLength + (ring.field?.byteLength ?? 0);
  for (const tile of ring.trees) bytes += tile.byteLength;
  const pack = (geo: BufferGeometry): Tile => {
    const index = geo.index!.array as Tile['index'];
    bytes += index.byteLength;
    const attributes: Tile['attributes'] = {};
    for (const [name, attribute] of Object.entries(geo.attributes)) {
      attributes[name] = attribute.array as Float32Array;
      bytes += attribute.array.byteLength;
    }
    return { index, attributes };
  };
  const tiles = ground.map(pack);
  const scenery = { ring, lakes: lakes.map(pack) };
  return { bytes, tiles, scenery };
}

/** The grid extends farther when there is no far land. Never mix the two variants. */
export function restoreLandscape(tiles: Tile[], scenery: Scenery | undefined, far: boolean): Landscape | undefined {
  if (!scenery) return { ground: tiles.map((tile) => restore(tile)) };
  const { ring, lakes } = scenery;
  if (ring.far !== far ||
      !(ring.positions instanceof Float64Array) || !(ring.colors instanceof Float32Array) ||
      (ring.field !== undefined && (!(ring.field instanceof Float32Array) || ring.field.length * 3 !== ring.positions.length)) ||
      ring.positions.length !== ring.colors.length || ring.positions.length % 3 ||
      !(ring.index instanceof Int32Array) || !(ring.idx instanceof Uint32Array) || ring.idx.length % 6 ||
      !ring.trees.every((tile) => tile instanceof Float64Array && tile.length % 7 === 0)) return;
  return { ground: tiles.map((tile) => restore(tile)), ring, lakes: lakes.map((tile) => restore(tile, true)) };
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
