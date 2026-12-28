/**
 * The far land (render/farLand.ts): its file decodes, a summit stands where the map has it in both directions of the stage,
 * and its skyline lies at the angle worked out from the laser heights (docs/geo-pilot.md). Run: npm run test:farland
 */
import assert from 'node:assert';
import { loadGround } from '../src/physics/loadGround';
import { Stage } from '../src/physics/stage';
import { stageByName } from '../src/physics/stages';
import { loadFarLand, type FarLand } from '../src/render/farLand';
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
