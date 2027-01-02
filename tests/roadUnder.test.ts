// What a wheel stands on (render/roadShape.ts): packed in the wheel tracks, loose between them and along the edges, with
// pools here and there in the tracks, as the ground's shader draws them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { POLE_OFFSET, Stage, STAGES, stageByName } from '../src/physics/stage';
import { roadUnder, roadNoise, TRACK_DRIFT, TRACK_MID, unpavedLaneMiddle } from '../src/render/roadShape';

// Check actual road hits, so a wider OSM way cannot silently undo the scan.
for (const [name, s, expected] of [['Ämten', 3010, 4.2], ['Ämten', 432, 4.2], ['Ytterkolksele', 3622, 4.5],
  ['Stor-Jangen', 1425, 3.5], ['Tollesrud', 625, 3.5], ['Nya Larsbo', 1925, 3], ['Öknaby–Solberga', 302, 4]] as const) {
  const route = new Stage(stageByName(name)!);
  const p = route.poseAt(s);
  const hit = route.roadAt(p.x, p.z);
  assert.equal(hit.surface, 'gravel');
  assert.ok(Math.abs(hit.width - expected) < 0.1, name + ' at ' + s + ' m: ' + hit.width);
}

// The same ploughed edges follow the physical road across layouts.
for (const name of ['Åsjön', 'Åsjön–Trollberget']) {
  const route = new Stage(stageByName(name)!);
  for (const [s, expected] of [[1425, 5.75], [2425, 4.75], [3225, 4.2]] as const) {
    const { x, z } = route.poseAt(s);
    assert.ok(Math.abs(route.roadAt(x, z).width - expected) < 0.05, name + ' at ' + s);
  }
}
const forward = new Stage(stageByName('Valsfäboda')!);
const reverse = new Stage(stageByName('Valsfäboda baklänges')!);
for (let s = 100; s < forward.finish - 100; s += 25) {
  const { x, z } = forward.poseAt(s);
  assert.ok(Math.abs(forward.project(x, z).width - reverse.project(x, z).width) < 0.05, 'Valsfäboda at ' + s);
}

// U 662 varies through the village, changes surface and crosses a part join.
const bockhammar = new Stage(stageByName('Bockhammar–Rönningen')!);
for (const [s, expected] of [[129, 3.8], [1012, 3.5], [1414, 5], [1909, 3.5], [2358, 3.3], [4684, 3.3], [7455, 3.3]] as const) {
  const { x, z } = bockhammar.poseAt(s);
  const hit = bockhammar.roadAt(x, z);
  assert.equal(hit.surface, s < 1950 ? 'asphalt' : 'gravel');
  assert.ok(Math.abs(hit.width - expected) < 0.05, 'U 662 at ' + s + ' m: ' + hit.width);
}

const def = STAGES.find((s) => s.name.startsWith('Grinsbol'))!;
const stage = new Stage(def);
// Both layouts follow the same mapped gravel carriageway, including the
// transition to loose ground outside each edge of the driving surface.
const full = new Stage(stageByName('Grinsbol–Åsterud')!);
for (const route of [stage, full]) {
  assert.equal(route.def.gravelShoulder, 0.25);
  for (const [s, expected] of [[310, 3.5], [410, 3.5], [1100, 3.5], [1670, 3.5], [2950, 3.5], [3560, 3.5], [3800, 4.5], [4500, 3.5]] as const) {
    const { x, z, heading } = route.poseAt(s);
    const width = route.project(x, z).width;
    assert.ok(Math.abs(width - expected) < 0.05, route.def.name + ' at ' + s + ' m: ' + width);
    assert.equal(route.roadAt(x, z).width, width);
    for (const side of [-1, 1]) {
      const surface = (d: number) => route.surfaceAt(x + side * d * Math.cos(heading), z - side * d * Math.sin(heading));
      assert.equal(surface(width / 2 - 0.1), 'gravel');
      assert.equal(surface(width / 2 + 0.15), 'mud');
    }
  }
}

// A car can pass between the two supports, on both layouts.
for (const route of [stage, full]) {
  const towers = route.props.filter(p => p.kind === 'pylon');
  assert.ok(towers.length > 0);
  for (const p of towers) {
    const near = route.trunks.filter(t => t.hidden && Math.hypot(t.x - p.x, t.z - p.z) < 3);
    for (const off of [-POLE_OFFSET, POLE_OFFSET]) {
      const x = p.x + Math.sin(p.yaw) * off, z = p.z + Math.cos(p.yaw) * off;
      assert.ok(near.some(t => t.r === 0.18 && Math.hypot(t.x - x, t.z - z) < 0.001));
    }
    assert.ok(!near.some(t => t.x === p.x && t.z === p.z));
  }
}

const seen = { track: { n: 0, loose: 0, pool: 0, pools: 0 }, ridge: { n: 0, loose: 0, pool: 0, pools: 0 }, edge: { n: 0, loose: 0, pool: 0, pools: 0 } };
const wet = { track: false, ridge: false, edge: false };
for (let s = 50; s < stage.length - 50; s += 0.1) {
  const pose = stage.poseAt(s);
  const { width, surface } = stage.project(pose.x, pose.z);
  if (surface !== 'gravel') continue;
  const middle = TRACK_DRIFT.reduce((sum, [a, f, p]) => sum + a * Math.sin(s * f + p), 0) + unpavedLaneMiddle(width / 2);
  for (const [place, off] of [['track', middle + TRACK_MID], ['ridge', middle], ['edge', width / 2 - 0.2]] as const) {
    const under = roadUnder(stage, pose.x + Math.cos(pose.heading) * off, pose.z - Math.sin(pose.heading) * off);
    if (!under) continue;
    const at = seen[place];
    at.n++;
    at.loose += under.loose;
    if (under.pool) at.pool++;
    if (under.pool && !wet[place]) at.pools++;
    wet[place] = under.pool;
  }
}
for (const [place, { n, loose, pool, pools }] of Object.entries(seen)) console.log(`${place}: loose ${(loose / n).toFixed(2)}, water on ${((pool / n) * 100).toFixed(1)} %, a pool every ${(n / 10 / pools).toFixed(0)} m, ${(pool / 10 / pools).toFixed(2)} m long`);
const mean = (p: keyof typeof seen) => seen[p].loose / seen[p].n;
assert(seen.track.n > 1000);
assert(mean('track') < 0.05 && mean('ridge') > 0.4 && mean('edge') > 0.6);
assert(seen.track.pool > 0 && seen.ridge.pool + seen.edge.pool < seen.track.pool / 10);

// The noise repeats the shader's: 0 at every whole number, within ±1, and smooth.
assert.equal(Math.abs(roadNoise(12, -7)), 0);
for (let i = 0; i < 2000; i++) {
  const [x, y] = [Math.sin(i) * 900, Math.cos(i * 1.7) * 900];
  assert(Math.abs(roadNoise(x, y)) <= 1 && Math.abs(roadNoise(x + 1e-4, y) - roadNoise(x, y)) < 1e-3);
}

// The shader adds up the same relief: where these lines change, roadUnder must change with them.
const shader = readFileSync(new URL('../src/render/stage.ts', import.meta.url), 'utf8');
for (const line of [
  'const packed = smoothstep(PACKED_HALF[0], PACKED_HALF[1], this.fromTrack().add(groundNoise(p.mul(1.1).add(2.7)).mul(0.1))).oneMinus();',
  'const swells = groundNoise(p.mul(1.1).add(5.3)).mul(SWELLS);',
  'const lumps = swells.add(groundNoise(p.mul(3.7).add(1.9)).mul(LUMPS));',
  'const shoulder = smoothstep(-1.5, -0.5, edge.add(groundNoise(p.mul(0.9).add(7.3)).mul(0.4)));',
  'const loose = mix(max(shoulder, max(ridge.mul(LOOSE_RIDGE), LOOSE_BODY)), 0, packed).mul(gravel);',
  'const ruts = packed.mul(GRAVEL_RUT).add(ridge.mul(GRAVEL_RIDGE));',
])
  assert(shader.includes(line), `the ground's shader no longer has: ${line}\nBring roadUnder (src/render/roadShape.ts) in step with it.`);
