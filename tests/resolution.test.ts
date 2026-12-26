import assert from 'node:assert/strict';
import type { WebGPURenderer } from 'three/webgpu';
import { autoScale, watchResolution, stepAuto, resolutionPressure } from '../src/resolution';

let now = 0;
let tick: FrameRequestCallback;
let dpr = 1;
let notices = 0;
const info = { render: { calls: 0 } };
const canvas = { width: 1920, height: 1080 };
Object.assign(globalThis, {
  requestAnimationFrame: (fn: FrameRequestCallback) => { tick = fn; },
  document: { hidden: false },
  devicePixelRatio: 2,
});
Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
const renderer = {
  domElement: canvas,
  info,
  getPixelRatio: () => dpr,
  setPixelRatio: (value: number) => { dpr = value; },
} as unknown as WebGPURenderer;
const monitor = watchResolution(renderer, null, () => { notices++; });
function run(frames: number, dt: number, gpu: number | null, driving = true) {
  for (let i = 0; i < frames; i++) {
    now += dt;
    info.render.calls++;
    if (driving) monitor.drawn();
    if (gpu !== null && i % 19 === 0) monitor.sample(gpu);
    tick(now);
  }
}
run(120, 33, null, false);
assert.ok(notices > 0, 'a slow showroom can still trigger the GPU notice');
assert.equal(monitor.needsTiming(), false);
assert.equal(autoScale(), 1, 'a menu cannot lower the racing resolution');
run(145, 30, 8);
assert.equal(autoScale(), 1, 'slow CPU with a fast GPU');
run(55, 30, 26);
assert.equal(dpr, 1.6, 'scale down after sustained GPU pressure');
canvas.width = 1200;
run(30, 35, 29);
run(1, 2000, null);
run(30, 35, 29);
assert.equal(dpr, 1.6, 'do not join samples across resizes and stalls');
run(1050, 16.7, 9);
assert.equal(monitor.needsTiming(), false, 'no GPU work needed at steady full resolution');
assert.equal(dpr, 2, 'recover after calm driving');
const fixed = watchResolution(renderer, 1.25);
for (let i = 0; i < 140; i++) {
  fixed.drawn();
  tick!(now += 35);
}
assert.equal(fixed.needsTiming(), false);
assert.equal(dpr, 1.25);
assert.equal(autoScale(), 1, 'a fixed benchmark cannot change auto');

const state = { scale: 0.512, ceiling: 1, calm: 0, tried: false };
assert.ok(resolutionPressure(18, 16).slow);
assert.ok(!resolutionPressure(16.7, 18).slow);
for (const target of [0.46, 0.41, 0.37, 0.33]) {
  stepAuto(state, true, false, 20, 23);
  assert.equal(state.scale, target);
}
stepAuto(state, true, false, 20, 19);
assert.equal(state.scale, 0.30, 'keep improvements in frame time even if a GPU sample is noisy');
assert.equal(fixed.reducedEffects(), false);
console.log('Resolution monitoring tests passed');
