// The landscape a worker builds (src/render/landscapeWorker.ts) from what the page sends it: the same as the page's own.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import type { BufferGeometry } from 'three';
import { loadedGround } from '../src/physics/ground';
import { loadGround } from '../src/physics/loadGround';
import { Stage } from '../src/physics/stage';
import { stageByName } from '../src/physics/stages';
import { farLandOf, loadFarLandData } from '../src/render/farLandData';
import { standsOf } from '../src/render/forestStand';
import { makeLandscape } from '../src/render/landscape';
import { restoreLandscape, type Landscape } from '../src/render/landscapeData';
import type { LandscapeJob, LandscapeMessage } from '../src/render/landscapeWorker';
import { useStands } from '../src/render/standAt';

// It carries neither the renderer, which needs a page, nor the stages' data, which the page already has (over 5 MB).
const src = join(import.meta.dirname, '../src');
const reached = new Set<string>();
(function follow(file: string) {
  if (reached.has(file)) return;
  reached.add(file);
  for (const [, types, from] of readFileSync(file, 'utf8').matchAll(/^(?:import|export|\}) ?(type )?(?:[^'\n;]*?)from '([^']+)';/gm)) {
    if (types) continue;
    assert.ok(from === 'three' || from!.startsWith('.'), `${relative(src, file)} imports ${from}`);
    const next = join(dirname(file), `${from}.ts`);
    if (existsSync(next)) follow(next);
  }
})(join(src, 'render/landscapeWorker.ts'));
for (const needed of ['render/landscape.ts', 'render/lakes.ts', 'physics/stage.ts']) assert.ok(reached.has(join(src, needed)), needed);
for (const heavy of ['physics/stages.ts', 'render/standData.ts', 'render/trees.ts']) assert.ok(!reached.has(join(src, heavy)), `${heavy} in the worker`);

// Real ground, far land, lakes and the forest's strips; the messages cloned on their way in and out as between threads.
const def = stageByName('Grinsbol')!;
// Only its first 500 m, to be quick.
const short = { ...def, points: def.points.slice(0, 1 + def.points.findIndex((_, i, all) => i > 2 && all.slice(1, i + 1).reduce((m, p, k) => m + Math.hypot(p.x - all[k]!.x, p.z - all[k]!.z), 0) > 500)) };
await loadGround(short.ground);
const farLand = await loadFarLandData(short);
assert.ok(farLand);
const finish = (making: ReturnType<typeof makeLandscape>) => {
  for (;;) {
    const r = making.next();
    if (r.done) return r.value;
  }
};
const own = finish(makeLandscape(new Stage(short), farLandOf(short, farLand)));

const messages: LandscapeMessage[] = [];
const worker = { postMessage: (m: LandscapeMessage, o?: StructuredSerializeOptions) => void messages.push(structuredClone(m, o)) } as unknown as { onmessage: (e: { data: LandscapeJob }) => void };
Object.assign(globalThis, { self: worker });
await import('../src/render/landscapeWorker');
const job: LandscapeJob = structuredClone({ def: short, ground: short.ground!.map(({ part }): [string, NonNullable<ReturnType<typeof loadedGround.get>>] => [part, loadedGround.get(part)!]), stands: standsOf(short), farLand });
assert.deepEqual(Object.keys(job.stands), ['Grinsbol']);
// The worker's own modules start out empty.
loadedGround.clear();
useStands({});
worker.onmessage({ data: job });

const progress = messages.filter((m) => typeof m === 'number');
assert.ok(progress.length > 3 && progress.every((p, i) => p >= (progress[i - 1] ?? 0) && p < 1), 'progress only goes up');
const last = messages.at(-1)!;
assert.ok(typeof last !== 'number' && messages.length === progress.length + 1);
const sent = restoreLandscape(last.tiles, last.scenery, true)!;
const plain = ({ ground, ring, lakes }: Landscape) => {
  const arrays = (geo: BufferGeometry) => [geo.index!.array, ...Object.entries(geo.attributes).map(([name, { array }]) => [name, array])];
  return { ground: ground.map(arrays), ring, lakes: lakes!.map(arrays) };
};
assert.ok(own.ground.length && own.ring.trees.length && own.lakes.length, 'there is something of each to compare');
assert.deepEqual(plain(sent), plain(own));
console.log(`The worker's landscape is the page's: ${own.ground.length} ground tiles, ${own.ring.trees.length} tiles of forest, ${own.lakes.length} lakes, in ${progress.length} steps.`);
