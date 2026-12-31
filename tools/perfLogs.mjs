// node tools/perfLogs.mjs [drive-logs/perf-….ndjson] [--json] [--until=metres]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = 'drive-logs';
function latest() {
  const name = readdirSync(dir).filter((n) => /^perf-.*\.ndjson$/.test(n)).sort().at(-1);
  if (!name) throw new Error('No performance log yet. Drive with ?perflogs on the dev server.');
  return join(dir, name);
}

const round = (n) => Math.round(n * 100) / 100;
function summary(section, rows) {
  const values = (field) => rows.map((r) => r[field]).filter(Number.isFinite).sort((a, b) => a - b);
  const mean = (v) => v.length ? round(v.reduce((sum, n) => sum + n, 0) / v.length) : null;
  const percentile = (v, p = 0.95) => v.length ? round(v[Math.ceil(v.length * p) - 1]) : null;
  const ms = values('ms');
  const gpu = values('gpu');
  const late = ms.filter((n) => n >= 25).length;
  const scales = {};
  for (const r of rows) scales[round(r.scale)] = (scales[round(r.scale)] ?? 0) + 1;
  const elapsed = ms.reduce((a, b) => a + b, 0);
  return {
    section, frames: rows.length, seconds: round(elapsed / 1000), fps: round(rows.length * 1000 / elapsed),
    p95: percentile(ms), p99: percentile(ms, 0.99), max: round(ms.at(-1)), late, latePct: round(100 * late / rows.length),
    pairs: rows.filter((r) => r.pair).length, stalls: rows.filter((r) => r.ms >= 50).length,
    cpu95: percentile(values('cpu')), render95: percentile(values('render')), delay95: percentile(values('delay')),
    input95: percentile(values('input')), physics95: percentile(values('physics')), scene95: percentile(values('scene')),
    hud95: percentile(values('hud')), gpuAvg: mean(gpu), gpu95: percentile(gpu), samples: gpu.length,
    calls: mean(values('calls')), triangles: mean(values('triangles')), passes: mean(values('passes')),
    scale: mean(values('scale')), scales, changes: rows.filter((r) => r.change).length,
    balanced: rows.filter((r) => r.balanced).length, reduced: rows.filter((r) => r.reduced).length, heapDrops: rows.filter((r) => r.drop).length,
  };
}

export function analyse(records, until = Infinity) {
  const header = records.find((r) => r.columns);
  if (!header) throw new Error('Missing log header');
  const i = Object.fromEntries(header.columns.map((key, index) => [key, index]));
  const frames = records.flatMap((r) => r.frames ?? []).sort((a, b) => a[i.rafMs] - b[i.rafMs]);
  const gpu = new Map(records.flatMap((r) => r.samples ?? (r.gpuMs ? [r] : [])).map((r) => [r.at, r.gpuMs]));
  const rows = [], events = [], sections = new Map();
  let elapsed = 0, heap = 0, previous;
  for (const f of frames) {
    if (!f[i.running] || !f[i.gapMs]) {
      previous = undefined;
      continue;
    }
    if (f[i.metres] >= until) break;
    const bytes = f[i.heapBytes];
    const row = {
      start: elapsed, ms: f[i.gapMs], metres: f[i.metres], scale: f[i.scalePct], reduced: f[i.reduced], balanced: f[i.balanced],
      input: f[i.inputMs], physics: f[i.physicsMs], scene: f[i.sceneMs], hud: f[i.hudMs], render: f[i.renderMs],
      delay: f[i.callbackDelayMs], calls: f[i.drawCalls], triangles: f[i.triangles], passes: f[i.passes],
      gpu: gpu.get(f[i.rafMs]), drop: bytes > 0 && bytes < heap,
    };
    row.cpu = row.input + row.physics + row.scene + row.hud + row.render;
    row.pair = previous?.ms >= 25 && row.ms >= 25;
    row.change = !!previous && Math.abs(previous.scale - row.scale) > 0.01;
    if (row.change || row.pair || row.ms >= 50) events.push({ ...row, precedingCpu: previous?.cpu });
    if (bytes) heap = bytes;
    const m = Math.floor(row.metres / 100) * 100;
    if (!sections.has(m)) sections.set(m, []);
    sections.get(m).push(row);
    rows.push(row);
    elapsed += row.ms;
    previous = row;
  }
  if (!rows.length) throw new Error('No timed driving in log');
  const windows = [...sections].map(([m, group]) => summary(m, group));
  const worst = windows.reduce((a, b) => b.late / b.frames > a.late / a.frames ? b : a);
  return { header, total: summary('Total', rows), first: summary('First 10 s', rows.filter((r) => round(r.start) < 10000)),
    lastMetres: round(rows.at(-1).metres), worst, windows, events };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const path = args.find((s) => !s.startsWith('--')) ?? latest();
  const until = Number(args.find((s) => s.startsWith('--until='))?.slice(8) ?? Infinity);
  if (!(until > 0)) throw new Error('Expected a positive distance');
  const report = analyse(readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line)), until);
  if (args.includes('--json')) console.log(JSON.stringify(report));
  else {
    const { header, total, first, windows, worst } = report;
    console.log(path, header.stage, header.car, header.weather, header.backend, report.lastMetres, 'm');
    console.table([total, first, ...windows], ['section', 'frames', 'fps', 'p95', 'p99', 'max', 'latePct', 'pairs', 'stalls',
      'cpu95', 'render95', 'gpuAvg', 'samples', 'calls', 'scale', 'changes']);
    console.log('Worst section by share of gaps ≥25 ms:', worst.section, 'm.', 'All durations in ms. Use --json for phases and events.');
  }
}
