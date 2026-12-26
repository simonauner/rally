import assert from 'node:assert/strict';
import type { WebGPURenderer } from 'three/webgpu';
import { gpuTimer } from '../src/gpuTimer';

const renderer = (device?: unknown) => ({ backend: { device } } as unknown as WebGPURenderer);
const samples: number[] = [];
const sample = (ms: number) => samples.push(ms);
assert.equal(gpuTimer(renderer(), sample), undefined);
assert.equal(gpuTimer(renderer({ features: new Set() }), sample), undefined);

// Mock the device only. Keep the actual sampling cadence and asynchronous map logic.
Object.assign(globalThis, { GPUBufferUsage: { QUERY_RESOLVE: 1, COPY_SRC: 2, COPY_DST: 4, MAP_READ: 8 }, GPUMapMode: { READ: 1 } });
const writes: GPUComputePassTimestampWrites[] = [];
const times = new BigUint64Array([10_000_000_000_000_000n, 10_000_000_012_500_000n]);
let release: (() => void) | undefined;
const noop = () => {};
const measure = gpuTimer(renderer({
  features: new Set(['timestamp-query']),
  createComputePipeline: noop,
  createShaderModule: noop,
  createQuerySet: noop,
  createBuffer: () => ({
    mapAsync: () => new Promise<void>((resolve) => { release = resolve; }),
    getMappedRange: () => times.buffer,
    unmap: noop,
  }),
  createCommandEncoder: () => ({
    beginComputePass({ timestampWrites }: { timestampWrites: GPUComputePassTimestampWrites }) {
      writes.push(timestampWrites);
      return { setPipeline: noop, dispatchWorkgroups: noop, end: noop };
    },
    resolveQuerySet: noop, copyBufferToBuffer: noop, finish: noop,
  }),
  queue: { submit: noop },
}), sample)!;
const draw = (n: number) => {
  for (let i = 0; i < n; i++) measure()?.();
};
draw(24);
assert.equal(writes.length, 2);
assert.equal(writes[0]!.beginningOfPassWriteIndex, 0);
assert.equal(writes[1]!.endOfPassWriteIndex, 1);
assert.ok(!release);
draw(1);
draw(30);
assert.equal(writes.length, 2, 'never overwrite a pending read');
const completeRead = async () => {
  release!();
  await Promise.resolve();
};
await completeRead();
assert.deepEqual(samples, [12.5]);
times[1] = times[0]!;
draw(19);
await completeRead();
assert.deepEqual(samples, [12.5], 'ignore zero-length samples');
for (let i = 0; i < 38; i++) measure(false)?.();
assert.equal(writes.length, 4, 'skip timer passes when neither auto nor the panel needs them');
console.log('GPU timer tests passed');
