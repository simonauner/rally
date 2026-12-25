import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { Wipers, fitWipers, WIPE_SCALE, WIPE_X, WIPE_Y } from '../src/render/wipers';
import { partGeometry, type ModelData } from '../src/render/models/model';

const dir = new URL('../src/render/models/', import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !['model.ts', 'bale.ts', 'cabin.ts'].includes(f))) {
  const body = file.slice(0, -3);
  const data = ((await import(new URL(file, dir).href)) as Record<string, ModelData>)[body]!;
  const glass = data.materials.indexOf('glass');
  const screen = partGeometry(data.parts.find((p) => p.name === 'body_screen')!);
  const pane = Float32Array.from(screen.getAttribute('mat').array, (n) => +(n === glass));
  screen.setAttribute('pane', new THREE.BufferAttribute(pane, 1));
  const part = data.parts.find((p) => p.name === 'wipers');
  const g = part ? partGeometry(part) : screen;
  const at = part ? new THREE.Vector3(...part.at) : new THREE.Vector3();
  const w = fitWipers(screen, g, at);
  const pos = g.getAttribute('position');
  const rest = g.getAttribute('rest');
  const map = w.map.image.data!;
  const counts = [0, 0];
  map.forEach((v, i) => {
    if (v) counts[i % 2]++;
  });
  assert.ok(
    counts.every((n) => n > 5000),
    body + ' needs two swept arcs',
  );
  w.update(1, 0);
  assert.deepEqual(pos.array, rest.array);
  // At quarter cycle both blades must cross their own half-angle contour.
  w.update(0.25, 1);
  const matches = [0, 0];
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i).add(at);
    const home = new THREE.Vector3().fromBufferAttribute(rest, i).add(at);
    if (home.z < 0 || (g === screen && (pane[i] || home.y > 0.7))) assert.ok(p.equals(home), body + ' moved glass or rear wiper');
    if (p.distanceTo(home) < 0.1) continue;
    const x = Math.floor(p.x * WIPE_SCALE + WIPE_X);
    const y = Math.floor((p.y - p.z) * Math.SQRT1_2 * WIPE_SCALE + WIPE_Y);
    for (const side of [0, 1]) {
      const time = map[(x + y * w.map.image.width) * 2 + side];
      if (Math.abs(time - 128) < 8) matches[side]++;
    }
  }
  assert.ok(
    matches.every((n) => n >= 6),
    body + ' blade does not match the water mask ' + matches,
  );
  w.update(0.5, 0);
  assert.ok(w.speed < 0);
  w.update(0.25, 0);
  assert.deepEqual(pos.array, rest.array);
  assert.equal(w.speed, 0);
  assert.equal(w.clock.value.x, -1);
  w.map.dispose();
  console.log('✓ ' + body);
}

// A light shower leaves a pause between sweeps. Heavy rain speeds up
// the same motion. A stop mid-stroke must finish the return first.
const strokes: number[] = [];
const motor = new Wipers((p) => strokes.push(p));
motor.update(0.7, 0.25);
assert.equal(strokes.at(-1), 1);
motor.update(0.7, 0.25);
assert.equal(strokes.at(-1), 0);
motor.update(1, 0.25);
assert.equal(motor.speed, 0);
motor.update(1, 0);
motor.update(0.325, 2);
assert.equal(strokes.at(-1), 1);
motor.update(0.325, 0);
assert.equal(strokes.at(-1), 0);
