import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { Stage, stageByName } from '../../src/physics/stage';
import { loadGround } from '../../src/physics/loadGround';

const routes = {
  varmskog: 'Grinsbol',
  colins: 'Stor-Jangen',
  sarsjoliden: 'Önskanäs',
  royalforest: 'Ämten',
  kolksele: 'Ytterkolksele',
};

// Invert pipeline.py's local frame. Parts start at distances along the
// unsmoothed route. Each local x points west and z north.
function projection(folder: string, name: string) {
  const read = (file: string) => JSON.parse(readFileSync(new URL('../stages/' + folder + '/' + file + '.json', import.meta.url), 'utf8'));
  const config = read('config');
  const latitudes: number[] = config.anchors.map((a: number[]) => a[2]);
  const kx = 111320 * Math.cos(((latitudes.reduce((a, b) => a + b) / latitudes.length) * Math.PI) / 180);
  const ky = 110540;
  const route: { lat: number; lon: number }[] = read('route');
  let remaining = config.parts.find(([part]: string[]) => part === name)[1];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1],
      b = route[i];
    const length = Math.hypot((b.lat - a.lat) * ky, (b.lon - a.lon) * kx);
    if (length && remaining <= length) {
      const lat = a.lat + ((b.lat - a.lat) * remaining) / length;
      const lon = a.lon + ((b.lon - a.lon) * remaining) / length;
      return (x: number, z: number) => [(lat + z / ky).toFixed(7), (lon - x / kx).toFixed(7)].join(',');
    }
    remaining -= length;
  }
  throw Error('Missing start for ' + name);
}

type Checkpoint = { folder: string; at: number; reason: string; cameraAt: number; cam: number[] };
async function plan(folder: string, name: string, frozen?: Checkpoint[]) {
  const def = stageByName(name)!;
  await loadGround(def.ground);
  const stage = new Stage(def);
  const geo = projection(folder, name);
  const end = Math.floor(stage.finish);
  const points: { at: number; reason: string }[] = [];
  function add(at: number, reason: string, gap = 95) {
    at = Math.round(at);
    if (at >= 0 && at <= end && !points.some((p) => Math.abs(p.at - at) < gap)) points.push({ at, reason });
  }
  add(0, 'start');
  if (name === 'Grinsbol') for (const m of [130, 310, 410, 1100, 1670, 2950, 3560, 4500]) add(m, 'survey');
  add(end - 32, 'finish', 10);
  const cover = (s: number, side: number) => {
    const { x, z, heading: h } = stage.poseAt(s);
    return Math.round(
      ([10, 20, 30].reduce((sum, d) => sum + stage.forestAt(x + side * d * Math.cos(h), z - side * d * Math.sin(h), s, d), 0) * 100) / 3,
    );
  };
  const candidates: { at: number; reason: string; weight: number }[] = [];
  function offer(at: number, reason: string, weight: number) {
    candidates.push({ at, reason, weight });
  }
  for (const b of stage.barriers) offer(b.s - 30, 'junction', 90);
  for (const l of stage.landmarks) offer(l.from - 18, l.kind, l.kind === 'bridge' ? 120 : 65);
  for (let s = 500; s < end; s += 500) offer(s, 'interval', 40);
  for (let s = 40; s < end - 40; s += 10) {
    if (stage.surfaces[s] !== stage.surfaces[s - 10]) offer(s - 30, 'surface', 110);
    if (Math.abs(stage.widths[s + 10] - stage.widths[s - 10]) >= 1) offer(s - 25, 'width', 55);
    const bend = stage.ys[s] - (stage.ys[s - 40] + stage.ys[s + 40]) / 2;
    if (Math.abs(bend) > 0.6) offer(s - 30, bend > 0 ? 'crest' : 'dip', 55 + Math.abs(bend) * 10);
    const density = (m: number) => (cover(m, 1) + cover(m, -1)) / 2;
    const change = density(s + 30) - density(s - 30);
    if (Math.abs(change) > 25) offer(s - 25, change > 0 ? 'forest' : 'opening', Math.abs(change));
    const a = stage.poseAt(s),
      b = stage.poseAt(s + 160);
    if (s + 160 < end && Math.hypot(b.x - a.x, b.z - a.z) > 159.6) offer(s, 'straight', 50);
  }
  // Prefer one example of each feature before adding repeated features.
  candidates.sort((a, b) => b.weight - a.weight);
  for (const unique of [true, false])
    for (const c of candidates) {
      if (points.length >= 23 || (unique && points.some((p) => p.reason === c.reason))) continue;
      add(c.at, c.reason, unique ? 105 : 180);
    }
  for (let s = 250; s < end; s += 250) add(s, 'interval', 250);
  points.sort((a, b) => a.at - b.at);
  assert(points.length >= 15 && points.length <= 30);
  const views = frozen ?? points;
  return views.map(({ at, reason }, i) => {
    assert(at >= 0 && at <= end && (!i || at > views[i - 1].at), 'Check route length and checkpoint order');
    const farm = name === 'Grinsbol' && at === 410;
    const cameraAt = frozen?.[i].cameraAt ?? (farm ? 400 : at);
    const cam = frozen?.[i].cam ?? [0, 2.35, 2.6, farm ? -2 : 0, 2.35, 20, 54];
    const p = stage.poseAt(cameraAt);
    const heading = Math.round(360 - ((p.heading + Math.atan2(cam[3] - cam[0], cam[5] - cam[2])) * 180) / Math.PI) % 360;
    const coords = geo(p.x, p.z);
    const street = 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + coords + '&heading=' + heading + '&pitch=0&fov=90';
    const game = '/?etapp=' + encodeURIComponent(name) + '&at=' + cameraAt + '&car=Sora&vader=soligt&cam=' + cam.join(',');
    const width = +stage.widths[cameraAt].toFixed(2);
    assert(width > 0 && !street.includes('NaN'));
    return {
      folder,
      name,
      at,
      reason,
      cameraAt,
      cam,
      street,
      game,
      width,
      surface: stage.surfaces[cameraAt],
      left: cover(cameraAt, 1),
      right: cover(cameraAt, -1),
      season: def.autumn ? 'autumn' : 'summer',
    };
  });
}

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const previous = process.argv[3];
const frozen: Checkpoint[] | undefined = previous ? JSON.parse(readFileSync(join(out, 'runs', previous, 'plan.json'), 'utf8')) : undefined;
const rows = [];
for (const [folder, name] of Object.entries(routes)) {
  const points = await plan(
    folder,
    name,
    frozen?.filter((p) => p.folder === folder),
  );
  console.log(name, points.length, points[0].street);
  rows.push(...points);
}
writeFileSync(join(out, 'plan.json'), JSON.stringify(rows, null, 2));
