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

// The device span includes gaps between submissions. When the main thread
// also misses vsync, a shorter GPU span alone need not mean smoother frames.
for (const gpu of [24, null]) {
  const busy = { scale: 0.33, ceiling: 1, calm: 0, tried: false };
  stepAuto(busy, true, false, gpu, 30, true);
  assert.equal(busy.scale, 0.30);
  stepAuto(busy, true, false, gpu === null ? null : 19, 30, true);
  assert.equal(busy.scale, 0.33, 'restore an ineffective cut during CPU pressure');
  for (let i = 0; i < 6; i++) stepAuto(busy, true, false, gpu, 30, true);
  assert.equal(busy.scale, 0.33, 'hold detail rather than probing every window');
  stepAuto(busy, true, false, gpu, 30, true);
  stepAuto(busy, true, false, gpu, 23, true);
  assert.equal(busy.scale, 0.27, 'keep cutting when fewer pixels improve delivery');
}

const large = { scale: 0.512, ceiling: 1, calm: 0, tried: false };
stepAuto(large, true, false, 29, 30, true);
stepAuto(large, true, false, 28, 30, true);
assert.equal(large.scale, 0.41, 'late submissions cannot stall reductions at large buffer sizes');

const recovering = { scale: 0.25, ceiling: 1, calm: 0, tried: false };
const stable = (n: number, gpu: number) => {
  for (let i = 0; i < n; i++) stepAuto(recovering, false, resolutionPressure(16.7, gpu).calm, gpu, 16.7);
};
stable(6, 18);
assert.equal(recovering.scale, 0.25, 'no speculative increase with high device times');
for (let i = 0; i < 4; i++) stepAuto(recovering, false, false, 16.8, 16.7, true);
assert.equal(recovering.scale, 0.25, 'avoid speculative probes when submissions are late');
stable(4, 16.8);
assert.equal(recovering.scale, 0.27, 'probe after sustained 60 fps near the floor');
stepAuto(recovering, true, false, 21, 21);
assert.equal(recovering.scale, 0.25, 'roll back a failed increase');
stable(11, 11);
assert.equal(recovering.scale, 0.25, 'cool down after a failed increase');
stable(1, 11);
assert.equal(recovering.scale, 0.27);
stable(2, 11);
assert.equal(recovering.scale, 0.30, 'recover faster when there is clear headroom');
stable(2, 11);
assert.equal(recovering.scale, 0.33);
stable(4, 16.8);
assert.equal(recovering.scale, 0.33, 'stay conservative at higher scales');

// Where the GPU's time says nothing, cuts that gain nothing are taken back. First a display held at 30 Hz with an idle GPU,
// then the figures from a Pixel 8 Pro: 33 ms on the main thread, and a GPU time that includes waiting for it.
for (const [gpu, frame, late] of [[null, 33.3, false], [39.3, 35.2, true]] as const) {
  const idle: Parameters<typeof stepAuto>[0] = { scale: 1, ceiling: 1, calm: 0, tried: false };
  const seen: number[] = [];
  for (let i = 0; i < 200; i++) {
    stepAuto(idle, true, false, gpu, frame, late);
    seen.push(idle.scale);
  }
  assert.equal(Math.min(...seen), 0.512, 'fewer pixels are tried, down to a quarter of them');
  assert.ok(seen.filter((s) => s === 1).length > 185, 'and full resolution is kept nearly all the time');
}

// A GPU that is short of time gets its cuts all the same, though the frame time moves in whole refreshes of the display.
const blind: Parameters<typeof stepAuto>[0] = { scale: 1, ceiling: 1, calm: 0, tried: false };
for (let i = 0; i < 3; i++) stepAuto(blind, true, false, null, blind.scale > 0.6 ? 33.3 : 25);
assert.equal(blind.scale, 0.512);
for (let i = 0; i < 30; i++) stepAuto(blind, blind.scale > 0.42, false, null, blind.scale > 0.42 ? 25 : 16.9);
assert.equal(blind.scale, 0.41, 'keep cutting while it helps');

// Phones and tablets stop at half.
const phone: Parameters<typeof stepAuto>[0] = { scale: 1, ceiling: 1, calm: 0, tried: false, floor: 0.5 };
for (let i = 0; i < 20; i++) stepAuto(phone, true, false, 30, 60 * phone.scale);
assert.equal(phone.scale, 0.512, 'never under the floor');

fixed.hold(0.5);
tick!(now += 16.7);
assert.equal(dpr, 1, 'the measuring run holds a share of full');
assert.equal(fixed.reducedEffects(), false);
console.log('Resolution monitoring tests passed');
