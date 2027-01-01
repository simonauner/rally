import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { CARS } from '../src/physics/params';
import { BumperMounts } from '../src/render/bumper';
import { holdUp } from '../src/render/cageHold';
import { BODIES, DeformablePart, MirrorPart, RigidPart, braceWindows, MAX_DENT } from '../src/render/carMesh';
import { REARS } from '../src/render/rearDent';
import { FRONTS } from '../src/render/frontDent';
import { partGeometry, type ModelData } from '../src/render/models/model';

const tri = new THREE.Triangle(), centre = new THREE.Vector3(), nearest = new THREE.Vector3();
for (const model of CARS) for (const end of [1, -1]) {
  const { body } = model;
  const label = end === 1 ? 'front' : 'rear';
  const name = model.make().name + ' ' + label;
  const shell = body === 'kvarn240Turbo' ? 'kvarn240' : body;
  const data: ModelData = (await import('../src/render/models/' + shell + '.ts'))[shell];
  const profile = end === 1 ? FRONTS[body] : REARS[body];
  const { nose, tail, halfX } = BODIES[body];
  const face = end === 1 ? nose : tail;
  // An oblique corner strike moves the lamp with its mounts without warping the lens.
  for (const p of data.parts.filter(p => p.name.startsWith(end === 1 ? 'headlight_' : 'taillight_'))) {
    const home = new THREE.Vector3(...p.at);
    const lamp = new RigidPart(partGeometry(p), new THREE.Material(), 0.35, home.clone());
    const hit = new THREE.Vector3(Math.sign(home.x) * halfX, home.y, face);
    const dir = new THREE.Vector3(0, 0.65, -end).normalize();
    lamp.dent(hit, dir, 0.1, 0.75, profile.dent(hit, dir));
    lamp.commit();
    const { geometry, position, quaternion } = lamp.mesh;
    assert.deepEqual(geometry.getAttribute('position').array, lamp.orig, name);
    // High lamps on the rear pillars can be outside the crumple zone.
    if (lamp.disp.some(v => v !== 0)) assert.ok(position.distanceTo(home) > 0, name + ' lamp stayed behind');
    assert.ok(Math.abs(quaternion.length() - 1) < 1e-6, name);
    if (body === 'henryTurbo4x4' && end === 1) assert.ok(quaternion.w < 0.99999, name + ' lamp did not turn');
    lamp.dent(home, new THREE.Vector3(-Math.sign(home.x), 0, 0), 0.08, 0.75);
    lamp.commit();
    assert.ok(position.distanceTo(home) > 0.001, name + ' side strike');
    lamp.scale(0.5);
    assert.deepEqual(geometry.getAttribute('position').array, lamp.orig, name);
    lamp.reset();
    assert.ok(position.distanceTo(home) < 1e-6 && quaternion.w === 1, name + ' lamp repair');
  }
  const trim = model.trim ?? BODIES[body].trim;
  const panels = data.parts.filter(p => {
    if (!p.name.startsWith('body_') || p.name === 'body_floor') return false;
    return p.name.includes('@') ? p.name.endsWith('@' + trim) : !data.parts.some(other => other.name === p.name + '@' + trim);
  }).map(p => {
    const part = new DeformablePart(partGeometry(p), new THREE.Material(), 0.35);
    part.mesh.name = p.name.split('@')[0]!;
    if (part.mesh.name === 'body_bumper_' + label) part.travel = profile.beamTravel;
    part.brace(profile.supports);
    return part;
  });
  const lid = panels.find(p => end === 1 ? p.mesh.name === 'body_bonnet' : /^body_(bootlid|tailgate|hatch)$/.test(p.mesh.name))!;
  const bumper = panels.find(p => p.mesh.name === 'body_bumper_' + label)!;
  // The damage log rounds contact coordinates to decimetres and merges repeated blows.
  const mounts = new BumperMounts(end === 1 ? 1 : -1, bumper.orig);
  const x = mounts.bounds.max.x;
  const corner = [Math.round(x * 10) / 10, 0, Math.round(face * 10) / 10, -1, 0, 0];
  const offset = new THREE.Vector3();
  mounts.hit([x, 0, -face, -1, 0, 0], 3500);
  mounts.hit(corner, 500);
  assert.equal(mounts.broken, 0, name + ' minor hit');
  mounts.hit(corner, 600);
  assert.equal(mounts.broken, 1, name + ' outer clip');
  const firstDrop = mounts.offset(offset, x).y;
  assert.ok(Math.abs(firstDrop + 0.33 * x * 0.227 / 2) < 0.001 && offset.z * end > 0, name + ' loose corner');
  assert.equal(mounts.offset(offset, -x).length(), 0, name + ' other corner');
  mounts.hit(corner, 1600);
  const nextDrop = mounts.offset(offset, x).y;
  assert.ok(nextDrop < firstDrop && !mounts.gone, name + ' hanging');
  mounts.reset();
  mounts.hit(corner, 2700);
  assert.equal(mounts.offset(offset, x).y, nextDrop, name + ' merged hits');
  mounts.hit(corner, 3500);
  mounts.hit(corner, 3500);
  assert.ok(mounts.gone, name + ' torn off');
  mounts.reset();
  assert.equal(mounts.offset(offset, x).length(), 0, name + ' reattached');
  // Some cars carry the rear glass on the moving tailgate, others have a separate pane.
  const glass = data.materials.indexOf('glass');
  const fittings = data.parts.filter(p => /^(mirror_[LR]|wing|roofwing)$/.test(p.name)).map(p => {
    const Part = p.name.startsWith('mirror_') ? MirrorPart : RigidPart;
    const part = new Part(partGeometry(p), new THREE.Material(), 0.35, new THREE.Vector3(...p.at));
    part.mesh.name = p.name;
    return part;
  });
  braceWindows(panels, fittings, glass);
  if (end === 1) {
    for (const part of fittings) {
      const { mesh, at } = part;
      const label = name + ' ' + mesh.name;
      const mirror = part instanceof MirrorPart;
      const impact = at.clone();
      if (!mirror) impact.x = 0.54;
      const dir = mirror ? new THREE.Vector3(-Math.sign(at.x), 0, 0) : new THREE.Vector3(0, -1, 0);
      part.dent(impact, dir, 0.1, 0.5);
      part.commit();
      assert.deepEqual(mesh.geometry.getAttribute('position').array, part.orig, label);
      assert.ok(mesh.quaternion.w < 0.999999, label + ' did not rotate');
      if (mirror) assert.ok(mesh.position.z < at.z, label + ' folded the wrong way');
      const turn = mesh.quaternion.w;
      part.scale(0.5);
      assert.ok(mesh.quaternion.w > turn, label + ' did not straighten');
      part.reset();
      assert.ok(mesh.position.distanceTo(at) < 1e-6 && mesh.quaternion.w === 1, label + ' repair');
    }
    for (const panel of panels) {
      const mat = panel.mesh.geometry.getAttribute('mat');
      const pos = panel.mesh.geometry.getAttribute('position');
      const first = mat.array.indexOf(glass);
      if (first < 0) continue;
      const hit = new THREE.Vector3().fromBufferAttribute(pos, first);
      panel.dent(hit, hit.clone().normalize().negate(), 0.25, 0.75);
      panel.commit();
      for (let i = 0; i < mat.count; i++) {
        if (mat.getX(i) !== glass) continue;
        assert.ok(new THREE.Vector3().fromBufferAttribute(pos, i).equals(centre.fromArray(panel.orig, i * 3)), name + ' bent glass');
      }
      panel.reset();
    }
  }
  const checkWindow = () => {
    for (const p of panels) {
      if (p !== lid && p.mesh.name !== 'body_backlight') continue;
      const g = p.mesh.geometry;
      const mat = g.getAttribute('mat');
      const pos = g.getAttribute('position');
      for (let i = 0; i < mat.count; i++) {
        if (mat.getX(i) !== glass) continue;
        assert.equal(pos.getZ(i), p.orig[i * 3 + 2], `${name}: glass folded with the lid`);
      }
    }
  };
  const clearance = () => {
    let gap = Infinity, panel = '';
    for (const p of panels) {
      const pos = p.mesh.geometry.getAttribute('position');
      for (const { v } of p.near!) {
        tri.setFromAttributeAndIndices(pos, ...v);
        const x0 = Math.min(tri.a.x, tri.b.x, tri.c.x), x1 = Math.max(tri.a.x, tri.b.x, tri.c.x);
        const z0 = Math.min(tri.a.z, tri.b.z, tri.c.z), z1 = Math.max(tri.a.z, tri.b.z, tri.c.z);
        for (const b of profile.supports) {
          const reach = gap + b.r;
          if (b.x < x0 - reach || b.x > x1 + reach || b.z < z0 - reach || b.z > z1 + reach) continue;
          centre.set(b.x, b.y, b.z);
          const d = tri.closestPointToPoint(centre, nearest).distanceTo(centre) - b.r;
          if (d < gap) { gap = d; panel = p.mesh.name; }
        }
      }
    }
    assert.ok(Number.isFinite(gap) && gap > 0.003, `${name}: ${panel} only ${gap * 1000} mm from a rail`);
    return Math.round(gap * 1000);
  };
  const report = [clearance()];
  let stopped = false;
  // A central hit, an oblique corner, a narrow offset hit, then the wing pushed into its rail.
  for (const [x, z, dx, dy, dz] of [
    [0, face, 0, 0, -end],
    [-0.7 * halfX, face - end * 0.18, 0.2, 0.6, -0.8 * end],
    [0.38 * halfX, face - end * 0.04, 0, 0, -end],
    [-0.92 * halfX, profile.hitFrom + end * 0.02, 1, 0, -0.55 * end],
  ]) {
    const hit = new THREE.Vector3(x, 0.1, z), dir = new THREE.Vector3(dx, dy, dz).normalize();
    assert.ok(end * (z - profile.hitFrom) > 0 && end * dir.z < -0.45, `${name}: expected an end hit`);
    const dent = profile.dent(hit, dir);
    for (const p of panels) p.reset();
    for (let i = 0; i < 2; i++) {
      for (const p of panels) p.dent(hit, dir, 0.21, 0.75, dent);
      holdUp(panels);
      for (const p of panels) p.commit();
      if (end === -1) checkWindow();
      stopped ||= panels.some(p => p.share.some(v => v < 0.99));
      const gap = clearance();
      if (i === 1) report.push(gap);
    }
    if (x === 0) {
      // At least one bumper vertex must bottom out on the beam before the general dent limit.
      const bottomed = bumper.orig.some((px, i) => {
        if (i % 3) return false;
        const limit = profile.beamTravel(px, bumper.orig[i + 1]!, MAX_DENT);
        return limit < MAX_DENT - 0.01 && Math.abs(bumper.disp[i + 2]! + end * limit) < 0.001;
      });
      assert.ok(bottomed, `${name}: a central hit missed the bumper beam`);
      const shown = lid.mesh.geometry.getAttribute('position');
      assert.ok(lid.orig.some((y, i) => i % 3 === 1 && shown.array[i]! - y > (end === 1 ? 0.06 : 0.02)), `${name}: lid did not fold`);
    }
    for (const p of panels) p.scale(0.5);
    clearance();
  }
  assert.ok(stopped, `${name}: none of the impacts reached a rail`);
  console.log(`✓ ${name}: rail clearance in mm, intact then after each pair of hits: ${report.join(', ')}`);
}
