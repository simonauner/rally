// Own stages (src/custom/) on a made-up map: the route prefers the forest track over the main road, and the stage
// built from it keeps the game's rules (20 m points, grade cap, widths, surfaces, crossing roads, landmarks); the
// server's check takes it and refuses broken or too short or long ones; a driver reaches its finish; the ground
// beside it is read from a terrain model, packed as ground.py packs it, and stood on by the game. Also the
// readers for the national rasters, on a small TIFF made here, and the terrain tile maths (src/mapData.ts).
import { Vector3 } from 'three';
import { centreLine, encodeForestRow, extendRoute, findRoute, pavedSpurWidth, forestPlaces, forestString, landmarksOf, profile, roadHeights, sharpAt, spursOf, widthsAndSurfaces, frame, type OsmElement, type OsmWay } from '../src/custom/build';
import { sweref, unpredictFloat32, type RangeGet } from '../src/custom/geo';
import { cellsAlong, groundLine, groundReads, pack, stageGround } from '../src/custom/ground';
import { landOf, sea } from '../src/custom/land';
import { MAX_LENGTH, MIN_LENGTH, parseCustomStage, toStageDef, type CustomStage } from '../src/custom/protocol';
import { SluRaster } from '../src/custom/rasters';
import { rectangle, roadsideOf } from '../src/custom/roadside';
import { terrarium, tilePixel } from '../src/mapData';
import { FOREST_OFFSETS } from '../src/physics/real/forest';
import { Stage, START_S } from '../src/physics/stage';
import { idle, makeCar, run } from './sim';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}

// --- the map: a winding forest track north for 3 km, the last stretch tarmac, and a straight main road beside it ---
const origin = { lat: 60, lon: 15 };
const f = frame(origin);
const trackX = (z: number) => 150 * Math.sin(z / 400);
const ll = (e: number, n: number) => f.ll(e, n);
const trackPts = Array.from({ length: 61 }, (_, i) => ll(trackX(i * 50), i * 50));
const ids = trackPts.map((_, i) => i + 1);
const way = (id: number, nodes: number[], geometry: { lat: number; lon: number }[], tags: Record<string, string>): OsmWay => ({ type: 'way', id, nodes, geometry, tags });
const ways: OsmWay[] = [
  way(1, ids.slice(0, 50), trackPts.slice(0, 50), { highway: 'track' }),
  way(2, ids.slice(49), trackPts.slice(49), { highway: 'tertiary', surface: 'asphalt' }),
  // The main road: shorter, but a rally would rather not.
  way(3, [1, ...Array.from({ length: 29 }, (_, i) => 100 + i), 61], [trackPts[0]!, ...Array.from({ length: 29 }, (_, i) => ll(-400, (i + 1) * 100)), trackPts[60]!], { highway: 'primary' }),
  // A track across the stage at 1.5 km.
  way(4, [200, 31, 201], [ll(trackX(1500) - 200, 1500), trackPts[30]!, ll(trackX(1500) + 200, 1500)], { highway: 'track' }),
];

const route = findRoute(ways, ll(5, -20), ll(trackX(3000) + 10, 3010));
if (typeof route === 'string') throw new Error(route);
check('the route takes the forest track, not the main road', route.nodes.length === 61 && !route.ways.includes(3), `${route.nodes.length} points over ways ${[...new Set(route.ways)].join(', ')}, ${route.length.toFixed(0)} m`);
check('no road near a click', findRoute(ways, ll(5000, 0), ll(0, 3000)) === 'no-road-start' && findRoute(ways, ll(0, 0), ll(5000, 0)) === 'no-road-finish', 'start and finish 5 km from any road');
check('unconnected roads give no route', findRoute([ways[0]!, way(9, [300, 301], [ll(2000, 0), ll(2000, 500)], { highway: 'track' })], ll(0, 0), ll(2000, 400)) === 'no-route', 'two separate tracks');

const { sm, lls, total } = centreLine(route, ways);
const spacing = sm.slice(1).map((p, i) => Math.hypot(p[0] - sm[i]![0], p[1] - sm[i]![1]));
check('the centre line has a point every 20 m', sm.length === Math.floor(total / 20) + 1 && Math.max(...spacing) < 20.5 && Math.min(...spacing) > 15, `${sm.length} points, spacing ${Math.min(...spacing).toFixed(1)}–${Math.max(...spacing).toFixed(1)} m`);

// A hill with a 2 m step in it, as coarse elevation data gives, then a 25 % wall the cap must take down.
const raw = sm.map(([, n], i) => (i === 5 ? null : 100 + n * 0.02 + (n > 800 ? 2 : 0) + (n > 2000 && n < 2100 ? (n - 2000) * 0.25 : n >= 2100 ? 25 : 0)));
const ys = profile(raw, sm, true);
const grades = ys.slice(1).map((y, i) => Math.abs(y - ys[i]!) / spacing[i]!);
const startGrade = Math.max(...grades.slice(0, 3));
check('the profile starts at 0 with the grade capped', ys[0] === 0 && Math.max(...grades) <= 0.121 && Number.isFinite(ys[5]!), `steepest ${(Math.max(...grades) * 100).toFixed(1)} %, the gap filled`);
check('on snow the first 60 m are nearly flat', startGrade <= 0.051, `${(startGrade * 100).toFixed(1)} %`);

const { widths, surfaces } = widthsAndSurfaces(sm, route, ways);
const tarmacFrom = surfaces.indexOf('a') * 20;
// The tertiary road starts at the track's 50th point, this far along the bends.
const tertiaryAt = trackPts.slice(1, 50).reduce((a, p, i) => a + Math.hypot(...([0, 1] as const).map((k) => f.m(p)[k] - f.m(trackPts[i]!)[k])), 0);
check('widths and surfaces from the road types', widths[10] === 6 && widths.at(-3) === 8 && Math.abs(tarmacFrom - tertiaryAt) < 60 && !surfaces.slice(0, tertiaryAt / 20 - 3).includes('a'), `track ${widths[10]} m, tertiary ${widths.at(-3)} m, tarmac from ${tarmacFrom} m, the road from ${tertiaryAt.toFixed(0)} m`);

const spurs = spursOf(route, sm, ways);
const spurLengths = spurs.map(({ points: sp }) => sp.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - sp[i]![0], p[1] - sp[i]![1]), 0));
const atStart = spurs.filter((sp) => Math.hypot(...sp.points[0]!) < 1);
check(
  'the crossing track is two spurs of 80 m, and the main road at the start one of tarmac',
  spurs.length === 3 &&
    spurLengths.every((l) => Math.abs(l - 80) < 1) &&
    atStart.length === 1 &&
    atStart[0]!.surface === 'a' &&
    atStart[0]!.width === 8 &&
    spurs.every((sp) => sp === atStart[0] || (sp.surface === 'g' && sp.width === 6)),
  `${spurs.length} spurs, ${spurLengths.map((l) => l.toFixed(0)).join(' and ')} m, ${spurs.map((sp) => `${sp.width} m ${sp.surface}`).join(', ')}`,
);

// A field on the left (west) from 200 to 500 m, a power line across at 2 km, two houses on the right at 2.7 km (one
// alone is too short a stretch to count, as in landmarks.py).
const ring = [...Array.from({ length: 7 }, (_, i) => ll(trackX(200 + i * 50) - 15, 200 + i * 50)), ll(-600, 500), ll(-600, 200), ll(trackX(200) - 15, 200)];
const features: OsmElement[] = [
  { type: 'way', id: 500, tags: { landuse: 'farmland' }, geometry: ring },
  { type: 'way', id: 501, tags: { power: 'line' }, geometry: [ll(-500, 2000), ll(500, 2000)] },
  ...[2700, 2730].map((z, i): OsmElement => ({ type: 'way', id: 502 + i, tags: { building: 'house' }, geometry: [ll(trackX(z) + 20, z), ll(trackX(z) + 28, z), ll(trackX(z) + 28, z + 8), ll(trackX(z) + 20, z + 8)] })),
];
for (const waterway of ['river', 'stream']) {
  const way = { type: 'way' as const, id: 510, tags: { waterway, name: 'Brook' }, geometry: [ll(-500, 2000), ll(500, 2000)] };
  const pipe = { ...way, tags: { ...way.tags, tunnel: 'culvert' } };
  check(`culvert under the road (${waterway})`, landmarksOf(route, [way])[0]?.kind === 'bridge' &&
    landmarksOf(route, [pipe]).length === 0, 'only an open crossing gets a bridge');
}
const lm = landmarksOf(route, features);
const field = lm.find((l) => l.kind === 'field'), power = lm.find((l) => l.kind === 'power'), farm = lm.find((l) => l.kind === 'farm');
check(
  'landmarks along the route',
  !!field && field.side === 1 && field.from > 150 && field.to < 650 && !!power && Math.abs(power.from - 2050) < 150 && !!farm && farm.side === -1,
  `field ${field?.from}–${field?.to} m side ${field?.side}, power line at ${power?.from} m, farm on side ${farm?.side}`,
);

// Laser heights: a road 0.5 m above a ditch on both sides, on ground sloping across; the road is found beside the line.
const EN = lls.slice(0, 3).map((p) => sweref(p.lat, p.lon));
const groundAt = (E: number, N: number) => {
  const d = E - (EN[1]![0] + 4); // the road's centre 4 m east of the line
  return 50 + 0.02 * N - (Math.abs(d) < 3 ? 0 : Math.abs(d) < 5 ? 0.8 : 0.3) + 0.1 * d;
};
const found = roadHeights(EN, groundAt)[1]!;
check('the road surface is found beside the line', Math.abs(found - groundAt(EN[1]![0] + 4, EN[1]![1])) < 0.4, `${found.toFixed(2)} m, the road ${groundAt(EN[1]![0] + 4, EN[1]![1]).toFixed(2)} m`);

// Forest rows: forest.py's own check, and the sampling places.
const n = FOREST_OFFSETS.length;
check('a forest row is encoded as forest.py does', encodeForestRow([...Array(n).fill([100, 200, 50, 40]), ...Array(n).fill([0, null, null, null])]) === 'z'.repeat(n) + 'a'.repeat(n) + 'ramaka', 'cover, height, broadleaved and pines per side');
const places = forestPlaces(route);
check('forest rows every 40 m with offsets on both sides', places.length === Math.floor(route.length / 40) + 1 && places[0]!.length === 2 * n, `${places.length} rows of ${places[0]!.length}`);
check('mostly unknown forest is left out', forestString([Array(2 * n).fill([null, null, null, null])]) === undefined, 'the game draws its own forest');

// The houses beside it (roadside.py's rules): the two at 2.7 km, a barn 60 m west at 1 km, a house in the road at 2 km
// (left out), a tilted L-shaped one as its smallest rectangle; and the crossing track carried on past its spurs.
const gameRoad = sm.map(([e, nn]) => [-e, nn] as [number, number]);
const gameSpurs = spurs.map((sp) => sp.points.map(([e, nn]) => [Math.round(-e), Math.round(nn)] as [number, number]));
const box = (id: number, e: number, nn: number, w: number, d: number, building: string): OsmElement => ({
  type: 'way',
  id,
  tags: { building },
  geometry: [ll(e, nn), ll(e + w, nn), ll(e + w, nn + d), ll(e, nn + d), ll(e, nn)],
});
const buildings = [...features, box(600, trackX(1000) - 75, 1000, 30, 12, 'barn'), box(601, trackX(2000) - 3, 2000, 8, 8, 'house')];
const side = roadsideOf(route, gameRoad, gameSpurs, buildings, ways);
const kinds = Array.from({ length: side.houses.length / 6 }, (_, i) => side.houses[i * 6 + 5]);
const [lx, lz, , lhl, lhd] = rectangle([[0, 0], [20, 0], [20, 8], [8, 8], [8, 20], [0, 20]].map(([a, b]) => [a! * 0.8 - b! * 0.6, a! * 0.6 + b! * 0.8] as [number, number]));
const roadEnds = side.roads.map((r) => [r[0]!, r[1]!]);
check(
  'the houses beside the road, not in it',
  kinds.length === 3 && kinds.filter((k) => k === 0).length === 2 && kinds.includes(1) && side.houses.every((v, i) => i % 6 !== 0 || v > trackX(2000) + 6 || v < trackX(2000) - 6 || Math.abs(side.houses[i + 1]! - 2004) > 20),
  `${kinds.length} buildings, kinds ${kinds.join(', ')}`,
);
check('a footprint as its smallest rectangle', Math.abs(lhl - 10) < 0.01 && Math.abs(lhd - 10) < 0.01 && Math.hypot(lx - 2, lz - 14) < 0.01, `half ${lhl.toFixed(2)} by ${lhd.toFixed(2)} m around (${lx.toFixed(1)}, ${lz.toFixed(1)})`);
check(
  'the crossing track and the main road carry on from the spur ends',
  side.roads.length === 3 && roadEnds.every((p) => gameSpurs.some((sp) => Math.hypot(sp.at(-1)![0] - p[0]!, sp.at(-1)![1] - p[1]!) < 0.5)),
  `${side.roads.length} roads, from ${roadEnds.map((p) => `(${p[0]}, ${p[1]})`).join(' and ')}`,
);

// The stage as stored, through the server's check and into the game.
const stage: CustomStage = {
  v: 1,
  name: 'Testskogen',
  season: 'summer',
  light: 'dusk',
  start: route.points[0]!,
  finish: route.points.at(-1)!,
  road: sm.map(([e, nn], i) => [Math.round(-e * 10) / 10, Math.round(nn * 10) / 10, Math.round(ys[i]! * 10) / 10, Math.max(widths[i]!, [i - 1, i, i + 1].some((j) => sharpAt(sm, j)) ? 8 : 6)]),
  surfaces,
  spurs: spurs.map((sp) => sp.points.map(([e, nn]) => ({ x: Math.round(-e), z: Math.round(nn) }))),
  spurWidths: spurs.map((sp) => sp.width),
  spurSurfaces: spurs.map((sp) => sp.surface).join(''),
  landmarks: lm,
  lidar: false,
  houses: side.houses,
  roads: side.roads,
};
const parsed = parseCustomStage(JSON.parse(JSON.stringify({ ...stage, extra: 'dropped' })));
check('the server takes a built stage', !!parsed && !('extra' in parsed) && parsed.road.length === stage.road.length, `${stage.road.length} points, ${stage.spurs.length} spurs, ${stage.landmarks.length} landmarks`);
const straight = (km: number) => Array.from({ length: Math.round((km * 1000) / 20) + 1 }, (_, i) => [0, i * 20, 0, 6] as [number, number, number, number]);
const withRoad = (road: CustomStage['road']) => ({ ...stage, road, surfaces: 'g'.repeat(road.length), spurs: [], spurWidths: [], spurSurfaces: '', landmarks: [] });
check(
  `the server refuses stages under ${MIN_LENGTH / 1000} or over ${MAX_LENGTH / 1000} km`,
  !parseCustomStage(withRoad(straight(0.6))) && !parseCustomStage(withRoad(straight(10.5))) && !!parseCustomStage(withRoad(straight(1))) && !!parseCustomStage(withRoad(straight(9.9))),
  '0.6 and 10.5 km refused, 1 and 9.9 km taken',
);
check(
  'the server refuses broken stages',
  !parseCustomStage({ ...stage, name: '<b>x</b>' }) &&
    !parseCustomStage(withRoad(straight(3).filter((_, i) => i % 2 === 0))) &&
    !parseCustomStage({ ...stage, surfaces: 'x' + stage.surfaces.slice(1) }) &&
    !parseCustomStage({ ...stage, forest: 'abc' }) &&
    !parseCustomStage({ ...stage, landmarks: [{ kind: 'volcano', side: 0, from: 1, to: 1 }] }) &&
    !parseCustomStage({ ...stage, houses: [0, 50, 0, 4, 3, 7] }) &&
    !parseCustomStage({ ...stage, houses: [0, 50, 0, 4, 3] }) &&
    !parseCustomStage({ ...stage, roads: [[0, 1, 2]] }) &&
    !parseCustomStage({ ...stage, spurWidths: [6] }) &&
    !parseCustomStage({ ...stage, spurSurfaces: 'gax' }) &&
    !parseCustomStage({ ...stage, runsOn: 'yes' }),
  'a name with markup, points 40 m apart, an unknown surface, a cut forest row, an unknown landmark, a house of unknown kind or with a number missing, a road with half a point, a spur width or surface missing or unknown, a runout flag not true',
);

const def = toStageDef(parsed!, 'abcdefgh23');
const course = new Stage(def);
check('the game builds it', def.id === 'abcdefgh23' && def.light === 'dusk' && course.surfaceAt(course.xs[100]!, course.zs[100]!) === 'gravel' && course.finish > 2800, `${(course.finish - START_S).toFixed(0)} m to the finish, ${def.points.at(-1)!.surface} at the end`);
check(
  'with the real houses and onward roads',
  def.houses?.length === 3 && def.houses.some((h) => h.kind === 'barn') && def.ways?.length === 6 && !!parseCustomStage({ ...stage, houses: undefined, roads: undefined }) && !toStageDef(parseCustomStage({ ...stage, houses: [], roads: [] })!, 'abcdefgh23').houses,
  `${def.houses?.length} houses, ${def.ways?.length} roads with the crossing roads; a stage without them is still taken, and gets made-up farms`,
);

const mainRoad = def.ways!.find((sp) => Math.hypot(sp.points[0]!.x, sp.points[0]!.z) < 1);
const oldSpurs = toStageDef(parseCustomStage({ ...stage, spurWidths: undefined, spurSurfaces: undefined, roads: undefined })!, 'abcdefgh23').ways!;
check(
  'the main road at the start is 8 m of tarmac in the game; a stage saved without widths keeps 5 m of gravel',
  mainRoad?.surface === 'asphalt' && mainRoad.width === 8 && oldSpurs.every((sp) => sp.surface === 'gravel' && sp.width === 5),
  `${mainRoad?.width} m ${mainRoad?.surface}`,
);
// On the stage's own gravel 3 m from the start, nearer its middle than the main road's but within the main road: tarmac
// where the main road runs on across the stage (its other half from the same junction), the stage's gravel where the
// main road ends there. (roadAt's hit is reused by the next call, so each surface is read at once.)
const k = stage.spurs.findIndex((sp) => Math.hypot(sp[0]!.x, sp[0]!.z) < 1);
const through = new Stage(toStageDef(parseCustomStage({ ...stage, spurs: [...stage.spurs, stage.spurs[k]!.map(({ x, z }) => ({ x: -x, z: -z }))], spurWidths: [...stage.spurWidths!, 8], spurSurfaces: stage.spurSurfaces + 'a' })!, 'abcdefgh23'));
const at = (c: Stage, i: number) => c.surfaceAt(c.xs[i]!, c.zs[i]!);
const [in3, in12, side3] = [at(through, 3), at(through, 12), at(course, 3)];
check('a tarmac main road runs on through the junction, the gravel stops at its edge; a side road stops at the gravel', in3 === 'asphalt' && in12 === 'gravel' && side3 === 'gravel', `across: ${in3} 3 m in, ${in12} 12 m in · ending there: ${side3} 3 m in`);
// The road on past the finish: stored with the stage, it is the runout, with no straight added and the finish where it was.
const runOn = straight(3.16);
const onDef = toStageDef(parseCustomStage({ ...withRoad(runOn), runsOn: true })!, 'abcdefgh23');
const offDef = toStageDef(parseCustomStage(withRoad(straight(3)))!, 'abcdefgh23');
const [onCourse, offCourse] = [new Stage(onDef), new Stage(offDef)];
check(
  'a stage stored with its road on past the finish gets no made-up straight',
  onDef.points.length === runOn.length && !onDef.straightRunout && Math.abs(onCourse.finish - offCourse.finish) < 1 && !!parseCustomStage({ ...withRoad(straight(10.1)), runsOn: true }),
  `finish at ${onCourse.finish.toFixed(0)} m, as ${offCourse.finish.toFixed(0)} m without; ${onDef.points.length} points; 10.1 km of road with its runout taken`,
);

// A simple driver, as the stage tests', reaches the finish on the road.
const car = makeCar(course, 'gravel');
const p0 = course.poseAt(START_S - 8);
car.reset(p0.x, p0.z, p0.heading, 0);
let time = NaN, maxOver = 0;
run(car, 400, (t, c) => {
  const hit = course.project(c.pos.x, c.pos.z);
  if (Number.isNaN(time) && hit.s >= course.finish) time = t;
  if (!Number.isNaN(time)) return { ...idle, brake: 1 };
  maxOver = Math.max(maxOver, hit.d - hit.width / 2);
  const look = course.poseAt(hit.s + 6 + c.speed * 0.6);
  const fw = new Vector3(0, 0, 1).applyQuaternion(c.quat);
  const err = Math.atan2(look.x - c.pos.x, look.z - c.pos.z) - Math.atan2(fw.x, fw.z);
  return { ...idle, steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(err), Math.cos(err)) * 4)), throttle: c.forwardSpeed < 16 ? 1 : 0, brake: c.forwardSpeed > 18 ? 0.6 : 0 };
});
check('a driver reaches the finish on the road', time > 100 && time < 400 && maxOver < 1.5, `${time.toFixed(1)} s, at most ${maxOver.toFixed(2)} m past the edge`);

// A junction the route turns at: north 600 m on a track to a crossroads, then east 600 m, with the track going on north
// and another going off west. The stage keeps the map's corner, the road straight on is closed with bales, and a
// driver gets round.
const jll = (e: number, n: number) => ll(5000 + e, n);
const jIds = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
const jWays: OsmWay[] = [
  way(20, [...jIds(1000, 30), 2000], [...Array.from({ length: 30 }, (_, i) => jll(0, i * 20)), jll(0, 600)], { highway: 'track' }),
  way(21, [2000, ...jIds(1100, 30)], [jll(0, 600), ...Array.from({ length: 30 }, (_, i) => jll((i + 1) * 20, 600))], { highway: 'track' }),
  way(22, [2000, ...jIds(1200, 10)], [jll(0, 600), ...Array.from({ length: 10 }, (_, i) => jll(0, 600 + (i + 1) * 20))], { highway: 'track' }),
  way(23, [2000, ...jIds(1300, 10)], [jll(0, 600), ...Array.from({ length: 10 }, (_, i) => jll(-(i + 1) * 20, 600))], { highway: 'track' }),
];
const jRoute = findRoute(jWays, jll(0, -5), jll(605, 600));
if (typeof jRoute === 'string') throw new Error(jRoute);
const jLine = centreLine(jRoute, jWays);
const jf = frame(jRoute.points[0]!);
const jNode = jf.m(jll(0, 600));
const jSeg = (q: [number, number], a: [number, number], b: [number, number]) => {
  const [vx, vz] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * vx + (q[1] - a[1]) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(a[0] + vx * t - q[0], a[1] + vz * t - q[1]);
};
const jMiss = Math.min(...jLine.sm.slice(1).map((p, i) => jSeg(jNode, jLine.sm[i]!, p)));
check('the stage turns at the junction itself', jMiss > 3 && jMiss < 5, `the centre line passes ${jMiss.toFixed(1)} m inside the junction (a 10 m arc: 4.1 m)`);
const jSpurs = spursOf(jRoute, jLine.sm, jWays);
// A paved crossing road's width from the scan: an 11 m flat top with a 2 % crossfall between ditches, on a hillside.
const mainRoadGround = (E: number, N: number) => {
  const d = Math.abs(N - 0.4);
  return 50 + 0.03 * E + (d <= 5.5 ? 0.02 * (N - 0.4) : d <= 7.5 ? -0.8 : -0.3);
};
const scanned = pavedSpurWidth([[0, 0], [30, 2], [80, 2]], (e, n) => [1000 + e, 0 + n - 2 * (e > 30 ? 1 : e / 30)], mainRoadGround);
const level = pavedSpurWidth([[0, 0], [80, 0]], (e, n) => [e, n], () => 50);
check('a paved crossing road as wide as the scan has it, a road level with the fields not measured', scanned === 12 && level === null, `${scanned} m from an 11 m flat top, ${level} on level ground`);

// A route ending at the junction carries on straight north; past that road's end there is no way on.
const toJunction = findRoute(jWays, jll(0, -5), jll(0, 600));
if (typeof toJunction === 'string') throw new Error(toJunction);
const on = extendRoute(toJunction, jWays, 180);
check(
  'past the finish the route carries on the straightest way',
  !!on && on.ways.slice(toJunction.ways.length).every((w) => w === 22) && on.length - toJunction.length >= 180 && !extendRoute(toJunction, jWays, 220),
  `${on ? (on.length - toJunction.length).toFixed(0) : '-'} m on along way ${[...new Set(on?.ways.slice(toJunction.ways.length))].join(', ')}`,
);
const jRaw = jLine.sm.map(() => 0);
const jStage: CustomStage = {
  ...stage,
  start: jRoute.points[0]!,
  finish: jRoute.points.at(-1)!,
  road: jLine.sm.map(([e, nn], i) => [Math.round(-e * 10) / 10, Math.round(nn * 10) / 10, profile(jRaw, jLine.sm, false)[i]!, [i - 1, i, i + 1].some((j) => sharpAt(jLine.sm, j)) ? 8 : 6]),
  surfaces: 'g'.repeat(jLine.sm.length),
  spurs: jSpurs.map((sp) => sp.points.map(([e, nn]) => ({ x: Math.round(-e), z: Math.round(nn) }))),
  spurWidths: undefined,
  spurSurfaces: undefined,
  landmarks: [],
  houses: undefined,
  roads: undefined,
};
const jParsed = parseCustomStage(JSON.parse(JSON.stringify(jStage)));
const jCourse = new Stage(toStageDef(jParsed!, 'abcdefgh24'));
const jGame = { x: -jNode[0], z: jNode[1] };
const jBarriers = jCourse.barriers.map((b) => Math.hypot(b.x - jGame.x, b.z - jGame.z));
const jBales = jCourse.props.filter((p) => p.kind === 'bale' && Math.hypot(p.x - jGame.x, p.z - jGame.z) < 15);
const jAhead = jBales.every((p) => p.z > jGame.z);
check(
  'the roads off it are closed at the junction, straight on with bales too',
  !!jParsed && jSpurs.length === 2 && jBarriers.every((d) => d < 10) && jBales.length >= 4 && jAhead,
  `${jSpurs.length} spurs, barriers ${jBarriers.map((d) => d.toFixed(1)).join(' and ')} m from the junction, ${jBales.length} bales${jAhead ? ' on the road north' : ''}`,
);
const jCar = makeCar(jCourse, 'gravel');
const jp0 = jCourse.poseAt(START_S - 8);
jCar.reset(jp0.x, jp0.z, jp0.heading, 0);
let jTime = NaN, jOver = 0;
run(jCar, 300, (t, c) => {
  const hit = jCourse.project(c.pos.x, c.pos.z);
  if (Number.isNaN(jTime) && hit.s >= jCourse.finish) jTime = t;
  if (!Number.isNaN(jTime)) return { ...idle, brake: 1 };
  jOver = Math.max(jOver, hit.d - hit.width / 2);
  const look = jCourse.poseAt(hit.s + 4 + c.speed * 0.4);
  const fw = new Vector3(0, 0, 1).applyQuaternion(c.quat);
  const err = Math.atan2(look.x - c.pos.x, look.z - c.pos.z) - Math.atan2(fw.x, fw.z);
  // A junction is taken at about 30 km/h.
  const slow = Math.abs(hit.s - jCourse.project(jGame.x, jGame.z).s) < 60 ? 8 : 16;
  return { ...idle, steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(err), Math.cos(err)) * 4)), throttle: c.forwardSpeed < slow ? 1 : 0, brake: c.forwardSpeed > slow + 1.5 ? 0.6 : 0 };
});
check('a driver gets round the junction', jTime > 40 && jTime < 300 && jOver < 1.5, `${jTime.toFixed(1)} s, at most ${jOver.toFixed(2)} m past the edge`);

// --- the ground beside the road, from a terrain model: a hillside falling to the east with waves along it ---
const [E0, N0] = sweref(origin.lat, origin.lon);
const hill = (E: number, N: number): number | null => 80 - 0.05 * (E - E0) + 3 * Math.sin((N - N0) / 150);
const toEN = (x: number, z: number): [number, number] => {
  const p = f.ll(-x, z);
  return sweref(p.lat, p.lon);
};
const hillYs = profile(lls.map((p) => hill(...sweref(p.lat, p.lon))), sm, false);
const hillRoad = sm.map(([e, nn], i): [number, number, number] => [Math.round(-e * 10) / 10, Math.round(nn * 10) / 10, Math.round(hillYs[i]! * 10) / 10]);
check(
  'ground cells are packed as ground.py packs them',
  pack([[3, 5], [4, 5], [5, 5], [6, 5], [9, 5], [3, 7]], [1.0, 1.24, 0.5, 9.9, -2, 0], 0.1).join(' ') === '3 5 %###(Q.SJ~#*#$Pk#$###$Q#',
  'runs of differences, a cliff clamped, an empty row',
);
const line = groundLine(hillRoad.slice(0, 20).map(([x, z]) => [x, z]));
const lineCells = cellsAlong(line, 5, 50);
const dense = line.flatMap((p, i) => (i ? Array.from({ length: 200 }, (_, k) => [line[i - 1]![0] + ((p[0] - line[i - 1]![0]) * (k + 1)) / 200, line[i - 1]![1] + ((p[1] - line[i - 1]![1]) * (k + 1)) / 200]) : [p]));
const off = lineCells.map(([i, j]) => Math.min(...dense.map(([x, z]) => Math.hypot(i * 5 - x!, j * 5 - z!))));
check('the cells lie within the band of the line and its ends', Math.max(...off) <= 55 && lineCells.length > 0.95 * ((380 + 400 + 110) * 110) / 25, `${lineCells.length} cells, at most ${Math.max(...off).toFixed(1)} m from it`);
const started = performance.now();
const ground = stageGround(hillRoad, toEN, hill);
const took = performance.now() - started;
const reads = groundReads(hillRoad.map(([x, z]) => [x, z]));
const size = ground ? [ground.near, ground.far, ground.fine].reduce((n, g) => n + (g?.[2].length ?? 0), 0) : 0;
check('a 3 km stage gets a near, a far and a fine grid', !!ground?.near && !!ground.far && !!ground.fine && size < 300_000, `${size} characters in ${took.toFixed(0)} ms, the model read around ${reads.length} places`);
check('no ground where the model has too little', !stageGround(hillRoad, toEN, (E, N) => (N - N0 > 1500 ? null : hill(E, N))), 'the northern half missing');
const onHill: CustomStage = { ...stage, season: 'summer', lidar: true, road: hillRoad.map(([x, z, y], i) => [x, z, y, stage.road[i]![3]]), landmarks: [], houses: undefined, roads: undefined, ground };
const hillStage = parseCustomStage(JSON.parse(JSON.stringify(onHill)));
const hillDef = hillStage && toStageDef(hillStage, 'abcdefgh23');
const hillCourse = hillDef && new Stage(hillDef);
// Beside road point 60, on the near grid (30 m out) and on the far one (150 m out), on both sides.
const [hx, hz] = hillRoad[60]!;
const base = hill(...toEN(hillRoad[0]![0], hillRoad[0]![1]))!;
const errors = [-150, -30, 30, 150].map((dx) => hillCourse!.heightAt(hx + dx, hz) - (hill(...toEN(hx + dx, hz))! - base));
check(
  'the game stands on the built ground',
  !!hillCourse && hillDef!.straightRunout === true && errors.every((e) => Math.abs(e) < 0.4) && Math.abs(hillCourse.heightAt(hx - 150, hz) - hillCourse.heightAt(hx + 150, hz)) > 10,
  `off the model by ${errors.map((e) => e.toFixed(2)).join(', ')} m at 150 and 30 m on each side; ${(hillCourse!.heightAt(hx - 150, hz) - hillCourse!.heightAt(hx + 150, hz)).toFixed(1)} m across the hillside`,
);
const cut = (s: string) => s.slice(0, -1);
check(
  'the server refuses broken ground',
  !!ground &&
    !parseCustomStage({ ...onHill, lidar: false }) &&
    !parseCustomStage({ ...onHill, ground: { far: ground.far } }) &&
    !parseCustomStage({ ...onHill, ground: { near: [ground.near[0], ground.near[1], cut(ground.near[2])] } }) &&
    !parseCustomStage({ ...onHill, ground: { near: [0, 0, '$#####'] } }) &&
    !parseCustomStage({ ...onHill, ground: { near: [0, 0, '"'] } }) &&
    !parseCustomStage({ ...onHill, ground: { near: [0.5, 0, ''] } }) &&
    !!parseCustomStage({ ...onHill, ground: { near: ground.near } }),
  'ground without laser heights, no near grid, a cut row, a run of no cells, an unknown character, a cell off the grid; a near grid alone is taken',
);

// --- the raster readers, on an 8 x 8 int16 TIFF in two strips, LZW-compressed, made here ---
/** TIFF LZW for short data: 9-bit codes only, which holds while the table stays under 511 entries. */
function lzwEncode(data: Uint8Array): Uint8Array {
  const codes = [256];
  const dict = new Map<string, number>();
  let next = 258, w = '';
  for (const byte of data) {
    const wc = w + String.fromCharCode(byte);
    if (wc.length === 1 || dict.has(wc)) w = wc;
    else {
      codes.push(w.length === 1 ? w.charCodeAt(0) : dict.get(w)!);
      dict.set(wc, next++);
      w = String.fromCharCode(byte);
    }
  }
  codes.push(w.length === 1 ? w.charCodeAt(0) : dict.get(w)!, 257);
  if (next >= 510) throw new Error('too long for 9-bit codes');
  const out = new Uint8Array(Math.ceil((codes.length * 9) / 8));
  codes.forEach((c, k) => {
    for (let b = 0; b < 9; b++) if (c & (1 << (8 - b))) out[(k * 9 + b) >> 3]! |= 0x80 >> ((k * 9 + b) & 7);
  });
  return out;
}
const cellValue = (c: number, r: number) => (c === 3 && r === 5 ? -1 : r * 10 + c);
const strips = [0, 1].map((s) => {
  const cells = new Int16Array(32);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) cells[r * 8 + c] = cellValue(c, s * 4 + r);
  return lzwEncode(new Uint8Array(cells.buffer));
});
const entries: [number, number, number, number[] | Uint8Array][] = [
  [256, 3, 1, [8]],
  [257, 3, 1, [8]],
  [258, 3, 1, [16]],
  [259, 3, 1, [5]],
  [273, 4, 2, []],
  [278, 3, 1, [4]],
  [279, 4, 2, [strips[0]!.length, strips[1]!.length]],
  [339, 3, 1, [2]],
  [33550, 12, 3, [10, 10, 0]],
  [33922, 12, 6, [0, 0, 0, 500000, 7000000, 0]],
];
const ifdAt = 8, ifdSize = 2 + entries.length * 12 + 4;
let tail = ifdAt + ifdSize;
const blobs: [number, Uint8Array][] = [];
const tiff = new Uint8Array(4096);
const dv = new DataView(tiff.buffer);
dv.setUint16(0, 0x4949, true);
dv.setUint16(2, 42, true);
dv.setUint32(4, ifdAt, true);
dv.setUint16(ifdAt, entries.length, true);
const stripAt: number[] = [];
const bytesOf = (type: number, vals: number[]) => {
  const size = type === 12 ? 8 : type === 4 ? 4 : 2;
  const b = new Uint8Array(vals.length * size), v = new DataView(b.buffer);
  vals.forEach((x, i) => (type === 12 ? v.setFloat64(i * 8, x, true) : type === 4 ? v.setUint32(i * 4, x, true) : v.setUint16(i * 2, x, true)));
  return b;
};
entries.forEach(([tag, type, count, vals], i) => {
  const e = ifdAt + 2 + i * 12;
  dv.setUint16(e, tag, true);
  dv.setUint16(e + 2, type, true);
  dv.setUint32(e + 4, count, true);
  const bytes = tag === 273 ? new Uint8Array(8) : bytesOf(type, vals as number[]);
  if (bytes.length <= 4) tiff.set(bytes, e + 8);
  else {
    dv.setUint32(e + 8, tail, true);
    if (tag === 273) stripAt.push(tail);
    blobs.push([tail, bytes]);
    tail += bytes.length;
  }
});
for (const [at, b] of blobs) tiff.set(b, at);
strips.forEach((s, i) => {
  dv.setUint32(stripAt[0]! + i * 4, tail, true);
  tiff.set(s, tail);
  tail += s.length;
});
let requests = 0;
const memoryGet: RangeGet = async (_url, start, length) => {
  requests++;
  return tiff.slice(start, Math.min(start + length, tail));
};
const raster = await SluRaster.open('memory', memoryGet);
const cellAt = (c: number, r: number) => raster.at(500000 + c * 10 + 5, 7000000 - r * 10 - 5);
await raster.prefetch([[500000 + 2 * 10 + 5, 7000000 - 6 * 10 - 5]], 1);
check(
  'a strip of an int16 LZW TIFF is read where asked',
  cellAt(1, 5) === 51 && cellAt(3, 7) === 73 && cellAt(3, 5) === null && cellAt(2, 1) === null && cellAt(9, 5) === null,
  `cells 51, 73, nodata, the other strip not fetched, outside; ${requests} range requests`,
);

// The floating point predictor: one row of four floats, as the terrain model stores them.
const floats = new Float32Array([1.5, -2, 3.25, 812.75]);
const fb = new Uint8Array(floats.buffer);
const planes = new Uint8Array(16);
for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) planes[k * 4 + i] = fb[i * 4 + (3 - k)]!;
const diffed = planes.map((b, i) => (i ? (b - planes[i - 1]!) & 255 : b));
const back = unpredictFloat32(diffed, 4);
check('the floating point predictor is undone', [...back].every((v, i) => v === floats[i]), [...back].join(', '));

// SWEREF 99 TM: the central meridian lies at easting 500 000.
check('SWEREF 99 TM', Math.abs(sweref(62, 15)[0] - 500000) < 1e-6, `${sweref(62, 15).map((v) => v.toFixed(1)).join(', ')}`);
// Terrarium: (128, 0, 0) is sea level; the tile maths puts Karlstad in tile 4403/2406 at zoom 13.
const tp = tilePixel({ lat: 59.38, lon: 13.5 });
check('terrain tiles', terrarium(new Uint8ClampedArray([128, 10, 128, 255]), 0) === 10.5 && tp.tx === 4403 && tp.ty === 2406, `tile ${tp.tx}/${tp.ty}`);

// The map from the air (land.ts), as maps.py draws it: 8000 by 4600 units, 2000 of them the stage's 2 km, here with the
// stage's middle 1 km north of the start; x to the east and y to the south.
const square = (id: number, e: number, n: number, r: number, tags: Record<string, string>): OsmElement => ({ type: 'way', id, tags, geometry: [[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]].map(([x, z]) => ll(e + x!, n + z!)) });
const lakeRing = square(1, 0, 0, 0, {}).geometry!.map((_, i) => ll([500, 900, 900, 500, 500][i]!, [1000, 1000, 1400, 1400, 1000][i]!));
const land = landOf([{ x: 0, z: 0 }, { x: 0, z: 2000 }], origin, [
  square(10000, -1000, 1000, 100, { landuse: 'farmland' }),
  square(3, 90000, 0, 100, { landuse: 'farmland' }),
  // A lake whose shore is split over two ways.
  { type: 'relation', id: 4, tags: { natural: 'water' }, members: [{ role: 'outer', geometry: lakeRing.slice(0, 3) }, { role: 'outer', geometry: lakeRing.slice(2).reverse() }] },
  { type: 'way', id: 5, tags: { highway: 'track' }, geometry: [ll(0, 0), ll(0, 2000)] },
  { type: 'way', id: 6, center: ll(300, 1000) },
]);
const around = (d: string) => {
  let [x, y] = [0, 0];
  const at = [...d.matchAll(/([Ml ])(-?\d+) (-?\d+)/g)].map(([, c, a, b]) => ([x, y] = c === 'M' ? [+a!, +b!] : [x + +a!, y + +b!]));
  return [0, 1].flatMap((k) => [Math.min(...at.map((p) => p[k]!)), Math.max(...at.map((p) => p[k]!))]).join(' ');
};
check(
  'the land around a stage is drawn in its place on the map from the air',
  land.w === 8000 && land.h === 4600 && around(land.field) === '2100 2300 2200 2400' && land.crops.join() === '27' && around(land.water) === '3700 4100 1900 2300' && JSON.stringify(land.roads) === '[[3,"M3200 3300l0 -2000"]]' && land.house === 'M3498 2298h0',
  `field ${around(land.field)}, lake ${around(land.water)}, road ${land.roads.join()}, house ${land.house}`,
);
const signed = (r: [number, number][]) => Math.round(r.slice(1).reduce((s, q, i) => s + r[i]![0] * q[1] - q[0] * r[i]![1], 0) / 2);
const coast = sea([[[50, -10], [50, 60]], [[50, 60], [50, 110]], [[20, 20], [20, 30], [30, 30], [30, 20], [20, 20]]], 200, 100).map(signed).sort((a, b) => a - b);
const east = sea([[[50, 110], [50, -10]]], 200, 100).map(signed);
check('the sea lies to the right of its coastline, with its islands', coast.join() === '-100,5000' && east.join() === '15000', `${coast.join(' and ')}; ${east.join()}`);

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nall own stage tests passed');
