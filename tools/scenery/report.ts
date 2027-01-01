import { join } from 'node:path';
import { review } from './review';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const [root, run, before] = process.argv.slice(2);
if (!run || [run, before].some((name) => name !== undefined && !/^[a-z0-9_-]+$/i.test(name))) throw Error('Invalid run name');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const plan = read('runs/' + run + '/plan.json');
// The camera must match. Width and crown cover can legitimately change.
const cameras = (text: string) =>
  JSON.stringify(JSON.parse(text).map(({ folder, at, game }: { folder: string; at: number; game: string }) => [folder, at, game]));
if (before && cameras(read('runs/' + before + '/plan.json')) !== cameras(plan)) throw Error('Different cameras');
const rows = JSON.parse(plan);
for (const r of rows) {
  const key = r.folder + '/' + r.at;
  const stem = 'runs/' + run + '/' + key;
  r.photo = stem + '.jpg';
  const perf = read(stem + '.txt');
  r.fps = parseInt(perf);
  r.scale = Number(perf.match(/dpr [^\n]+? (\d+)%/)?.[1]);
  if (!r.scale || !r.fps || !perf.includes('WebGPU')) throw Error('Invalid performance data for '+key);
  if (before) r.before = 'runs/' + before + '/' + key + '.jpg';
  for (const path of [r.photo, r.before]) if (path && !existsSync(join(root, path))) throw Error('Missing ' + path);
  for (const ext of ['png', 'jpg', 'webp']) {
    const ref = 'references/' + key + '.' + ext;
    if (existsSync(join(root, ref))) {
      r.ref = ref;
      break;
    }
  }
}
const reviewPath = run + '-notes.json';
const notes = existsSync(join(root, reviewPath)) ? JSON.parse(read(reviewPath)).notes : {};
const data = { rows, run, before, notes, base: process.env.RALLY_URL || 'http://127.0.0.1:5173' };
const html = review(JSON.stringify(data).replaceAll('<', '\\u003c'));
writeFileSync(join(root, run + '.html'), html);
console.log(rows.length, 'views,', rows.filter((r: { ref?: string }) => r.ref).length, 'references');
