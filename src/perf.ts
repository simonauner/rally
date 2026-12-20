import type * as THREE from 'three/webgpu';
import { t } from './i18n';

interface Backend {
  isWebGPUBackend?: boolean;
  /** False if the renderer was created without `trackTimestamp`, or the GPU can't time its passes. */
  trackTimestamp: boolean;
  device?: { adapterInfo?: { vendor: string; architecture: string; description: string; isFallbackAdapter?: boolean } };
}

/**
 * `?perf` in the address, or F1 in the game: a panel with which GPU the browser picked and where each frame's time goes, to find the
 * bottleneck on a slow computer. Updated once a second while driving; a click copies its text.
 * The GPU time needs a renderer created with `trackTimestamp`.
 */
export function perfPanel(renderer: THREE.WebGPURenderer) {
  const el = document.createElement('pre');
  el.style.cssText =
    'position:fixed;top:0;left:0;z-index:2001;margin:0;padding:6px 8px;max-width:70ch;white-space:pre-wrap;background:#000c;color:#9f9;font:12px/1.35 monospace;cursor:copy';
  el.title = t('Klicka för att kopiera', 'Click to copy');
  el.onclick = () => void navigator.clipboard.writeText(el.textContent ?? '');
  document.body.append(el);

  const backend = renderer.backend as unknown as Backend;
  const info = backend.device?.adapterInfo;
  // WebGPU hides the card's model in most browsers; WebGL names it, and nearly always runs on the same card.
  const gl = document.createElement('canvas').getContext('webgl');
  const ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const about = [
    `${backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2'} · ${info ? `${info.vendor} ${info.architecture} ${info.description}`.trim() : '?'}${info?.isFallbackAdapter ? ` · ${t('MJUKVARURENDERING', 'SOFTWARE RENDERING')}` : ''}`,
    `WebGL: ${gl ? gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : '?'}`,
    `${navigator.userAgent} · ${navigator.hardwareConcurrency} ${t('kärnor', 'cores')}`,
  ].join('\n');
  el.textContent = about;

  const cpu = new Map<string, number>();
  let frames = 0;
  let since = performance.now();
  let prev = since;
  let mark = since;
  let worst = 0;
  let gpu = 0;
  let gpuFrames = 0;
  let resolving = false;
  let scene = '';

  const write = (now: number) => {
    const frame = (now - since) / frames;
    let busy = 0;
    const parts = [...cpu].map(([name, ms]) => {
      busy += ms / frames;
      return `${name} ${(ms / frames).toFixed(1)}`;
    });
    const { width, height } = renderer.domElement;
    el.textContent = [
      `${(1000 / frame).toFixed(0)} fps · ${frame.toFixed(1)} ms/${t('bild', 'frame')} (${t('värst', 'worst')} ${worst.toFixed(0)})${frame > 50 ? ` · ${t('SPELET GÅR I SLOW MOTION', 'RUNNING IN SLOW MOTION')}` : ''}`,
      `CPU: ${parts.join(' · ')} · ${t('väntan', 'idle')} ${Math.max(0, frame - busy).toFixed(1)} ms`,
      `GPU: ${gpuFrames ? `${(gpu / gpuFrames).toFixed(1)} ms` : t('kan inte mätas här', "can't be measured here")}`,
      scene,
      `${width}×${height} (dpr ${renderer.getPixelRatio()})`,
      about,
    ].join('\n');
    cpu.clear();
    frames = worst = gpu = gpuFrames = 0;
    since = now;
  };

  return {
    /** Shows or hides the panel; the measuring goes on either way. */
    show(on: boolean) {
      el.style.display = on ? '' : 'none';
    },
    /** First thing in a frame. */
    begin() {
      const now = performance.now();
      worst = Math.max(worst, now - prev);
      prev = mark = now;
      if (frames && now - since >= 1000) write(now);
      frames++;
    },
    /** The CPU time since the previous lap (or the frame's begin) is booked on `name`. */
    lap(name: string) {
      const now = performance.now();
      cpu.set(name, (cpu.get(name) ?? 0) + now - mark);
      mark = now;
    },
    /** Right after the frame's render, while the renderer's counters still hold this frame. */
    end() {
      const r = renderer.info.render;
      scene = `${r.drawCalls} ${t('ritanrop', 'draw calls')} · ${(r.triangles / 1e6).toFixed(2)} M ${t('trianglar', 'triangles')} · ${r.frameCalls} ${t('pass', 'passes')}`;
      if (!backend.trackTimestamp || resolving) return;
      resolving = true;
      // Resolves a frame or two later, with the summed GPU time of the latest frame's passes.
      void renderer.resolveTimestampsAsync().then((ms) => {
        resolving = false;
        if (!ms) return;
        gpu += ms;
        gpuFrames++;
      });
    },
  };
}
