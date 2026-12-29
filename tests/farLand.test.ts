/**
 * The far land (render/farLand.ts): its file decodes, a summit stands where the map has it in both directions of the stage,
 * and its skyline lies at the angle worked out from the laser heights (docs/geo-pilot.md). Run: npm run test:farland
 */
import assert from 'node:assert';
import { type BufferGeometry, Mesh } from 'three/webgpu';
import { loadGround } from '../src/physics/loadGround';
import { Stage, stageByName } from '../src/physics/stage';
import { buildFarLand, loadFarLand, type FarLand } from '../src/render/farLand';
import { turbinesOf } from '../src/render/turbines';

const RAD = Math.PI / 180;
/** SWEREF 99 TM to the part's frame, by docs/geo-pilot.md's figures instead of the generator's fit. */
const [NORTH, WEST] = [1.471 * RAD, -88.503 * RAD];
const frame = (E: number, N: number) => {
  const [e, n] = [E - 405782.9, N - 6656159.5];
  return { x: (e * Math.sin(WEST) + n * Math.cos(WEST)) / 1.0044, z: (e * Math.sin(NORTH) + n * Math.cos(NORTH)) / 1.0076 };
};

/** Summits in the laser data: easting, northing, height (RH 2000). East of Stor-Jangen (the skyline from P1) and the hill west of P2. */
const SUMMITS = [[407613, 6654446, 317.4], [403909, 6655182, 287]] as const;

/** The highest angle (degrees) of ground and trees from 300 m out, looking along `heading` (rad, the game's) from 2 m over the road at `s`. */
function skyline(stage: Stage, far: FarLand, s: number, heading: number): number {
  const p = stage.poseAt(s);
  const eye = stage.ys[s]! + 2;
  let top = -90;
  for (let d = 300; d < 3300; d += 10) {
    const [x, z] = [p.x + Math.sin(heading) * d, p.z + Math.cos(heading) * d];
    const y = far.ground(x, z) + Math.max(0, far.trees(x, z));
    if (!Number.isNaN(y)) top = Math.max(top, Math.atan2(y - eye, d) / RAD);
  }
  return top;
}

for (const [name, s, az, angle] of [['Stor-Jangen', 220, 223, 3.15], ['Stor-Jangen baklänges', 1410, 57, 2.45]] as const) {
  const def = stageByName(name)!;
  const far = await loadFarLand(def);
  assert(far, `${name} has far land`);
  for (const [E, N, height] of SUMMITS) {
    const { x, z } = frame(E, N);
    let [top, tx, tz] = [-Infinity, 0, 0];
    for (let i = -300; i <= 300; i += 10) for (let j = -300; j <= 300; j += 10) if (far.ground(x + i, z + j) > top) [top, tx, tz] = [far.ground(x + i, z + j), x + i, z + j];
    assert(Math.hypot(tx - x, tz - z) < 80, `${name}: the summit is ${Math.hypot(tx - x, tz - z).toFixed(0)} m from its place`);
    assert(Math.abs(top + 192.55 - height) < 4, `${name}: the summit is ${(top + 192.55).toFixed(1)} m high, not ${height}`);
  }
  await loadGround(def.ground);
  const seen = skyline(new Stage(def), far, s, NORTH - az * RAD);
  assert(Math.abs(seen - angle) < 0.3, `${name}: the skyline from ${s} m is at ${seen.toFixed(2)} degrees, not ${angle}`);
  console.log(`${name}: summits in place, skyline at ${seen.toFixed(2)} degrees`);
}
{
  // Grinsbol's far shore, 45 and 60 degrees right of the road just after the start: 3.8 degrees by the 32 m heights and OpenStreetMap's forest.
  const def = stageByName('Grinsbol')!;
  const far = await loadFarLand(def);
  assert(far, 'Grinsbol has far land');
  await loadGround(def.ground);
  const stage = new Stage(def);
  const seen = [45, 60].map((right) => skyline(stage, far, 120, stage.poseAt(120).heading - right * RAD));
  assert(seen.every((a) => Math.abs(a - 3.8) < 0.8), `Grinsbol: the far shore is at ${seen.map((a) => a.toFixed(2))} degrees`);
  console.log(`Grinsbol: the far shore at ${seen.map((a) => a.toFixed(2)).join(' and ')} degrees`);
}
// Ridges 75 degrees to one side of the road (+ = right), with the forest on them: from the ground's own angle by the 32 m heights, 6.1, 2.1, 2.7 and 1.9 degrees.
for (const [name, s, right, low, high] of [['Önskanäs', 100, 75, 5.8, 9], ['Ämten', 1528, -75, 2, 3.5], ['Västerbäck', 1251, 60, 2.5, 4.5], ['Ytterkolksele', 3942, 75, 1.8, 3.6]] as const) {
  const def = stageByName(name)!;
  const far = await loadFarLand(def);
  assert(far, `${name} has far land`);
  await loadGround(def.ground);
  const stage = new Stage(def);
  const seen = skyline(stage, far, s, stage.poseAt(s).heading - right * RAD);
  assert(seen > low && seen < high, `${name}: the ridge is at ${seen.toFixed(2)} degrees`);
  console.log(`${name}: the ridge at ${seen.toFixed(2)} degrees`);
}
assert.equal(await loadFarLand(stageByName('Tybblenäs–Ramsjöhult')!), null, 'other stages have none');
{
  const def = stageByName('Grinsbol–Åsterud')!;
  const other = { ...def.ground![0]!, part: 'Botten' };
  assert.equal(await loadFarLand({ ...def, ground: [...def.ground!, other], legs: [...def.legs!, 'Botten'] }), null, 'nor a long stage with a part that has none');
}
// A long stage has the real land of all its parts, each in its place, without steps where they meet or holes that show from the road.
for (const [name, part, s, right] of [['Grinsbol–Åsterud', 'Grinsbol', 120, 45], ['Larssäter–Stor-Jangen', 'Stor-Jangen', 1350, 75], ['Södra Hulteby–Lungsund', 'Ämten', 1528, -75]] as const) {
  const [def, own] = [stageByName(name)!, stageByName(part)!];
  await Promise.all([loadGround(def.ground), loadGround(own.ground)]);
  const [stage, short] = [new Stage(def), new Stage(own)];
  const [far, ownFar] = [(await loadFarLand(def))!, (await loadFarLand(own))!];
  const at = def.ground!.find((g) => g.part === part)!;
  const p = short.poseAt(s);
  const here = stage.project(p.x + at.x, p.z + at.z);
  assert(here.d < 1, `${name}: ${s} m into ${part} is ${here.d.toFixed(1)} m off the road`);
  const angles = [skyline(short, ownFar, s, p.heading - right * RAD), skyline(stage, far, Math.round(here.s), p.heading - right * RAD)];
  assert(Math.abs(angles[0]! - angles[1]!) < 0.2, `${name}: the skyline is at ${angles[1]!.toFixed(2)} degrees, on ${part} at ${angles[0]!.toFixed(2)}`);
  let [rays, empty, hole, step] = [0, 0, 0, 0];
  for (let k = 0; k <= stage.finish; k += 100)
    for (let a = 0; a < 90; a++) {
      const [dx, dz] = [Math.sin(a * 4 * RAD), Math.cos(a * 4 * RAD)];
      const eye = stage.ys[k]! + 2.5;
      let [top, last, gap, seen] = [-90, NaN, false, false];
      for (let d = 300; d < 3200; d += 10) {
        const [x, z] = [stage.xs[k]! + dx * d, stage.zs[k]! + dz * d];
        const [y, trees] = [far.ground(x, z), far.trees(x, z)];
        if (Number.isNaN(y)) {
          // By another stretch of the road the ring is drawn instead (render/stage.ts).
          gap ||= seen && stage.project(x, z).d > 260;
          last = NaN;
          continue;
        }
        const angle = Math.atan2(y + 0.45 * Math.max(0, trees) - eye, d) / RAD;
        // Land that rises behind a gap has the sky showing under it.
        if (gap) hole = Math.max(hole, angle - top);
        if (trees >= 0) step = Math.max(step, Math.abs(y - last) || 0);
        [top, last, gap, seen] = [Math.max(top, angle), trees >= 0 ? y : NaN, false, true];
      }
      rays++;
      if (!seen) empty++;
    }
  console.log(`${name}: ${part}'s skyline at ${angles[1]!.toFixed(2)} degrees; ${empty} of ${rays} directions empty, largest hole ${hole.toFixed(2)} degrees, largest step ${step.toFixed(1)} m over 10 m`);
  assert.equal(empty, 0, `${name}: ${empty} directions without far land`);
  assert(hole < 0.2, `${name}: a hole of ${hole.toFixed(2)} degrees in the land`);
  assert(step < 10, `${name}: a step of ${step.toFixed(1)} m in the land`);
  buildFarLand(stage, far).traverse((o) => {
    if (o instanceof Mesh) for (const n of (o.geometry as BufferGeometry).getAttribute('position').array) if (!Number.isFinite(n)) assert.fail(`${name}: ${n} in the far land's geometry`);
  });
}
{
  // The wind turbines round Sälsjön (render/turbines.ts): the nearest 195 m left of the road at 3493 m by the map, and on the joined stage once each, in the same place.
  const def = stageByName('Sälsjön')!;
  const all = turbinesOf(def);
  assert.equal(all.length, 11, 'Sälsjön has its turbines');
  await loadGround(def.ground);
  const stage = new Stage(def);
  const near = all.find((t) => t.id === 11128332338)!;
  const p = stage.poseAt(3493);
  const left = (near.x - p.x) * Math.cos(p.heading) - (near.z - p.z) * Math.sin(p.heading);
  assert(Math.abs(left - 195) < 15 && Math.hypot(near.x - p.x, near.z - p.z) < 215, `the nearest turbine is ${left.toFixed(0)} m left of the road`);
  const joined = turbinesOf(stageByName('Sälsjön–Svartåna')!);
  assert.equal(new Set(joined.map((t) => t.id)).size, joined.length, 'each turbine once');
  const own = turbinesOf(stageByName('Baksjön')!);
  const [a, b] = [8534171821, 11128332338].map((id) => ({ whole: joined.find((t) => t.id === id)!, part: own.find((t) => t.id === id)! }));
  const [dx, dz] = [a!.whole.x - a!.part.x - b!.whole.x + b!.part.x, a!.whole.z - a!.part.z - b!.whole.z + b!.part.z];
  assert(Math.hypot(dx, dz) < 30, `the parts' turbines lie ${Math.hypot(dx, dz).toFixed(0)} m apart on the joined stage`);
  assert.equal(turbinesOf(stageByName('Grinsbol')!).length, 0, 'other stages have none');
  // Vännäsmasten, 454 m from Granlundsberget's road by the map.
  const [mast] = turbinesOf(stageByName('Granlundsberget')!);
  const reach = Math.min(...stageByName('Granlundsberget')!.points.map((q) => Math.hypot(q.x - mast!.x, q.z - mast!.z)));
  assert(mast!.hub === 323 && Math.abs(reach - 454) < 25, `the mast is ${reach.toFixed(0)} m from the road`);
  console.log(`Sälsjön: ${all.length} turbines, the nearest ${left.toFixed(0)} m left of the road`);
}
console.log('far land ok');
