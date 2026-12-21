import * as THREE from 'three/webgpu';
import { attribute, color, diffuseColor, fract, fwidth, hash, instanceColor, instanceIndex, materialReference, mix, normalLocal, positionGeometry, positionLocal, positionPrevious, smoothstep, time, uniform, uv, vec3 } from 'three/tsl';
import type { Stage } from '../physics/stage';
import { besideRoad, groundAlong, type CrowdSpot, type Ground } from '../physics/crowdSpots';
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
import { instances } from './landmarks';
import { bytes } from './models/model';
import { TILE_NAME } from './tiles';

/** A spectator from blender/crowd.py, 1 m tall and facing +z. Base64: positions in 0.1 mm, normals, texture coordinates and triangles. */
export interface SpectatorData {
  pos: string;
  nor: string;
  uv: string;
  index: string;
}

/**
 * The spectators to mix: how many shares of the crowd each is, how tall (m, from and to, up to the raised hands where
 * they are over the head), how far (rad) it turns towards the coming cars (the one with the hands in the pockets already
 * looks that way), and whether it jumps and waves or claps as the car comes.
 */
const PEOPLE = [
  { data: pockets, picture: pocketsPicture, share: 3, tall: [1.68, 1.9], turn: 0, jumps: 0, claps: 0 },
  { data: crossed, picture: crossedPicture, share: 3, tall: [1.68, 1.9], turn: 0.4, jumps: 0, claps: 0 },
  { data: clapping, picture: clappingPicture, share: 3, tall: [1.58, 1.78], turn: 0.4, jumps: 0, claps: 1 },
  { data: cheering, picture: cheeringPicture, share: 2, tall: [1.8, 2.03], turn: 0.4, jumps: 1, claps: 0 },
  { data: filming, picture: filmingPicture, share: 2, tall: [1.58, 1.78], turn: 0.6, jumps: 0, claps: 0 },
  { data: boy, picture: boyPicture, share: 2, tall: [1.05, 1.4], turn: 0.4, jumps: 1, claps: 0 },
] as const;
/** Each spectator's place in PEOPLE, once per share. */
const SHARES = PEOPLE.flatMap((who, i) => Array<number>(who.share).fill(i));
const JACKETS = [0xa83232, 0x2f5f9e, 0xd9a02b, 0x4a6b45, 0x46525a, 0xc8622a, 0xc9c9c4, 0x5d3f73, 0x5a5c3a, 0x24324a];
/** How close to one another they stand at most (m). */
const APART = 0.65;
/** How far behind the tape the front row stands (m), and how much further back the last. */
const AT_TAPE = 0.5;
const DEEP = 7;
/** Where the flags stand, as shares of the crowd's stretch; none at the corners. */
const FLAGS = { crest: [0.25, 0.62, 0.95], finish: [0.15, 0.8], start: [0.1], corner: [] } as const satisfies Record<CrowdSpot['kind'], readonly number[]>;
/** Between the tape's posts (m), and how high up them it is tied. */
const POST_GAP = 3;
const TIED = 0.9;

/** How excited the crowd is, 0-1, by how near the car is (crowdNear, as its cheering is). */
export const cheer = uniform(0);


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

/** Moves its points by `move` (m, in the world's directions) once they are in place. */
class MovedMaterial extends THREE.MeshToonNodeMaterial {
  constructor(params: THREE.MeshToonMaterialParameters, private readonly move: THREE.Node<'vec3'>) {
    super(params);
    this.positionNode = positionLocal.add(move);
  }

  // The points of the last frame move along, or the speed blur would take the whole of `move` for one frame's motion.
  override setupPosition(builder: THREE.NodeBuilder) {
    const place = super.setupPosition(builder);
    if ((builder as unknown as { needsPreviousData(): boolean }).needsPreviousData()) (positionPrevious as unknown as THREE.Node<'vec3'>).addAssign(this.move);
    return place;
  }
}

/**
 * How a spectator moves: everyone sways a little; as the car comes some jump and wave their raised arms, and some clap.
 * `who` is each one's yaw, phase, and whether it jumps and claps. The geometry is 1 m tall and faces +z.
 */
function spectatorMove(): THREE.Node<'vec3'> {
  const who = attribute('who', 'vec4');
  const [yaw, phase] = [who.x, who.y];
  const p = positionGeometry;
  const sway = p.y.mul(p.y).mul(0.025);
  const arms = smoothstep(0.75, 1, p.y).mul(smoothstep(0.1, 0.18, p.x.abs()));
  const hands = smoothstep(0.06, 0.15, p.z);
  const aside = time.mul(0.9).add(phase).sin().mul(sway)
    .add(time.mul(6).add(phase).sin().mul(arms).mul(who.z).mul(cheer).mul(0.09))
    .add(time.mul(15).add(phase).sin().mul(p.x.sign()).mul(hands).mul(who.w).mul(cheer.mul(0.7).add(0.3)).mul(0.03));
  const ahead = time.mul(0.7).add(phase.mul(1.7)).sin().mul(sway);
  const jump = time.mul(5).add(phase).sin().abs().mul(who.z).mul(cheer).mul(0.14);
  return vec3(aside.mul(yaw.cos()).add(ahead.mul(yaw.sin())), jump, ahead.mul(yaw.cos()).sub(aside.mul(yaw.sin())));
}

/** The spectator's picture with the jacket in the instance's colour: the picture's alpha is 1 where it keeps its own and 0.5 on the jacket. */
class SpectatorMaterial extends MovedMaterial {
  override setupDiffuseColor(builder: THREE.NodeBuilder): void {
    super.setupDiffuseColor(builder);
    // By reference: the spectators' materials share one shader, and a texture of its own in it would be the first one's for all.
    const p = materialReference('map', 'texture') as unknown as THREE.Node<'vec4'>;
    diffuseColor.rgb.assign(p.rgb.mul(mix(vec3(1), instanceColor, p.a.oneMinus().mul(2).clamp(0, 1))));
  }
}

function tapeMaterial(): THREE.Material {
  const along = uv().x;
  const stir = time.mul(3.1).add(along.mul(1.9)).sin().add(time.mul(7.3).sub(along.mul(4.3)).sin().mul(0.4)).mul(0.06);
  const material = new MovedMaterial({ side: THREE.DoubleSide }, normalLocal.mul(stir));
  Object.assign(material, { flatShading: true });
  // Slanting stripes, 20 cm of each colour, softened where they are smaller than a pixel.
  const stripes = along.add(uv().y).div(0.4);
  const soft = fwidth(stripes).clamp(0.001, 0.5);
  material.colorNode = mix(color(0xc62020), color(0xf2efe6), smoothstep(soft.oneMinus().mul(0.5), soft.add(1).mul(0.5), fract(stripes).sub(0.5).abs().mul(2)));
  return material;
}

/** Red and white tape in front of the crowd, tied from post to post where there is room for them, hanging between them and stirring in the wind. */
function buildTape(stage: Stage, spot: CrowdSpot, ground: Ground, material: THREE.Material): THREE.Object3D[] {
  const STEPS = 10;
  const [pos, nor, uvs, index, posts]: [number[], number[], number[], number[], THREE.Matrix4[]] = [[], [], [], [], []];
  for (const side of spot.sides) {
    const tied: (THREE.Vector3 | null)[] = [];
    for (let s = spot.from - 5; s <= spot.to + 5; s += POST_GAP) {
      const p = besideRoad(stage, s, side, spot.tape);
      const post = ground.free(p.x, p.z) ? new THREE.Vector3(p.x, stage.heightAt(p.x, p.z) + TIED, p.z) : null;
      tied.push(post);
      if (post) posts.push(new THREE.Matrix4().makeTranslation(p.x, post.y - TIED, p.z));
    }
    for (let n = 0; n + 1 < tied.length; n++) {
      const [a, b] = [tied[n]!, tied[n + 1]!];
      if (!a || !b) continue;
      const across = new THREE.Vector3(b.z - a.z, 0, a.x - b.x).normalize();
      const sag = 0.08 + 0.07 * Math.abs(Math.sin(n * 2.4 + side));
      for (let i = 0; i <= STEPS; i++) {
        const k = i / STEPS;
        const loose = 4 * k * (1 - k);
        for (const edge of [0, 1]) {
          pos.push(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k - sag * loose - 0.075 * edge, a.z + (b.z - a.z) * k);
          // The normal's length is how loose the tape is there: it holds still at the posts, and its lower edge moves the most.
          nor.push(...across.clone().multiplyScalar(loose * (0.5 + 0.5 * edge)).toArray());
          uvs.push((n + k) * POST_GAP, edge * 0.075);
        }
        if (i < STEPS) {
          const v = pos.length / 3 - 2;
          index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  return [new THREE.Mesh(g, material), instances(new THREE.CylinderGeometry(0.018, 0.022, TIED + 0.12, 6).translate(0, (TIED + 0.12) / 2, 0), 0xa98a5e, posts)];
}

function flagMaterial(): THREE.Material {
  // Out from the pole along x: the waves grow towards the free end, which hangs a little.
  const u = positionGeometry.x;
  const beat = u.mul(5).sub(time.mul(7)).add(hash(instanceIndex).mul(6.28));
  const wave = beat.sin().add(beat.mul(1.7).add(positionGeometry.y.mul(2)).sin().mul(0.35)).mul(u).mul(0.09);
  const material = new MovedMaterial({ side: THREE.DoubleSide }, normalLocal.mul(wave).sub(vec3(0, u.mul(u).mul(0.09), 0)));
  Object.assign(material, { flatShading: true }); // the folds' light, off the moved points
  const inCross = (at: THREE.Node<'float'>, from: number, to: number) => at.greaterThan(from).and(at.lessThan(to));
  material.colorNode = inCross(uv().x, 5 / 16, 7 / 16).or(inCross(uv().y, 0.4, 0.6)).select(color(0xfecc02), color(0x006aa7));
  return material;
}

/** Swedish flags on poles behind the crowd, flying in the wind. */
function buildFlags(stage: Stage, spot: CrowdSpot, ground: Ground, material: THREE.Material): THREE.Object3D[] {
  const [LONG, HIGH] = [1.6, 1];
  const [up, one] = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 1, 1)];
  const places: THREE.Matrix4[] = [];
  for (const side of spot.sides)
    for (const k of FLAGS[spot.kind]) {
      const p = besideRoad(stage, spot.from + k * (spot.to - spot.from), side, spot.tape + 2.5);
      if (ground.free(p.x, p.z) && ground.seen(p.x, p.z, spot.from + k * (spot.to - spot.from))) places.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, stage.heightAt(p.x, p.z), p.z), new THREE.Quaternion().setFromAxisAngle(up, p.heading + 0.25 * Math.sin(places.length * 2)), one));
    }
  if (!places.length) return [];
  const cloth = new THREE.InstancedMesh(new THREE.PlaneGeometry(LONG, HIGH, 24, 4).translate(LONG / 2, 4.4, 0), material, places.length);
  places.forEach((m, i) => cloth.setMatrixAt(i, m));
  cloth.castShadow = true;
  return [cloth, instances(new THREE.CylinderGeometry(0.03, 0.04, 5, 8).translate(0, 2.5, 0), 0xe4e2da, places)];
}

/**
 * The crowds along the stage: tape, flags, and the spectators in knots of a few along the tape, children in front, looking
 * towards the cars that come.
 */
export function buildCrowds(stage: Stage, spots: CrowdSpot[]): THREE.Group {
  const move = spectatorMove();
  const materials = PEOPLE.map((who) => {
    const picture = new THREE.TextureLoader().load(who.picture);
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.anisotropy = 4;
    return new SpectatorMaterial({ map: picture }, move);
  });
  // Mirrored on the right of the road, where the coming cars are to the left: `pockets` looks to its right.
  const shapes = { [1]: PEOPLE.map((who) => spectatorGeometry(who.data, false)), [-1]: PEOPLE.map((who) => spectatorGeometry(who.data, true)) } as Record<number, THREE.BufferGeometry[]>;
  const [tape, flag] = [tapeMaterial(), flagMaterial()];
  const group = new THREE.Group();
  for (const spot of spots) {
    const ground = groundAlong(stage, spot.from, spot.to);
    group.add(...buildTape(stage, spot, ground, tape), ...buildFlags(stage, spot, ground, flag));
    for (const side of spot.sides) group.add(...buildPeople(stage, spot, side, ground, shapes[side]!, materials));
  }
  // Out of sight in the fog they are not drawn (tileCuller).
  for (const mesh of group.children as THREE.Mesh[]) {
    mesh.name = TILE_NAME;
    if (mesh instanceof THREE.InstancedMesh) mesh.computeBoundingSphere();
    else mesh.geometry.computeBoundingSphere();
  }
  return group;
}

/** The spectators on one side of the road at `spot`, one mesh per person in PEOPLE. */
function buildPeople(stage: Stage, spot: CrowdSpot, side: number, ground: Ground, shapes: THREE.BufferGeometry[], materials: THREE.Material[]): THREE.Object3D[] {
  const r = rng(73 + side + Math.round(spot.from) * 3);
  const m = new THREE.Matrix4();
  const [pos, q, scl, up] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  const jacket = new THREE.Color();
  const meshes = shapes.map((shape, i) => {
    // The shape's own buffers, with each spectator's `who` beside them.
    const g = new THREE.BufferGeometry().setIndex(shape.index);
    for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a);
    g.setAttribute('who', new THREE.InstancedBufferAttribute(new Float32Array(spot.people * 4), 4));
    const mesh = new THREE.InstancedMesh(g, materials[i], spot.people);
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  });
  const placed: { x: number; z: number }[] = [];
  // Among trees there may not be room for all.
  for (let knot = 0; knot < spot.people * 3 && placed.length < spot.people; knot++) {
    const [knotS, knotOff] = [spot.from + r() * (spot.to - spot.from), AT_TAPE + 0.4 + r() * r() * DEEP];
    for (let left = 1 + Math.floor(r() * 5), tries = 0; left > 0 && tries < 20 && placed.length < spot.people; tries++) {
      const s = knotS + (r() - 0.5) * 3.5;
      const kind = SHARES[Math.floor(r() * SHARES.length)]!;
      const { data, tall, turn, jumps, claps } = PEOPLE[kind]!;
      const { x, z, heading } = besideRoad(stage, s, side, spot.tape + (data === boy ? AT_TAPE : knotOff + r() * 1.2));
      if (placed.some((o) => Math.hypot(o.x - x, o.z - z) < APART) || !ground.free(x, z) || !ground.seen(x, z, s)) continue;
      const h = tall[0] + r() * (tall[1] - tall[0]);
      const mesh = meshes[kind]!;
      const yaw = heading - side * (Math.PI / 2 + turn) + (r() - 0.5) * 0.9;
      q.setFromAxisAngle(up, yaw);
      mesh.geometry.getAttribute('who').setXYZW(mesh.count, yaw, r() * 6.28, jumps, claps);
      mesh.setMatrixAt(mesh.count, m.compose(pos.set(x, stage.heightAt(x, z), z), q, scl.set(h * (0.95 + r() * 0.12), h, h)));
      mesh.setColorAt(mesh.count++, jacket.setHex(JACKETS[Math.floor(r() * JACKETS.length)]!));
      placed.push({ x, z });
      left--;
    }
  }
  return meshes.filter((mesh) => mesh.count);
}
