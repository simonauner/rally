// What a wheel stands on (render/roadShape.ts): packed in the wheel tracks, loose between them and along the edges, with
// pools here and there in the tracks, as the ground's shader draws them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Stage, STAGES, stageByName } from '../src/physics/stage';
import { roadUnder, roadNoise, TRACK_DRIFT, TRACK_MID, unpavedLaneMiddle } from '../src/render/roadShape';

// Check actual road hits, so a wider OSM way cannot silently undo the scan.
for (const [name, s, expected] of [['Ämten', 3010, 4.5], ['Ämten', 432, 5.7], ['Ytterkolksele', 3622, 5.18]] as const) {
  const route = new Stage(stageByName(name)!);
  const p = route.poseAt(s);
  const hit = route.roadAt(p.x, p.z);
  assert.equal(hit.surface, 'gravel');
  assert.ok(Math.abs(hit.width - expected) < 0.1, name + ' at ' + s + ' m: ' + hit.width);
}

const def = STAGES.find((s) => s.name.startsWith('Grinsbol'))!;
const stage = new Stage(def);
// Grinsbol in both layouts has a single gravel lane and loose shoulders.
const full = new Stage(stageByName('Grinsbol–Åsterud')!);
for (const s of [310, 410, 1100, 1670, 2950, 3560, 4500]) {
  const { x, z, heading } = stage.poseAt(s);
  assert.equal(stage.project(x, z).width, 5);
  const old = full.poseAt(s);
  assert.equal(full.project(old.x, old.z).width, 5);
  for (const side of [-1, 1]) {
    const surface = (d: number) => stage.surfaceAt(x + side * d * Math.cos(heading), z - side * d * Math.sin(heading));
    assert.equal(surface(2.4), 'gravel');
    assert.equal(surface(2.75), 'mud');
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
