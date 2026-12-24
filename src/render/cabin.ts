import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Tier } from '../career/career';
import type { BodyShape } from './bodies/shape';
import { soraTurbo } from './bodies/soraTurbo';
import { cabin } from './models/cabin';
import { partGeometry } from './models/model';

const geometry = (name: string) => partGeometry(cabin.parts.find(part => part.name === name)!);
const occupant = geometry('driver');
const seats = {
  standard: geometry('standard'),
  sport: geometry('sport'),
  pro: geometry('pro'),
};

/** One dark mesh per car. Keep the headrests below the roof and inside the side windows. */
export function buildCabin(b: BodyShape, crew: boolean, tier: Tier, fitted: readonly string[] = []) {
  const seat = tier === 4 || fitted.includes('seat-pro') ? seats.pro : fitted.includes('seat-sport') ? seats.sport : seats.standard;
  const scale = Math.min(1, b.cabinHalfX / 0.72, (b.roof - b.belt) / 0.46);
  const height = b.roof - 0.08 - 0.47 * scale;
  const z = (b.screen[0] + b.screen[1]) / 2 - 0.59 * scale;
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * 0.34 * scale;
    const size = 0.47 * scale;
    parts.push(seat.clone().scale(size, size, size).translate(x, height, z));
    if (crew) {
      const drop = side > 0 ? 0.04 : 0.06;
      parts.push(occupant.clone().scale(scale, scale, scale).translate(x, height - drop * scale, z + 0.35 * scale));
    }
  }
  if (b === soraTurbo) {
    // Coupé interior seen through the glass. Share one draw call with the seats.
    const block = (x: number, y: number, z: number, w: number, h: number, d: number) =>
      new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    parts.push(
      block(0, 0.305, 0.499, 1.33, 0.17, 0.31),
      new THREE.SphereGeometry(1, 24, 10).scale(0.69, 0.075, 0.24).translate(0, 0.37, 0.46),
      new THREE.SphereGeometry(1, 16, 8).scale(0.195, 0.092, 0.143).translate(-0.34, 0.43, 0.4),
      block(0, 0.198, 0.287, 0.19, 0.27, 0.18),
      block(0, 0.11, -0.07, 0.15, 0.15, 0.65),
      block(0, 0.735, 0.101, 0.224, 0.058, 0.029),
      block(0, 0.778, 0.106, 0.024, 0.066, 0.025),
    );
    for (const sign of [-1, 1]) {
      parts.push(block(sign * 0.69, 0.18, -0.07, 0.042, 0.4, 1.19),
        block(sign * 0.659, 0.285, -0.08, 0.055, 0.06, 0.49));
    }
    const wheel = new THREE.TorusGeometry(0.164, 0.016, 7, 32);
    const hub = new THREE.CylinderGeometry(0.057, 0.052, 0.085, 16).rotateX(Math.PI / 2);
    for (const piece of [wheel, hub, block(0, 0, 0, 0.32, 0.033, 0.024), block(0, -0.09, 0, 0.032, 0.15, 0.026)]) {
      parts.push(piece.rotateX(0.42).translate(-0.34, 0.438, 0.19));
    }
    for (const g of parts) {
      for (const attr of Object.keys(g.attributes)) {
        if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
      }
    }
  }
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ color: 0x24262a, side: THREE.DoubleSide }));
}
