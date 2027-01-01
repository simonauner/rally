/**
 * The looks of the map's buildings (render/houses.ts): the ids line up with the houses, and a building looks the same on
 * every stage it stands by, whichever way it is driven. Run: npm run test:houses
 */
import assert from 'node:assert';
import { FULL_STAGES, STAGES, Stage, type Prop } from '../src/physics/stage';
import { HOUSE_IDS } from '../src/physics/real/houseIds';
import { ROADSIDE } from '../src/physics/real/roadside';
import { loadGround } from '../src/physics/loadGround';
import { buildHouses, houseLook, Surface } from '../src/render/houses';
import { LUSTHUS } from '../src/render/lusthus';

const parts = Object.entries(ROADSIDE).filter(([, r]) => r.houses.length);
for (const [part, { houses }] of parts) assert.equal(HOUSE_IDS[part]?.length, houses.length / 6, `${part}: an id for every house`);
assert.equal(Object.keys(HOUSE_IDS).length, parts.length, 'no ids for parts without houses');

/** The angle between two turns (rad). */
const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
type Seen = { stage: string; hl: number; hd: number; kind: string; look: NonNullable<ReturnType<typeof houseLook>> };
const seen = new Map<number, Seen[]>();
const turned = new Set<number>();
const resized = new Set<number>();
let pairs = 0;
for (const def of [...STAGES, ...FULL_STAGES])
  for (const h of def.houses ?? []) {
    const look = houseLook({ ...h, y: 0 } as Prop);
    if (!look) continue;
    const other = seen.get(h.id!)?.[0];
    if (other) {
      pairs++;
      const { yaw, ...rest } = look;
      const { yaw: yaw0, ...rest0 } = other.look;
      // The same way fitted to two roads: some metres off in place and size, so ids given in the wrong order show here.
      if (Math.abs(h.hl - other.hl) + Math.abs(h.hd - other.hd) > 1.5) resized.add(h.id!);
      else if (h.kind === other.kind) assert.deepEqual(rest, rest0, `way ${h.id} on ${def.name} and ${other.stage}`);
      if (apart(yaw, yaw0) > 0.3) turned.add(h.id!);
    }
    seen.set(h.id!, [...(seen.get(h.id!) ?? []), { stage: def.name, hl: h.hl, hd: h.hd, kind: h.kind, look }]);
  }
console.log(`${seen.size} buildings, ${pairs} sightings more; ${resized.size} of them another size there, ${turned.size} with another front`);
// The nearly square ones, whose smallest rectangle lies a quarter turn round in another part's fit.
assert.ok(resized.size <= 6 && turned.size <= 5, 'the same building on another stage');

for (const back of STAGES.filter((s) => s.name.endsWith(' baklänges'))) {
  const there = STAGES.find((s) => `${s.name} baklänges` === back.name)!;
  const looks = (s: typeof there) => (s.houses ?? []).map((h) => houseLook({ ...h, y: 0 } as Prop));
  assert.deepEqual(looks(back), looks(there), `${there.name} looks the same both ways`);
}

const plain = { kind: 'house', x: 0, y: 0, z: 0, yaw: 0, hl: 6, hd: 4 } as const;
assert.equal(houseLook(plain), null, 'a house without an id is drawn as before');
assert.notEqual(houseLook({ ...plain, id: 1 }), null);
// Ebba Brahe's pavilion stands out in its pond, which reaches both ways past it but not in where a car can come.
const bockhammar = FULL_STAGES.find((s) => s.houses?.some((h) => h.id === LUSTHUS))!;
await loadGround(bockhammar.ground);
const stage = new Stage(bockhammar);
const pavilion = stage.props.find((p) => p.id === LUSTHUS)!;
assert.equal(houseLook(pavilion)?.facade, 'lusthus');
for (const [x, z] of [[0, 0], [15, 0], [-10, 0], [-30, 0], [-25, 7], [0, 4], [0, -4]] as const) assert.notEqual(stage.waterAt(pavilion.x + x, pavilion.z + z), null, `water ${x}, ${z} m from the pavilion`);
// The farm above it, put in by hand: every building there, falu red and off the road.
const farm = stage.props.filter((p) => p.id! >= 900000000001 && p.id! < 1e12);
assert.equal(farm.length, 14, 'the buildings the map lacks');
for (const p of farm) {
  assert.ok(['falu', 'timber'].includes(houseLook(p)!.facade), `building ${p.id} is red`);
  assert.ok(stage.project(p.x, p.z).d > 10, `building ${p.id} is off the road`);
}
for (const z of [8.4, -7.5]) assert.equal(stage.waterAt(pavilion.x, pavilion.z + z), null, `its footbridge reaches land ${z} m off`);
for (let s = 950; s < 1250; s += 5) {
  const p = stage.poseAt(s);
  for (let off = 5; off < 45; off += 5) assert.equal(stage.waterAt(p.x + Math.cos(p.heading) * off, p.z - Math.sin(p.heading) * off), null, `dry ${off} m beside the road at ${s} m`);
}

// The buildings OpenStreetMap lacks: each once, also where two parts of a whole stage meet, and with no fence or bale in a house.
for (const def of [...STAGES, ...FULL_STAGES]) {
  const ids = (def.houses ?? []).flatMap((h) => h.id ?? []);
  assert.equal(new Set(ids).size, ids.length, `${def.name}: no building twice`);
}
// The first part shares its origin with the long stage. Both wings and the
// farm by the paddock must retain their map positions and orientations.
for (const id of [431765872, 431765873, 431765874, 900000000874, 900000003600, 900000003590]) {
  const short = STAGES.find(s => s.name === 'Grinsbol')!.houses!.find(h => h.id === id);
  const long = FULL_STAGES.find(s => s.name === 'Grinsbol–Åsterud')!.houses!.find(h => h.id === id);
  assert.ok(short, 'missing farm building ' + id);
  assert.deepEqual(long, short);
}
for (const name of ['Grinsbol–Åsterud', 'Näs–Valsfäboda']) {
  const def = FULL_STAGES.find((s) => s.name === name)!;
  await loadGround(def.ground);
  const stage = new Stage(def);
  const { props } = stage;
  const houses = props.filter((p) => p.id);
  // As drawn: no broken numbers, which would blacken the picture round them, and snow only in winter, its underside never up.
  const { geometry } = buildHouses(stage, houses.flatMap((p) => { const look = houseLook(p); return look ? [[p, look]] : []; }));
  const [normal, kind] = [geometry.getAttribute('normal'), geometry.getAttribute('house')];
  for (const a of ['position', 'normal', 'uv']) assert.ok((geometry.getAttribute(a).array as Float32Array).every(Number.isFinite), `${name}: finite ${a}s`);
  let snow = 0;
  for (let i = 0; i < normal.count; i++) {
    assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < 1e-3, `${name}: a normal is 1 long`);
    if (kind.getX(i) !== Surface.snow) continue;
    snow++;
    assert.ok(normal.getY(i) > -0.75, `${name}: snow faces out`);
  }
  assert.equal(snow > 0, !!def.winter, `${name}: snow on the roofs in winter`);
  assert.ok(houses.filter((p) => p.id! >= 1e12).length > 30, `${name} has them`);
  for (const f of props.filter((p) => p.kind === 'fence' || p.kind === 'bale'))
    for (const h of houses) {
      const [dx, dz, c, s] = [f.x - h.x, f.z - h.z, Math.cos(h.yaw), Math.sin(h.yaw)];
      assert.ok(Math.abs(dx * c - dz * s) > h.hl! || Math.abs(dx * s + dz * c) > h.hd!, `${name}: a ${f.kind} in building ${h.id}`);
    }
}

// Trummelsberg's ruins: every pillar and the furnace, off the road, on the bank above it, with no tree in them; only the furnace can be hit.
const ruined = FULL_STAGES.find((s) => s.ruins)!;
await loadGround(ruined.ground);
const works = new Stage(ruined);
const [pillars, kilns] = (['pillar', 'kiln'] as const).map((kind) => works.props.filter((p) => p.kind === kind)) as [Prop[], Prop[]];
assert.deepEqual([pillars.length, kilns.length], [51, 1]);
const road = works.ys[Math.round(works.project(kilns[0]!.x, kilns[0]!.z).s)]!;
for (const p of pillars) {
  assert.ok(works.project(p.x, p.z).d > 45, 'a pillar is out of reach');
  assert.ok(p.y > road + 5, 'a pillar stands up on the bank');
}
for (const p of [...pillars, ...kilns]) assert.ok(!works.trunks.some((t) => !t.hidden && Math.hypot(t.x - p.x, t.z - p.z) < p.hl! + 2), 'no tree in a ruin');
assert.ok(works.trunks.some((t) => t.hidden && t.x === kilns[0]!.x && t.z === kilns[0]!.z), 'the furnace stops a car');
console.log('houses ok');
