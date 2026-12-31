import type * as THREE from 'three/webgpu';
import { lite, upscale } from './quality';

/** The render resolution as a share of the screen's; 'auto' starts within a pixel budget, later from where it last was, and lowers it while the GPU can't keep up. */
export const RESOLUTIONS = ['auto', 1, 0.75, 0.5, 0.25] as const;
export type EffectTier = 'full' | 'balanced' | 'reduced';
type Resolution = (typeof RESOLUTIONS)[number];

const KEY = 'rally.resolution';
// Coarse steps through oversized Retina buffers, then about 10% per axis once road detail is at stake.
// Use the same ladder going up so a failed probe can return to exactly the previous resolution.
const SCALES = [1, 0.8, 0.64, 0.512, 0.46, 0.41, 0.37, 0.33, 0.30, 0.27, 0.25];
// Large desktop canvases keep the output at full size. Take smaller steps on either
// side of 64% and reduce secondary effects before shrinking the output.
const FIRST_PIXELS = 3_600_000;
const LARGE_EFFECTS_STEP = 0.56;
const LARGE_SCALES = [1, 0.9, 0.8, 0.72, 0.64, LARGE_EFFECTS_STEP, ...SCALES.slice(3)];
const largeDisplay = (pixels: number) => !lite && pixels > FIRST_PIXELS * 1.05;
const SLOW_GPU_MS = 14;
// A 60 Hz display can miss about four refreshes a second before we intervene.
const SLOW_FRAME_MS = 17.7;
const WINDOW_MS = 1200;
const CALM_WINDOWS = 5;
const CALM_GPU_MS = 13.5;
const CALM_FRAME_MS = 17.1;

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
  scales?: number[];
  scale: number;
  ceiling: number;
  calm: number;
  tried: boolean;
  retryIn?: number;
  probe?: { scale: number; gpu: number | null; frame: number; late: boolean };
  hold?: number;
}

/**
 * One measurement window's verdict. A slow one steps down; a run of calm ones steps back up, so a stall in the first
 * seconds (shader compiles, a heavy stretch) doesn't hold the resolution down for the whole session. A step up that falls
 * straight back to slow sets a temporary ceiling, shorter at low scales where lost detail is most visible.
 */
export function stepAuto(a: Auto, slow: boolean, calm: boolean, gpu: number | null = null, frame = 0, late = false) {
  const scales = a.scales ?? SCALES;
  if (a.retryIn && --a.retryIn === 0) a.ceiling = scales[0]!;
  const index = scales.indexOf(a.scale);
  const lower = scales[index + 1] ?? a.scale;
  const probe = a.probe;
  a.probe = undefined;
  if (slow) {
    // A long device span can include waiting for CPU submissions. If we
    // missed the deadline on the main thread in both windows, judge the
    // cut by actual frame delivery. Otherwise also credit GPU savings.
    const cpuBound = probe?.late && late && probe.scale <= 0.33;
    if (probe && frame >= probe.frame * 0.96 &&
        (cpuBound || (gpu !== null && probe.gpu !== null && gpu >= probe.gpu * 0.96))) {
      a.scale = probe.scale;
      a.hold = cpuBound ? 6 : 3;
      return;
    }
    a.calm = 0;
    if (a.hold) {
      a.hold--;
      return;
    }
    if (a.tried) {
      a.ceiling = lower;
      a.retryIn = lower <= 0.30 ? 12 : 30;
    } else if (lower < a.scale && ((gpu !== null && a.scale <= 0.37) || (late && a.scale <= 0.33))) {
      a.probe = { scale: a.scale, gpu, frame, late };
    }
    a.tried = false;
    a.scale = lower;
    return;
  }
  a.tried = false;
  a.hold = 0;
  // At low scales, test a single small step even when the GPU span
  // includes idle gaps and sits close to vsync. Keep the larger Retina
  // steps conservative. A missed probe still rolls back on the next window.
  const low = a.scale <= 0.30;
  const steady = low && !late && frame > 0 && frame < CALM_FRAME_MS && gpu !== null && gpu < CALM_FRAME_MS;
  a.calm = calm || steady ? a.calm + 1 : 0;
  const required = low && !late ? (calm ? 2 : 4) : CALM_WINDOWS;
  if (a.calm >= required && a.scale < a.ceiling - 1e-6) {
    a.scale = Math.min(a.ceiling, scales[index - 1]!);
    a.calm = 0;
    a.tried = true;
  }
}

// Keep headroom on high-DPI screens. The scene tops out at one pixel per
// CSS pixel, while the temporal upscaler can still output native resolution.
// Include the exact cap in both directions, even at fractional display scales.
function autoScales(full: number, ratio: number) {
  const cap = Math.min(1, 1 / ratio);
  const levels = largeDisplay(full) ? LARGE_SCALES : SCALES;
  return [cap, ...levels.filter((s) => s < cap - 1e-6)];
}

const MANAGED_KEY = 'rally.autoPixels';
// A known budget takes precedence, including one earned on a larger screen.
// Allow 5% for rounded pixel counts and small changes in the window size.
export function startScale(managed: number | null, full: number, scales = autoScales(full, 1)) {
  const budget = managed && managed > 0 && Number.isFinite(managed) ? managed : lite ? full : FIRST_PIXELS;
  return scales.find((s) => s * s * full <= budget * 1.05) ?? scales.at(-1)!;
}
const fullPixels = () => innerWidth * innerHeight * fullPixelRatio() ** 2;
function managed(): number | null {
  try {
    return Number(localStorage.getItem(MANAGED_KEY)) || null;
  } catch {
    return null;
  }
}
/** Called when 'auto' has moved. At full scale it could manage at least this screen, and maybe the larger one it knew before. */
function remember(scale: number) {
  const pixels = scale === 1 ? Math.max(managed() ?? 0, fullPixels()) : scale * scale * fullPixels();
  try {
    localStorage.setItem(MANAGED_KEY, String(Math.round(pixels)));
  } catch {
    // Private mode uses the first-use budget again.
  }
}

let chosen = read();
// The showroom owns the renderer in the garage, dealership and service tent. Keep the stage's learned budget intact.
let inShowroom = false;
export function setShowroomActive(active: boolean) {
  inShowroom = active;
}

/** What 'auto' has come down to in this page; each page load (after every stage) starts from what the last one came to. */
let auto: Auto = { scale: 1, ceiling: 1, calm: 0, tried: false };

export const resolution = () => chosen;
export const fullPixelRatio = () => Math.min(devicePixelRatio, lite ? 1.5 : 2);
export const autoScale = () => auto.scale;

/** The least share of the picture's side the scene is drawn at when it is upscaled. Smaller than that the picture shrinks too, or what runs at its full size would eat the gain. */
const LEAST_SCENE = 0.5;

/** How `share` of the screen's resolution is split: the picture's share of the screen, and the scene's share of the picture. */
export function splitShare(share: number, upscaled = upscale) {
  const picture = upscaled ? Math.max(share, Math.min(1, share / LEAST_SCENE)) : share;
  return { picture, scene: share / picture };
}

let sceneScale = 1;
const followers = new Set<(scale: number) => void>();
/** Calls `follow` with the scene's share of the picture's size, now and each time it changes. */
export function followSceneScale(follow: (scale: number) => void) {
  followers.add(follow);
  follow(sceneScale);
  return () => followers.delete(follow);
}
/** The share of the screen's full resolution the scene is drawn at. */
export const drawnShare = (renderer: THREE.WebGPURenderer) => (renderer.getPixelRatio() * sceneScale) / fullPixelRatio();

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
 * `fixed` (?dpr) overrides the setting. Returns the receiver for the shared GPU timer.
 */
export function watchResolution(renderer: THREE.WebGPURenderer, fixed: number | null, onSlow: () => void = () => {}) {
  let ratio = 0;
  let large = false;
  let cap = 1;
  let balanced = false;
  let retryEffects = 0;
  let fullTrial = false;
  const apply = () => {
    // Rebuild on a display change so probes and saved budgets cannot bypass the cap.
    if (fixed === null && ratio !== fullPixelRatio()) {
      ratio = fullPixelRatio();
      balanced = fullTrial = false;
      retryEffects = 0;
      const pixels = fullPixels();
      large = largeDisplay(pixels);
      const scales = autoScales(pixels, ratio);
      cap = scales[0]!;
      auto = { scales, scale: startScale(managed(), pixels, scales), ceiling: cap, calm: 0, tried: false };
    }
    const automatic = inShowroom && !lite ? 1 : auto.scale;
    const share = fixed !== null ? fixed / fullPixelRatio() : chosen === 'auto' ? automatic : chosen;
    const { picture, scene } = splitShare(share);
    const target = fullPixelRatio() * picture;
    if (renderer.getPixelRatio() !== target) renderer.setPixelRatio(target);
    if (sceneScale !== scene) {
      sceneScale = scene;
      for (const follow of followers) follow(scene);
    }
  };
  apply();
  // Reaching the CSS cap alone is no reason to cut shadows or reflections.
  const cutEffects = () => auto.scale < cap && auto.scale <= (large ? LARGE_EFFECTS_STEP : 0.512);
  const effectTier = (): EffectTier => {
    if (chosen !== 'auto' || fixed !== null || inShowroom) return 'full';
    return cutEffects() ? 'reduced' : balanced ? 'balanced' : 'full';
  };
  let share = drawnShare(renderer);
  let settleUntil = performance.now() + 1000;
  let prev = performance.now();
  let width = renderer.domElement.width;
  let height = renderer.domElement.height;
  let since = 0;
  let frames = 0;
  let gpu = 0;
  let gpuFrames = 0;
  let lateFrames = 0;
  let missed = 0;
  let drawing = false;
  let driving = false;
  let calls = renderer.info.render.calls;

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    apply();
    const dt = now - prev;
    prev = now;
    const canvas = renderer.domElement;
    // A rotating showroom car still needs the Windows GPU notice, but its frame rate
    // should never set the stage's resolution. Keep menu and driving windows separate.
    const rendered = renderer.info.render.calls !== calls;
    calls = renderer.info.render.calls;
    const changed = driving !== drawing;
    driving = drawing;
    drawing = false;
    if (changed || (!driving && !rendered) || canvas.width !== width || canvas.height !== height || document.hidden || drawnShare(renderer) !== share || dt > 250) {
      width = canvas.width;
      height = canvas.height;
      share = drawnShare(renderer);
      since = frames = gpu = gpuFrames = lateFrames = missed = 0;
      settleUntil = now + (changed ? 650 : 350);
      if (changed) {
        auto.calm = 0;
        auto.probe = undefined;
        auto.tried = false;
      }
      return;
    }
    if (now < settleUntil || dt <= 0) return;
    frames++;
    if (dt >= 25) missed++;
    since += Math.min(dt, 35);
    if (since < WINDOW_MS) return;
    const meanGpu = gpuFrames >= 2 ? gpu / gpuFrames : null;
    const meanFrame = since / frames;
    const { slow, calm } = resolutionPressure(meanFrame, meanGpu, large && !cutEffects() ? missed : 0);
    const late = lateFrames > frames / 2;
    since = frames = gpu = gpuFrames = lateFrames = missed = 0;
    if (driving && chosen === 'auto' && fixed === null) {
      const { scale } = auto;
      // Near 60 Hz, try cheaper postprocessing for one window before
      // sacrificing road detail. Large misses still go straight to fewer pixels.
      const canBalance = !lite && upscale;
      if (retryEffects) retryEffects--;
      if (canBalance && slow && !balanced && scale === cap && !late && meanFrame < 20) {
        balanced = true;
        auto.calm = 0;
        if (fullTrial) retryEffects = 30;
      } else {
        stepAuto(auto, slow, calm, meanGpu, meanFrame, late);
        if (canBalance && auto.scale < cap) balanced = true;
      }
      fullTrial = false;
      if (balanced && auto.scale === cap && auto.calm >= CALM_WINDOWS && !retryEffects) {
        balanced = false;
        fullTrial = true;
        auto.calm = 0;
      }
      if (auto.scale !== scale) remember(auto.scale);
    }
    if (slow && meanFrame > 22) onSlow();
  };
  requestAnimationFrame(tick);
  return {
    // Keep detail in the road ahead of distant shadows and reflections on large screens.
    // Overrides and manual settings keep full effects.
    effectTier,
    // At full quality and the Auto cap, probe only when the frame rate slips. A manual
    // resolution never needs probes. The diagnostic panel can still request them.
    needsTiming() {
      if (fixed !== null || chosen !== 'auto' || !driving || performance.now() < settleUntil) return false;
      return gpuFrames < 2 && (balanced || auto.scale < cap || since > frames * SLOW_FRAME_MS);
    },
    drawn(raf?: number) {
      drawing = true;
      // Include a delayed callback as well as work up to the last submit.
      // Count late frames rather than letting a single GC pause bias a window.
      if (raf !== undefined && raf >= settleUntil && performance.now() - raf > 16.7) lateFrames++;
    },
    sample(ms: number) {
      if (!driving || performance.now() < settleUntil) return;
      gpu += ms;
      gpuFrames++;
    },
  };
}

/** A slow display alone need not mean GPU pressure. Without timestamps, cautiously try the next scale. */
export function resolutionPressure(frame: number, gpu: number | null, missed = 0) {
  return {
    // A cluster of missed refreshes can hide in a good mean. Ignore isolated
    // stalls, fast high-refresh windows and misses with a confirmed fast GPU.
    slow: (frame > SLOW_FRAME_MS || (missed >= 3 && frame > CALM_FRAME_MS)) && (gpu === null || gpu > SLOW_GPU_MS),
    calm: frame < CALM_FRAME_MS && (gpu === null || gpu < CALM_GPU_MS),
  };
}
