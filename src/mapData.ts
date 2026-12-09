/**
 * Open map data in the browser for own stages (src/custom/): Overpass (OpenStreetMap) and the Terrarium terrain tiles.
 * The fetching needs a browser; the tile maths is pure and tested in Node.
 */
import { t } from './i18n';

import type { LatLon } from './custom/geo';

export type { LatLon };

/** The parts of an Overpass JSON answer that are used. */
export interface OsmData {
  elements: {
    type: string;
    id: number;
    lat?: number;
    lon?: number;
    nodes?: number[];
    tags?: Record<string, string>;
    /** With `out geom`: a way's points, and a relation's members with theirs. */
    geometry?: LatLon[];
    members?: { role: string; geometry?: LatLon[] }[];
  }[];
}

/** Terrain tile zoom: about 10 m per pixel in Sweden. */
export const TILE_ZOOM = 13;

/** The tile and pixel position of a point in Web Mercator at TILE_ZOOM. */
export function tilePixel({ lat, lon }: LatLon) {
  const n = 2 ** TILE_ZOOM;
  const r = (lat * Math.PI) / 180;
  const fx = ((lon + 180) / 360) * n;
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { tx: Math.floor(fx), ty: Math.floor(fy), px: (fx % 1) * 256, py: (fy % 1) * 256 };
}

/** Height (m) of a Terrarium-encoded pixel: R·256 + G + B/256 − 32768. */
export const terrarium = (rgba: Uint8ClampedArray, i: number) => rgba[i]! * 256 + rgba[i + 1]! + rgba[i + 2]! / 256 - 32768;

/** Overpass refused: too many queries from here (429), or every worker busy (502–504). Neither says when to ask again. */
export class Busy extends Error {}

export async function overpass(q: string): Promise<OsmData> {
  const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }) });
  if ([429, 502, 503, 504].includes(res.status)) throw new Busy();
  if (!res.ok) throw new Error(`Overpass svarade ${res.status}`);
  const data = (await res.json()) as OsmData & { remark?: string };
  // A busy server can answer 200 with what it managed before the time ran out, and a remark saying so.
  if (data.remark?.includes('runtime error')) throw new Busy();
  return data;
}

/** A fetcher for Terrarium tiles at TILE_ZOOM as RGBA pixels, each tile fetched once. */
export function terrainTiles(): (tx: number, ty: number) => Promise<Uint8ClampedArray> {
  const tiles = new Map<string, Promise<Uint8ClampedArray>>();
  return (tx, ty) => {
    const key = `${tx}/${ty}`;
    if (!tiles.has(key))
      tiles.set(
        key,
        (async () => {
          const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${TILE_ZOOM}/${key}.png`);
          if (!res.ok) throw new Error(`${t('höjddata svarade', 'the elevation data answered')} ${res.status}`);
          // No colour conversion: the colours are the height.
          const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
          const ctx = new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true })!;
          ctx.drawImage(bmp, 0, 0);
          return ctx.getImageData(0, 0, 256, 256).data;
        })(),
      );
    return tiles.get(key)!;
  };
}

/** The ground height at each point, interpolated between the terrain tiles' pixels (about 10 m in Sweden). */
export async function terrainHeights(points: LatLon[]): Promise<number[]> {
  const tile = terrainTiles();
  const at = async (gx: number, gy: number) => terrarium(await tile(Math.floor(gx / 256), Math.floor(gy / 256)), ((gy % 256) * 256 + (gx % 256)) * 4);
  return Promise.all(
    points.map(async (p) => {
      const { tx, ty, px, py } = tilePixel(p);
      // Pixel centres sit at +0.5.
      const fx = tx * 256 + px - 0.5, fy = ty * 256 + py - 0.5;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), u = fx - x0, v = fy - y0;
      const [a, b, c, d] = await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]);
      return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    }),
  );
}
