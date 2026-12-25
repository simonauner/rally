import assert from 'node:assert/strict';
import { DataUtils } from 'three';
import { fogLayer } from '../src/physics/weather';
import { fogField } from '../src/render/fogBanks';

// A one-metre road across a hollow, with a bank rising to its right.
const xs = Float64Array.from({ length: 901 }, (_, i) => i - 450);
const zs = new Float64Array(xs.length);
const heightAt = (x: number, z: number) => 100 + Math.min(12, Math.abs(x) / 10) + z / 4;
const ys = xs.map(x => heightAt(x, 0));
const layer = fogLayer(ys, 0.3);
const field = fogField({ xs, ys, zs, heightAt }, layer);
const sample = (x: number, z: number) => {
  const i = Math.floor((x - field.x) / field.step);
  const j = Math.floor((z - field.z) / field.step);
  const k = (j * field.w + i) * 4;
  return Array.from(field.data.subarray(k, k + 4), DataUtils.fromHalfFloat);
};
const [road, top, mist, bank] = sample(0, 0);
assert.equal(road, 100);
assert.ok(top! > road!);
assert.equal(mist, 1);
assert.equal(bank, 1);
const [hillside, sameTop] = sample(0, 12);
assert.equal(hillside, 103);
assert.equal(sameTop, top);
const [crest, lower] = sample(144, 0);
assert.ok(crest! > lower!);
assert.equal(sample(0, 60)[2], 0);
assert.equal(sample(0, 96)[3], 0);
assert.equal(sample(-450, 0)[3], 1);
assert.equal(sample(450, 0)[3], 1);
console.log('Fog banks stay in hollows, ground mist follows terrain and both fade before the map boundary.');
