// The roll cage is rigid: however hard a car is hit, its panels dent only until they meet the tubes and never pass
// through them, and dent as deep as ever where there is no tube.
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { tierOf } from '../src/career/career';
import { CARS } from '../src/physics/params';
import { holdUp } from '../src/render/cageHold';
import { DeformablePart, MAX_DENT } from '../src/render/carMesh';
import { partGeometry, type ModelData } from '../src/render/models/model';
import { cageBalls, rollCage } from '../src/render/rollCage';

const tri = new THREE.Triangle();
const v = new THREE.Vector3();
const at = new THREE.Vector3();
const box = new THREE.Box3();

for (const model of CARS) {
  const { body } = model;
  const name = model.make().name;
  const shell = body === 'kvarn240Turbo' ? 'kvarn240' : body;
  const data: ModelData = (await import('../src/render/models/' + shell + '.ts'))[shell];
  const b = (await import('../src/render/bodies/' + body + '.ts'))[body];
  const cage = cageBalls(rollCage(body, tierOf(name)));
  const reach = Math.max(...cage.map((c) => c.r));
  const panels = data.parts.filter((p) => /^body(_|$)/.test(p.name)).map((p) => new DeformablePart(partGeometry(p), new THREE.Material()));
  const braceStart = performance.now();
  for (const p of panels) p.brace(cage);
  const bracing = performance.now() - braceStart;

  /** Triangles with a tube through them, as the car is drawn. */
  const through = () => {
    let n = 0;
    for (const { mesh: { geometry: g }, near } of panels) {
      const pos = g.getAttribute('position');
      // Only the balls within reach of the panel, then of the triangle, are measured to: that is what takes time.
      box.setFromBufferAttribute(pos as THREE.BufferAttribute).expandByScalar(reach);
      const close = cage.filter((c) => box.containsPoint(at.set(c.x, c.y, c.z)));
      for (const t of near!) {
        tri.setFromAttributeAndIndices(pos, ...t.v);
        box.makeEmpty().expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c).expandByScalar(reach);
        if (close.some((c) => box.containsPoint(at.set(c.x, c.y, c.z)) && tri.closestPointToPoint(at, v).distanceToSquared(at) < (c.r - 0.0005) ** 2)) n++;
      }
    }
    return n;
  };
  const deepest = () => Math.max(...panels.map((p) => p.disp.reduce((m, _, i) => (i % 3 ? m : Math.max(m, p.share[i / 3]! * Math.hypot(p.disp[i]!, p.disp[i + 1]!, p.disp[i + 2]!))), 0)));

  const x = b.halfX, window = (b.belt + b.roof) / 2;
  const hits: Record<string, number[][]> = {
    side: [[x, 0.3, -0.6, -1, 0, 0], [x, 0.3, 0.1, -1, 0, 0]],
    windows: [[-x * 0.8, window, -0.3, 1, 0, 0]],
    roof: [[0.2, b.roof, -0.4, 0, -1, 0], [-0.25, b.roof, -0.9, 0, -1, 0]],
    corner: [[x * 0.7, b.roof - 0.05, -0.5, -0.7, -0.7, 0]],
  };
  const report: string[] = [];
  // Only what a hit moves is sent to the GPU again, and a repair leaves no trace of it.
  const nose = panels.map((p) => ({ p, position: p.mesh.geometry.getAttribute('position') as THREE.BufferAttribute }));
  const sent = nose.map(({ position }) => position.version);
  const again = () => nose.filter(({ position }, i) => position.version !== sent[i]).length;
  for (const p of panels) p.dent(new THREE.Vector3(0, 0.3, 40), new THREE.Vector3(0, 0, -1), 0.32, 0.75), p.commit();
  assert.equal(again(), 0, `${name}: a hit nowhere near the car shades it anew`);
  for (const p of panels) p.dent(new THREE.Vector3(0, 0.3, b.nose), new THREE.Vector3(0, 0, -1), 0.32, 0.75), p.commit();
  assert.ok(again() > 0, `${name}: a hit on the nose moves nothing`);
  for (const p of panels) p.reset();
  assert.ok(nose.every(({ p, position }) => position.array.every((v, i) => v === p.orig[i])), `${name}: a repair leaves a dent`);
  for (const [kind, points] of Object.entries(hits)) {
    for (const p of panels) p.reset();
    let slowest = 0;
    for (let blow = 0; blow < 3; blow++) {
      for (const h of points) for (const p of panels) p.dent(new THREE.Vector3(h[0], h[1], h[2]), new THREE.Vector3(h[3], h[4], h[5]), 0.32, 0.75);
      const start = performance.now();
      holdUp(panels);
      slowest = Math.max(slowest, performance.now() - start);
      for (const p of panels) p.commit();
      assert.equal(through(), 0, `${name}, ${kind}, blow ${blow + 1}: the cage comes through the body`);
    }
    assert.ok(deepest() > MAX_DENT * 0.9, `${name}, ${kind}: the cage keeps the whole body from denting`);
    // Half way through a repair.
    for (const p of panels) p.scale(0.5);
    assert.equal(through(), 0, `${name}, ${kind}: the cage comes through while the body is mended`);
    for (const p of panels) p.share.fill(1), p.scale(2);
    assert.ok(through() > 0, `${name}, ${kind}: this hit would not reach the cage anyway`);
    report.push(`${kind} ${slowest.toFixed(0)} ms`);
  }
  console.log(`✓ ${name}: braced in ${bracing.toFixed(0)} ms, ${report.join(', ')}`);
}
