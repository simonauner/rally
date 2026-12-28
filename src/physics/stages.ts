/**
 * The stages: the real roads' parts (real/) as StageDefs, some of them also reversed or joined whole, and the test track.
 * Apart from stage.ts, so the worker that builds a stage's landscape (render/landscapeWorker.ts) is sent the one it
 * needs instead of carrying the data of them all.
 */

import { ROAD_PROFILES } from './real/profiles';
import { ALGSJOTORP } from './real/algsjotorp';
import { ANDERSVATTNET } from './real/andersvattnet';
import { BACK } from './real/back';
import { BACKELID } from './real/backelid';
import { BJURERUD } from './real/bjurerud';
import { BOCKHAMMAR } from './real/bockhammar';
import { BOTVIDSTORP } from './real/botvidstorp';
import { BYGDSILJUM } from './real/bygdsiljum';
import { ANGEBACKSTORP } from './real/angebackstorp';
import { ANGEBACKSTORP_2026 } from './real/angebackstorp2026';
import { COLINS } from './real/colins';
import { DALVIK } from './real/dalvik';
import { DREMO } from './real/dremo';
import { GARDSJO } from './real/gardsjo';
import { GODKARRA } from './real/godkarra';
import { GRONLUND } from './real/gronlund';
import { HEMLINGE } from './real/hemlinge';
import { KARETORP } from './real/karetorp';
import { KOLKSELE } from './real/kolksele';
import { KOLKSELE_WHOLE } from './real/kolkseleWhole';
import { KLICKESTA } from './real/klickesta';
import { KNUTSBERG } from './real/knutsberg';
import { LISJO } from './real/lisjo';
import { LOVHOJDEN } from './real/lovhojden';
import { NYA_LARSBO } from './real/nyalarsbo';
import { OKNABY } from './real/oknaby';
import { OLME } from './real/olme';
import { ORMKARRET } from './real/ormkarret';
import { ROYAL_FOREST } from './real/royalForest';
import { SARSJOLIDEN } from './real/sarsjoliden';
import { SARSJOLIDEN_WHOLE } from './real/sarsjolidenWhole';
import { SAXRONNINGEN } from './real/saxronningen';
import { STAFFAS } from './real/staffas';
import { STENSJON } from './real/stensjon';
import { STOCKTORP } from './real/stocktorp';
import { STUBBETORP } from './real/stubbetorp';
import { TRAFORS } from './real/trafors';
import { TRUGSBO } from './real/trugsbo';
import { TUNKARLSBO } from './real/tunkarlsbo';
import { TYBBLE } from './real/tybble';
import { VANNAS } from './real/vannas';
import { VANNAS_WHOLE } from './real/vannasWhole';
import { VARMSKOG } from './real/varmskog';
import { VASTERVIK } from './real/vastervik';
import { VIBBERBO } from './real/vibberbo';
import { LANDMARKS } from './real/landmarks';
import { HOUSE_IDS } from './real/houseIds';
import { ROADSIDE } from './real/roadside';
import { HAZARDS } from './real/hazards';
import { smooth } from './world';
import type { SurfaceId } from './surfaces';
import { FOREST, FOREST_OFFSETS, FOREST_STEP } from './real/forest';
import { STAGE_LENGTHS } from './real/lengths';
import { hasGround, type GroundPart } from './ground';
import {
  densify, FINISH_MARGIN, FOREST_CREDIT, FOREST_ROW, houses, lineLength, roads, RUNOUT_EXTRA, START_S, withRunout,
  type Hazard, type House, type Landmark, type Light, type RealStagePart, type StageDef, type StagePoint, type TimberLanding, type Way,
} from './stage';

type Road = RealStagePart['road'];

/** The forest row nearest s m along the road, clamped to the data. */
function forestRow(forest: string, s: number): string {
  const i = Math.min(forest.length / FOREST_ROW - 1, Math.max(0, Math.round(s / FOREST_STEP)));
  return forest.slice(i * FOREST_ROW, (i + 1) * FOREST_ROW);
}

/** Forest rows every FOREST_STEP m from 0 to `length`, each from `row(s)`. */
function forestRows(length: number, row: (s: number) => string): string {
  let out = '';
  for (let s = 0; s <= length; s += FOREST_STEP) out += row(s);
  return out;
}

// The mapped road temporarily runs beside the driven line here, then rejoins it.
const NAS_LANDINGS: TimberLanding[] = [
  { from: 1030, to: 1180, side: 1, stacks: [
    [1056, 16, 3.8, 0.33], [1074, 9, 1.7, 0.43], [1088, 20, 3.1, 0.29],
    [1117, 8, 2.4, 0.38], [1130, 13, 3.5, 0.34],
  ] },
  { from: 1295, to: 1385, side: 1, stacks: [
    [1321, 10, 2.2, 0.3], [1334, 18, 3.9, 0.41],
  ] },
  { from: 2160, to: 2310, side: -1, stacks: [
    [2186, 11, 3.2, 0.36], [2205, 17, 2.6, 0.32], [2224, 9, 2, 0.42],
    [2240, 14, 4, 0.38], [2260, 11, 1.6, 0.29],
  ] },
];

const RICKLEAN_LANDINGS: TimberLanding[] = [
  // Empty by the bog.
  { from: 245, to: 350, side: -1, stacks: [] },
  { from: 500, to: 635, side: -1, stacks: [
    [528, 15, 3.6, 0.35], [546, 9, 2.1, 0.42], [565, 19, 3.2, 0.31], [588, 12, 2.7, 0.38],
  ] },
  // Just two low stacks on the approach to the crest.
  { from: 740, to: 915, side: -1, stacks: [
    [774, 8, 1.6, 0.32], [788, 10, 1.9, 0.37],
  ] },
  // Leave the junction at 2243 m clear.
  { from: 2160, to: 2300, side: -1, stacks: [
    [2188, 13, 2.5, 0.39], [2205, 16, 3.4, 0.34], [2260, 10, 1.8, 0.3],
  ] },
];

/**
 * Where `next` starts along `a`: the point among a's last 20 whose following 5 points best match next's first 5, and
 * how far off they are (m). Parts split from one road match within a metre; the autumn parts of Vännäs, Sarsjöliden
 * and Kolksele were drawn apart and don't.
 */
function joint(a: Road, next: Road): [number, number] {
  let k = a.length;
  let best = Infinity;
  for (let c = a.length - 25; c < a.length - 5; c++) {
    let e = 0;
    for (let j = 1; j < 5; j++) e += Math.hypot(a[c + j]![0] - a[c]![0] - next[j]![0], a[c + j]![1] - a[c]![1] - next[j]![1]);
    if (e < best) [best, k] = [e, c];
  }
  return [k, best];
}

/** How far off (m) a joint may be for the road past a part's end to run on along its neighbour. */
const JOINED = 2;

/** A road's length along its points in x/z, as the landmarks measure it. */

/** `road` with RUNOUT_EXTRA m more along `path` (which starts at road's last point), a point every 20 m; null if `path` is shorter. */
function runOnto(road: Road, path: Road): Road | null {
  const extra: Road = [];
  let walked = 0;
  for (let i = 1; i < path.length && extra.length < RUNOUT_EXTRA / 20; i++) {
    const [x0, z0, y0, w = 6] = path[i - 1]!;
    const [x1, z1, y1] = path[i]!;
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (let want = (extra.length + 1) * 20; want <= walked + len && extra.length < RUNOUT_EXTRA / 20; want += 20) {
      const u = (want - walked) / len;
      extra.push([x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, y0 + (y1 - y0) * u, w]);
    }
    walked += len;
  }
  return extra.length === RUNOUT_EXTRA / 20 ? [...road, ...extra] : null;
}

/** A part's roads from the map (roadside.ts), moved by (ox, oz); under snow snow. */
const partWays = (part: RealStagePart, surface: 'snow' | 'gravel', ox = 0, oz = 0): Way[] =>
  (ROADSIDE[part.name]?.ways ?? []).map((w) => ({ points: roads([w.points], ox, oz)[0]!, width: w.width, surface: surface === 'gravel' && w.surface === 'a' ? 'asphalt' : surface, rank: w.rank }));

/**
 * Ways from several parts in one frame, where the parts overlap and so do their roads: each way's points within 3 m of a
 * way already taken are left out, and the pieces left at least 8 m long are kept.
 */
function mergeWays(parts: Way[][]): Way[] {
  const taken = new Set<number>();
  const cell = (x: number, z: number) => (Math.floor(x / 3) + 32768) * 65536 + Math.floor(z / 3) + 32768;
  const near = (p: { x: number; z: number }) => [-3, 0, 3].some((a) => [-3, 0, 3].some((b) => taken.has(cell(p.x + a, p.z + b))));
  const out: Way[] = [];
  for (const ways of parts) {
    const kept: Way[] = [];
    for (const way of ways) {
      const pts = densify(way.points, 3);
      for (let i = 0; i < pts.length; i++) {
        if (near(pts[i]!)) continue;
        let j = i;
        while (j + 1 < pts.length && !near(pts[j + 1]!)) j++;
        if ((j - i) * 3 >= 8) kept.push({ ...way, points: pts.slice(i, j + 1) });
        i = j;
      }
    }
    for (const way of kept) for (const p of way.points) taken.add(cell(p.x, p.z));
    out.push(...kept);
  }
  return out;
}

/** Each real stage part (realStages) and the part before it, for its reversed stage's runout. */
const NEIGHBOURS = new WeakMap<StageDef, { part: RealStagePart; before?: RealStagePart }>();

/**
 * Stages from a real road in parts, with the source credited: snowy winter road, or gravel in summer or autumn.
 * `light` gives the light per part (day if not given); `version` and `recordsSince` apply to all parts.
 * 1.1.0: landmarks from the map data (fields, farms, lakes, power lines, bridges); records still apply.
 * 1.2.0: bogs and clear-cuts. 1.3.0, or 1.1.0 for the stages that started at 1.0.0: the road's width from its
 * type in OpenStreetMap (tools/stages/widths.py), so older records don't apply. The next minor version on the stages
 * that turn at a junction: the corner there as the map has it, not eased into a long bend, so older records don't apply.
 * The minor version after that on the stages with a bridge: its stream on its real course (Stage.courses); records still apply.
 */
function realStages(
  source: string,
  parts: RealStagePart[],
  season: 'summer' | 'autumn' | 'winter',
  light: (Light | undefined)[] = [],
  version = '1.3.0',
  recordsSince = version,
): StageDef[] {
  const surface = season === 'winter' ? ('snow' as const) : ('gravel' as const);
  return parts.map((part, i) => {
    // Past the finish the road goes on as the next part's, with its ground, where there is a next part.
    const a = part.road;
    const [k, off] = parts[i + 1] ? joint(a, parts[i + 1]!.road) : [0, Infinity];
    const after = off < JOINED ? parts[i + 1] : undefined;
    const shift = ([x, z, y, w]: Road[number]): Road[number] => [x + a[k]![0] - after!.road[0]![0], z + a[k]![1] - after!.road[0]![1], y + a[k]![2] - after!.road[0]![2], w ?? 6];
    const onward = after ? runOnto(a, [a[a.length - 1]!, ...after.road.slice(a.length - k).map(shift)]) : null;
    const end = lineLength(a);
    const ground: GroundPart[] = [
      ...(hasGround(part.name) ? [{ part: part.name, x: 0, y: 0, z: 0, ...(onward ? { to: end } : {}) }] : []),
      ...(onward && hasGround(after!.name) ? [{ part: after!.name, x: a[k]![0] - after!.road[0]![0], y: a[k]![2] - after!.road[0]![2], z: a[k]![1] - after!.road[0]![1], from: end }] : []),
    ];
    const def: StageDef = {
      name: part.name,
      version,
      recordsSince,
      ...(season === 'winter' ? { winter: true } : season === 'autumn' ? { autumn: true } : {}),
      ...(light[i] ? { light: light[i] } : {}),
      credit: `${source}, del ${i + 1} av ${parts.length} · kartdata © OpenStreetMap contributors (ODbL) · höjd © Lantmäteriet (CC BY 4.0)${FOREST[part.name] ? FOREST_CREDIT : ''}`,
      // Past the part's own points (the runout) the surface of its last one.
      points: (onward ?? withRunout(a)).map(([x, z, y, width = 6], j) => ({ x, z, y, width, surface: surface === 'gravel' && part.surfaces?.[Math.min(j, a.length - 1)] === 'a' ? ('asphalt' as const) : surface })),
      ways: partWays(part, surface),
      runout: FINISH_MARGIN + RUNOUT_EXTRA,
      ...(onward ? {} : { straightRunout: true }),
      ...(LANDMARKS[part.name] ? { landmarks: LANDMARKS[part.name] } : {}),
      ...(ROADSIDE[part.name]?.houses.length ? { houses: houses(ROADSIDE[part.name]!.houses, 0, 0, [], HOUSE_IDS[part.name]) } : {}),
      ...(HAZARDS[part.name]?.length ? { hazards: HAZARDS[part.name] } : {}),
      ...(ROADSIDE[part.name]?.turns ? { turns: roads([ROADSIDE[part.name]!.turns!])[0] } : {}),
      ...(FOREST[part.name] ? { forest: FOREST[part.name] } : {}),
      ...(ground.length ? { ground } : {}),
    };
    NEIGHBOURS.set(def, { part, before: parts[i - 1] });
    return def;
  });
}

/**
 * Andersvattnet from Rally Sweden in four parts (see andersvattnet.ts). The last part is run at dusk,
 * like the afternoon loop in the rally. 1.1.0: gradient capped at 12 %, so older records don't apply.
 * 1.2.0: landmarks. 1.3.0: bogs and clear-cuts. 1.4.0: heights from Lantmäteriet's laser scan, so older records
 * don't apply. 1.7.0: adaptive laser profile on all four parts.
 */
export const [STAGE_STORBERGET, STAGE_HOSJOALVEN, STAGE_ROJMYRBERGET, STAGE_FLARKAN] = realStages(
  'Andersvattnet i Rally Sweden',
  ANDERSVATTNET,
  'winter',
  [undefined, undefined, undefined, 'dusk'],
  '1.7.0',
  '1.6.0',
) as [StageDef, StageDef, StageDef, StageDef];

/**
 * Bygdsiljum from Rally Sweden in five parts (see bygdsiljum.ts). The last part is run at night.
 * 1.1.0: gradient capped at 12 %, so older records don't apply. 1.2.0: landmarks.
 * 1.3.0: bogs and clear-cuts. 1.4.0: heights from Lantmäteriet's laser scan and Trollberget's end redrawn on it,
 * so older records don't apply. 1.5.0: widths from the OSM road types.
 */
export const [STAGE_ASJON, STAGE_ALTARLIDEN, STAGE_BERGTJARNEN, STAGE_TORPET, STAGE_TROLLBERGET] = realStages(
  'Bygdsiljum i Rally Sweden',
  BYGDSILJUM,
  'winter',
  [undefined, undefined, undefined, undefined, 'night'],
  '1.8.0',
  '1.7.0',
) as [StageDef, StageDef, StageDef, StageDef, StageDef];

/**
 * Bäck from Rally Sweden in three parts (see back.ts). The last part is run at dusk, like the afternoon loop.
 * 1.3.0: heights from Lantmäteriet's laser scan and the stretches over a lake and fields redrawn on its roads, so
 * older records don't apply. 1.4.0: widths from the OSM road types.
 */
export const [STAGE_NAS, STAGE_RICKLEAN, STAGE_VALSFABODA] = realStages('Bäck i Rally Sweden', BACK, 'winter', [undefined, undefined, 'dusk'], '1.7.0', '1.6.0') as [
  StageDef,
  StageDef,
  StageDef,
];

// 1.7.0: the timber landings on Näs and Rickleån leave the driving line unchanged.
STAGE_NAS.version = '1.8.0';
STAGE_NAS.landings = NAS_LANDINGS;
STAGE_RICKLEAN.version = '1.8.0';
STAGE_RICKLEAN.landings = RICKLEAN_LANDINGS;

const ROYAL = 'i Royal Rally of Scandinavia';

/** Värmskog in three parts (see real/varmskog.ts). The last part is run at dusk. */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply. 1.5.0: hand-drawn obstacles (real/hazards.ts) on Grinsbol.
// Grinsbol 1.7.0: its start on S 668 is asphalt, so older records don't apply. 1.9.0: the hand-drawn obstacles are gone; records still apply.
export const [STAGE_GRINSBOL, STAGE_TOLLESRUD, STAGE_ASTERUD] = realStages(`Värmskog ${ROYAL}`, VARMSKOG, 'summer', [undefined, undefined, 'dusk'], '1.8.0', '1.7.0').map((def) =>
  def.name === 'Grinsbol' ? { ...def, version: '1.10.0', recordsSince: '1.8.0' } : def,
) as [
  StageDef,
  StageDef,
  StageDef,
];
/** Gårdsjö and Colins in two parts each (see real/gardsjo.ts, real/colins.ts). The first part is run at dawn. */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_BOTTEN, STAGE_RANNSJON] = realStages(`Gårdsjö ${ROYAL}`, GARDSJO, 'summer', ['dawn'], '1.7.0', '1.6.0') as [StageDef, StageDef];
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_LARSSATER, STAGE_STOR_JANGEN] = realStages(`Colins ${ROYAL}`, COLINS, 'summer', [], '1.8.0', '1.7.0') as [StageDef, StageDef];
/** Royal Forest in four parts (see real/royalForest.ts). */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SODRA_HULTEBY, STAGE_AMTEN, STAGE_LINDAS, STAGE_LUNGSUND] = realStages(`Royal Forest ${ROYAL}`, ROYAL_FOREST, 'summer', [], '1.7.0', '1.6.0') as [
  StageDef,
  StageDef,
  StageDef,
  StageDef,
];
/** Ängebäckstorp and Ölme in two parts each (see real/angebackstorp.ts, real/olme.ts). The last part is run at dusk. */
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SUNDSTORP, STAGE_BACKELID] = realStages(`Ängebäckstorp ${ROYAL}`, ANGEBACKSTORP, 'summer', [], '1.7.0', '1.6.0') as [StageDef, StageDef];
// 1.4.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_NIKLASDAMM, STAGE_BROBY] = realStages(`Ölme ${ROYAL}`, OLME, 'summer', [undefined, 'dusk'], '1.8.0', '1.7.0') as [StageDef, StageDef];

/**
 * Vännäs, Sarsjöliden and Kolksele from Rally Sweden in two parts each (see real/vannas.ts, real/sarsjoliden.ts,
 * real/kolksele.ts), driven on gravel in autumn. Holmbäck is run at dusk. Vännäs 1.2.0: heights from Lantmäteriet's
 * laser scan and the stretch through the forest at the start moved onto the track beside it. Sarsjöliden and Kolksele 1.2.0:
 * heights from the laser scan.
 */
export const [STAGE_HAKNAS, STAGE_GRANLUNDSBERGET] = realStages('Vännäs i Rally Sweden', VANNAS, 'autumn', [], '1.6.0', '1.5.0') as [StageDef, StageDef];
export const [STAGE_VASTERBACK, STAGE_ONSKANAS] = realStages('Sarsjöliden i Rally Sweden', SARSJOLIDEN, 'autumn', [], '1.6.0', '1.5.0') as [StageDef, StageDef];
export const [STAGE_YTTERKOLKSELE, STAGE_HOLMBACK] = realStages('Kolksele i Rally Sweden', KOLKSELE, 'autumn', [undefined, 'dusk'], '1.5.0', '1.4.0') as [
  StageDef,
  StageDef,
];

/**
 * Stensjön in four parts and Lövhöjden in two (see real/stensjon.ts, real/lovhojden.ts), from Royal Rally 2026.
 * Sälsjön is run at dawn and Göranstorp at dusk.
 */
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SALSJON, STAGE_BAKSJON, STAGE_GRASJON, STAGE_SVARTANA] = realStages(`Stensjön ${ROYAL}`, STENSJON, 'summer', ['dawn'], '1.5.0', '1.4.0') as [
  StageDef,
  StageDef,
  StageDef,
  StageDef,
];
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_VASTANA, STAGE_GORANSTORP] = realStages(`Lövhöjden ${ROYAL}`, LOVHOJDEN, 'summer', [undefined, 'dusk'], '1.5.0', '1.4.0') as [StageDef, StageDef];

/**
 * Västervik from Rally Sweden in five parts (see real/vastervik.ts). Lustigkulla is run at dawn and Ristråsk at dusk.
 * 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
 */
export const [STAGE_LUSTIGKULLA, STAGE_HOGFORSEN, STAGE_GRUBBERGET, STAGE_RONNAS, STAGE_RISTRASK] = realStages(
  'Västervik i Rally Sweden',
  VASTERVIK,
  'winter',
  ['dawn', undefined, undefined, undefined, 'dusk'],
  '1.6.0',
  '1.5.0',
) as [StageDef, StageDef, StageDef, StageDef, StageDef];

const MIDNIGHT_SUN = 'i Midnattssolsrallyt 2025';

/**
 * Dremo in four parts and Älgsjötorp in two (see real/dremo.ts, real/algsjotorp.ts), special stages 1 and 10 of
 * Midnattssolsrallyt 2025 in Södermanland. Kråksten is run at dawn and Samuelstorp at dusk.
 */
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_KRAKSTEN, STAGE_FALLUDDEN, STAGE_STOCKSJO, STAGE_OLOFSLUND] = realStages(`Dremo ${MIDNIGHT_SUN}`, DREMO, 'summer', ['dawn'], '1.5.0', '1.4.0') as [
  StageDef,
  StageDef,
  StageDef,
  StageDef,
];
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_SVENSTORP, STAGE_SAMUELSTORP] = realStages(`Älgsjötorp ${MIDNIGHT_SUN}`, ALGSJOTORP, 'summer', [undefined, 'dusk'], '1.5.0', '1.4.0') as [
  StageDef,
  StageDef,
];

/**
 * Kåretorp and Stocktorp in two parts each (see real/karetorp.ts, real/stocktorp.ts), special stages 2/4 and 3/5 of
 * Midnattssolsrallyt 2025 in Södermanland. Kärrsätter is run at dawn and Vinsätter at dusk.
 */
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_KARRSATTER, STAGE_STORA_ASA] = realStages(`Kåretorp ${MIDNIGHT_SUN}`, KARETORP, 'summer', ['dawn'], '1.6.0', '1.5.0') as [StageDef, StageDef];
// 1.2.0: heights from Lantmäteriet's laser scan, so older records don't apply.
export const [STAGE_VIKMANSTORP, STAGE_VINSATTER] = realStages(`Stocktorp ${MIDNIGHT_SUN}`, STOCKTORP, 'summer', [undefined, 'dusk'], '1.6.0', '1.5.0') as [
  StageDef,
  StageDef,
];

/**
 * A real stage driven backwards: the old finish's runout becomes the run-up to the start, a new runout is
 * added past the old start, and the landmarks are mirrored along the road and to the other side.
 */
function reversed(def: StageDef): StageDef {
  const road = def.points
    .slice(0, -RUNOUT_EXTRA / 20)
    .reverse()
    .map((p): [number, number, number, number] => [p.x, p.z, p.y, p.width]);
  // Each point's surface reaches to the next, so backwards a point takes the one before it's.
  const kept = def.points.slice(0, -RUNOUT_EXTRA / 20);
  const surfaces = kept.map((_, m) => kept[Math.max(0, kept.length - 2 - m)]!.surface);
  // The raw road's length along the spline, start to end.
  const r = STAGE_LENGTHS[def.name]! + START_S + FINISH_MARGIN;
  // Past the old start the road goes on backwards along the previous part, which reaches the old start at b[k].
  const { part, before: prev } = NEIGHBOURS.get(def)!;
  const [k, off] = prev ? joint(prev.road, part.road) : [0, Infinity];
  const before = off < JOINED ? prev : undefined;
  const b = before?.road ?? [];
  const a0 = part.road[0]!;
  const back = before
    ? runOnto(road, b.slice(0, k + 1).reverse().map(([x, z, y, w = 6]): Road[number] => [x - b[k]![0] + a0[0], z - b[k]![1] + a0[1], y - b[k]![2] + a0[2], w]))
    : null;
  const ground: GroundPart[] = [
    ...(def.ground ?? []).map(({ from, to, ...g }) => {
      const end = g.part === part.name && back ? r : from !== undefined ? r - from : undefined;
      return { ...g, ...(to !== undefined ? { from: r - to } : {}), ...(end !== undefined ? { to: end } : {}) };
    }),
    ...(back && hasGround(before!.name) ? [{ part: before!.name, x: a0[0] - b[k]![0], y: a0[2] - b[k]![2], z: a0[1] - b[k]![1], from: r }] : []),
  ];
  return {
    ...def,
    name: `${def.name} baklänges`,
    forestParts: [{ part: def.name, from: 0, reverseEnd: r }],
    points: (back ?? withRunout(road)).map(([x, z, y, width = 6], i) => ({ x, z, y, width, surface: surfaces[Math.min(i, surfaces.length - 1)]! })),
    straightRunout: !back,
    ...(ground.length ? { ground } : {}),
    ...(def.landmarks ? { landmarks: def.landmarks.map((lm) => ({ ...lm, side: (lm.side === 0 ? 0 : -lm.side) as Landmark['side'], from: r - lm.to, to: r - lm.from })) } : {}),
    // Mirrored along the road, and left and right swap.
    ...(def.forest ? { forest: forestRows(r, (s) => {
          const row = forestRow(def.forest!, r - s);
          const n = FOREST_OFFSETS.length;
          let out = row.slice(n, 2 * n) + row.slice(0, n);
          for (let k = 2 * n; k < FOREST_ROW; k += 2) out += row[k + 1]! + row[k]!;
          return out;
        }) } : {}),
  };
}

const STAGE_ASTERUD_BACK = reversed(STAGE_ASTERUD);
const STAGE_STOR_JANGEN_BACK = reversed(STAGE_STOR_JANGEN);
const STAGE_TROLLBERGET_BACK = reversed(STAGE_TROLLBERGET);
const STAGE_VALSFABODA_BACK = reversed(STAGE_VALSFABODA);
const STAGE_FLARKAN_BACK = reversed(STAGE_FLARKAN);
const STAGE_LINDAS_BACK = reversed(STAGE_LINDAS);
const STAGE_BROBY_BACK = reversed(STAGE_BROBY);
const STAGE_HOLMBACK_BACK = reversed(STAGE_HOLMBACK);
const STAGE_GORANSTORP_BACK = reversed(STAGE_GORANSTORP);
const STAGE_RISTRASK_BACK = reversed(STAGE_RISTRASK);
const STAGE_SAMUELSTORP_BACK = reversed(STAGE_SAMUELSTORP);
const STAGE_VINSATTER_BACK = reversed(STAGE_VINSATTER);

/**
 * A whole special stage in one run, stitched from its parts. The parts overlap by about 100 m in the same
 * frame (only the origin differs), so each part is joined where its first points fit the previous part's
 * road; ways and landmarks move along. Named after its first and last part, or its only one. A new `version` drops older records
 * unless `recordsSince` stays behind; 1.1.0 is the widths from the OSM road types, the next minor version on the
 * stages that turn at a junction the corner there as the map has it, and the one after that on the stages with a bridge
 * its stream on its real course, with the records kept.
 */
function fullStage(source: string, parts: RealStagePart[], winter: boolean, version = '1.1.0', recordsSince = version): StageDef {
  const surface = winter ? ('snow' as const) : ('gravel' as const);
  const road: RealStagePart['road'] = [];
  // Asphalt under snow is snow too.
  const paved: boolean[] = [];
  const ways: Way[][] = [];
  const landmarks: Landmark[] = [];
  const real: House[] = [];
  const hazards: Hazard[] = [];
  const turns: { x: number; z: number }[] = [];
  const ground: GroundPart[] = [];
  const starts: number[] = [];
  const landings: TimberLanding[] = [];
  let [ox, oz, oy, os] = [0, 0, 0, 0];
  parts.forEach((part, i) => {
    const a = part.road;
    const next = parts[i + 1]?.road;
    const k = next ? joint(a, next)[0] : a.length;
    // The distance along this part to the joint, measured like the landmarks: along the points in x/z.
    let along = 0;
    for (let j = 1; j <= Math.min(k, a.length - 1); j++) along += Math.hypot(a[j]![0] - a[j - 1]![0], a[j]![1] - a[j - 1]![1]);
    road.push(...a.slice(0, k).map(([x, z, y, w = 6]) => [x + ox, z + oz, y + oy, w] as [number, number, number, number]));
    paved.push(...a.slice(0, k).map((_, j) => !winter && part.surfaces?.[j] === 'a'));
    ways.push(partWays(part, surface, ox, oz));
    real.push(...houses(ROADSIDE[part.name]?.houses, ox, oz, real, HOUSE_IDS[part.name]));
    // The same obstacle can be drawn in both parts where they overlap.
    for (const [x, z, kind] of HAZARDS[part.name] ?? []) if (!hazards.some((h) => Math.hypot(h[0] - x - ox, h[1] - z - oz) < 1)) hazards.push([x + ox, z + oz, kind]);
    if (hasGround(part.name)) ground.push({ part: part.name, x: ox, y: oy, z: oz, ...(i ? { from: os } : {}), ...(next ? { to: os + along } : {}) });
    for (const t of roads([ROADSIDE[part.name]?.turns ?? []], ox, oz)[0]!) if (!turns.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < 10)) turns.push(t);
    starts.push(os);
    const local = part.name === 'Näs' ? NAS_LANDINGS : part.name === 'Rickleån' ? RICKLEAN_LANDINGS : [];
    for (const { from, to, side, stacks } of local) {
      landings.push({
        from: from + os, to: to + os, side,
        stacks: stacks.map(([s, length, height, diameter]) => [s + os, length, height, diameter]),
      });
    }
    for (const lm of LANDMARKS[part.name] ?? [])
      if (!next || lm.from < along) landmarks.push({ ...lm, from: lm.from + os, to: (next ? Math.min(lm.to, along) : lm.to) + os });
    if (next) [ox, oz, oy, os] = [ox + a[k]![0], oz + a[k]![1], oy + a[k]![2], os + along];
  });
  const forest = parts.every((p) => FOREST[p.name])
    ? forestRows(starts[starts.length - 1]! + (FOREST[parts[parts.length - 1]!.name]!.length / FOREST_ROW - 1) * FOREST_STEP, (s) => {
        let i = 0;
        while (i + 1 < starts.length && starts[i + 1]! <= s) i++;
        return forestRow(FOREST[parts[i]!.name]!, s - starts[i]!);
      })
    : undefined;
  return {
    name: parts.length === 1 ? parts[0]!.name : `${parts[0]!.name}–${parts[parts.length - 1]!.name}`,
    version,
    recordsSince,
    ...(winter ? { winter } : {}),
    credit: `${source}, hela sträckan · kartdata © OpenStreetMap contributors (ODbL) · höjd © Lantmäteriet (CC BY 4.0)${forest ? FOREST_CREDIT : ''}`,
    points: withRunout(road).map(([x, z, y, width = 6], i) => ({ x, z, y, width, surface: paved[Math.min(i, paved.length - 1)] ? ('asphalt' as const) : surface })),
    ways: mergeWays(ways),
    ...(landings.length ? { landings } : {}),
    runout: FINISH_MARGIN + RUNOUT_EXTRA,
    straightRunout: true,
    landmarks,
    ...(real.length ? { houses: real } : {}),
    ...(hazards.length ? { hazards } : {}),
    ...(turns.length ? { turns } : {}),
    ...(forest ? { forest } : {}),
    ...(ground.length ? { ground } : {}),
    legs: parts.map((p) => p.name),
    forestParts: parts.map((p, i) => ({ part: p.name, from: starts[i]! })),
  };
}

/** Length of each of the test track's two straights, and the radius of the bends between them (m). */
const TEST_STRAIGHT = 600;
const TEST_BEND = 60;
const TEST_QUARTER = (TEST_BEND * Math.PI) / 2;
/** Where each straight ends and its bend starts, in metres before the track's end. */
export const TEST_STRAIGHT_ENDS = [TEST_STRAIGHT + 3 * TEST_QUARTER, TEST_QUARTER];
/** The test track's start on the old loop, as a fraction of it: where it bulges out the most, so the straights stay clear of it. */
const TEST_FORK = 0.055;

/**
 * What the test track's straights do to the suspension, in driving order: where it starts (m along its straight), how long
 * it is and its height over the road there. First bumps and dips, then the jumps on the way back to the start, each with a
 * run-up.
 */
export const TEST_OBSTACLES: { straight: 0 | 1; name: string; from: number; length: number; height: (d: number) => number }[] = (() => {
  const hump = (length: number, h: number) => (d: number) => (h * (1 - Math.cos((2 * Math.PI * d) / length))) / 2;
  // A straight ramp up, a sharp lip and a shorter slope down behind it.
  const jump = (up: number, down: number, h: number) => (d: number) => (d < up ? h * (d / up) ** 1.5 : h * (1 - smooth(up, up + down, d)));
  return [
    { straight: 0, name: 'small bump', from: 120, length: 4, height: hump(4, 0.08) },
    { straight: 0, name: 'medium bump', from: 170, length: 4, height: hump(4, 0.12) },
    { straight: 0, name: 'large bump', from: 220, length: 5, height: hump(5, 0.18) },
    { straight: 0, name: 'washboard', from: 280, length: 40, height: hump(5, 0.08) },
    { straight: 0, name: 'dip', from: 370, length: 24, height: hump(24, -0.5) },
    { straight: 0, name: 'deep dip', from: 450, length: 40, height: hump(40, -1.6) },
    { straight: 1, name: 'small jump', from: 120, length: 20, height: jump(12, 8, 0.4) },
    { straight: 1, name: 'medium jump', from: 250, length: 24, height: jump(14, 10, 0.8) },
    { straight: 1, name: 'large jump', from: 400, length: 30, height: jump(16, 14, 1.3) },
  ];
})();

/**
 * The test track: two fictional closed loops that meet at the start, where the driver picks one. One way (about 1.6 km) has
 * every road surface in turn, a ford and gentle hills; its radius is wavy so there are both fast bends and hairpin-like
 * corners, and every term is periodic, so it closes smoothly. The other way goes out and back on two gravel straights with
 * bumps and jumps (TEST_OBSTACLES). They are one line in a figure of eight, as a car can only drive near the stage's line.
 */
export const TEST_TRACK: StageDef = (() => {
  // Surface per fraction of the loop, from that fraction onwards.
  const sectors: [number, SurfaceId, number][] = [
    [0, 'gravel', 7],
    [0.16, 'asphalt', 8],
    [0.34, 'gravel', 7],
    [0.44, 'mud', 7],
    [0.56, 'gravel', 7],
    [0.6, 'water', 7],
    [0.62, 'gravel', 7],
    [0.68, 'snow', 7],
    [0.86, 'gravel', 7],
  ];
  const N = 80;
  const at = (f: number): StagePoint => {
    const a = f * 2 * Math.PI;
    const r = 230 + 45 * Math.sin(3 * a + 0.5) + 18 * Math.sin(7 * a);
    const [, surface, width] = sectors.filter(([from]) => f >= from).pop()!;
    // The ford lies in a shallow dip.
    const dip = surface === 'water' ? -0.6 : 0;
    return { x: r * Math.sin(a), z: 230 - r * Math.cos(a), y: 4 * Math.sin(2 * a) + 1.5 * Math.sin(5 * a + 1) + dip, width, surface };
  };
  const start = at(TEST_FORK);
  const q = at(TEST_FORK + 1e-4);
  const l = Math.hypot(q.x - start.x, q.z - start.z);
  // Along the road at the start, and out from the loop there.
  const [ux, uz] = [(q.x - start.x) / l, (q.z - start.z) / l];
  const [vx, vz] = [uz, -ux];
  const slope = (q.y - start.y) / l;
  const points: StagePoint[] = [];
  for (let i = 0; i < N; i++) points.push(at((TEST_FORK + i / N) % 1));
  const quarter = TEST_QUARTER;
  const total = 2 * TEST_STRAIGHT + 4 * quarter;
  for (let d = 0; d <= total; d++) {
    const [first, second] = [d - quarter, d - 3 * quarter - TEST_STRAIGHT];
    const over = TEST_OBSTACLES.map((o) => ({ o, at: (o.straight ? second : first) - o.from })).find(({ o, at }) => at >= 0 && at <= o.length);
    if (d % 20 && !over) continue;
    // How far along the start's road and how far out: a quarter turn, a straight, half a turn, a straight, a quarter turn.
    const bend = (Math.min(first, 0) + Math.min(Math.max(first - TEST_STRAIGHT, 0), 2 * quarter) + Math.max(second - TEST_STRAIGHT, 0)) / TEST_BEND + Math.PI / 2;
    const run = Math.min(Math.max(first, 0), TEST_STRAIGHT) - Math.min(Math.max(second, 0), TEST_STRAIGHT);
    const [along, out] = [TEST_BEND * Math.sin(bend), TEST_BEND * (1 - Math.cos(bend)) + run];
    // The start's slope runs out over the bends beside it.
    const end = total - d;
    const y = start.y + slope * (d * Math.max(0, 1 - d / quarter) ** 2 - end * Math.max(0, 1 - end / quarter) ** 2);
    points.push({ x: start.x + ux * along + vx * out, z: start.z + uz * along + vz * out, y: y + (over ? over.o.height(over.at) : 0), width: 7, surface: 'gravel' });
  }
  points.push({ ...points[0]! });
  return { name: 'Testbana', version: '1.1.0', recordsSince: '1.1.0', points, loop: true };
})();

/** The whole special stages: the long championships' stages, also under Fri körning and Enstaka lopp. */
export const FULL_STAGES: StageDef[] = [
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts. 1.3.0: Grinsbol's hand-drawn obstacles. 1.5.0: Grinsbol's
  // start on S 668 is asphalt.
  fullStage(`Värmskog ${ROYAL}`, VARMSKOG, false, '1.7.0', '1.6.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Gårdsjö ${ROYAL}`, GARDSJO, false, '1.5.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Colins ${ROYAL}`, COLINS, false, '1.6.0', '1.5.0'),
  // 1.1.0: laser heights and a redrawn end, as its parts. 1.2.0: widths.
  fullStage('Bygdsiljum i Rally Sweden', BYGDSILJUM, true, '1.5.0', '1.4.0'),
  // 1.1.0: laser heights and redrawn stretches, as its parts. 1.2.0: widths.
  fullStage('Bäck i Rally Sweden', BACK, true, '1.7.0', '1.4.0'),
  // 1.4.0: adaptive heights and the full 100 m overlap at the first joint, restoring 20 m of road.
  fullStage('Andersvattnet i Rally Sweden', ANDERSVATTNET, true, '1.4.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Royal Forest ${ROYAL}`, ROYAL_FOREST, false, '1.5.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Ängebäckstorp ${ROYAL}`, ANGEBACKSTORP, false, '1.5.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Ölme ${ROYAL}`, OLME, false, '1.6.0', '1.5.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Stensjön ${ROYAL}`, STENSJON, false, '1.5.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Lövhöjden ${ROYAL}`, LOVHOJDEN, false, '1.5.0', '1.4.0'),
  // 1.2.0: laser heights, as its parts.
  fullStage('Västervik i Rally Sweden', VASTERVIK, true, '1.6.0', '1.5.0'),
  // Royal Rally 2026's shakedown, driven only whole (Vänerrallyt). 1.2.0: heights from Lantmäteriet's laser scan.
  fullStage(`Träfors ${ROYAL}`, TRAFORS, false, '1.5.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Dremo ${MIDNIGHT_SUN}`, DREMO, false, '1.5.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Älgsjötorp ${MIDNIGHT_SUN}`, ALGSJOTORP, false, '1.5.0', '1.4.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Kåretorp ${MIDNIGHT_SUN}`, KARETORP, false, '1.6.0', '1.5.0'),
  // 1.2.0: heights from Lantmäteriet's laser scan, as its parts.
  fullStage(`Stocktorp ${MIDNIGHT_SUN}`, STOCKTORP, false, '1.6.0', '1.5.0'),
  // Driven only whole, in the long championships: their parts are not stages of their own.
  fullStage('Hemlinge i Rally Bergslagen 2026', HEMLINGE, false, '1.2.0', '1.1.0'),
  fullStage('Lisjö i Rally Bergslagen 2026', LISJO, false, '1.3.0', '1.2.0'),
  fullStage('Staffas i Rally Bergslagen 2026', STAFFAS, false, '1.4.0', '1.3.0'),
  // 1.1.0: the first 2 km on asphalt, as the road is in OpenStreetMap.
  fullStage('Bockhammar i Rally Bergslagen 2026', BOCKHAMMAR, false, '1.3.0', '1.2.0'),
  fullStage('Godkärra i Rally Bergslagen 2026', GODKARRA, false, '1.2.0', '1.1.0'),
  // 1.1.0: a turning place from the map widens the road; older records still apply.
  fullStage('Ormkärret i Rally Bergslagen 2026', ORMKARRET, false, '1.3.0', '1.2.0'),
  fullStage('Botvidstorp i Rally Bergslagen 2026', BOTVIDSTORP, false, '1.4.0', '1.3.0'),
  fullStage('Trugsbo i Rally Bergslagen 2026', TRUGSBO, false, '1.3.0', '1.2.0'),
  fullStage(`Grönlund ${ROYAL}`, GRONLUND, false, '1.4.0', '1.3.0'),
  fullStage(`Bjurerud ${ROYAL}`, BJURERUD, false, '1.3.0', '1.2.0'),
  fullStage(`Bäckelid ${ROYAL}`, BACKELID, false, '1.4.0', '1.3.0'),
  fullStage(`Ängebäckstorp ${ROYAL} 2026`, ANGEBACKSTORP_2026, false, '1.3.0', '1.2.0'),
  fullStage('Dalvik i Nattkröken 2024', DALVIK, false, '1.3.0', '1.2.0'),
  fullStage('Nya Larsbo i Nattkröken 2024', NYA_LARSBO, false, '1.3.0', '1.2.0'),
  fullStage('Saxrönningen i Nattkröken 2024', SAXRONNINGEN, false, '1.4.0', '1.3.0'),
  fullStage('Vibberbo i Nattkröken 2024', VIBBERBO, false, '1.3.0', '1.2.0'),
  fullStage('Tunkarlsbo i Nattkröken 2024', TUNKARLSBO, false, '1.3.0', '1.2.0'),
  fullStage('Vännäs i Rally Sweden', VANNAS_WHOLE, true, '1.4.0', '1.3.0'),
  // 1.1.0: a turning place from the map widens the road; older records still apply.
  fullStage('Sarsjöliden i Rally Sweden', SARSJOLIDEN_WHOLE, true, '1.5.0', '1.4.0'),
  fullStage('Kolksele i Rally Sweden', KOLKSELE_WHOLE, true, '1.3.0', '1.2.0'),
  fullStage(`SS6 ${MIDNIGHT_SUN}`, OKNABY, false, '1.3.0', '1.2.0'),
  fullStage(`SS7 ${MIDNIGHT_SUN}`, KLICKESTA, false, '1.2.0', '1.1.0'),
  fullStage(`SS8 ${MIDNIGHT_SUN}`, TYBBLE, false, '1.3.0', '1.2.0'),
  fullStage(`SS9 ${MIDNIGHT_SUN}`, STUBBETORP, false, '1.3.0', '1.2.0'),
  fullStage(`SS11 ${MIDNIGHT_SUN}`, KNUTSBERG, false, '1.3.0', '1.2.0'),
];

/** All stages, in the order the menus show them. */
export const STAGES: StageDef[] = [
  STAGE_GRINSBOL,
  STAGE_TOLLESRUD,
  STAGE_ASTERUD,
  STAGE_ASTERUD_BACK,
  STAGE_BOTTEN,
  STAGE_RANNSJON,
  STAGE_LARSSATER,
  STAGE_STOR_JANGEN,
  STAGE_STOR_JANGEN_BACK,
  STAGE_ASJON,
  STAGE_ALTARLIDEN,
  STAGE_BERGTJARNEN,
  STAGE_TORPET,
  STAGE_TROLLBERGET,
  STAGE_TROLLBERGET_BACK,
  STAGE_NAS,
  STAGE_RICKLEAN,
  STAGE_VALSFABODA,
  STAGE_VALSFABODA_BACK,
  STAGE_STORBERGET,
  STAGE_HOSJOALVEN,
  STAGE_ROJMYRBERGET,
  STAGE_FLARKAN,
  STAGE_FLARKAN_BACK,
  STAGE_SODRA_HULTEBY,
  STAGE_AMTEN,
  STAGE_LINDAS,
  STAGE_LINDAS_BACK,
  STAGE_LUNGSUND,
  STAGE_SUNDSTORP,
  STAGE_BACKELID,
  STAGE_NIKLASDAMM,
  STAGE_BROBY,
  STAGE_BROBY_BACK,
  STAGE_HAKNAS,
  STAGE_GRANLUNDSBERGET,
  STAGE_VASTERBACK,
  STAGE_ONSKANAS,
  STAGE_YTTERKOLKSELE,
  STAGE_HOLMBACK,
  STAGE_HOLMBACK_BACK,
  STAGE_SALSJON,
  STAGE_BAKSJON,
  STAGE_GRASJON,
  STAGE_SVARTANA,
  STAGE_VASTANA,
  STAGE_GORANSTORP,
  STAGE_GORANSTORP_BACK,
  STAGE_LUSTIGKULLA,
  STAGE_HOGFORSEN,
  STAGE_GRUBBERGET,
  STAGE_RONNAS,
  STAGE_RISTRASK,
  STAGE_RISTRASK_BACK,
  STAGE_KRAKSTEN,
  STAGE_FALLUDDEN,
  STAGE_STOCKSJO,
  STAGE_OLOFSLUND,
  STAGE_SVENSTORP,
  STAGE_SAMUELSTORP,
  STAGE_SAMUELSTORP_BACK,
  STAGE_KARRSATTER,
  STAGE_STORA_ASA,
  STAGE_VIKMANSTORP,
  STAGE_VINSATTER,
  STAGE_VINSATTER_BACK,
];

// Profiles are measured along the actual driven line, including reversed runs and joins.
for (const def of [...STAGES, ...FULL_STAGES]) {
  const profile = ROAD_PROFILES[def.name];
  if (profile) def.profile = profile;
}

/** A stage or whole special stage by name; championships can run either. */
export const stageByName = (name: string) => STAGES.find((s) => s.name === name) ?? FULL_STAGES.find((s) => s.name === name);
