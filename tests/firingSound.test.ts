import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { FIRING_WORKLET } from '../src/firingSound';

// Feed the actual worklet a sawtooth in Web Audio's usual 128-sample blocks.
function render(rate: number, variation: number, flatSlope = false) {
  const processor = runInNewContext(FIRING_WORKLET, {
    sampleRate: rate,
    AudioWorkletProcessor: class {},
    registerProcessor: (_: string, Processor: new () => unknown) => new Processor(),
  });
  const pulses = new Float32Array(32768);
  const pressure = new Float32Array(pulses.length);
  const params = { variation: [variation], low: [0.5], scatter: [1] };
  for (let start = 0; start < pulses.length; start += 128) {
    const saw = Float32Array.from({ length: 128 }, (_, i) => 2 * (((start + i) * 180 / rate) % 1) - 1);
    // A band-limited saw can flatten right before the wrap. Preserve the wrap timing.
    if (flatSlope) {
      for (let i = 0; i < saw.length; i++) {
        const phase = ((start + i) * 180 / rate) % 1;
        if (phase + 180 / rate >= 1) saw[i] = 2 * (phase - 180 / rate) - 1 + 1e-6;
      }
    }
    processor.process([[saw]], [[pulses.subarray(start, start + 128)], [pressure.subarray(start, start + 128)]], params);
  }
  return { pulses, pressure };
}

for (const rate of [44100, 48000]) {
  const base = render(rate, 0);
  const { pulses, pressure } = render(rate, 0.23);
  assert.ok(base.pressure.every(x => x === 0));
  assert.deepEqual(pulses, base.pulses);
  assert.ok(pulses.some(x => x > 0));
  assert.deepEqual(render(rate, 0, true).pulses, base.pulses);
  assert.ok(pulses.every(x => Math.abs(x) < 20));
  assert.ok(pressure.some(x => x < -0.05) && pressure.some(x => x > 0.05));
  // Positive gain with continuous modulation, including across block boundaries.
  assert.ok(pressure.every((x, i) => Math.abs(x) < 0.36 && Math.abs(x - (pressure[i - 1] ?? 0)) < 0.005));
}
