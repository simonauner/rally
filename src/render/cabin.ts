import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Tier } from '../career/career';
import type { BodyShape } from './bodies/shape';
import type { CarModel } from '../physics/params';
import { rollCage } from './rollCage';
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

/** The single rear strap wraps the crossbar, then splits towards the shoulders. */
function harness(anchor: THREE.Vector3, seat: THREE.BufferGeometry, x: number, height: number, z: number, scale: number) {
  const width = 0.058 * scale;
  // Shoulder slots in seat-local metres, or the top of the standard backrest.
  const [offset, rise, depth] = seat === seats.standard ? [0.1, 0.215, 0.28]
    : seat === seats.sport ? [0.07, 0.245, 0.24] : [0.095, 0.245, 0.22];
  const shoulder = new THREE.Vector3(x, height + rise * scale, z - depth * scale);
  const fork = anchor.clone().lerp(shoulder, 0.56).setX(x).setY(height + 0.258 * scale);
  // Keep the edges parallel to the bar across folds and at the Y junction.
  const strap = (...points: THREE.Vector3[]) => {
    const strip = new THREE.PlaneGeometry(width, 1, 1, points.length - 1);
    const pos = strip.getAttribute('position');
    points.forEach(({ x, y, z }, i) => {
      pos.setXYZ(2 * i, x - width / 2, y, z);
      pos.setXYZ(2 * i + 1, x + width / 2, y, z);
    });
    strip.computeVertexNormals();
    return strip;
  };
  const loop = new THREE.CylinderGeometry(0.022, 0.022, width, 12, 1, true)
    .rotateZ(Math.PI / 2).translate(...anchor.toArray());
  const start = anchor.clone().setY(anchor.y + 0.022);
  const branches = [-1, 1].map(side => {
    const end = shoulder.clone().setX(x + side * offset * scale);
    const bend = new THREE.Vector3(end.x, height + 0.27 * scale, z - 0.36 * scale);
    return strap(fork, bend, end);
  });
  const buckle = new THREE.BoxGeometry(0.078 * scale, 0.014, 0.035).translate(...fork.toArray());
  return { webbing: mergeGeometries([loop, strap(start, fork), ...branches]), buckle };
}

/** One cabin mesh per car. Keep the headrests below the roof and inside the side windows. */
export function buildCabin(body: CarModel['body'], b: BodyShape, crew: boolean, tier: Tier, fitted: readonly string[] = []) {
  const seat = tier === 4 || fitted.includes('seat-pro') ? seats.pro : fitted.includes('seat-sport') ? seats.sport : seats.standard;
  const scale = Math.min(1, b.cabinHalfX / 0.72, (b.roof - b.belt) / 0.46);
  // Leave room for the padded roof rails and the upper windscreen bar.
  const cage = rollCage(body, tier);
  const headroom = 0.148;
  const height = b.roof - headroom - 0.47 * scale;
  const z = (b.screen[0] + b.screen[1]) / 2 - 0.59 * scale;
  // Keep the seat bolsters inside the coupé door crosses and align the steering wheel.
  const seatOffset = cage.seatOffset;
  const parts: THREE.BufferGeometry[] = [];
  const belts = new Set<THREE.BufferGeometry>();
  const beltColor = seat === seats.standard ? 0x101114 : 0xe31923;
  for (const side of [-1, 1]) {
    const x = side * seatOffset * scale;
    const size = 0.47 * scale;
    parts.push(seat.clone().scale(size, size, size).translate(x, height, z));
    const anchor = new THREE.Vector3(x * 0.48, cage.tower[1], cage.tower[2]);
    const { webbing, buckle } = harness(anchor, seat, x, height, z, scale);
    belts.add(webbing);
    parts.push(webbing, buckle);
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
      new THREE.SphereGeometry(1, 16, 8).scale(0.195, 0.092, 0.143).translate(-seatOffset, 0.43, 0.4),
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
      parts.push(piece.rotateX(0.42).translate(-seatOffset, 0.438, 0.19));
    }
  }
  parts.push(cage.steel, cage.padding);
  for (const g of parts) {
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
    }
    const color = new THREE.Color(belts.has(g) ? beltColor : g === cage.steel ? 0xb5b4b1 : g === cage.padding ? 0x131518 : 0x24262a);
    const colors = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({
    vertexColors: true, side: THREE.DoubleSide,
  }));
}
