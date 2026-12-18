/**
 * A player's own stage as the sync server stores it and the game drives it: built in the browser (builder.ts), saved
 * with POST /v1/stages and fetched with GET /v1/stages/<id>. Shared by the game and the server (sync/), which checks
 * every stage it is sent with parseCustomStage().
 */
import { wellPacked } from '../physics/ground';
import { FOREST_OFFSETS } from '../physics/real/forest';
import type { GroundData, GroundPacked } from '../physics/real/ground';
import { FOREST_CREDIT, houses as decodeHouses, REAL_RUNOUT, roads as decodeRoads, RUNOUT_EXTRA, spursToWays, withRunout, type Landmark, type Light, type StageDef } from '../physics/stage';
import type { SurfaceId } from '../physics/surfaces';
import type { LatLon } from './geo';

export type Season = 'summer' | 'autumn' | 'winter';

export interface CustomStage {
  /** The format's version. */
  v: 1;
  name: string;
  season: Season;
  light: Light;
  /** Where the stage starts and finishes on Earth. */
  start: LatLon;
  finish: LatLon;
  /** The centre line, a point at most every 20 m (5 m round a junction's corner): [x west, z north, y height above the start, width], in metres from the start. */
  road: [number, number, number, number][];
  /** One letter per road point: a tarmac, g gravel (snow in winter). */
  surfaces: string;
  /** The road's last RUNOUT_EXTRA m are the map's road on past the finish; without it the game adds a made-up straight. */
  runsOn?: true;
  /** Crossing roads, 80 m each, in the road's frame. */
  spurs: { x: number; z: number }[][];
  /** Each crossing road's width (m) and surface letter, as the road's; without them 5 m of gravel. */
  spurWidths?: number[];
  spurSurfaces?: string;
  landmarks: Landmark[];
  /** The forest along the road in real/forest.ts's format, or absent outside the forest data. */
  forest?: string;
  /** Heights from Lantmäteriet's laser scan; otherwise from the coarser terrain tiles. */
  lidar: boolean;
  /** The buildings beside the road, in real/roadside.ts's format: x, z, yaw, half length, half depth, kind (0–2). */
  houses?: number[];
  /** The roads on the map that carry on from the crossing roads' ends: x, z, x, z, … per road. */
  roads?: number[][];
  /** The real ground beside the road from the laser scan, in real/ground.ts's format in the road's frame; only with lidar. */
  ground?: GroundData;
}

/** One of an account's own stages as POST /v1/stages/mine lists them, newest first. */
export interface OwnStageSummary {
  id: string;
  name: string;
  season: Season;
  light: Light;
  /** Along the road (m). */
  length: number;
  /** When it was saved (ms since 1970). */
  created: number;
}

/** The stage's length (m) along its road, without the map's road on past the finish. */
export const stageLength = ({ road, runsOn }: { road: unknown[][]; runsOn?: unknown }) =>
  road.slice(1).reduce<number>((a, p, i) => a + Math.hypot((p[0] as number) - (road[i]![0] as number), (p[1] as number) - (road[i]![1] as number)), 0) - (runsOn === true ? RUNOUT_EXTRA : 0);

/** A stage's id on the server. */
const STAGE_ID = /^[a-z2-9]{10}$/;
export const isStageId = (v: unknown): v is string => typeof v === 'string' && STAGE_ID.test(v);
const ID_LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
export const newStageId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => ID_LETTERS[b % ID_LETTERS.length]).join('');

/** A stage name: letters, digits, spaces and a few marks, 1–40 characters. */
export const STAGE_NAME = /^[\p{L}\p{N}][\p{L}\p{N} .,'’()&–-]{0,39}$/u;

/** The shortest and longest own stage (m along the road), checked when built and again by the server. */
export const MIN_LENGTH = 1000;
export const MAX_LENGTH = 10000;
/** The points' spacing (m): at most 20 m, 5 m round a junction's corner, and a little less where the corners were eased. */
const MAX_SPACING = 25;
/** Limits that no stage from the builder reaches: a point every 20 m, and a few more round each junction it turns at. */
const MAX_POINTS = Math.ceil(MAX_LENGTH / 20) + 302;
const MAX_SPURS = 400;
const MAX_LANDMARKS = 800;
const MAX_HOUSES = 2500;
const MAX_ROADS = 600;
const MAX_ROAD_NUMBERS = 60000;
/** The most characters of a stage's ground grids together: twice what a 10 km stage packs to, and a stage still fits the server's 2 MB a row. */
export const MAX_GROUND = 1_200_000;
const FOREST_ROW = 2 * FOREST_OFFSETS.length + 6;
const LANDMARK_KINDS = new Set<Landmark['kind']>(['field', 'farm', 'lake', 'bog', 'clearcut', 'power', 'bridge', 'crest']);
const LIGHTS = new Set<Light>(['day', 'dawn', 'dusk', 'night']);
const SEASONS = new Set<Season>(['summer', 'autumn', 'winter']);

const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const latLon = (v: unknown): v is LatLon => typeof v === 'object' && v !== null && num((v as LatLon).lat, -90, 90) && num((v as LatLon).lon, -180, 180);
/** One of a house's six numbers: x and z, yaw, half length and depth, kind. */
const houseValue = (v: unknown, at: number) =>
  at < 2 ? num(v, -40000, 40000) : at === 2 ? num(v, -3.15, 3.15) : at < 5 ? num(v, 0.5, 200) : v === 0 || v === 1 || v === 2;
const xz = (v: unknown): v is { x: number; z: number } => typeof v === 'object' && v !== null && num((v as { x: number }).x, -40000, 40000) && num((v as { z: number }).z, -40000, 40000);

const whole = (v: unknown): v is number => num(v, -40000, 40000) && Number.isInteger(v);
const packed = (v: unknown): v is GroundPacked =>
  Array.isArray(v) && (v.length === 3 || v.length === 4) && whole(v[0]) && whole(v[1]) && typeof v[2] === 'string' && v[2].length <= MAX_GROUND && wellPacked(v[2]) && (v.length === 3 || num(v[3], -2000, 2000));
/** The ground's size in characters, or -1 unless it is a near grid and perhaps a far and a fine one. */
function groundSize(v: unknown): number {
  if (typeof v !== 'object' || v === null) return -1;
  const grids = (['near', 'far', 'fine'] as const).map((k) => (v as Record<string, unknown>)[k]);
  if (!packed(grids[0]) || !grids.every((g) => g === undefined || packed(g))) return -1;
  return grids.reduce<number>((n, g) => n + ((g as GroundPacked | undefined)?.[2].length ?? 0), 0);
}
const grid = (g: GroundPacked): GroundPacked => (g.length === 4 ? [g[0], g[1], g[2], g[3]] : [g[0], g[1], g[2]]);

/** The stage if `input` is a valid one, with only its known fields; otherwise null. */
export function parseCustomStage(input: unknown): CustomStage | null {
  if (typeof input !== 'object' || input === null) return null;
  const s = input as Record<string, unknown>;
  if (s.v !== 1 || typeof s.name !== 'string' || !STAGE_NAME.test(s.name)) return null;
  if (!SEASONS.has(s.season as Season) || !LIGHTS.has(s.light as Light) || !latLon(s.start) || !latLon(s.finish) || typeof s.lidar !== 'boolean') return null;
  const road = s.road;
  if (!Array.isArray(road) || road.length < 2 || road.length > MAX_POINTS) return null;
  if (!road.every((p) => Array.isArray(p) && p.length === 4 && num(p[0], -40000, 40000) && num(p[1], -40000, 40000) && num(p[2], -2000, 2000) && num(p[3], 3, 14))) return null;
  if (s.runsOn !== undefined && s.runsOn !== true) return null;
  for (let i = 1; i < road.length; i++) if (Math.hypot(road[i][0] - road[i - 1][0], road[i][1] - road[i - 1][1]) > MAX_SPACING) return null;
  const length = stageLength({ road, runsOn: s.runsOn });
  // The centre line ends up to one step short of the route, and the easing shortens it a little.
  if (length < MIN_LENGTH - 60 || length > MAX_LENGTH) return null;
  if (typeof s.surfaces !== 'string' || s.surfaces.length !== road.length || !/^[ag]*$/.test(s.surfaces)) return null;
  const spurs = s.spurs;
  if (!Array.isArray(spurs) || spurs.length > MAX_SPURS || !spurs.every((sp) => Array.isArray(sp) && sp.length >= 2 && sp.length <= 40 && sp.every(xz))) return null;
  const { spurWidths, spurSurfaces } = s;
  if (spurWidths !== undefined && !(Array.isArray(spurWidths) && spurWidths.length === spurs.length && spurWidths.every((w) => num(w, 3, 20)))) return null;
  if (spurSurfaces !== undefined && !(typeof spurSurfaces === 'string' && spurSurfaces.length === spurs.length && /^[ag]*$/.test(spurSurfaces))) return null;
  const landmarks = s.landmarks;
  if (
    !Array.isArray(landmarks) ||
    landmarks.length > MAX_LANDMARKS ||
    !landmarks.every((l) => typeof l === 'object' && l !== null && LANDMARK_KINDS.has(l.kind) && [-1, 0, 1].includes(l.side) && num(l.from, 0, 30000) && num(l.to, l.from, 30000))
  )
    return null;
  if (s.forest !== undefined && (typeof s.forest !== 'string' || s.forest.length % FOREST_ROW !== 0 || s.forest.length > FOREST_ROW * 800 || !/^[a-z]*$/.test(s.forest))) return null;
  const houses = s.houses;
  if (houses !== undefined && !(Array.isArray(houses) && houses.length % 6 === 0 && houses.length <= 6 * MAX_HOUSES && houses.every((v, i) => houseValue(v, i % 6)))) return null;
  const roads = s.roads;
  if (
    roads !== undefined &&
    !(
      Array.isArray(roads) &&
      roads.length <= MAX_ROADS &&
      roads.every((r) => Array.isArray(r) && r.length >= 4 && r.length % 2 === 0 && r.every((v) => num(v, -40000, 40000))) &&
      roads.reduce((n: number, r: unknown[]) => n + r.length, 0) <= MAX_ROAD_NUMBERS
    )
  )
    return null;
  const ground = s.ground as GroundData | undefined;
  if (ground !== undefined && !(s.lidar && groundSize(ground) >= 0 && groundSize(ground) <= MAX_GROUND)) return null;
  return {
    v: 1,
    name: s.name,
    season: s.season as Season,
    light: s.light as Light,
    start: { lat: s.start.lat, lon: s.start.lon },
    finish: { lat: s.finish.lat, lon: s.finish.lon },
    road: road.map((p) => [p[0], p[1], p[2], p[3]] as [number, number, number, number]),
    surfaces: s.surfaces,
    ...(s.runsOn ? { runsOn: true as const } : {}),
    spurs: spurs.map((sp: { x: number; z: number }[]) => sp.map((p) => ({ x: p.x, z: p.z }))),
    ...(spurWidths ? { spurWidths: [...(spurWidths as number[])] } : {}),
    ...(spurSurfaces ? { spurSurfaces } : {}),
    landmarks: landmarks.map((l: Landmark) => ({ kind: l.kind, side: l.side, from: l.from, to: l.to })),
    ...(s.forest ? { forest: s.forest } : {}),
    lidar: s.lidar,
    ...(houses?.length ? { houses: [...(houses as number[])] } : {}),
    ...(roads?.length ? { roads: (roads as number[][]).map((r) => [...r]) } : {}),
    ...(ground ? { ground: { near: grid(ground.near), ...(ground.far ? { far: grid(ground.far) } : {}), ...(ground.fine ? { fine: grid(ground.fine) } : {}) } } : {}),
  };
}

/** The stage the game drives from an own stage with the id it has on the server. */
export function toStageDef(c: CustomStage, id: string): StageDef {
  const surfaceAt = (i: number): SurfaceId => (c.season === 'winter' ? 'snow' : c.surfaces[Math.min(i, c.surfaces.length - 1)] === 'a' ? 'asphalt' : 'gravel');
  const elevation = c.lidar ? 'höjd © Lantmäteriet (CC BY 4.0)' : 'höjd Terrain Tiles (Mapzen, AWS)';
  return {
    name: c.name,
    id,
    version: '1.0.0',
    recordsSince: '1.0.0',
    ...(c.season === 'winter' ? { winter: true } : c.season === 'autumn' ? { autumn: true } : {}),
    ...(c.light !== 'day' ? { light: c.light } : {}),
    credit: `egen sträcka · kartdata © OpenStreetMap contributors (ODbL) · ${elevation}${c.forest ? FOREST_CREDIT : ''}`,
    points: (c.runsOn ? c.road : withRunout(c.road)).map(([x, z, y, width = 6], i) => ({ x, z, y, width, surface: surfaceAt(i) })),
    // The crossing roads, and the roads on the map that carry them on, as ways: each as wide and paved as its crossing road.
    ways: (() => {
      const spurs = c.spurs.map((points, i) => ({ points, width: c.spurWidths?.[i] ?? 5, surface: c.season === 'winter' ? ('snow' as const) : c.spurSurfaces?.[i] === 'a' ? ('asphalt' as const) : ('gravel' as const) }));
      const onward = decodeRoads(c.roads).map((points) => {
        const from = spurs.find((sp) => Math.hypot(sp.points.at(-1)!.x - points[0]!.x, sp.points.at(-1)!.z - points[0]!.z) < 1);
        return { points, width: from?.width ?? 5, surface: from?.surface ?? (c.season === 'winter' ? ('snow' as const) : ('gravel' as const)) };
      });
      return spursToWays([...spurs, ...onward]);
    })(),
    runout: REAL_RUNOUT,
    landmarks: c.landmarks,
    ...(c.forest ? { forest: c.forest } : {}),
    ...(c.houses?.length ? { houses: decodeHouses(c.houses) } : {}),
    // Past the finish the made-up straight follows the ground's rise and fall, as the real stages' last parts.
    ...(c.ground ? { ground: [{ part: `egen ${id}`, x: 0, y: 0, z: 0, data: c.ground }], ...(c.runsOn ? {} : { straightRunout: true }) } : {}),
  };
}
