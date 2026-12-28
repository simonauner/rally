import assert from 'node:assert/strict';
import type { WebGPURenderer } from 'three/webgpu';
import { Benchmark, percentile } from '../src/benchmark';

let now = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
const renderer = { domElement: { width: 1347, height: 543 }, info: { render: { drawCalls: 1200, triangles: 1.8e6, frameCalls: 25 }, memory: { total: 100 * 1048576 } } } as unknown as WebGPURenderer;

assert.equal(percentile([1, 2, 3, 4], 0.5), 3);
assert.equal(percentile([], 0.5), 0);

/** Drives a run at `frame` ms a frame and 25 m/s, and gives what each lap was held at. */
function drive(asked: string | null, frame: number) {
  const held: number[] = [];
  const bench = new Benchmark(renderer, asked, 20, 5000, (scale) => held.push(scale), ['about']);
  let along = 12;
  for (let i = 0; i < 1e5; i++) {
    now += frame;
    bench.begin();
    for (let phase = 0; phase < 5; phase++) {
      now += 1;
      bench.phaseDone();
    }
    now += 5;
    along += (25 * frame) / 1000;
    // The clock runs from the start line.
    const what = bench.end(i * frame, along, along >= 20);
    if (what === 'lap') along = 12;
    if (what === 'done') return { bench, held };
  }
  throw new Error('never done');
}

const { bench, held } = drive('', 30);
assert.deepEqual(held, [1, 0.5], 'full resolution, then half');
for (const lap of bench.laps) {
  assert.ok(Math.abs(lap.frames.length * 0.03 * 25 - 1000) < 5, 'the same stretch each lap');
  assert.ok(lap.frames.every((f) => Math.abs(f - 30) < 1e-6), 'the way back to the start is not a frame');
  assert.ok(lap.busy.every((b) => b === 10));
}
const text = bench.laps[0]!.text(1);
assert.match(text, /33\.3 fps/);
assert.match(text, /1200 .*1\.80 M .*25 /);
assert.match(text, /CPU 10\.0/);

assert.deepEqual(drive('5', 30).held, [1, 0.5, 1, 0.5, 1]);
// A device too slow to get there still finishes, and a page that was away is no frame.
assert.equal(drive(null, 5000).bench.laps[0]!.frames.length, 0);
assert.ok(drive(null, 5000).bench.laps[0]!.stalls > 0);

// What is handed to the GPU is timed and counted, in elements for arrays and bytes for plain buffers, and a lost GPU says so.
let lose: () => void;
const queue = { submit: () => void (now += 3), writeBuffer: () => void (now += 0.5) } as unknown as GPUQueue;
const device = { queue, lost: new Promise<void>((resolve) => (lose = resolve)) };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'test', hardwareConcurrency: 8 }, configurable: true });
Object.assign(globalThis, { innerWidth: 898, innerHeight: 362, devicePixelRatio: 3, document: {} });
const timed = new Benchmark(Object.assign({}, renderer, { backend: { isWebGPUBackend: true, device } }), '', 20, 5000, () => {}, ['about']);
for (let i = 1; i <= 3; i++) {
  now += 20;
  timed.begin();
  queue.writeBuffer(null!, 0, new Float32Array(100), 0, 10);
  queue.writeBuffer(null!, 0, new ArrayBuffer(64), 0, 60);
  queue.submit([]);
  timed.end(i * 20, 100, true);
}
const [one] = timed.laps;
assert.deepEqual([one!.frames.length, one!.submits, one!.submitting, one!.written, one!.writing], [2, 2, 6, 200, 2], 'only frames that are measured count');
assert.doesNotMatch(timed.report(), /OGILTIG|NOT VALID/);
lose!();
await device.lost;
assert.match(timed.report(), /OGILTIG|NOT VALID/);
console.log('Measuring run tests passed');
