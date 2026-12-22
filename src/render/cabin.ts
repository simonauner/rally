import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Tier } from '../career/career';
import type { BodyShape } from './bodies/shape';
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
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ color: 0x24262a, side: THREE.DoubleSide }));
}
