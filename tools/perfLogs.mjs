// node tools/perfLogs.mjs [drive-logs/perf-….ndjson]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'drive-logs';
const latest = () => {
  const name = readdirSync(dir).filter((n) => /^perf-.*\.ndjson$/.test(n)).sort().at(-1);
  if (!name) throw new Error('No performance log yet. Drive with ?perflogs on the dev server.');
  return join(dir, name);
};
const path = process.argv[2] ?? latest();
const records = readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const header = records.find((r) => r.columns);
const frames = records.flatMap((r) => r.frames ?? []).sort((a, b) => a[0] - b[0]);
const index = Object.fromEntries(header.columns.map((key, i) => [key, i]));
const gpu = new Map(records.flatMap((r) => r.samples ?? (r.gpuMs ? [r] : [])).map((r) => [r.at, r.gpuMs]));
const windows = new Map();
let heap = 0;
const driving = frames.some((f) => f[index.running]);
for (const f of frames) {
  if (!f[index.gapMs] || (driving && !f[index.running])) continue;
  const start = Math.floor(f[index.metres] / 100) * 100;
  if (!windows.has(start)) windows.set(start, []);
  const bytes = f[index.heapBytes];
  windows.get(start).push({
    ms: f[index.gapMs], cpu: f[index.inputMs] + f[index.physicsMs] + f[index.sceneMs] + f[index.hudMs] + f[index.renderMs],
    gpu: gpu.get(f[index.rafMs]), scale: f[index.scalePct], drop: bytes > 0 && bytes < heap,
  });
  if (bytes) heap = bytes;
}
function summary(m, rows) {
  const values = (field) => rows.map((r) => r[field]).filter(Number.isFinite).sort((a, b) => a - b);
  const mean = (v) => v.reduce((sum, n) => sum + n, 0) / v.length;
  const p95 = (v) => v[Math.ceil(v.length * 0.95) - 1].toFixed(1);
  const ms = values('ms');
  const spans = values('gpu');
  return {
    m, fps: (1000 / mean(ms)).toFixed(1), 'p95 ms': p95(ms), '≥25 ms': ms.filter((n) => n >= 25).length,
    'CPU p95 ms': p95(values('cpu')), 'GPU avg ms': spans.length ? mean(spans).toFixed(1) : '–',
    'GPU samples': spans.length, 'scale %': mean(values('scale')).toFixed(1),
    'heap drops': rows.filter((r) => r.drop).length,
  };
}
console.log(path, header.stage, header.car, header.weather, header.backend, driving ? 'timed driving' : 'all drawn frames');
if (windows.size) console.table([summary('Total', [...windows.values()].flat()), ...[...windows].map(([m, rows]) => summary(m, rows))]);
console.log('Heap drops are approximate. GC duration requires a browser trace.');
