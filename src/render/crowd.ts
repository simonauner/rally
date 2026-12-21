import * as THREE from 'three/webgpu';
import { diffuseColor, instanceColor, materialReference, mix, vec3 } from 'three/tsl';
import type { Stage } from '../physics/stage';
import { rng } from '../physics/rng';
import boyPicture from '../assets/crowd/boy.webp';
import cheeringPicture from '../assets/crowd/cheering.webp';
import clappingPicture from '../assets/crowd/clapping.webp';
import crossedPicture from '../assets/crowd/crossed.webp';
import filmingPicture from '../assets/crowd/filming.webp';
import pocketsPicture from '../assets/crowd/pockets.webp';
import { boy } from './models/crowd/boy';
import { cheering } from './models/crowd/cheering';
import { clapping } from './models/crowd/clapping';
import { crossed } from './models/crowd/crossed';
import { filming } from './models/crowd/filming';
import { pockets } from './models/crowd/pockets';
import { bytes } from './models/model';

/** A spectator from blender/crowd.py, 1 m tall and facing +z. Base64: positions in 0.1 mm, normals, texture coordinates and triangles. */
export interface SpectatorData {
  pos: string;
  nor: string;
  uv: string;
  index: string;
}

/**
 * The spectators to mix: how many shares of the crowd each is, how tall (m, from and to, up to the raised hands where
 * they are over the head) and how far (rad) it turns towards the coming cars; the one with the hands in the pockets already looks that way.
 */
const PEOPLE = [
  { data: pockets, picture: pocketsPicture, share: 3, tall: [1.68, 1.9], turn: 0 },
  { data: crossed, picture: crossedPicture, share: 3, tall: [1.68, 1.9], turn: 0.4 },
  { data: clapping, picture: clappingPicture, share: 3, tall: [1.58, 1.78], turn: 0.4 },
  { data: cheering, picture: cheeringPicture, share: 2, tall: [1.8, 2.03], turn: 0.4 },
  { data: filming, picture: filmingPicture, share: 2, tall: [1.58, 1.78], turn: 0.6 },
  { data: boy, picture: boyPicture, share: 2, tall: [1.05, 1.4], turn: 0.4 },
] as const;
/** Each spectator's place in PEOPLE, once per share. */
const SHARES = PEOPLE.flatMap((who, i) => Array<number>(who.share).fill(i));
const JACKETS = [0xa83232, 0x2f5f9e, 0xd9a02b, 0x4a6b45, 0x46525a, 0xc8622a, 0xc9c9c4, 0x5d3f73, 0x5a5c3a, 0x24324a];
/** How many stand on each side of the road at a crest, and how close to one another at most (m). */
const PER_SIDE = 45;
const APART = 0.65;
/** How far from the road's edge the front row stands (m), just behind the tape. */
const AT_TAPE = 5;

/** The spectator's geometry; `mirrored` swaps left and right, so the head turns the other way. */
function spectatorGeometry(d: SpectatorData, mirrored: boolean): THREE.BufferGeometry {
  const pos = Float32Array.from(new Int16Array(bytes(d.pos)), (v) => v / 10000);
  const nor = Float32Array.from(new Int8Array(bytes(d.nor)), (v) => v / 127);
  const index = new Uint16Array(bytes(d.index));
  if (mirrored) {
    for (let i = 0; i < pos.length; i += 3) {
      pos[i]! *= -1;
      nor[i]! *= -1;
    }
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1]!, index[i]!];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bytes(d.uv)), 2, true));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

/** The spectator's picture with the jacket in the instance's colour: the picture's alpha is 1 where it keeps its own and 0.5 on the jacket. */
class SpectatorMaterial extends THREE.MeshToonNodeMaterial {
  override setupDiffuseColor(builder: THREE.NodeBuilder): void {
    super.setupDiffuseColor(builder);
    // By reference: the spectators' materials share one shader, and a texture of its own in it would be the first one's for all.
    const p = materialReference('map', 'texture') as unknown as THREE.Node<'vec4'>;
    diffuseColor.rgb.assign(p.rgb.mul(mix(vec3(1), instanceColor, p.a.oneMinus().mul(2).clamp(0, 1))));
  }
}

/** The spectators at the crest `s0` m along the road, in knots of a few along the tape on both sides, mostly before it where the cars jump, children in front, looking towards the cars that come. */
export function buildCrowd(stage: Stage, s0: number): THREE.Group {
  const r = rng(73);
  const materials = PEOPLE.map((who) => {
    const picture = new THREE.TextureLoader().load(who.picture);
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.anisotropy = 4;
    return new SpectatorMaterial({ map: picture });
  });
  const group = new THREE.Group();
  const m = new THREE.Matrix4();
  const [pos, q, scl, up] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  const color = new THREE.Color();
  for (const side of [-1, 1]) {
    // Mirrored on the right of the road, where the coming cars are to the left: `pockets` looks to its right.
    const meshes = PEOPLE.map((who, i) => {
      const mesh = new THREE.InstancedMesh(spectatorGeometry(who.data, side < 0), materials[i], PER_SIDE);
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    });
    const placed: { x: number; z: number }[] = [];
    while (placed.length < PER_SIDE) {
      const [knotS, knotOff] = [s0 - 45 + r() * 60, AT_TAPE + 0.4 + r() * r() * 7];
      for (let left = 1 + Math.floor(r() * 5), tries = 0; left > 0 && tries < 20 && placed.length < PER_SIDE; tries++) {
        const s = knotS + (r() - 0.5) * 3.5;
        const p = stage.poseAt(s);
        const kind = SHARES[Math.floor(r() * SHARES.length)]!;
        const { data, tall, turn } = PEOPLE[kind]!;
        const off = side * (stage.widths[Math.min(stage.xs.length - 1, Math.max(0, Math.round(s)))]! / 2 + (data === boy ? AT_TAPE : knotOff + r() * 1.2));
        const [x, z] = [p.x + Math.cos(p.heading) * off, p.z - Math.sin(p.heading) * off];
        if (placed.some((o) => Math.hypot(o.x - x, o.z - z) < APART)) continue;
        const h = tall[0] + r() * (tall[1] - tall[0]);
        const mesh = meshes[kind]!;
        q.setFromAxisAngle(up, p.heading - side * (Math.PI / 2 + turn) + (r() - 0.5) * 0.9);
        mesh.setMatrixAt(mesh.count, m.compose(pos.set(x, stage.heightAt(x, z), z), q, scl.set(h * (0.95 + r() * 0.12), h, h)));
        mesh.setColorAt(mesh.count++, color.setHex(JACKETS[Math.floor(r() * JACKETS.length)]!));
        placed.push({ x, z });
        left--;
      }
    }
    group.add(...meshes);
  }
  return group;
}
