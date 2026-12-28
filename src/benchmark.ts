import type * as THREE from 'three/webgpu';
import { t } from './i18n';
import { gpuName } from './perf';
import { lite } from './quality';

/** The stretch from the start line each lap measures (m), and the longest a lap may take (ms) on a device too slow for it. */
const STRETCH = 1000;
const LONGEST_MS = 120_000;
/** Full resolution, then half: a quarter of the pixels. Much faster means the pixels set the pace; no faster, something that is the same whatever the size. */
const SCALES = [1, 0.5];
/** A gap this long (ms) is the page having been away or stuck, not a frame. */
const STALL_MS = 1000;
/** Over this (ms) a frame has missed 60 a second, and over the second one 30. */
const MISSED_60 = 20;
const MISSED_30 = 36;

const PHASES = [t('inmatning', 'input'), t('fysik', 'physics'), t('scen', 'scene'), 'hud', t('omgivningsspegel', 'surroundings mirror'), t('bild', 'picture')];

/** The value `share` of the way through `sorted`, 0–1. */
export const percentile = (sorted: readonly number[], share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;

const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / (list.length || 1);
const ms = (x: number) => x.toFixed(1);
const mb = (bytes: number) => `${Math.round(bytes / 1048576)} MB`;

/** What one lap measured. */
export class Lap {
  frames: number[] = [];
  busy: number[] = [];
  readonly phases = PHASES.map(() => 0);
  readonly gpu: number[] = [];
  calls = 0;
  triangles = 0;
  passes = 0;
  heap = 0;
  gpuMemory = 0;
  stalls = 0;
  /** Spent inside the GPU queue's own calls (ms), which are part of the last two phases, and how much was sent to it. */
  submitting = 0;
  submits = 0;
  writing = 0;
  written = 0;
  size = '';

  constructor(readonly scale: number) {}

  /** Two lines or more of the report. */
  text(number: number): string {
    const frames = [...this.frames].sort((a, b) => a - b);
    const busy = [...this.busy].sort((a, b) => a - b);
    const n = this.frames.length || 1;
    const over = (limit: number) => `${Math.round((100 * this.frames.filter((f) => f > limit).length) / n)}%`;
    return [
      `${t('Varv', 'Lap')} ${number} · ${this.scale * 100}% · ${this.size}`,
      `  ${(1000 / mean(this.frames)).toFixed(1)} fps · ${t('median', 'median')} ${ms(percentile(frames, 0.5))} · 95% ${ms(percentile(frames, 0.95))} · ${t('värst', 'worst')} ${ms(frames.at(-1) ?? 0)} ms · ${t('över', 'over')} ${MISSED_60} ms ${over(MISSED_60)} · ${t('över', 'over')} ${MISSED_30} ms ${over(MISSED_30)}`,
      `  CPU ${ms(mean(this.busy))} · 95% ${ms(percentile(busy, 0.95))} ms (${PHASES.map((name, i) => `${name} ${ms(this.phases[i]! / n)}`).join(' · ')})`,
      `  ${t('GPU-kö', 'GPU queue')}: ${(this.submits / n).toFixed(1)} submit ${ms(this.submitting / n)} ms · ${t('skriver', 'writes')} ${Math.round(this.written / n / 1024)} kB ${ms(this.writing / n)} ms`,
      `  GPU ${this.gpu.length ? `${ms(mean(this.gpu))} ms` : t('kan inte mätas här', "can't be measured here")}`,
      `  ${Math.round(this.calls / n)} ${t('ritanrop', 'draw calls')} · ${(this.triangles / n / 1e6).toFixed(2)} M ${t('trianglar', 'triangles')} · ${Math.round(this.passes / n)} ${t('pass', 'passes')} · ${t('grafikminne', 'graphics memory')} ${mb(this.gpuMemory)}${this.heap ? ` · JS ${mb(this.heap)}` : ''}${this.stalls ? ` · ${this.stalls} ${t('avbrott', 'stalls')}` : ''}`,
    ].join('\n');
  }
}

/**
 * `?matning` in the address (main.ts), on the published game too: the autopilot drives the same stretch of a stage twice,
 * at full resolution and at half, and the figures come up as a text to copy. Nothing is saved. `?matning=12` drives twelve
 * laps, every other at half, which shows what a phone does when it has grown warm. ?etapp, ?car, ?vader and ?noshadows work with it.
 */
export class Benchmark {
  readonly laps: Lap[] = [];
  private lap: Lap;
  private readonly count: number;
  private began = 0;
  private previous = 0;
  private mark = 0;
  private phase = 0;
  /** The GPU was lost on the way: nothing has been drawn since, which would otherwise read as a very fast device. */
  private lost = false;
  private readonly times = PHASES.map(() => 0);

  constructor(
    private readonly renderer: THREE.WebGPURenderer,
    asked: string | null,
    private readonly startLine: number,
    private readonly finish: number,
    /** Told the share of full resolution each lap is driven at. */
    private readonly hold: (scale: number) => void,
    /** What is driven, and how long it took to load. */
    private readonly about: string[],
  ) {
    this.count = Math.max(SCALES.length, Math.min(60, Math.floor(Number(asked)) || 0));
    this.lap = this.next();
    this.watchQueue();
  }

  /**
   * Times the calls that hand work to the GPU: long ones are the browser's cost, or waiting for a GPU that is behind; short
   * ones mean three.js' own work fills the frame. The page is loaded again after the run, so they are never put back.
   */
  private watchQueue() {
    const device = (this.renderer.backend as unknown as { device?: GPUDevice } | undefined)?.device;
    if (!device) return;
    void device.lost.then(() => (this.lost = true));
    const { queue } = device;
    const submit = queue.submit.bind(queue);
    const write = queue.writeBuffer.bind(queue) as (...args: unknown[]) => undefined;
    queue.submit = (buffers) => {
      const from = performance.now();
      submit(buffers);
      if (!this.previous) return;
      this.lap.submitting += performance.now() - from;
      this.lap.submits++;
    };
    queue.writeBuffer = ((...args: unknown[]) => {
      const from = performance.now();
      write(...args);
      if (!this.previous) return;
      this.lap.writing += performance.now() - from;
      const data = args[2] as ArrayBufferView & { BYTES_PER_ELEMENT?: number };
      // The size is in the array's elements, or bytes for a plain buffer.
      this.lap.written += args[4] === undefined ? data.byteLength : (args[4] as number) * (data.BYTES_PER_ELEMENT ?? 1);
    }) as typeof queue.writeBuffer;
  }

  private next() {
    const lap = new Lap(SCALES[this.laps.length % SCALES.length]!);
    this.laps.push(lap);
    this.hold(lap.scale);
    this.began = this.previous = 0;
    return lap;
  }

  /** First thing in a frame. */
  begin() {
    this.mark = performance.now();
    this.phase = 0;
  }

  /** The CPU time since the previous one belongs to the next phase in PHASES. */
  phaseDone() {
    const now = performance.now();
    this.times[this.phase++] = now - this.mark;
    this.mark = now;
  }

  gpuSample(time: number) {
    if (this.began) this.lap.gpu.push(time);
  }

  /**
   * Last in a frame drawn at `raf`, with how far along the stage the car is and whether the clock runs. 'lap' when a lap is
   * done and the car should go back to the start, 'done' after the last one.
   */
  end(raf: number, along: number, running: boolean): 'lap' | 'done' | null {
    this.phaseDone();
    if (!running) {
      this.previous = 0;
      return null;
    }
    const { lap } = this;
    this.began ||= raf;
    if (this.previous) {
      const gap = raf - this.previous;
      if (gap > STALL_MS) lap.stalls++;
      else {
        const { render, memory } = this.renderer.info;
        lap.frames.push(gap);
        lap.busy.push(this.times.reduce((a, b) => a + b, 0));
        this.times.forEach((time, i) => (lap.phases[i]! += time));
        lap.calls += render.drawCalls;
        lap.triangles += render.triangles;
        lap.passes += render.frameCalls;
        lap.gpuMemory = Math.max(lap.gpuMemory, memory.total);
        lap.heap = Math.max(lap.heap, (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0);
        const { width, height } = this.renderer.domElement;
        lap.size = `${width}×${height}`;
      }
    }
    this.previous = raf;
    if (along < Math.min(this.startLine + STRETCH, this.finish - 20) && raf - this.began < LONGEST_MS) return null;
    if (this.laps.length === this.count) return 'done';
    this.lap = this.next();
    return 'lap';
  }

  report(): string {
    const nav = navigator as Navigator & { deviceMemory?: number };
    return [
      `Rallysim · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      ...(this.lost ? [t('OGILTIG: webbläsaren tappade grafikkortet under körningen.', 'NOT VALID: the browser lost the graphics card during the run.')] : []),
      ...this.about,
      `${t('Grafik', 'Graphics')}: ${lite ? 'lite' : t('full', 'full')} · ${gpuName(this.renderer)}`,
      `${t('Skärm', 'Screen')}: ${innerWidth}×${innerHeight} × ${Number(devicePixelRatio.toFixed(3))}${document.fullscreenElement ? ` · ${t('helskärm', 'full screen')}` : ''}`,
      `${nav.userAgent} · ${nav.hardwareConcurrency} ${t('kärnor', 'cores')}${nav.deviceMemory ? ` · ${nav.deviceMemory} GB` : ''}`,
      ...this.laps.map((lap, i) => lap.text(i + 1)),
    ].join('\n');
  }
}
