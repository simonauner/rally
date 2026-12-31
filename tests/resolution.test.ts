import assert from 'node:assert/strict';
import type { WebGPURenderer } from 'three/webgpu';
import { setShowroomActive, setResolution, autoScale, followSceneScale, splitShare, startScale, watchResolution, stepAuto, resolutionPressure } from '../src/resolution';

let now = 0;
let tick: FrameRequestCallback;
let dpr = 1;
let notices = 0;
let scene = 1;
const stored = new Map<string, string>();
const info = { render: { calls: 0 } };
const canvas = { width: 1920, height: 1080 };
Object.assign(globalThis, {
  requestAnimationFrame: (fn: FrameRequestCallback) => { tick = fn; },
  document: { hidden: false },
  devicePixelRatio: 1,
  innerWidth: 1920,
  innerHeight: 1080,
  localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
});
Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
const renderer = {
  domElement: canvas,
  info,
  getPixelRatio: () => dpr,
  setPixelRatio: (value: number) => { dpr = value; },
} as unknown as WebGPURenderer;
followSceneScale((scale) => { scene = scale; });
const monitor = watchResolution(renderer, null, () => { notices++; });
function run(frames: number, dt: number, gpu: number | null, driving = true, driver = monitor) {
  for (let i = 0; i < frames; i++) {
    now += dt;
    info.render.calls++;
    if (driving) driver.drawn();
    if (gpu !== null && i % 19 === 0) driver.sample(gpu);
    tick(now);
  }
}
run(120, 33, null, false);
assert.ok(notices > 0, 'a slow showroom can still trigger the GPU notice');
assert.equal(monitor.needsTiming(), false);
assert.equal(autoScale(), 1, 'a menu cannot lower the racing resolution');
run(145, 30, 8);
assert.equal(autoScale(), 1, 'slow CPU with a fast GPU');
let releasedScale = 0;
const unfollow = followSceneScale((scale) => { releasedScale = scale; });
unfollow();
run(55, 30, 26);
assert.equal(releasedScale, 1, 'a disposed showroom stops following scene size');
assert.equal(scene, 0.8, 'scale down after sustained GPU pressure');
assert.equal(dpr, 1, 'only the scene shrinks, not the picture');
assert.equal(Number(stored.get('rally.autoPixels')), Math.round(0.64 * 1920 * 1080), 'remember what it came to');
canvas.width = 1200;
run(30, 35, 29);
run(1, 2000, null);
run(30, 35, 29);
assert.equal(scene, 0.8, 'do not join samples across resizes and stalls');
run(1050, 16.7, 9);
assert.equal(scene, 1, 'recover scene detail first');
run(380, 16.7, 9);
assert.equal(monitor.needsTiming(), false, 'no GPU work needed at steady full resolution');
assert.equal(scene, 1, 'recover after calm driving');
assert.equal(Number(stored.get('rally.autoPixels')), 1920 * 1080);
const fixed = watchResolution(renderer, 1.25);
for (let i = 0; i < 140; i++) {
  fixed.drawn();
  tick!(now += 35);
}
assert.equal(fixed.needsTiming(), false);
assert.equal(dpr * scene, 1.25);
assert.equal(autoScale(), 1, 'a fixed benchmark cannot change auto');

// The next page starts where the last one ended, by pixels rather than by share when the screen is another.
const retina = 4608 * 2290;
assert.equal(startScale(null, retina), 0.56);
assert.equal(startScale(null, 3840 * 2160), 0.64);
assert.equal(startScale(null, 2560 * 1440), 1);
assert.equal(startScale(null, 1920 * 1080), 1);
assert.equal(startScale(Infinity, retina), 0.56);
assert.equal(startScale(-1, retina), 0.56);
assert.equal(startScale(retina, retina), 1, 'a proven budget can exceed the first-use budget');
assert.equal(startScale(0.64 ** 2 * retina, retina), 0.64);
for (const scale of [1, 0.8, 0.512, 0.25]) assert.equal(startScale(Math.round(scale * scale * 1e7), 1e7), scale);
assert.equal(startScale(0.512 ** 2 * 1e7, 2e6), 1, 'a small screen is not held down by a large one');
assert.equal(startScale(6e6, 1e7), 0.72);
assert.equal(startScale(1e4, 1e7), 0.25);
stored.set('rally.autoPixels', String(0.512 ** 2 * 1920 * 1080));
watchResolution(renderer, null);
assert.equal(autoScale(), 0.512);
assert.equal(scene, 0.512, 'the first frame is already drawn at it');

// Upscaled, the picture keeps the screen's size down to half, and the scene never goes under half the picture.
for (const share of [1, 0.75, 0.5]) assert.deepEqual(splitShare(share, true), { picture: 1, scene: share });
assert.deepEqual(splitShare(0.25, true), { picture: 0.5, scene: 0.5 });
assert.deepEqual(splitShare(1.5, true), { picture: 1.5, scene: 1 });
for (const share of [1, 0.75, 0.25]) assert.deepEqual(splitShare(share, false), { picture: share, scene: 1 });

const state = { scale: 0.512, ceiling: 1, calm: 0, tried: false };
assert.ok(resolutionPressure(18, 16).slow);
assert.ok(!resolutionPressure(16.7, 18).slow);
for (const target of [0.46, 0.41, 0.37, 0.33]) {
  stepAuto(state, true, false, 20, 23);
  assert.equal(state.scale, target);
}
stepAuto(state, true, false, 20, 19);
assert.equal(state.scale, 0.30, 'keep improvements in frame time even if a GPU sample is noisy');
assert.equal(fixed.effectTier(), 'full');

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

// High-DPI Auto keeps the full output at its cap, even with an old full-resolution budget.
stored.clear();
Object.assign(globalThis, { innerWidth: 2304, innerHeight: 1145, devicePixelRatio: 2 });
stored.set('rally.autoPixels', String(retina));
const retinaMonitor = watchResolution(renderer, null);
assert.equal(scene, 0.5);
assert.equal(dpr, 2);
assert.equal(retinaMonitor.effectTier(), 'full');
assert.equal(resolutionPressure(17.4, 16, 3).slow, true);
assert.equal(resolutionPressure(17.4, 8, 3).slow, false);
assert.equal(resolutionPressure(17.4, 16, 1).slow, false);
assert.equal(resolutionPressure(12, 16, 3).slow, false);
run(410, 16.67, 10, true, retinaMonitor);
assert.equal(scene, 0.5, 'calm driving stays at CSS resolution');
assert.equal(retinaMonitor.needsTiming(), false);
run(70, 19, 17, true, retinaMonitor);
assert.equal(autoScale(), 0.5, 'keep CSS resolution while trying cheaper postprocessing');
assert.equal(retinaMonitor.effectTier(), 'balanced');
assert.equal(Number(stored.get('rally.autoPixels')), retina, 'the effects trial must not lower the learned pixel budget');
setResolution(0.75);
assert.equal(retinaMonitor.effectTier(), 'full');
setResolution('auto');
run(64, 19, 17, true, retinaMonitor);
assert.equal(autoScale(), 0.46, 'still scale down under pressure');
assert.equal(retinaMonitor.effectTier(), 'reduced');
assert.equal(Number(stored.get('rally.autoPixels')), Math.round(retina * 0.46 ** 2));
run(450, 16.67, 10, true, retinaMonitor);
assert.equal(retinaMonitor.effectTier(), 'balanced', 'restore resolution before expensive effects');
run(380, 16.67, 10, true, retinaMonitor);
assert.equal(autoScale(), 0.5);
assert.equal(retinaMonitor.effectTier(), 'full');

setShowroomActive(true);
run(150, 30, 25, false, retinaMonitor);
assert.equal(dpr * scene, 2, 'show cars at native resolution in the garage, dealership and service tent');
assert.equal(autoScale(), 0.5, 'keep the driving budget');
setResolution(0.75);
run(1, 16, null, false, retinaMonitor);
assert.equal(dpr * scene, 1.5, 'respect manual resolution in the showroom');
setResolution('auto');
setShowroomActive(false);
run(1, 16, null, true, retinaMonitor);
assert.equal(dpr * scene, 1, 'restore driving resolution after closing the room');

setResolution(1);
run(150, 30, 25, true, retinaMonitor);
assert.equal(dpr * scene, 2, 'manual 100% keeps native Retina resolution');
setResolution(0.75);
run(1, 16, null, true, retinaMonitor);
assert.equal(dpr * scene, 1.5);
setResolution('auto');
run(1, 16, null, true, retinaMonitor);
assert.equal(dpr * scene, 1);
stored.clear();
for (const ratio of [1.5, 1.25, 1, 2]) {
  Object.assign(globalThis, { devicePixelRatio: ratio });
  run(900, 16.67, 10, true, retinaMonitor);
  assert.equal(dpr, ratio);
  assert.equal(dpr * scene, 1, 'respect CSS cap when moving between displays');
}

// A failed full-quality probe should not cause repeated transitions every six seconds.
stored.clear();
const trial = watchResolution(renderer, null);
run(110, 19, null, true, trial);
assert.equal(trial.effectTier(), 'balanced');
run(350, 16.67, 10, true, trial);
assert.equal(trial.effectTier(), 'full');
run(65, 19, 17, true, trial);
assert.equal(trial.effectTier(), 'balanced');
run(500, 16.67, 10, true, trial);
assert.equal(trial.effectTier(), 'balanced');
run(1800, 16.67, 10, true, trial);
assert.equal(trial.effectTier(), 'full');
assert.equal(autoScale(), 0.5);
console.log('Resolution monitoring tests passed');
