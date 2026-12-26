/**
 * Every place for a sponsor, a start number and a main sponsor's name lies on paint: not over a door handle, a lock, a
 * lamp, a fuel cap or a vent, on every car. A reworked model that moves or adds a fitting fails here; the place is then
 * moved in the car's shape (src/render/bodies/).
 */
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { COMPANIES } from '../src/career/sponsors';
import { CARS } from '../src/physics/params';
import type { BodyShape } from '../src/render/bodies/shape';
import { decalTexture } from '../src/render/decals';
import { partGeometry, type ModelData } from '../src/render/models/model';

// A canvas that draws nothing: only where the decals go is read.
const ctx = new Proxy({} as Record<string | symbol, unknown>, { get: (t, k) => (k === 'measureText' ? () => ({ width: 100, actualBoundingBoxAscent: 72 }) : k in t ? t[k] : () => {}) });
Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => ctx, width: 0, height: 0 }) } });

type Field = { at: [number, number][]; w: number; h: number; slope?: number };
/** As many as a career can have, on the paint at full size. */
const SPONSORS = COMPANIES.filter((c) => c.tier !== 'main').map((c) => c.sponsor);
const MAIN = COMPANIES.find((c) => c.livery?.large)!.livery!;
/** How much of a place may lie on something else: a corner over a seal, a shut line. */
const SLACK = 0.03;
const STEP = 0.012;
const S = 400; // pixels per metre, as in decals.ts

const seen = new Set<string>();
for (const m of CARS) {
  if (seen.has(m.body + m.trim)) continue;
  seen.add(m.body + m.trim);
  const name = m.make().name;
  const file = m.body === 'kvarn240Turbo' ? 'kvarn240' : m.body;
  const shape = ((await import(`../src/render/bodies/${m.body}.ts`)) as Record<string, BodyShape>)[m.body]!;
  const b = { ...shape, ...(m.trim ? shape.trims?.[m.trim] : undefined) };
  const data = ((await import(`../src/render/models/${file}.ts`)) as Record<string, ModelData>)[file]!;
  const trim = m.trim ?? b.trim;
  const own = new Set(data.parts.filter((p) => trim && p.name.endsWith('@' + trim)).map((p) => p.name.split('@')[0]));
  const meshes = data.parts
    .filter((p) => !p.name.includes('+') && (p.name.includes('@') ? p.name.endsWith('@' + trim) : !own.has(p.name)) && !/^(tyre|disc|caliper|antenna|exhaust|roofwing)/.test(p.name))
    .map((p) => {
      const mesh = new THREE.Mesh(partGeometry(p), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      mesh.position.set(...p.at);
      mesh.updateMatrixWorld();
      mesh.name = p.name;
      return mesh;
    });
  // Each triangle's box in car coordinates: a ray is only tried on the few in its way, which is most of the test's time.
  const triangles = meshes.flatMap((mesh) => {
    mesh.geometry.computeBoundingSphere();
    const pos = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.getIndex()!;
    return Array.from({ length: index.count / 3 }, (_, i) => {
      const corners = [0, 1, 2].map((k) => index.getX(i * 3 + k));
      return { mesh, corners, box: new THREE.Box3().setFromPoints(corners.map((c) => new THREE.Vector3().fromBufferAttribute(pos, c).add(mesh.position))) };
    });
  });
  /** Those in the way of rays from `from` along `d`, which may start up to `margin` m beside it. */
  const inTheWay = (all: typeof triangles, from: THREE.Vector3[], d: THREE.Vector3, margin: number) => {
    const reach = new THREE.Box3().setFromPoints(from).union(new THREE.Box3().setFromPoints(from.map((o) => o.clone().addScaledVector(d, 10)))).expandByScalar(margin);
    return all.filter((t) => t.box.intersectsBox(reach));
  };
  /** The meshes with only these triangles. */
  const cut = (some: typeof triangles) =>
    [...new Set(some.map((t) => t.mesh))].map((mesh) => {
      const part = mesh.clone();
      part.geometry = new THREE.BufferGeometry().setIndex(some.filter((t) => t.mesh === mesh).flatMap((t) => t.corners));
      part.geometry.boundingSphere = mesh.geometry.boundingSphere;
      for (const key of ['position', 'mat']) part.geometry.setAttribute(key, mesh.geometry.getAttribute(key));
      return part;
    });
  const wheels = m.make().wheels;
  const wheelZ = [wheels.find((w) => w.front)!.mount[2], wheels.find((w) => !w.front)!.mount[2]] as const;

  /** The ray from outside onto a place on the canvas, the inverse of bodyDecals and roofDecals. */
  const ray = (X: number, Y: number, cx: number, cy: number): [THREE.Vector3, THREE.Vector3] => {
    if (cy < 320) return [new THREE.Vector3(3, b.belt - (Y - 16) / S, b.nose - (X - 16) / S), new THREE.Vector3(-1, 0, 0)];
    if (cy < 672) return [new THREE.Vector3(-3, b.belt - (Y - 336) / S, b.tail + (X - 16) / S), new THREE.Vector3(1, 0, 0)];
    if (cx < 688 && cy > 1150) return [new THREE.Vector3((344 - X) / S, (1300 - Y) / S, -5), new THREE.Vector3(0, 0, 1)];
    if (cx < 688) return [new THREE.Vector3((344 - X) / S, 3, b.backlight[0] - (Y - 672) / S), new THREE.Vector3(0, -1, 0)];
    if (cx < 1360) return [new THREE.Vector3((X - 1024) / S, 3, b.screen[0] + (Y - 672) / S), new THREE.Vector3(0, -1, 0)];
    return [new THREE.Vector3((1704 - X) / S, 3, b.screen[1] - (Y - 672) / S), new THREE.Vector3(0, -1, 0)];
  };
  /** The parts and materials other than paint that cover too much of a field, for the narrowest to the widest logos. */
  const covered = ({ w, h, slope = 0 }: Field, [cx, cy]: [number, number], ratios: number[] | null) => {
    const found = new Map<string, number>();
    let all = 0;
    const [from, along] = ray(cx - (w * S) / 2, cy - (h * S) / 2, cx, cy);
    const near = inTheWay(triangles, [from, ray(cx + (w * S) / 2, cy + (h * S) / 2, cx, cy)[0]], along, 0.1);
    for (let u = -w / 2; u <= w / 2; u += STEP) {
      const column: THREE.Vector3[] = [];
      for (let v = -h / 2; v <= h / 2; v += STEP) {
        if (ratios && !ratios.some((r) => Math.abs(v) <= Math.min(h, w / r) / 2 && Math.abs(u) <= (r * Math.min(h, w / r)) / 2)) continue;
        const [o] = ray(cx + u * S, cy + v * S, cx, cy);
        o.y += (o.z - ray(cx, cy, cx, cy)[0].z) * slope;
        column.push(o);
      }
      const ahead = cut(inTheWay(near, column, along, 0.001));
      for (const o of column) {
        all++;
        const hit = new THREE.Raycaster(o, along).intersectObjects(ahead)[0];
        const material = hit && data.materials[(hit.object as THREE.Mesh).geometry.getAttribute('mat').getX(hit.face!.a)]!;
        if (material !== 'paint') found.set(`${hit?.object.name}:${material}`, (found.get(`${hit?.object.name}:${material}`) ?? 0) + 1);
      }
    }
    return [...found.values()].reduce((a, n) => a + n, 0) > SLACK * all ? [...found.keys()].join(' ') : '';
  };

  const bad: string[] = [];
  for (const livery of [undefined, MAIN]) {
    const { slots, plates } = decalTexture(b, wheelZ, new THREE.Color(m.paint), '7', SPONSORS, livery).userData as { slots: Field[]; plates: Field[] };
    assert.equal(slots.length, SPONSORS.length, `${name}: not room for every sponsor`);
    // The logos are 3.6 to 6.3 times as wide as they are high.
    for (const [kind, fields] of [['sponsor', slots], ['plate', plates]] as const)
      fields.forEach((f, i) => f.at.forEach((at) => {
        const what = covered(f, at, kind === 'sponsor' ? [3.6, 4.9, 6.3] : null);
        // A number plate lies over a moulding along the door, as on a real car.
        if (what && !(kind === 'plate' && /^(body_door\w*:black ?)+$/.test(what))) bad.push(`${livery ? 'livery, ' : ''}${kind} ${i} at ${ray(...at, ...at)[0].toArray().map((x) => x.toFixed(2))}: ${what}`);
      }));
  }
  assert.deepEqual(bad, [], `${name}: decals over fittings`);
  meshes.forEach((mesh) => mesh.geometry.dispose());
  console.log(`OK   ${name}: ${SPONSORS.length} sponsors, the number plates and a main sponsor's name on paint`);
}
