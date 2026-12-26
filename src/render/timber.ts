import * as THREE from 'three/webgpu';
import timber from '../assets/timber.webp';
import { LOG_LENGTH, type Stage } from '../physics/stage';
import { mix, rng } from '../physics/rng';

// Baked from Meshy 4K Wood. Three strips of bark above four end-grain discs.
// Mirror each strip along the trunk so the bark keeps its original proportions.
function logGeometry(variant: number) {
  const geo = new THREE.CylinderGeometry(1, 1, LOG_LENGTH, 12, 4).rotateZ(-Math.PI / 2);
  const pos = geo.getAttribute('position'), uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const normal = geo.getAttribute('normal').getX(i);
    if (Math.abs(normal) > 0.9) {
      const disc = variant + (normal > 0 ? 1 : 0);
      uv.setXY(i, (disc + 0.5) / 4 + pos.getZ(i) * 0.116, 0.125 + pos.getY(i) * 0.116);
    } else {
      uv.setXY(i, Math.round(uv.getY(i) * 4) % 2 ? 0.99 : 0.01, 0.975 - variant / 4 - Math.abs(uv.getX(i) * 2 - 1) * 0.215);
    }
  }
  return geo;
}

// Pack from the ground up. Each trunk rests on the highest point of contact
// with earlier trunks, so a change of diameter also changes the rows above.
function pile(length: number, height: number, diameter: number, random: () => number) {
  const logs: { along: number; y: number; r: number; exposed: boolean }[] = [];
  const slope = random() - 0.5;
  const phase = random() * Math.PI * 2;
  const rows = Math.ceil(height / (0.86 * diameter));
  for (let row = 0; row < rows; row++) {
    const inset = row * diameter;
    const end = length / 2 - inset * (0.75 - slope);
    let edge = -length / 2 + inset * (0.75 + slope);
    while (edge < end) {
      const r = diameter * (0.36 + random() * 0.28);
      // Roll into the lowest nearby hollow, allowing the next log to tuck
      // under a larger neighbour instead of leaving a gap in each row.
      let along = edge + r, y = Infinity;
      for (let k = row ? -3 : 0; k <= (row ? 4 : 0); k++) {
        const at = edge + r + k * r * 0.18;
        if (at + r > end + 0.08) continue;
        let level = r - 0.06;
        for (const below of logs) {
          const d = Math.abs(below.along - at);
          if (d < r + below.r) level = Math.max(level, below.y + Math.sqrt((r + below.r) ** 2 - d * d));
        }
        if (level < y) { along = at; y = level; }
      }
      edge = along + r;
      const limit = height * (0.92 + 0.1 * Math.sin(phase + along * 0.9) + 0.1 * along / length);
      if (y > limit) continue;
      for (const below of logs) if (Math.abs(below.along - along) < r) below.exposed = false;
      logs.push({ along, y, r, exposed: true });
    }
  }
  return logs;
}

export function buildTimber(stage: Stage, keep: (s: number) => boolean) {
  const group = new THREE.Group();
  const map = new THREE.TextureLoader().load(timber);
  map.colorSpace = THREE.SRGBColorSpace;
  const wood = new THREE.MeshStandardMaterial({ map, roughness: 1 });
  const snow = new THREE.MeshStandardMaterial({ color: 0xe4edfa, roughness: 1 });
  const logs = [0, 1, 2].map(logGeometry);
  const cap = new THREE.CylinderGeometry(1, 1, LOG_LENGTH, 6, 1, true, -2.7, 2.26).rotateZ(-Math.PI / 2);
  for (const { x, z, yaw, s, length, height, diameter } of stage.timberStacks) {
    if (!keep(s)) continue;
    const random = rng(mix(s * 2));
    const trunks = pile(length, height, diameter, random);
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    const ground = (u: number, v: number) => stage.heightAt(x + c * u + sn * v, z - sn * u + c * v);
    const stack = new THREE.Group();
    stack.position.set(x, ground(0, 0), z);
    stack.rotation.set(0, yaw, Math.atan((ground(LOG_LENGTH / 2, 0) - ground(-LOG_LENGTH / 2, 0)) / LOG_LENGTH), 'YXZ');
    const batches = logs.map((geo) => new THREE.InstancedMesh(geo, wood, Math.ceil(trunks.length / logs.length)));
    const cover = new THREE.InstancedMesh(cap, snow, trunks.filter((t) => t.exposed).length);
    for (const mesh of [...batches, cover]) {
      mesh.count = 0;
      mesh.castShadow = mesh.receiveShadow = true;
      stack.add(mesh);
    }
    const matrix = new THREE.Matrix4();
    const tint = new THREE.Color();
    const scale = new THREE.Vector3();
    const rotation = new THREE.Euler();
    const warmth = 0.85 + random() * 0.25;
    const snowDepth = 0.02 + random() * 0.07;
    trunks.forEach(({ along, y, r, exposed }, i) => {
      const batch = batches[i % batches.length]!;
      const offset = (random() - 0.5) * 0.72;
      const up = ground(0, along) - stack.position.y + y;
      const tilt = (random() - 0.5) * (exposed ? 0.048 : 0.016);
      const turn = (random() - 0.5) * 0.025;
      rotation.set(random() * Math.PI * 2, turn, tilt, 'YZX');
      matrix.makeRotationFromEuler(rotation).scale(scale.set(1, r, r)).setPosition(offset, up, along);
      batch.setMatrixAt(batch.count, matrix);
      const shade = (0.7 + random() * 0.55) * (exposed ? 1 : 0.85);
      batch.setColorAt(batch.count++, tint.setRGB(shade, shade * warmth, shade * warmth * warmth));
      if (exposed) {
        rotation.x = 0;
        matrix.makeRotationFromEuler(rotation).scale(scale.set(0.98, r + snowDepth * (0.6 + random()), r + 0.01)).setPosition(offset, up, along);
        cover.setMatrixAt(cover.count++, matrix);
      }
    });
    group.add(stack);
  }
  return group;
}
