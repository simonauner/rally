import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, float, max, mix, output, positionWorld, smoothstep, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from '../physics/rng';
import type { StageDef } from '../physics/stage';
import { cloudySky, skylineHaze } from './lighting';
import { TURBINE_SITES } from './turbineSites';

/** The camera's far plane on a stage with turbines (m). */
export const TURBINE_FAR = 3500;
/** They all face the wind: from the south-west, the most common in Sweden (rad in the stage's frame, z north and x west). */
const WIND = (3 / 4) * Math.PI;
/** How fast the blades' tips move (m/s), about that of a large turbine in a fresh breeze. */
const TIP_SPEED = 65;
/** The lowest part of a tower stands in the forest's haze, which has let go of it this high up (m). */
const HAZE_TOP = 70;

export interface Turbine {
  id: number;
  x: number;
  y: number;
  z: number;
  hub: number;
  rotor: number;
}

/** The turbines and masts (`rotor` 0) round a stage, each once though several of its parts have it. */
export function turbinesOf(def: StageDef): Turbine[] {
  const all = new Map<number, Turbine>();
  for (const g of def.ground ?? [])
    for (const [id, x, z, y, hub, rotor] of TURBINE_SITES[g.part] ?? []) if (!all.has(id)) all.set(id, { id, x: x + g.x, y: y + g.y, z: z + g.z, hub, rotor });
  return [...all.values()];
}

/** One blade, 1 long, upwards from the hub: a round root, widest at a fifth of its length and narrow at the tip. */
function blade(length: number): THREE.BufferGeometry {
  const rings = [[0.01, 1.3, 1.3], [0.06, 1.3, 1.2], [0.2, 2.4, 0.5], [0.6, 1.3, 0.25], [1, 0.3, 0.1]] as const;
  const v: number[] = [];
  const corner = ([u, w, t]: (typeof rings)[number], k: number) => [[-w, 0], [0, t], [w, 0], [0, -t]][k % 4]!.flatMap((c, i) => (i ? [u * length, c] : [c]));
  for (let r = 1; r < rings.length; r++)
    for (let k = 0; k < 4; k++) {
      const [a, b, c, d] = [corner(rings[r - 1]!, k), corner(rings[r - 1]!, k + 1), corner(rings[r]!, k), corner(rings[r]!, k + 1)];
      v.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.computeVertexNormals();
  return geo;
}

/** A mast's guys: this many levels up it, each with three down to the ground this far out (of the level's height). */
const GUY_LEVELS = 5;
const GUY_REACH = 0.6;
/**
 * They are drawn this thick (m) but only half there: as thin as they are they would break up into dots, which flicker at speed.
 * They are gone before that thickness does so too (m away).
 */
const GUY_WIDTH = 0.5;
const GUY_HAZE = 0.55;
const GUY_GONE = [500, 850] as const;

/** A television mast, `height` m high, with its antennas in a tube at the top. */
const mast = (height: number): THREE.BufferGeometry[] => [
  new THREE.CylinderGeometry(1.2, 1.2, height * 0.93, 3, 8, true).translate(0, height * 0.465, 0),
  new THREE.CylinderGeometry(0.9, 0.9, height * 0.07, 8).translate(0, height * 0.965, 0),
];

function guys(height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let level = 1; level <= GUY_LEVELS; level++)
    for (let k = 0; k < 3; k++) {
      const top = (height * 0.93 * level) / GUY_LEVELS;
      const out = GUY_REACH * top;
      const guy = new THREE.BoxGeometry(GUY_WIDTH, Math.hypot(top, out), GUY_WIDTH);
      parts.push(guy.rotateX(-Math.atan2(out, top)).translate(0, top / 2, out / 2).rotateY((k * 2 * Math.PI) / 3));
    }
  return mergeGeometries(parts);
}

const WHITE = 0xd9dcda;
const STEEL = 0x6f7675;

function paint(color: number, haze: THREE.Node<'float'>): THREE.MeshToonNodeMaterial {
  const material = new THREE.MeshToonNodeMaterial({ color, side: THREE.DoubleSide });
  // Not the scene's fog, which hides all beyond the trees: it fades into the very sky behind it.
  material.fog = false;
  material.outputNode = vec4(mix(output.rgb, cloudySky(positionWorld.sub(cameraPosition).normalize()), haze), 1);
  return material;
}

/** The turbines and masts, and what turns their blades by `dt` seconds. */
export function buildTurbines(turbines: Turbine[]): { group: THREE.Group; update(dt: number): void } {
  const group = new THREE.Group();
  const [standing, steel] = [WHITE, STEEL].map((color) => paint(color, skylineHaze(attribute<'float'>('hazed', 'float'))));
  const held = paint(STEEL, mix(max(skylineHaze(float(0)), GUY_HAZE), 1, smoothstep(...GUY_GONE, positionWorld.distance(cameraPosition))));
  const turning = paint(WHITE, skylineHaze(float(0)));
  const rotors = turbines.flatMap(({ id, x, y, z, hub, rotor }) => {
    const plain = (g: THREE.BufferGeometry) => {
      const out = g.toNonIndexed();
      out.deleteAttribute('uv');
      return out;
    };
    const parts = rotor ? [new THREE.CylinderGeometry(1.6, 2.6, hub, 12, 6, true).translate(0, hub / 2, 0), new THREE.BoxGeometry(4.4, 4.6, 14).translate(0, hub + 1.2, -2)] : mast(hub);
    const body = mergeGeometries(parts.map(plain));
    const up = body.getAttribute('position');
    body.setAttribute('hazed', new THREE.Float32BufferAttribute(Array.from({ length: up.count }, (_, i) => Math.max(0, 1 - up.getY(i) / HAZE_TOP)), 1));
    const whole = new THREE.Group().add(new THREE.Mesh(body, rotor ? standing : steel));
    whole.position.set(x, y, z);
    whole.rotation.y = WIND;
    group.add(whole);
    if (!rotor) {
      whole.add(new THREE.Mesh(guys(hub), held));
      return [];
    }
    const nose = plain(new THREE.SphereGeometry(2.3, 10, 6));
    const spin = new THREE.Mesh(mergeGeometries([nose, ...[0, 1, 2].map((k) => blade(rotor / 2).rotateZ((k * 2 * Math.PI) / 3))]), turning);
    spin.position.set(0, hub + 1.2, 7);
    // Each stands at its own angle, the same every time.
    spin.rotation.z = rng(id)() * 2 * Math.PI;
    whole.add(spin);
    return [{ spin, speed: TIP_SPEED / (rotor / 2) }];
  });
  return {
    group,
    update(dt) {
      for (const { spin, speed } of rotors) spin.rotation.z -= speed * dt;
    },
  };
}
