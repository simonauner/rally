/**
 * Open map data in the browser: Overpass (OpenStreetMap) and the Terrarium terrain tiles, and turning their answers
 * into roads, areas and heights. The fetching needs a browser; the rest is pure and tested in Node.
 */
import type { SurfaceId } from './physics/surfaces';
import { t } from './i18n';

export interface LatLon {
  lat: number;
  lon: number;
}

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

const PAVED = /^(asphalt|paved|concrete|chipseal|paving_stones|sett)/;

/** The road surface from the OSM tags; without a surface tag, main and residential roads are tarmac and the rest gravel. */
export function surfaceOf(tags: Record<string, string>): SurfaceId {
  const s = tags.surface;
  if (s) return PAVED.test(s) ? 'asphalt' : s === 'mud' ? 'mud' : 'gravel';
  return ['trunk', 'primary', 'secondary', 'residential'].includes((tags.highway ?? '').replace('_link', '')) ? 'asphalt' : 'gravel';
}

const same = (a: LatLon, b: LatLon) => a.lat === b.lat && a.lon === b.lon;

/** A multipolygon's outer ways joined end to end into closed rings; pieces that close nothing are dropped. */
export function outerRings(members: { role: string; geometry?: LatLon[] }[]): LatLon[][] {
  const open = members.filter((mm) => mm.role === 'outer' && mm.geometry?.length).map((mm) => mm.geometry!);
  const rings: LatLon[][] = [];
  while (open.length) {
    const ring = [...open.pop()!];
    for (let grew = true; grew && !same(ring[0]!, ring.at(-1)!); ) {
      grew = false;
      for (let i = 0; i < open.length; i++) {
        const w = open[i]!, end = ring.at(-1)!;
        if (same(w[0]!, end)) ring.push(...w.slice(1));
        else if (same(w.at(-1)!, end)) ring.push(...w.slice(0, -1).reverse());
        else continue;
        open.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ring.length > 3 && same(ring[0]!, ring.at(-1)!)) rings.push(ring);
  }
  return rings;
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
