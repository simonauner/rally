// The cage shares a draw call with the crew. Check the actual triangles in
// the undamaged car, including the widest optional seats and both works trims.
import assert from 'node:assert/strict';
import { Box3, Color, Ray, Triangle, Vector3, type BufferGeometry } from 'three';
import { tierOf } from '../src/career/career';
import { CARS } from '../src/physics/params';
import { buildCabin } from '../src/render/cabin';
import { partGeometry, type ModelData } from '../src/render/models/model';
import { rollCage } from '../src/render/rollCage';

const ray = new Ray();
const hit = new Vector3();
function crosses(a: Vector3, b: Vector3, face: Triangle) {
  ray.origin.copy(a);
  ray.direction.subVectors(b, a).normalize();
  return ray.intersectTriangle(face.a, face.b, face.c, false, hit) && a.distanceToSquared(hit) <= a.distanceToSquared(b);
}
function cuts(a: Triangle, b: Triangle) {
  return crosses(a.a, a.b, b) || crosses(a.b, a.c, b) || crosses(a.c, a.a, b);
}

function triangles(g: BufferGeometry, count = g.index!.count) {
  const pos = g.getAttribute('position');
  const index = g.index!.array;
  const result = [];
  for (let i = 0; i < count; i += 3) {
    const face = new Triangle().setFromAttributeAndIndices(pos, index[i]!, index[i + 1]!, index[i + 2]!);
    result.push({ face, box: new Box3().setFromPoints([face.a, face.b, face.c]) });
  }
  return result;
}

for (const model of CARS) {
  const { body } = model;
  const name = model.make().name;
  const tier = tierOf(name);
  const shell = body === 'kvarn240Turbo' ? 'kvarn240' : body;
  const data: ModelData = (await import('../src/render/models/' + shell + '.ts'))[shell];
  const shape = (await import('../src/render/bodies/' + body + '.ts'))[body];
  const { steel, padding } = rollCage(body, tier);
  const cage = [...triangles(steel), ...triangles(padding)];
  assert.ok(cage.length && cage.every(t => t.face.getArea() > 0), name + ': missing or degenerate cage');
  const bounds = cage.reduce((b, t) => b.union(t.box), new Box3());
  function check(faces: ReturnType<typeof triangles>, part: string) {
    for (const a of faces) {
      if (!a.box.intersectsBox(bounds)) continue;
      for (const b of cage) {
        if (a.box.intersectsBox(b.box) && (cuts(a.face, b.face) || cuts(b.face, a.face))) {
          assert.fail(name + ': cage crosses ' + part + ' near ' + hit.toArray().map(x => Math.round(x * 1000)));
        }
      }
    }
  }
  for (const part of data.parts) {
    if (part.name.startsWith('body')) check(triangles(partGeometry(part).translate(...part.at)), part.name);
  }
  for (const seat of tier === 4 ? ['seat-pro'] : ['standard', 'seat-sport', 'seat-pro']) {
    const fitted = tier === 4 || seat === 'standard' ? [] : [seat];
    const mesh = buildCabin(body, shape, true, tier, fitted);
    const expected = seat === 'standard' ? 0x101114 : 0xe31923;
    const { color, position } = mesh.geometry.attributes;
    const sides = new Set<number>();
    const tint = new Color();
    for (let i = 0; i < color.count; i++) {
      tint.fromBufferAttribute(color, i);
      if (tint.getHex() === expected) sides.add(Math.sign(position.getX(i)));
    }
    assert.ok(sides.has(-1) && sides.has(1), name + ': missing ' + seat + ' harness');
    // The cage is appended last in the combined cabin geometry.
    const crewIndices = mesh.geometry.index!.count - 3 * cage.length;
    assert.ok(crewIndices > 0 && !mesh.geometry.groups.length, name + ': expected one merged cabin');
    check(triangles(mesh.geometry, crewIndices), seat);
  }
  console.log('✓', name, cage.length);
}
