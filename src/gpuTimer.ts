import type * as THREE from 'three/webgpu';

// lib.dom declares the WebGPU interfaces but omits these flag namespaces.
declare const GPUBufferUsage: { QUERY_RESOLVE: number; COPY_SRC: number; COPY_DST: number; MAP_READ: number };
declare const GPUMapMode: { READ: number };

/**
 * One interval on the device timeline around all the frame's submissions, including reflections.
 * Pass durations overlap on tile GPUs, so summing them can exceed the frame time many times over.
 * This measures elapsed GPU time (including any gaps), not utilisation. Never wait in the render loop.
 */
export function gpuTimer(renderer: THREE.WebGPURenderer, sample: (ms: number) => void) {
  const device = (renderer.backend as unknown as { device?: GPUDevice }).device;
  if (!device?.features.has('timestamp-query')) return;
  const marker = device.createComputePipeline({
    layout: 'auto',
    compute: { module: device.createShaderModule({ code: '@compute @workgroup_size(1) fn main() {}' }), entryPoint: 'main' },
  });
  const querySet = device.createQuerySet({ type: 'timestamp', count: 2 });
  const result = device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
  const read = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  let ready = false;
  let pending = false;
  let frame = 0;
  let failed = false;

  // Single invocation marker passes use standard WebGPU timestamps without touching Three's internal pass descriptors.
  const mark = (start: boolean) => {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass({ timestampWrites: start ? { querySet, beginningOfPassWriteIndex: 0 } : { querySet, endOfPassWriteIndex: 1 } });
    pass.setPipeline(marker);
    pass.dispatchWorkgroups(1);
    pass.end();
    if (!start) {
      encoder.resolveQuerySet(querySet, 0, 2, result, 0);
      encoder.copyBufferToBuffer(result, 0, read, 0, 16);
    }
    device.queue.submit([encoder.finish()]);
  };
  const collect = async () => {
    pending = true;
    try {
      await read.mapAsync(GPUMapMode.READ);
      const times = new BigUint64Array(read.getMappedRange());
      const ms = Number(times[1]! - times[0]!) / 1e6;
      read.unmap();
      if (ms > 0 && ms < 250) sample(ms);
    } catch {
      failed = true;
    } finally {
      pending = false;
    }
  };
  const finish = () => {
    mark(false);
    ready = true;
  };
  return (enabled = true) => {
    // Let several more frames submit before mapping the buffer. Mapping immediately
    // causes a visible stall on Metal even when the caller never waits for the promise.
    if (failed || pending) return;
    // Nineteen walks all phases of the four-frame shadow cycle.
    const phase = ++frame % 19;
    if (phase === 6 && ready) {
      ready = false;
      void collect();
    }
    if (phase !== 0 || !enabled) return;
    mark(true);
    return finish;
  };
}
