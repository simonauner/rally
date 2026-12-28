import type * as THREE from 'three/webgpu';
import { lite } from './quality';

/** The render resolution as a share of the screen's; 'auto' starts at full and lowers it while the GPU can't keep up. */
export const RESOLUTIONS = ['auto', 1, 0.75, 0.5, 0.25] as const;
type Resolution = (typeof RESOLUTIONS)[number];

const KEY = 'rally.resolution';
// Coarse steps through oversized Retina buffers, then about 10% per axis once road detail is at stake.
// Use the same ladder going up so a failed probe can return to exactly the previous resolution.
const SCALES = [1, 0.8, 0.64, 0.512, 0.46, 0.41, 0.37, 0.33, 0.30, 0.27, 0.25];
const SLOW_GPU_MS = 14;
// A 60 Hz display can miss about four refreshes a second before we intervene.
const SLOW_FRAME_MS = 17.7;
const WINDOW_MS = 1200;
const CALM_WINDOWS = 5;
const CALM_GPU_MS = 13.5;
const CALM_FRAME_MS = 17.1;
/** On phones and tablets auto stops here: with their 1.5 pixels per screen point it is already three quarters of one, and below that the road can't be read. */
const FLOOR = lite ? 0.5 : 0.25;
/** Where the GPU's time says nothing (stepAuto): a cut to about a quarter of the pixels that gains nothing shows that the pixels aren't what is slow. */
const FRUITLESS = 0.52;
/** Windows (a minute) before fewer pixels are tried again after that, doubled each time it happens. */
const FRUITLESS_HOLD = 50;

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
  retryIn?: number;
  probe?: { scale: number; gpu: number | null; frame: number; late: boolean };
  hold?: number;
  /** The lowest scale it may come to; a quarter if left out. */
  floor?: number;
  /** Where the GPU's time says nothing: the scale and frame time that lower scales have to beat, and how many times none has. */
  blind?: { scale: number; frame: number };
  fruitless?: number;
}

/**
 * One measurement window's verdict. A slow one steps down; a run of calm ones steps back up, so a stall in the first
 * seconds (shader compiles, a heavy stretch) doesn't hold the resolution down for the whole session. A step up that falls
 * straight back to slow sets a temporary ceiling, shorter at low scales where lost detail is most visible.
 *
 * A slow frame says nothing about why where the GPU can't be timed: a busy CPU, or a display held at 30 Hz to save power,
 * looks the same. Nor does the GPU's time where the main thread is late, as it includes waiting for it: a Pixel 8 Pro went
 * down to 30 % and was no faster for it (docs/mobile.md). So the cuts are then a trial: when a quarter of the pixels are no
 * faster, or there is no lower step, it goes back to where it was and stays there a while. One step alone isn't enough to
 * tell, as the frame time moves in whole refreshes of the display.
 */
export function stepAuto(a: Auto, slow: boolean, calm: boolean, gpu: number | null = null, frame = 0, late = false) {
  if (a.retryIn && --a.retryIn === 0) a.ceiling = 1;
  const index = SCALES.indexOf(a.scale);
  const step = SCALES[index + 1];
  const lower = step !== undefined && step >= (a.floor ?? 0.25) ? step : a.scale;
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
    // The low scales on a late main thread have a trial of their own, one step at a time (below).
    if ((gpu === null || late) && frame > 0 && !a.tried && !(late && a.scale <= 0.33)) {
      if (!a.blind || frame < a.blind.frame * 0.96) a.blind = { scale: a.scale, frame };
      else if (a.scale <= a.blind.scale * FRUITLESS || lower === a.scale) {
        a.scale = a.blind.scale;
        a.blind = undefined;
        a.hold = FRUITLESS_HOLD * 2 ** Math.min(4, a.fruitless ?? 0);
        a.fruitless = (a.fruitless ?? 0) + 1;
        return;
      }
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
  a.blind = undefined;
  // At low scales, test a single small step even when the GPU span
  // includes idle gaps and sits close to vsync. Keep the larger Retina
  // steps conservative. A missed probe still rolls back on the next window.
  const low = a.scale <= 0.30;
  const steady = low && !late && frame > 0 && frame < CALM_FRAME_MS && gpu !== null && gpu < CALM_FRAME_MS;
  a.calm = calm || steady ? a.calm + 1 : 0;
  const required = low && !late ? (calm ? 2 : 4) : CALM_WINDOWS;
  if (a.calm >= required && a.scale < a.ceiling - 1e-6) {
    a.scale = Math.min(a.ceiling, SCALES[index - 1]!);
    a.calm = 0;
    a.tried = true;
  }
}

let chosen = read();
/** What 'auto' has come down to in this page; it starts at full again with every page load. */
const auto: Auto = { scale: 1, ceiling: 1, calm: 0, tried: false, floor: FLOOR };

export const resolution = () => chosen;
export const fullPixelRatio = () => Math.min(devicePixelRatio, lite ? 1.5 : 2);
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
 * `fixed` (?dpr) overrides the setting. Returns the receiver for the shared GPU timer.
 */
export function watchResolution(renderer: THREE.WebGPURenderer, dpr: number | null, onSlow: () => void = () => {}) {
  let fixed = dpr;
  const apply = () => {
    const target = fixed ?? fullPixelRatio() * (chosen === 'auto' ? auto.scale : chosen);
    if (renderer.getPixelRatio() !== target) renderer.setPixelRatio(target);
  };
  apply();
  let ratio = renderer.getPixelRatio();
  let settleUntil = performance.now() + 1000;
  let prev = performance.now();
  let width = renderer.domElement.width;
  let height = renderer.domElement.height;
  let since = 0;
  let frames = 0;
  let gpu = 0;
  let gpuFrames = 0;
  let lateFrames = 0;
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
    if (changed || (!driving && !rendered) || canvas.width !== width || canvas.height !== height || document.hidden || renderer.getPixelRatio() !== ratio || dt > 250) {
      width = canvas.width;
      height = canvas.height;
      ratio = renderer.getPixelRatio();
      since = frames = gpu = gpuFrames = lateFrames = 0;
      settleUntil = now + (changed ? 650 : 350);
      if (changed) {
        auto.calm = 0;
        auto.probe = undefined;
        auto.blind = undefined;
        auto.tried = false;
      }
      return;
    }
    if (now < settleUntil || dt <= 0) return;
    frames++;
    since += Math.min(dt, 35);
    if (since < WINDOW_MS) return;
    const meanGpu = gpuFrames >= 2 ? gpu / gpuFrames : null;
    const meanFrame = since / frames;
    const { slow, calm } = resolutionPressure(meanFrame, meanGpu);
    const late = lateFrames > frames / 2;
    since = frames = gpu = gpuFrames = lateFrames = 0;
    if (driving && chosen === 'auto' && fixed === null) stepAuto(auto, slow, calm, meanGpu, meanFrame, late);
    if (slow && meanFrame > 22) onSlow();
  };
  requestAnimationFrame(tick);
  return {
    /** Holds the picture at a share of full, whatever the setting, for the measuring run (benchmark.ts). */
    hold(scale: number) {
      fixed = fullPixelRatio() * scale;
    },
    // Reduce secondary work only after repeated pressure, on phones and tablets already at the first cut. Overrides and manual settings keep full effects.
    reducedEffects: () => chosen === 'auto' && fixed === null && auto.scale <= (lite ? 0.8 : 0.512),
    // At full scale only need timestamps when the frame rate is slipping. A manual
    // resolution never needs probes. The diagnostic panel can still request them.
    needsTiming() {
      if (fixed !== null || chosen !== 'auto' || !driving || performance.now() < settleUntil) return false;
      return gpuFrames < 2 && (auto.scale < 1 || since > frames * SLOW_FRAME_MS);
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
export function resolutionPressure(frame: number, gpu: number | null) {
  return {
    slow: frame > SLOW_FRAME_MS && (gpu === null || gpu > SLOW_GPU_MS),
    calm: frame < CALM_FRAME_MS && (gpu === null || gpu < CALM_GPU_MS),
  };
}
