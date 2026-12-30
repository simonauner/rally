/**
 * Every stage as it is drawn (render/stage.ts) has only finite numbers in its geometry: one NaN vertex blackens blocks
 * of what the car's paint mirrors. The ground has no gaps where the corridor meets the ring. And no side road's asphalt lies over the stage's gravel. Not the full stages, which are the same roads joined. The stages are built in worker threads; `npm run test:geometry -- 2/4` builds only
 * the second of four parts, and CI runs the parts as parallel jobs.
 */
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { BufferAttribute, InstancedMesh } from 'three';
import { createServer } from 'vite';
import type { Landscape } from '../src/render/groundCache';

if (isMainThread) {
  const { STAGE_LENGTHS } = await import('../src/physics/real/lengths');
  const { STAGES } = await import('../src/physics/stage');
  const wanted = process.argv[2] ?? '1/1';
  const [part = 0, parts = 0] = wanted.split('/').map(Number);
  // A part that doesn't exist would check nothing and pass.
  if (!(Number.isInteger(part) && Number.isInteger(parts) && part >= 1 && part <= parts)) throw new Error(`Expected a part like 2/4, got '${wanted}'`);
  const names = STAGES.map((d) => d.name)
    .sort((a, b) => (STAGE_LENGTHS[b] ?? 0) - (STAGE_LENGTHS[a] ?? 0))
    .filter((_, i) => i % parts === part - 1);
  const threads = Math.min(availableParallelism(), names.length, 6);
  const shares = Array.from({ length: threads }, (_, k) => names.filter((_, i) => i % threads === k));
  const bad = (
    await Promise.all(
      shares.map((share) => new Promise<string[]>((resolve, reject) => new Worker(new URL(import.meta.url), { workerData: share }).once('message', resolve).once('error', reject))),
    )
  ).flat();
  for (const b of bad) console.log(`FAIL ${b}`);
  if (bad.length) process.exit(1);
  console.log(`The geometry of ${names.length} stages is finite (part ${wanted})`);
} else {
  // What the pictures and signs are drawn with, which only a browser has: takes every call and answers with itself.
  const anything: unknown = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : anything), set: () => true, apply: () => anything, construct: () => anything as object });
  Object.assign(globalThis, { document: anything, Path2D: anything, Image: anything });

  // Vite, for the pictures the modules import and import.meta.glob.
  const vite = await createServer({ configFile: false, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null } });
  const { Stage, STAGES } = (await vite.ssrLoadModule('/src/physics/stage.ts')) as typeof import('../src/physics/stage');
  const { loadGround } = (await vite.ssrLoadModule('/src/physics/loadGround.ts')) as typeof import('../src/physics/loadGround');
  const { SKIRT, stageSteps } = (await vite.ssrLoadModule('/src/render/stage.ts')) as typeof import('../src/render/stage');
  const bad: string[] = [];
  for (const name of workerData as string[]) {
    const def = STAGES.find((d) => d.name === name)!;
    await loadGround(def.ground);
    const stage = new Stage(def);
    let seen = 0;
    const landscape = { ground: [] } as Landscape;
    const steps = stageSteps(stage, undefined, undefined, null, landscape);
    let built = steps.next();
    while (!built.done) built = steps.next();
    // Under the corridor's outer edge the coarse ring lies no deeper than the skirt reaches, or one sees the sky there.
    const { positions, idx } = landscape.ring!;
    const cells = new Map<string, number>();
    const cell = (x: number, z: number) => `${Math.floor((x - positions[0]!) / 10 + 1e-6)},${Math.floor((z - positions[2]!) / 10 + 1e-6)}`;
    for (let q = 0; q < idx.length; q += 6) cells.set(cell(positions[idx[q]! * 3]!, positions[idx[q]! * 3 + 2]!), q);
    let deepest = 0;
    let at = 0;
    for (const { attributes: { position: p } } of landscape.ground) {
      const tops = new Map<string, number>();
      for (let v = 0; v < p!.count; v++) {
        const [x, z] = [p!.getX(v), p!.getZ(v)];
        const top = tops.get(`${x},${z}`);
        // The skirt's lower vertices are the ones with another right above.
        if (top === undefined) {
          tops.set(`${x},${z}`, p!.getY(v));
          continue;
        }
        const q = cells.get(cell(x, z));
        const [a, d, b, , , e] = q === undefined ? [] : [...idx.subarray(q, q + 6)];
        const [u, w] = q === undefined ? [0, 0] : [(x - positions[a! * 3]!) / 10, (z - positions[a! * 3 + 2]!) / 10];
        const y = (k: number | undefined) => positions[k! * 3 + 1]!;
        const ring = q === undefined ? -Infinity : u + w <= 1 ? y(a) + (y(b) - y(a)) * u + (y(d) - y(a)) * w : y(e) + (y(d) - y(e)) * (1 - u) + (y(b) - y(e)) * (1 - w);
        if (top - ring > deepest) [deepest, at] = [top - ring, stage.project(x, z).s];
      }
    }
    if (deepest > SKIRT) bad.push(`${name}: a gap ${deepest.toFixed(1)} m deep in the ground at the corridor's edge, about ${Math.round(at)} m along the stage`);
    built.value.traverse((o) => {
      const { geometry, instanceMatrix } = o as InstancedMesh;
      if (!geometry) return;
      // The paved roads (buildPavedWays): one that ends at a gravel stage must stop at its edge, not run on over it.
      const { position, loose, fray } = geometry.attributes;
      if (position && loose && fray) {
        const crossing = stage.ways.filter((w, n) => w.surface === 'asphalt' && stage.wayThrough[n]).flatMap((w) => w.points.map((p) => ({ ...p, r: w.width })));
        const turnsOn = stage.wayAlong.filter((_, n) => stage.ways[n]!.surface === 'asphalt').flat();
        let over = 0;
        const index = geometry.index!;
        // By the triangles' middles: they can span the stage with every corner outside it.
        for (let i = 0; i < index.count; i += 3) {
          const corners = [0, 1, 2].map((k) => index.getX(i + k));
          if (corners.some((v) => loose.getX(v))) continue;
          const [x, z] = [corners.reduce((a, v) => a + position.getX(v) / 3, 0), corners.reduce((a, v) => a + position.getZ(v) / 3, 0)];
          const h = stage.project(x, z);
          if (h.surface === 'asphalt' || h.d > h.width / 2 - 1) continue;
          if (turnsOn.some(([a, b]) => h.s > a - 10 && h.s < b + 10) || crossing.some((p) => Math.hypot(p.x - x, p.z - z) < p.r)) continue;
          over++;
        }
        if (over) bad.push(`${name}: ${over} triangles of a side road's asphalt lie over the stage's gravel`);
      }
      for (const [key, a] of Object.entries({ ...geometry.attributes, instanceMatrix }) as [string, BufferAttribute | undefined][]) {
        if (!a) continue;
        seen++;
        const at = a.array.findIndex((v: number) => !Number.isFinite(v));
        if (at < 0) continue;
        const v = Math.floor(at / a.itemSize);
        const p = geometry.attributes.position!;
        const s = key === 'instanceMatrix' ? NaN : stage.project(p.getX(v), p.getZ(v)).s;
        bad.push(`${name}: ${a.array[at]} in ${key} of ${o.name || o.type}${Number.isFinite(s) ? `, about ${Math.round(s)} m along the stage` : ''}`);
      }
    });
    if (seen < 100) bad.push(`${name}: only ${seen} attributes built`);
  }
  await vite.close();
  parentPort!.postMessage(bad);
}
