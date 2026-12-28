/**
 * Every stage checked and driven (tests/stageWorker.ts), which is most of the physics tests' time. The stages run
 * in worker threads, the longest first, and are reported in stage order. `npm run test:stages -- 2/4` runs only the
 * second of four parts; CI runs the parts as parallel jobs.
 */

import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { STAGE_LENGTHS } from '../src/physics/real/lengths';
import { FULL_STAGES, STAGES } from '../src/physics/stages';
import type { StageCheck } from './stageWorker';

const wanted = process.argv[2] ?? '1/1';
const [part = 0, parts = 0] = wanted.split('/').map(Number);
// A part that doesn't exist would check nothing and pass.
if (!(Number.isInteger(part) && Number.isInteger(parts) && part >= 1 && part <= parts)) throw new Error(`Expected a part like 2/4, got '${wanted}'`);

const all = [...STAGES, ...FULL_STAGES];
// Dealt out by length, so the parts and their threads get about the same amount of road.
const names = all
  .map((d) => d.name)
  .sort((a, b) => (STAGE_LENGTHS[b] ?? 0) - (STAGE_LENGTHS[a] ?? 0))
  .filter((_, i) => i % parts === part - 1);
const threads = Math.max(1, Math.min(availableParallelism(), names.length));
const shares = Array.from({ length: threads }, (_, k) => names.filter((_, i) => i % threads === k));
const results = await Promise.all(
  shares.map(
    (share) =>
      new Promise<StageCheck[][]>((resolve, reject) =>
        new Worker(new URL('./stageWorker.ts', import.meta.url), { workerData: share }).once('message', resolve).once('error', reject),
      ),
  ),
);
const byName = new Map(shares.flatMap((share, k) => share.map((n, i) => [n, results[k]![i]!] as const)));

let failures = 0;
for (const c of all.flatMap((d) => byName.get(d.name) ?? [])) {
  console.log(`${c.ok ? 'OK  ' : 'FAIL'} ${c.name}: ${c.detail}`);
  if (!c.ok) failures++;
}

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log(`\nAll stage tests passed (part ${wanted}: ${names.length} of ${all.length} stages)`);
