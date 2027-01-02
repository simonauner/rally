// How much of the sky the forest hides (render/skyLight.ts): all of it seen on open ground, little deep in a dense forest, more on a road through it.
import assert from 'node:assert/strict';
import { DataUtils } from 'three/webgpu';
import { LIGHTS, stageLight } from '../src/render/lighting';
import { SkyLight, skyMap, type SkyTree } from '../src/render/skyLight';

const trees: SkyTree[] = [];
for (let x = -100; x <= 100; x += 3) for (let z = -100; z <= 100; z += 3) if (Math.abs(x) > 6) trees.push({ x, y: 50, z, scale: 1, height: 18 });
const { x0, z0, nx, data } = skyMap(trees);
const at = (x: number, z: number) => data.subarray((Math.round((z - z0) / 4) * nx + Math.round((x - x0) / 4)) * 4).subarray(0, 4);
const [forest, road, open] = [at(50, 0), at(0, 0), at(150, 0)];
console.log(`sky seen: forest ${forest[0]!.toFixed(2)}, road ${road[0]!.toFixed(2)}, open ground ${open[0]!.toFixed(2)}`);
assert(forest[0]! < 0.25);
assert(road[0]! > forest[0]! + 0.2 && road[0]! < 0.9);
assert(open[0]! > 0.98);
assert(Math.abs(road[1]! - 50) < 0.01 && Math.abs(road[2]! - 68) < 0.01);

// The open side of the road lights both forest edges, but contributes little at the centre.
const left = at(-7, 0)[3]!;
const right = at(7, 0)[3]!;
assert(Math.min(left, right) > Math.max(road[3]!, forest[3]!, open[3]!) + 0.05);

// Exposure uses the original road order, even after computing the stage-wide median.
const light = new SkyLight();
assert.equal(light.roadSky(0), 1);
const xs = Array.from({ length: 60 }, (_, i) => i < 20 ? 0 : i < 40 ? 50 : 200);
light.shadeBy(trees, { xs, zs: xs.map(() => 0) });
assert.equal(light.roadSky(-1), road[0]);
assert.equal(light.roadSky(30), forest[0]);
assert.equal(light.roadSky(xs.length), 1);
assert(light.roadSky(40) > forest[0]! && light.roadSky(40) < 1);

// Clear daylight changes only the baked lighting. Metering and the open field
// should match the ordinary map, while the shaded interior gets less light.
const day = new SkyLight();
day.shadeBy(trees, { xs, zs: xs.map(() => 0) }, true);
assert.equal(day.gain.value, light.gain.value);
for (const s of [0, 20, 30, 40, 55]) assert.equal(day.roadSky(s), light.roadSky(s));
const texel = (sky: SkyLight, x: number, channel = 0) => {
  const { data: half } = sky.map.value.image as { data: Uint16Array };
  return DataUtils.fromHalfFloat(half[at(x, 0).byteOffset / data.BYTES_PER_ELEMENT + channel]!);
};
assert(texel(day, 50) < texel(light, 50));
assert.equal(texel(day, 150), texel(light, 150));
assert(texel(day, 7) > texel(light, 7));

// Changing the sun's azimuth swaps which edge gets the extra fill.
// The opening to the right of a tree at -7 is lit by a sun in +X.
const fromPositiveX = new SkyLight(), fromNegativeX = new SkyLight();
const roadPoints = { xs, zs: xs.map(() => 0) };
fromPositiveX.shadeBy(trees, roadPoints, true, [1, 0.6, 0]);
fromNegativeX.shadeBy(trees, roadPoints, true, [-1, 0.6, 0]);
assert(texel(fromPositiveX, -7) > texel(fromNegativeX, -7));
assert(texel(fromPositiveX, 7) < texel(fromNegativeX, 7));
assert.equal(texel(fromPositiveX, 150), texel(fromNegativeX, 150));
assert.equal(fromPositiveX.roadSky(0), fromNegativeX.roadSky(0));
assert.equal(fromPositiveX.gain.value, fromNegativeX.gain.value);
// The signed tint fades away on open ground and is disabled in winter.
assert(texel(fromPositiveX, -7, 3) > 0);
assert(texel(fromPositiveX, 50, 3) < 0);
assert.equal(texel(fromPositiveX, 150, 3), 0);
const ordinary = new SkyLight();
ordinary.shadeBy(trees, roadPoints, false, [1, 0.6, 0]);
for (const x of [-7, 0, 7, 50, 150]) {
  assert.equal(texel(ordinary, x, 3), 0);
  assert.equal(texel(ordinary, x), texel(light, x));
}

// Sun position belongs to the road, independent of direction, wetness and visibility.
const roadDay = stageLight({ name: 'Lindås' }, 'clear', 'tallmoklassikern');
const reverse = stageLight({ name: 'Lindås baklänges' }, 'clear', 'tallmoklassikern');
assert.deepEqual(roadDay, reverse);
const clearing = stageLight({ name: 'Lindås' }, 'wetClear', 'tallmoklassikern');
assert.deepEqual(clearing.sunOffset, roadDay.sunOffset);
assert(clearing.hemi[2] > roadDay.hemi[2] && clearing.sun[1] < roadDay.sun[1]);
assert.notDeepEqual(roadDay.sunOffset, stageLight({ name: 'Ämten' }, 'clear', 'tallmoklassikern').sunOffset);
const winter = stageLight({ name: 'Rickleån', winter: true }, 'clear', 'forsrallyt');
assert(winter.sunOffset[1] < stageLight({ name: 'Grinsbol' }, 'clear').sunOffset[1]);
assert(winter.hemi[1] !== roadDay.hemi[1]);
assert(winter.fog[0] < roadDay.fog[0] && winter.fog[1] < roadDay.fog[1]);
assert.deepEqual(stageLight({ name: 'Rickleån', winter: true }, 'snowfall').fog, LIGHTS.day.fog);
for (const light of ['dawn', 'dusk', 'night'] as const) {
  assert.deepEqual(stageLight({ name: 'Rickleån', winter: true, light }, 'clear', 'forsrallyt'), LIGHTS[light]);
}
