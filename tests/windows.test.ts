// A dent works out a panel's normals anew: they must be those three works out, and its windows, drawn as a mesh of their own, must keep theirs.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { separateWindows } from '../src/render/carMesh';
import { partGeometry, shade, type ModelData } from '../src/render/models/model';

const dir = new URL('../src/render/models/', import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !['model.ts', 'bale.ts', 'cabin.ts'].includes(f))) {
  const body = file.slice(0, -3);
  const data = ((await import(new URL(file, dir).href)) as Record<string, ModelData>)[body]!;
  const glass = data.materials.indexOf('glass');
  let glazed = 0;
  for (const part of data.parts) {
    const g = partGeometry(part);
    const bent = g.clone();
    const at = bent.getAttribute('position');
    for (let i = 0; i < at.count; i++) at.setX(i, at.getX(i) + 0.03 * Math.sin(at.getZ(i) * 20));
    bent.deleteAttribute('lean');
    const slow = bent.clone();
    slow.computeVertexNormals();
    shade(bent);
    const normals = slow.getAttribute('normal').array;
    assert.ok(bent.getAttribute('normal').array.every((n, i) => Math.abs(n - normals[i]!) < 1e-5), `${body} ${part.name}: wrong normals`);
    if (!g.getAttribute('mat').array.includes(glass)) continue;
    shade(g);
    const whole = [...g.getAttribute('normal').array];
    const panel = new THREE.Mesh(g);
    separateWindows(panel, glass, new THREE.Material());
    assert.equal(panel.children.length, 1, `${body} ${part.name}: no windows`);
    const drawn = g.index;
    shade(g);
    assert.deepEqual([...g.getAttribute('normal').array], whole, `${body} ${part.name}: the windows' normals changed`);
    assert.equal(g.index, drawn, `${body} ${part.name}: the body draws its windows too`);
    glazed++;
  }
  assert.ok(glazed, `${body}: no panel with glass`);
  console.log(`✓ ${body}: ${glazed} panels with windows`);
}
