/**
 * Builds and saves an own stage in the browser: fetches the map data for a route through the sync server and turns it
 * into a stage with build.ts. Heights, and the ground beside the road, from Lantmäteriet's laser scan where the server
 * can read it, otherwise heights from the terrain tiles and made-up ground; forest from SLU's maps where they cover the road; landmarks and the houses beside the road from
 * OpenStreetMap.
 */
import { t } from '../i18n';
import { overpass, terrainHeights } from '../mapData';
import { FOREST_OFFSETS } from '../physics/real/forest';
import type { Light } from '../physics/stage';
import { centreLine, frame, forestPlaces, forestString, landmarksOf, LANDMARK_KEYS, profile, roadHeights, sharpAt, spursOf, widthsAndSurfaces, type ForestSample, type OsmElement, type OsmWay, type Route } from './build';
import { dataUrls, rangeGet, saveStage, ticket } from './client';
import { sweref } from './geo';
import { groundReads, stageGround } from './ground';
import { MAX_GROUND, type CustomStage, type Season } from './protocol';
import { LmTerrain, SluRaster } from './rasters';
import { roadsideOf } from './roadside';
import { withRunout } from '../physics/stage';

const SGD = (layer: string) => `slu_skogliga_grunddata/SGD2/data/SGD2_${layer}.tif`;
const SPECIES = (name: string) => `slu_forest_map/2018/data/${name}_andel.tif`;
const SPRUCES = ['Gran'], PINES = ['Tall', 'Contorta'], BROADLEAVES = ['Bjork', 'OvrLov', 'Ek', 'Bok'];

interface MakeOptions {
  route: Route;
  /** The roads around the route, from the routing (widths, surfaces and crossing roads). */
  ways: OsmWay[];
  name: string;
  season: Season;
  light: Light;
}

/** The box [S, W, N, E] around the route with a margin of about 500 m. */
function routeBox(route: Route, margin = 0.005): [number, number, number, number] {
  const lats = route.points.map((p) => p.lat), lons = route.points.map((p) => p.lon);
  return [Math.min(...lats) - margin, Math.min(...lons) - margin * 2, Math.max(...lats) + margin, Math.max(...lons) + margin * 2];
}

/** The forest rows along the route from SLU's maps, or undefined where they don't cover it. */
async function forest(route: Route, slu: (path: string) => string, say: (pct: number) => void): Promise<string | undefined> {
  const rows = forestPlaces(route).map((row) => row.map((p) => sweref(p.lat, p.lon)));
  const points = rows.flat();
  const names = [SGD('Vegkvot'), SGD('P95'), ...[...SPRUCES, ...PINES, ...BROADLEAVES].map(SPECIES)];
  const rasters = await Promise.all(names.map((n) => SluRaster.open(slu(n), rangeGet)));
  let done = 0;
  for (const r of rasters) {
    await r.prefetch(points, 1, (d, of) => say((done + d / of) / rasters.length));
    done++;
  }
  const [cover, height, ...species] = rasters as [SluRaster, SluRaster, ...SluRaster[]];
  // Spruces, pines and broadleaves, in the order the species maps were opened.
  const groups = [species.slice(0, SPRUCES.length), species.slice(SPRUCES.length, SPRUCES.length + PINES.length), species.slice(SPRUCES.length + PINES.length)];
  const near = (r: SluRaster, e: number, n: number) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => r.at(e + dx * r.L.px, n + dz * r.L.px)));
  // Mean over 3 x 3 cells, so single gaps and single trees don't flicker.
  const mean = (r: SluRaster, e: number, n: number) => {
    const vs = near(r, e, n).filter((v): v is number => v !== null);
    return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
  };
  const sample = ([e, n]: [number, number]): ForestSample => {
    const [g, p, b] = groups.map((rs) => rs.reduce((a, r) => a + near(r, e, n).reduce<number>((s, v) => s + (v ?? 0), 0), 0)) as [number, number, number];
    const total = g + p + b;
    return [mean(cover, e, n), mean(height, e, n), total ? (b / total) * 100 : null, total ? (p / total) * 100 : null];
  };
  if (rows[0]!.length !== 2 * FOREST_OFFSETS.length) throw new Error('forest row');
  return forestString(rows.map((row) => row.map(sample)));
}

/** Builds the stage and saves it; its id. `say` tells what is being done and, where known, how far it has come (0–1). */
export async function makeStage(o: MakeOptions, say: (what: string, pct?: number) => void): Promise<{ id: string; stage: CustomStage }> {
  const { route } = o;
  const box = routeBox(route);
  say(t('Bokar dagens sträcka…', "Booking the day's stage…"));
  const pass = await ticket(box);
  const urls = dataUrls(pass.ticket);
  const { sm, lls } = centreLine(route, o.ways);

  let lidar = false;
  let raw: (number | null)[] = [];
  const terrain = new LmTerrain(urls.lm, rangeGet);
  if (pass.lidar) {
    say(t('Hämtar höjder från laserskanningen…', 'Fetching heights from the laser scan…'), 0);
    try {
      const EN = lls.map((p) => sweref(p.lat, p.lon));
      await terrain.prefetch(EN, 16, (d, of) => say(t('Hämtar höjder från laserskanningen…', 'Fetching heights from the laser scan…'), d / of));
      raw = roadHeights(EN, (E, N) => terrain.ground(E, N));
      // Mostly outside the scan (abroad, or at a border): the terrain tiles instead.
      lidar = raw.filter((y) => y !== null).length > raw.length * 0.9;
    } catch (e) {
      console.warn('Own stage: laser heights', e);
    }
  }
  if (!lidar) {
    say(t('Hämtar höjder…', 'Fetching heights…'));
    raw = await terrainHeights(lls);
  }
  const winter = o.season === 'winter';
  const ys = profile(raw, sm, winter);
  const { widths, surfaces } = widthsAndSurfaces(sm, route.points[0]!, o.ways);
  const spurs = spursOf(route, sm, o.ways);

  say(t('Hämtar åkrar, gårdar och sjöar…', 'Fetching fields, farms and lakes…'));
  const [S, W, N, E] = [box[0] + 0.001, box[1] + 0.002, box[2] - 0.001, box[3] - 0.002].map((v) => v.toFixed(5));
  const bbox = `${S},${W},${N},${E}`;
  let landmarks: CustomStage['landmarks'] = [];
  let features: OsmElement[] = [];
  try {
    features = (await overpass(`[out:json][timeout:90];(${LANDMARK_KEYS.map((k) => `nwr["${k}"](${bbox});`).join('')});out tags geom;`)).elements as OsmElement[];
    landmarks = landmarksOf(route, features);
  } catch (e) {
    // Without them the stage is plain forest, still drivable.
    console.warn('Own stage: landmarks', e);
  }

  say(t('Hämtar skogsdata…', 'Fetching forest data…'), 0);
  let trees: string | undefined;
  try {
    trees = await forest(route, urls.slu, (pct) => say(t('Hämtar skogsdata…', 'Fetching forest data…'), pct));
  } catch (e) {
    // Outside SLU's maps (or they are down): the game's own forest.
    console.warn('Own stage: forest', e);
  }

  const r1 = (v: number) => Math.round(v * 10) / 10;
  // x west, z north, from the start; at least 8 m wide in tight corners, as at a junction, and 20 m either side of one
  // (past a junction corner's close points too, where the car comes out of it).
  const d = [0];
  for (let i = 1; i < sm.length; i++) d.push(d[i - 1]! + Math.hypot(sm[i]![0] - sm[i - 1]![0], sm[i]![1] - sm[i - 1]![1]));
  const sharp = sm.map((_, i) => sharpAt(sm, i));
  const wide = (i: number) => sharp.some((v, j) => v && Math.abs(d[j]! - d[i]!) <= 20.001);
  const road = sm.map(([e, n], i): [number, number, number, number] => [r1(-e), r1(n), r1(ys[i]!), Math.max(widths[i]!, wide(i) ? 8 : 6)]);
  const spursXZ = spurs.map((sp) => sp.map(([e, n]) => ({ x: Math.round(-e), z: Math.round(n) })));
  // The real houses (the landmarks' buildings) and the roads on from the crossing roads; without them the farms get
  // made-up houses as before.
  let roadside: { houses: number[]; roads: number[][] } = { houses: [], roads: [] };
  try {
    roadside = roadsideOf(route, withRunout(road).map(([x, z]) => [x, z]), spursXZ.map((sp) => sp.map((p) => [p.x, p.z])), features, o.ways);
  } catch (e) {
    console.warn('Own stage: houses', e);
  }
  // The ground beside the road as the laser scan has it; without it (no scan, or it failed) made-up banks and hills.
  let ground: CustomStage['ground'];
  if (lidar) {
    const what = t('Hämtar marken runt vägen…', 'Fetching the ground around the road…');
    say(what, 0);
    try {
      const f = frame(route.points[0]!);
      const en = (x: number, z: number): [number, number] => {
        const p = f.ll(-x, z);
        return sweref(p.lat, p.lon);
      };
      const xyz = road.map(([x, z, y]): [number, number, number] => [x, z, y]);
      await terrain.prefetch(groundReads(xyz.map(([x, z]) => [x, z])).map(([x, z]) => en(x, z)), 12, (d, of) => say(what, d / of));
      ground = stageGround(xyz, en, (E, N) => terrain.ground(E, N));
      // Never in practice: without the fine grid the stage still fits the server's limit.
      if (ground && [ground.near, ground.far, ground.fine].reduce((n, g) => n + (g?.[2].length ?? 0), 0) > MAX_GROUND) delete ground.fine;
    } catch (e) {
      console.warn('Own stage: ground', e);
    }
  }
  const stage: CustomStage = {
    v: 1,
    name: o.name,
    season: o.season,
    light: o.light,
    start: route.points[0]!,
    finish: route.points.at(-1)!,
    road,
    surfaces,
    spurs: spursXZ,
    landmarks,
    ...(trees ? { forest: trees } : {}),
    lidar,
    ...(roadside.houses.length ? { houses: roadside.houses } : {}),
    ...(roadside.roads.length ? { roads: roadside.roads } : {}),
    ...(ground ? { ground } : {}),
  };
  say(t('Sparar…', 'Saving…'));
  return { id: await saveStage(stage, pass.ticket), stage };
}
