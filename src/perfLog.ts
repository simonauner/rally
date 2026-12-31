import type { WebGPURenderer } from 'three/webgpu';
import { drawnShare, resolution, type EffectTier } from './resolution';

// Rows use performance.now()'s clock. A long gap before a frame can belong to the
// previous frame's work. GPU results arrive later and carry the sampled frame's time.
const columns = [
  'rafMs', 'gapMs', 'callbackDelayMs', 'inputMs', 'physicsMs', 'sceneMs', 'hudMs', 'renderMs',
  'metres', 'speedMps', 'camera', 'running', 'width', 'height', 'scalePct', 'reduced',
  'drawCalls', 'triangles', 'passes', 'heapBytes', 'gpuProbe', 'balanced',
];

export function perfLog(renderer: WebGPURenderer, stage: string, car: string, weather: string) {
  const file = 'perf-' + new Date().toISOString().replace(/[:.]/g, '-') + '.ndjson';
  const url = '/__drive-log?file=' + file;
  const post = (body: string) => {
    void fetch(url, { method: 'POST', body, keepalive: true })
      .then((response) => { if (!response.ok) console.warn('Performance log HTTP error', response.status); })
      .catch((error) => console.warn('Performance log unavailable', error));
  };
  const write = (value: unknown) => post(JSON.stringify(value) + '\n');
  const query = new URLSearchParams(location.search);
  write({ autopilot: query.get('autopilot'), lightOverride: query.get('ljus'), dprOverride: query.get('dpr'),
    viewport: [innerWidth, innerHeight], version: 1, stage, car, weather, resolution: resolution(), pixelRatio: devicePixelRatio,
    backend: renderer.backend.constructor.name, timeOrigin: performance.timeOrigin, columns });
  console.info('Performance log: drive-logs/' + file);

  // Reuse a bounded batch instead of retaining a stage of objects or allocating one per frame.
  const rows = Array.from({ length: 90 }, () => new Array<number>(columns.length).fill(0));
  let count = 0;
  let previous = 0;
  let mark = 0;
  let phase = 0;
  let gpuAt = 0;
  const samples: { gpuMs: number; at: number }[] = [];
  const flush = () => {
    if (!count && !samples.length) return;
    write({ frames: count === rows.length ? rows : rows.slice(0, count), samples });
    samples.length = 0;
    count = 0;
  };
  const stop = () => {
    previous = 0;
    flush();
  };
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    const observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) write({ longTaskMs: e.duration, at: e.startTime });
    });
    observer.observe({ type: 'longtask' });
  }
  const lap = () => {
    const now = performance.now();
    rows[count]![phase++] = now - mark;
    mark = now;
  };
  return {
    stop, lap,
    begin(raf: number) {
      mark = performance.now();
      const row = rows[count]!;
      row[0] = raf;
      row[1] = previous ? raf - previous : 0;
      row[2] = mark - raf;
      previous = raf;
      phase = 3;
    },
    gpuSample(ms: number) {
      if (gpuAt) samples.push({ gpuMs: ms, at: gpuAt });
    },
    end(metres: number, speed: number, camera: number, running: boolean, tier: EffectTier, probe: boolean) {
      lap();
      const row = rows[count]!;
      const r = renderer.info.render;
      row[8] = metres;
      row[9] = speed;
      row[10] = camera;
      row[11] = +running;
      row[12] = renderer.domElement.width;
      row[13] = renderer.domElement.height;
      row[14] = drawnShare(renderer) * 100;
      row[15] = +(tier === 'reduced');
      row[16] = r.drawCalls;
      row[17] = r.triangles;
      row[18] = r.frameCalls;
      // Chrome may round or cache heap estimates. A drop is a hint, not proof of GC.
      row[19] = count % 6 === 0 ? (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0 : 0;
      row[20] = +probe;
      row[21] = +(tier === 'balanced');
      if (probe) gpuAt = row[0]!;
      if (++count === rows.length) flush();
    },
  };
}
