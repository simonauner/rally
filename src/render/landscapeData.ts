/** A stage's landscape (landscape.ts) and its plain arrays, as groundCache.ts stores it and landscapeWorker.ts posts it. */

import { BufferAttribute, BufferGeometry } from 'three';

export interface RingData {
  far: boolean;
  index: Int32Array;
  positions: Float64Array;
  colors: Float32Array;
  idx: Uint32Array;
  /** One array per tile, seven numbers per tree (x, y, z, scale, height, colour, species). */
  trees: Float64Array[];
}

export interface Landscape {
  ground: BufferGeometry[];
  ring?: RingData;
  lakes?: BufferGeometry[];
}

export interface Scenery {
  ring: RingData;
  lakes: Tile[];
}

export interface Tile {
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
    if (attributes.gravel) add('gravel', 1);
  }
  add('normal', 3);
  geo.setIndex(new BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  return geo;
}

export function packLandscape({ ground, lakes, ring }: Required<Landscape>) {
  let bytes = ring.index.byteLength + ring.positions.byteLength + ring.colors.byteLength + ring.idx.byteLength;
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
      ring.positions.length !== ring.colors.length || ring.positions.length % 3 ||
      !(ring.index instanceof Int32Array) || !(ring.idx instanceof Uint32Array) || ring.idx.length % 6 ||
      !ring.trees.every((tile) => tile instanceof Float64Array && tile.length % 7 === 0)) return;
  return { ground: tiles.map((tile) => restore(tile)), ring, lakes: lakes.map((tile) => restore(tile, true)) };
}
