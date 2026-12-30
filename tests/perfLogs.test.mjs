import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse } from '../tools/perfLogs.mjs';

const header = { columns: ['rafMs', 'gapMs', 'running', 'metres', 'scalePct', 'inputMs', 'physicsMs', 'sceneMs', 'hudMs', 'renderMs'] };
const frame = (time, gap, metres, scale = 100) => [time, gap, 1, metres, scale, 0, 1, 2, 1, 4];

test('60 Hz with no probes, first ten seconds and distance cutoff', () => {
  const frames = Array.from({ length: 720 }, (_, i) => frame(i * 1000 / 60, 1000 / 60, i / 3));
  const result = analyse([header, { frames }], 210);
  assert.equal(result.first.frames, 600);
  assert.equal(result.total.frames, 630);
  assert.equal(result.total.fps, 60);
  assert.equal(result.total.p99, 16.67);
  assert.equal(result.total.gpuAvg, null);
  assert.equal(result.total.samples, 0);
});

test('out-of-order batches, missed refreshes, a pause and delayed GPU results', () => {
  const report = analyse([header, { frames: [frame(300, 0, 110), frame(350, 50, 111)] },
    { frames: [[1, 120, 0], frame(20, 17, 90), frame(53, 33, 100), frame(86, 33, 101, 80)] },
    { samples: [{ at: 53, gpuMs: 14 }] }]);
  assert.equal(report.total.frames, 4);
  assert.equal(report.total.latePct, 75);
  assert.equal(report.total.stalls, 1);
  assert.equal(report.total.pairs, 1);
  assert.equal(report.total.changes, 1);
  assert.equal(report.total.cpu95, 8);
  assert.equal(report.worst.section, 100);
  assert.equal(report.worst.gpuAvg, 14);
  assert.equal(report.events[0].metres, 101);
});

test('rejects logs without timed driving', () => {
  assert.throws(() => analyse([header, { frames: [[1, 17, 0]] }]), /No timed driving/);
});
