/**
 * ESA WorldCover 2021: land cover at 10 m from Sentinel satellite data, in 3° × 3° Cloud Optimized GeoTIFFs.
 * Read from Microsoft Planetary Computer, whose copy allows browsers to fetch it (the ESA bucket on AWS sends no
 * CORS headers); only the window around the area is fetched.
 * Classes: 10 trees, 20 shrubs, 30 grass, 40 crops, 50 built-up, 60 bare, 70 snow, 80 water, 90 wetland, 95 mangroves, 100 moss.
 */
import { fromUrl } from 'geotiff';
import type { LatLon } from './mapData';

const BLOBS = 'https://ai4edataeuwest.blob.core.windows.net/esa-worldcover/v200/2021/map';

/** The tile's name from its south-west corner, e.g. N60E015. */
const tileName = (lat: number, lon: number) => {
  const la = Math.floor(lat / 3) * 3, lo = Math.floor(lon / 3) * 3;
  return `${la < 0 ? 'S' : 'N'}${String(Math.abs(la)).padStart(2, '0')}${lo < 0 ? 'W' : 'E'}${String(Math.abs(lo)).padStart(3, '0')}`;
};

/**
 * The land cover class at any point within the bounds (with a margin), or undefined outside them or over a tile
 * without data. Fetches one window per tile the bounds touch.
 */
export async function fetchCover(points: LatLon[], margin = 0.002): Promise<(p: LatLon) => number | undefined> {
  const S = Math.min(...points.map((p) => p.lat)) - margin, N = Math.max(...points.map((p) => p.lat)) + margin;
  const W = Math.min(...points.map((p) => p.lon)) - margin * 2, E = Math.max(...points.map((p) => p.lon)) + margin * 2;
  // The read token for the storage account, valid about an hour.
  const res = await fetch('https://planetarycomputer.microsoft.com/api/sas/v1/token/ai4edataeuwest/esa-worldcover');
  if (!res.ok) throw new Error(`Planetary Computer svarade ${res.status}`);
  const { token } = (await res.json()) as { token: string };
  const names = new Set<string>();
  for (let la = Math.floor(S / 3) * 3; la <= N; la += 3) for (let lo = Math.floor(W / 3) * 3; lo <= E; lo += 3) names.add(tileName(la, lo));
  const windows = await Promise.all(
    [...names].map(async (name) => {
      const img = await (await fromUrl(`${BLOBS}/ESA_WorldCover_10m_2021_v200_${name}_Map.tif?${token}`)).getImage();
      const [x0, y0, x1, y1] = img.getBoundingBox() as [number, number, number, number];
      const w = img.getWidth(), h = img.getHeight();
      const col = (lon: number) => Math.floor(((lon - x0) / (x1 - x0)) * w), row = (lat: number) => Math.floor(((y1 - lat) / (y1 - y0)) * h);
      const win = [Math.max(0, col(W)), Math.max(0, row(N)), Math.min(w, col(E) + 1), Math.min(h, row(S) + 1)] as const;
      const [band] = (await img.readRasters({ window: [...win] })) as unknown as [Uint8Array];
      return { name, band, win, col, row };
    }),
  );
  const byName = new Map(windows.map((t) => [t.name, t]));
  return ({ lat, lon }) => {
    const t = byName.get(tileName(lat, lon));
    if (!t) return undefined;
    const c = t.col(lon) - t.win[0], r = t.row(lat) - t.win[1];
    const ww = t.win[2] - t.win[0];
    if (c < 0 || r < 0 || c >= ww || r >= t.win[3] - t.win[1]) return undefined;
    return t.band[r * ww + c] || undefined;
  };
}
