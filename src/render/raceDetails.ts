/**
 * The player's small details, built from plain shapes every car shares and placed by the model's mounts (mounts.ts):
 * mud flaps, tow hooks, bonnet pins, the tape on the headlamps, and the metallic paint. What is drawn from it is in carMesh.ts.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, color, floor, fract, fwidth, max, mix, normalLocal, normalView, positionLocal, positionPrevious, positionViewDirection, reflectVector, smoothstep, vec3, Fn } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FlapMount } from './mudflaps';
import type { Decor } from '../physics/params';
import { sunDirection } from './lighting';
import { partGeometry, type ModelData } from './models/model';
import type { Mounts } from './mounts';

export interface Extra {
  name: string;
  geometry: THREE.BufferGeometry;
  /** Its origin in car coordinates. */
  at: THREE.Vector3;
  /** The model's material it is made of, and the colour it has instead of that material's. */
  material: string;
  colour?: THREE.Color;
}

const HOOK_RED = new THREE.Color(0xc8141c);

/** Where a ray from outside first meets the car's panels, and which way they face there; null where it misses them. */
export function surfaceAt(data: ModelData, from: THREE.Vector3, along: THREE.Vector3): { point: THREE.Vector3; normal: THREE.Vector3; part: string } | null {
  const ray = new THREE.Raycaster(from, along);
  const hits = data.parts
    .filter((p) => p.name.startsWith('body') && !p.name.includes('@'))
    .flatMap((p) => {
      const g = partGeometry(p);
      const hit = ray.intersectObject(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })))[0];
      g.dispose();
      return hit ? [{ point: hit.point, normal: hit.face!.normal, distance: hit.distance, part: p.name }] : [];
    })
    .sort((a, b) => a.distance - b.distance);
  const hit = hits[0];
  if (hit && hit.normal.dot(along) > 0) hit.normal.negate();
  return hit ?? null;
}

/** The attributes the car's material reads (partGeometry), for a shape all of one of the model's materials. */
function asPart(g: THREE.BufferGeometry, data: ModelData, material: string): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  g.deleteAttribute('uv');
  g.setAttribute('rest', g.getAttribute('position').clone());
  g.setAttribute('mat', new THREE.BufferAttribute(new Float32Array(n).fill(data.materials.indexOf(material)), 1));
  if (data.parts.every((p) => p.occ)) g.setAttribute('occ', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  return g;
}

/**
 * Wrap the upper rows around the arch and let the last row hang free.
 * The 10 mm sheet extends 2 mm into the mounting surface and 8 mm towards the tyre.
 * Keep the original origin on factory parts so damage and detachment use the same frame.
 */
export function flapGeometry(data: ModelData, mount: FlapMount, side: number, at: THREE.Vector3, material: string) {
  const { inner, outer, rows, bends = [] } = mount;
  const columns = [[inner, 0], ...bends, [outer, bends.at(-1)?.[1] ?? 0]] as const;
  const width = columns.length - 1;
  const segments = rows.length - 1;
  const g = new THREE.BoxGeometry(1, 1, 1, width, segments, 1);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    // Reverse the columns on the right, keeping the triangle winding intact.
    const [x, bend] = columns[Math.round((0.5 + pos.getX(i) * side) * width)]!;
    const [y, z, outerZ = z, bendScale = 1] = rows[Math.round((0.5 - pos.getY(i)) * segments)]!;
    const depth = THREE.MathUtils.lerp(z, outerZ, (x - inner) / (outer - inner)) + bend * bendScale + (pos.getZ(i) > 0 ? 8 : -2);
    pos.setXYZ(i, side * x / 1000 - at.x, y / 1000 - at.y, depth / 1000 - at.z);
  }
  g.computeVertexNormals();
  const sheet = asPart(g, data, material);
  if (!mount.clips) return sheet;
  // The return of each clip grips the sheet. Keep both bolts and the
  // folded plate on the same detachable part when the flap is torn off.
  const pieces = [sheet];
  for (const [x, y, z, slope] of mount.clips) {
    const angle = Math.atan(slope);
    const add = (piece: THREE.BufferGeometry, dx: number, dy: number, dz: number, metal: string) => {
      piece.translate(dx * side, dy, dz).rotateX(angle).translate(x * side, y, z).scale(0.001, 0.001, 0.001);
      piece.translate(-at.x, -at.y, -at.z);
      pieces.push(asPart(piece, data, metal));
    };
    add(new THREE.BoxGeometry(4, 33, 32), 3, 0, -7, 'chrome');
    add(new THREE.BoxGeometry(19, 33, 3), 12, 0, 9, 'chrome');
    for (const h of [-9, 9]) {
      add(new THREE.CylinderGeometry(4, 4, 4, 6).rotateZ(Math.PI / 2), 6, h, -14, 'dark');
      add(new THREE.CylinderGeometry(4, 4, 4, 6).rotateX(Math.PI / 2), 13, h, 12, 'dark');
    }
  }
  return mergeGeometries(pieces);
}

/** The parts of the player's decor that are shapes of their own on this model. */
export function extraParts(data: ModelData, mounts: Mounts, decor: Decor): Extra[] {
  const out: Extra[] = [];
  const flapColour = decor.mudflaps ?? mounts.mudflaps?.factoryColour;
  if (flapColour !== undefined && mounts.mudflaps && !data.parts.some((p) => p.name.startsWith('flap_'))) {
    for (const axle of ['front', 'rear'] as const) {
      const mount = mounts.mudflaps[axle];
      const { inner, outer, rows } = mount;
      const [top, z] = rows[0]!;
      for (const side of [1, -1]) {
        const at = new THREE.Vector3(side * (inner + outer) / 2, (top + rows.at(-1)![0]) / 2, z).multiplyScalar(0.001);
        out.push({
          name: `flap_${axle}_${side > 0 ? 'L' : 'R'}`,
          geometry: flapGeometry(data, mount, side, at, 'black'),
          at,
          material: 'black',
          colour: new THREE.Color(flapColour),
        });
      }
    }
  }
  if (decor.towHooks && mounts.towHooks)
    for (const [end, dir] of [['front', 1], ['rear', -1]] as const) {
      const [x, y] = mounts.towHooks[end];
      const at = surfaceAt(data, new THREE.Vector3(x, y, dir * 5), new THREE.Vector3(0, 0, -dir));
      if (!at) continue;
      // A ring on edge at the end of a short bar.
      const ring = new THREE.TorusGeometry(0.03, 0.008, 8, 20).rotateY(Math.PI / 2).translate(0, 0, dir * 0.055);
      const bar = new THREE.CylinderGeometry(0.009, 0.009, 0.06, 8).rotateX(Math.PI / 2);
      out.push({ name: `towhook_${end}`, geometry: asPart(mergeGeometries([ring, bar]), data, 'black'), at: at.point, material: 'black', colour: HOOK_RED });
    }
  if (decor.bonnetPins && mounts.bonnetPin)
    for (const side of [1, -1]) {
      const [x, z] = mounts.bonnetPin;
      const at = surfaceAt(data, new THREE.Vector3(side * x, 3, z), new THREE.Vector3(0, -1, 0));
      if (!at) continue;
      const plate = new THREE.CylinderGeometry(0.032, 0.034, 0.005, 20);
      const pin = new THREE.CylinderGeometry(0.006, 0.006, 0.03, 8).translate(0, 0.012, 0);
      const clip = new THREE.TorusGeometry(0.015, 0.003, 6, 14).rotateX(Math.PI / 2).translate(0.015, 0.018, 0);
      const g = mergeGeometries([plate, pin, clip]).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), at.normal));
      out.push({ name: `bonnetpin_${side > 0 ? 'L' : 'R'}`, geometry: asPart(g, data, 'chrome'), at: at.point, material: 'chrome' });
    }
  return out;
}

/**
 * A layer's position `metres` out from the surface it lies on. Last frame's position moves out with it: three takes that
 * from the bare geometry, so the gathering over frames (realLook.ts) would see the layer moving out in every frame and shake it.
 */
export const pushedOut = (metres: number) =>
  Fn(() => {
    const out = normalLocal.mul(metres);
    positionPrevious.assign(positionPrevious.add(out));
    return positionLocal.add(out);
  })();

/** Half the width of a strip of tape (m). */
const TAPE = 0.012;
/** Shared by every car, so CarMesh.dispose leaves it. */
export const TAPE_MATERIAL = new THREE.MeshToonNodeMaterial({ color: 0xf0c419, side: THREE.DoubleSide });
{
  const off = abs(attribute('tape', 'vec2'));
  TAPE_MATERIAL.opacityNode = off.x.min(off.y).lessThan(TAPE).select(1, 0);
  TAPE_MATERIAL.alphaTest = 0.5;
  // Over the lamp's clear cover, which lies 4 mm out.
  TAPE_MATERIAL.positionNode = pushedOut(0.007);
}

/**
 * A cross of tape from corner to corner over each glass of a headlamp, whose faces `lamp` holds (lensCover in carMesh.ts);
 * glasses that do not touch are taped apart, or only the `largest` is taped. It lies on top and is only seen: the lamp's glow and its beam know nothing of it.
 */
export function headTape(lamp: THREE.BufferGeometry, largest = false): THREE.Mesh {
  const pos = lamp.getAttribute('position');
  const faces = lamp.getIndex()!;
  const v = new THREE.Vector3();
  // The glasses: each face joins those it shares a place with, as a glass has several vertices in one place along its creases.
  let glasses: { places: Set<string>; corners: number[] }[] = [];
  for (let t = 0; t < faces.count; t += 3) {
    const corners = [faces.getX(t), faces.getX(t + 1), faces.getX(t + 2)];
    const places = new Set(corners.map((i) => v.fromBufferAttribute(pos, i).toArray().map((c) => Math.round(c * 1e4)).join()));
    const touching = glasses.filter((g) => [...places].some((p) => g.places.has(p)));
    glasses = glasses.filter((g) => !touching.includes(g));
    glasses.push({ places: new Set([...touching.flatMap((g) => [...g.places]), ...places]), corners: [...touching.flatMap((g) => g.corners), ...corners] });
  }
  const width = ({ corners }: { corners: number[] }) => Math.max(...corners.map((i) => pos.getX(i))) - Math.min(...corners.map((i) => pos.getX(i)));
  if (largest) glasses = glasses.sort((a, b) => width(b) - width(a)).slice(0, 1);
  // How far (m) each corner of a glass is from its two diagonals; even over a face, as they are straight.
  const off = new Float32Array(pos.count * 2);
  for (const { corners } of glasses) {
    const box = new THREE.Box3().setFromPoints(corners.map((i) => new THREE.Vector3().fromBufferAttribute(pos, i)));
    const [cx, cy, w, h] = [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.max.x - box.min.x) / 2, (box.max.y - box.min.y) / 2];
    for (const i of corners) {
      const [x, y] = [pos.getX(i) - cx, pos.getY(i) - cy];
      off.set([(x * h - y * w) / Math.hypot(w, h), (x * h + y * w) / Math.hypot(w, h)], i * 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', pos);
  g.setAttribute('normal', lamp.getAttribute('normal'));
  g.setAttribute('tape', new THREE.BufferAttribute(off, 2));
  g.setIndex(glasses.flatMap(({ corners }) => corners));
  const mesh = new THREE.Mesh(g, TAPE_MATERIAL);
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Metallic paint: lighter than plain paint seen straight on and darker along the edges, a wide glow of its own colour
 * where it mirrors the sun, and flakes that glint up close.
 */
export function metallic(paint: THREE.Color): THREE.Node<'color'> {
  const facing = positionViewDirection.dot(normalView).clamp(0, 1);
  const p = attribute('rest', 'vec3').div(0.004);
  const random = fract(floor(p).dot(vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453));
  // Gone where a flake is smaller than a pixel, or they would shimmer.
  const near = smoothstep(0.9, 0.3, max(fwidth(p.x), max(fwidth(p.y), fwidth(p.z))));
  const flake = random.sub(0.5).mul(near);
  const glow = reflectVector.dot(sunDirection).max(0).pow(10);
  const light = mix(0.4, 1.35, facing.mul(facing)).add(glow.mul(1.3)).mul(flake.mul(0.6).add(1));
  // The flakes are aluminium: a little of their own grey shows in the darkest paint.
  return color(color(paint).add(0.02).mul(light)) as THREE.Node<'color'>;
}
