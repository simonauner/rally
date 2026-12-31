import assert from 'node:assert/strict';
import type { WebGPURenderer } from 'three/webgpu';
import { perfLog } from '../src/perfLog';

const records: string[] = [];
const events = new EventTarget();
Object.assign(globalThis, {
  devicePixelRatio: 2,
  location: { search: '?perflogs&dpr=1' },
  innerWidth: 600,
  innerHeight: 300,
  window: events,
  document: events,
  fetch: async (url: string, init: RequestInit) => {
    assert.match(url, /^\/__drive-log\?file=perf-[\dTZ-]+\.ndjson$/);
    records.push(String(init.body));
    return { ok: true };
  },
});
const log = perfLog({
  backend: {},
  domElement: { width: 1200, height: 600 },
  info: { render: { drawCalls: 123, triangles: 500, frameCalls: 18 } },
  getPixelRatio: () => 1,
} as unknown as WebGPURenderer, 'Grinsbol', 'Hoshi', 'clear');
function draw(t: number, probe = false) {
  log.begin(t);
  for (let i = 0; i < 4; i++) log.lap();
  log.end(480, 20, 0, true, probe ? 'balanced' : 'reduced', probe);
}
for (let i = 1; i <= 90; i++) draw(i * 17, i === 90);
assert.equal(records.length, 2);
const batch = JSON.parse(records[1]!);
assert.equal(batch.frames.length, 90);
const { columns, dprOverride, viewport } = JSON.parse(records[0]!);
assert.equal(dprOverride, '1');
assert.deepEqual(viewport, [600, 300]);
assert.equal(batch.frames[89][columns.indexOf('gapMs')], 17);
assert.equal(batch.frames[89][columns.indexOf('scalePct')], 50);
assert.equal(batch.frames[89][columns.indexOf('drawCalls')], 123);
assert.equal(batch.frames[89][columns.indexOf('balanced')], 1);
assert.equal(batch.frames[89][columns.indexOf('reduced')], 0);
assert.equal(batch.frames[88][columns.indexOf('balanced')], 0);
log.gpuSample(12);
log.stop();
assert.deepEqual(JSON.parse(records[2]!).samples, [{ at: 1530, gpuMs: 12 }]);
draw(8000);
events.dispatchEvent(new Event('pagehide'));
assert.equal(JSON.parse(records[3]!).frames[0][columns.indexOf('gapMs')], 0);
console.log('Frame logging tests passed');
