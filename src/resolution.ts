import type * as THREE from 'three/webgpu';
import { lite } from './quality';

/** The render resolution as a share of the screen's; 'auto' starts at full and lowers it while the GPU can't keep up. */
export const RESOLUTIONS = ['auto', 1, 0.75, 0.5, 0.25] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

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

function read(): Resolution {
  try {
    const v = localStorage.getItem(KEY);
    return RESOLUTIONS.find((r) => String(r) === v) ?? 'auto';
  } catch {
    return 'auto';
  }
}

let chosen = read();
/** What 'auto' has come down to in this page; it starts at full again with every page load. */
let auto = 1;

export const resolution = () => chosen;
export const autoScale = () => auto;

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
  const apply = () => renderer.setPixelRatio(fixed ?? full * (chosen === 'auto' ? auto : chosen));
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
    since = frames = gpu = gpuFrames = 0;
    if (!slow) return;
    if (chosen === 'auto') auto = Math.max(MIN_SCALE, auto * STEP);
    onSlow();
  };
  requestAnimationFrame(tick);
}
