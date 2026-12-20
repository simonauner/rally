import type * as THREE from 'three/webgpu';
import { lite } from './quality';

/** The render resolution as a share of the screen's; 'auto' starts at full and lowers it while the GPU can't keep up. */
export const RESOLUTIONS = ['auto', 1, 0.75, 0.5, 0.25] as const;
type Resolution = (typeof RESOLUTIONS)[number];

const KEY = 'rally.resolution';
/**
 * Steps 'auto' takes (each 64 % of the pixels), down to a quarter of the resolution: an integrated GPU with a 4K-sized
 * canvas still took 18 ms a frame at half, as a good part of its frame (about 8 ms) doesn't shrink with the pixels.
 */
const STEP = 0.8;
const MIN_SCALE = 0.25;
/** GPU time per frame above which a slow frame is the GPU's: most of a 60 Hz frame. */
const SLOW_GPU_MS = 14;
/** Frame time above which (under 45 fps) 'auto' steps down, if the GPU's timing doesn't put it on something else. */
const SLOW_FRAME_MS = 22;
/** How long each measurement runs before a verdict. */
const WINDOW_MS = 2000;
/** 'auto' steps back up after this many calm windows in a row (10 s), where a calm one has room to spare: frames under CALM_FRAME_MS and, where the GPU is timed, its time under CALM_GPU_MS. */
const CALM_WINDOWS = 5;
const CALM_GPU_MS = 7;
const CALM_FRAME_MS = 18;

function read(): Resolution {
  try {
    const v = localStorage.getItem(KEY);
    return RESOLUTIONS.find((r) => String(r) === v) ?? 'auto';
  } catch {
    return 'auto';
  }
}

/** What 'auto' has come to: its scale, the highest it may go back up to, calm windows so far, and whether its last move was a step up that has yet to hold. */
interface Auto {
  scale: number;
  ceiling: number;
  calm: number;
  tried: boolean;
}

/**
 * One measurement window's verdict. A slow one steps down; a run of calm ones steps back up, so a stall in the first
 * seconds (shader compiles, a heavy stretch) doesn't hold the resolution down for the whole session. A step up that falls
 * straight back to slow is not tried again: without GPU timing the frame rate says nothing of the room left, so it can only be tried.
 */
export function stepAuto(a: Auto, slow: boolean, calm: boolean) {
  if (slow) {
    if (a.tried) a.ceiling = a.scale * STEP;
    a.tried = false;
    a.calm = 0;
    a.scale = Math.max(MIN_SCALE, a.scale * STEP);
    return;
  }
  a.tried = false;
  a.calm = calm ? a.calm + 1 : 0;
  if (a.calm >= CALM_WINDOWS && a.scale < a.ceiling - 1e-6) {
    a.scale = Math.min(a.ceiling, a.scale / STEP);
    a.calm = 0;
    a.tried = true;
  }
}

let chosen = read();
/** What 'auto' has come down to in this page; it starts at full again with every page load. */
const auto: Auto = { scale: 1, ceiling: 1, calm: 0, tried: false };

export const resolution = () => chosen;
export const autoScale = () => auto.scale;

export function setResolution(r: Resolution) {
  chosen = r;
  try {
    localStorage.setItem(KEY, String(r));
  } catch {
    // Private mode: only applies to this page.
  }
}

/**
 * Keeps the renderer's pixel ratio at the chosen resolution (a change applies on the next frame) and measures each frame
 * the game draws. `onSlow` is called after every measurement that finds the GPU too slow, whatever the setting.
 * `fixed` (?dpr) overrides the setting. The renderer needs `trackTimestamp` for the GPU's own timing.
 */
export function watchResolution(renderer: THREE.WebGPURenderer, fixed: number | null, onSlow: () => void = () => {}) {
  const full = Math.min(devicePixelRatio, lite ? 1.5 : 2);
  const apply = () => renderer.setPixelRatio(fixed ?? full * (chosen === 'auto' ? auto.scale : chosen));
  apply();
  const timed = (renderer.backend as unknown as { trackTimestamp: boolean }).trackTimestamp;
  let prev = performance.now();
  let calls = renderer.info.render.calls;
  let since = 0;
  let frames = 0;
  let gpu = 0;
  let gpuFrames = 0;
  let resolving = false;

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    apply();
    const dt = now - prev;
    prev = now;
    const drawn = renderer.info.render.calls !== calls;
    calls = renderer.info.render.calls;
    // Only frames the game drew, and none after a stall (loading, shader compiles, a hidden tab).
    if (!drawn || dt > 250 || document.hidden) return;
    frames++;
    since += dt;
    if (timed && !resolving) {
      resolving = true;
      // The summed GPU time of the latest frame's passes, a frame or two later.
      void renderer.resolveTimestampsAsync().then((ms) => {
        resolving = false;
        if (ms && ms > 0 && ms < 1000) {
          gpu += ms;
          gpuFrames++;
        }
      });
    }
    if (since < WINDOW_MS) return;
    // shortcut: without GPU timing a slow CPU also lowers the resolution, which doesn't help it; fine while that's rare.
    // Slow frames are needed too: on Apple's GPUs the passes overlap, so the summed pass times of the dusk's bloom
    // (17 passes) said 32 ms while the frames kept up at 60 fps.
    const slow = since / frames > SLOW_FRAME_MS && (!gpuFrames || gpu / gpuFrames > SLOW_GPU_MS);
    const calm = since / frames < CALM_FRAME_MS && (!gpuFrames || gpu / gpuFrames < CALM_GPU_MS);
    since = frames = gpu = gpuFrames = 0;
    if (chosen === 'auto') stepAuto(auto, slow, calm);
    if (slow) onSlow();
  };
  requestAnimationFrame(tick);
}
