import { BumperMounts } from './bumper';
import { FLAP_SPRAY } from './mudflaps';
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bool, Discard, Fn, If, abs, atan, attribute, color, float, frontFacing, fwidth, length, luminance, max, mix, mx_noise_float, mx_worley_noise_vec2, normalView, normalWorld, positionLocal, positionViewDirection, positionWorld, reflectVector, select, sin, smoothstep, texture, transformNormalToView, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { GLASS_BROKEN, type Car, type DamageState } from '../physics/car';
import type { DamageEvent } from '../physics/collision';
import type { SurfaceId } from '../physics/surfaces';
import { buildFrontLights, FRONT_LIGHTS } from './frontLights';
import type { CarModel, Decor, ExhaustTip, LightBarMode, WheelDef } from '../physics/params';
import { wetRoad } from '../physics/weather';
import { rng } from '../physics/rng';
import { tierOf, type Tier } from '../career/career';
import { bodyDecals, decalTexture, releaseDecals, roofDecals, startNumber } from './decals';
import type { BodyShape, Range } from './bodies/shape';
import { buildCabin } from './cabin';
import { holdUp, nearCage, type Dented } from './cageHold';
import { cageBalls, rollCage, type Ball } from './rollCage';
import { kvarn240 } from './bodies/kvarn240';
import { kvarn240Turbo } from './bodies/kvarn240Turbo';
import { henryTurbo4x4 } from './bodies/henryTurbo4x4';
import { FRONTS } from './frontDent';
import { REARS } from './rearDent';
import type { PanelDent } from './impactSupport';
import { soraTurbo } from './bodies/soraTurbo';
import { ljung1600 } from './bodies/ljung1600';
import { corbeauGt } from './bodies/corbeauGt';
import { nami16 } from './bodies/nami16';
import { kaze18r } from './bodies/kaze18r';
import { brennerHeadlamp, brennerTail } from './brennerOptics';
import { bayernHeadlamp } from './bayernOptics';
import { frontFeeds, headlampGlow, positionGlow, positionPart, setFrontFeeds, type LampMode } from './frontOptics';
import { hatchBumperLens, rearCircuits, rearOptics, soraRallyLensU } from './rearOptics';
import { kazeFogLens, kazeHeadlamp, kazeIndicator, kazeDrivingLens, kazeLens } from './kazeLens';
import { brenner5t } from './bodies/brenner5t';
import { volpeTurbo } from './bodies/volpeTurbo';
import { hoshi4wd } from './bodies/hoshi4wd';
import { corbeauRally } from './bodies/corbeauRally';
import { soraRally } from './bodies/soraRally';
import { henryHatch } from './bodies/henryHatch';
import { arashiTurbo } from './bodies/arashiTurbo';
import { bayern3 } from './bodies/bayern3';
import { bytes, partGeometry, shade, type ModelData } from './models/model';
import { worn } from './variants';
import { carbonPart, carbonWeave, DECAL_KEY, isCarbon, weave } from './carbonPanels';
import { bakedShade } from './realLook';
import { glassDecals, onGlass, stuckOn, type GlassDecals } from './glassDecals';
import { MOUNTS, type Mounts } from './mounts';
import { extraParts, flapGeometry, headTape, metallic, pushedOut, TAPE_MATERIAL } from './raceDetails';
import { ambientLevel, lampTint, mirroredRoundCar, roomMirror, schlick, sunDirection, ungraded } from './lighting';
import { sunColor, sunStrength } from './sunRays';
import { fitWipers } from './wipers';
import { CarRain, surfaceWater, wetReflection } from './carRain';
import { raining } from './weather';


/** The dark cabin behind the windows; their light comes from what they mirror (GlazedMaterial). */
const GLASS = new THREE.Color(0x141a1e);
const DARK = new THREE.Color(0x3a3a3a);
const BLACK = new THREE.Color(0x1b1b1b);
/** The inside of the body's shell, seen through a gap between two panels. */
const INSIDE = new THREE.Color(0x0c0c0c);
/**
 * Dirt per surface, dry and in rain or thaw: how much of it each metre throws up (1 is about two thirds of its height,
 * so a few km of gravel and under a km of mud; low enough in the wet that halfway differs from the finish), its colour: pale dust off dry gravel, brown mud, grey slush, and how
 * much darker its spots are than the film (1 unless given; dry dust spots stay as pale as the film).
 */
const DIRT: Record<'dry' | 'wet', Partial<Record<SurfaceId, [perMetre: number, color: number, dark?: number]>>> = {
  dry: { gravel: [1 / 2500, 0xc4ae88, 0], mud: [1 / 700, 0x5a4130], snow: [1 / 3000, 0xe2e6e7], snowbank: [1 / 1200, 0xeef2f4] },
  wet: { gravel: [1 / 2000, 0x6e5a42], mud: [1 / 600, 0x4e3828], snow: [1 / 2400, 0x8d867a], snowbank: [1 / 1600, 0x9a948a], asphalt: [1 / 12000, 0x5b5a55] },
};
/** A ford washes the dirt off over about this many metres. */
const WASH = 15;
const dirtColor = new THREE.Color();
const CHROME = new THREE.Color(0xb9bec2);
const AMBER = new THREE.Color(0xe8902a);
const TAIL = new THREE.Color(0x831118);
const REVERSE = new THREE.Color(0xd9d4cc);
const PLATE = new THREE.Color(0xeeeeea);


function hash(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const onPart = new THREE.Vector3();

/** Smooth spatial noise (value noise on a grid with cell size `cell`), 0..1. */
function valueNoise(x: number, y: number, z: number, cell: number): number {
  const fx = x / cell, fy = y / cell, fz = z / cell;
  const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
  const s = (t: number) => t * t * (3 - 2 * t);
  const tx = s(fx - ix), ty = s(fy - iy), tz = s(fz - iz);
  const h = (a: number, b: number, c: number) => hash(((ix + a) * 73 + (iy + b) * 179 + (iz + c) * 283) % 100003);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const plane = (c: number) => lerp(lerp(h(0, 0, c), h(1, 0, c), tx), lerp(h(0, 1, c), h(1, 1, c), tx), ty);
  return lerp(plane(0), plane(1), tz);
}

/** Deepest dent: the panel folds or dents coarsely, it doesn't crumple up like an accordion. */
export const MAX_DENT = 0.15;
/** A panel moved less than this (m) by a hit is left as it is drawn: too little to see, and well within its margin to the roll cage. */
const UNSEEN = 0.001;
/** Dent strength varies smoothly over the panel in cells of this size, so it gets uneven but coarse. */
const DENT_CELL = 0.35;

/** A body part whose vertices can move when the car is damaged. */
export class DeformablePart implements Dented {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  readonly orig: Float32Array;
  readonly disp: Float32Array;
  mounts?: BumperMounts;
  detached = false;
  /** How much of its dents the roll cage lets each vertex show (holdUp). */
  readonly share: Float32Array;
  near?: Dented['near'];
  /** Whether a vertex is one of `near`'s. */
  private guarded?: Uint8Array;
  /** How far the guarded vertices have moved at most since `share` was worked out (m). */
  moved = 0;
  /** Round the undamaged part. */
  protected bounds = new THREE.Box3();
  /** Dent strength per vertex, from smooth spatial noise: vertices at the same position (at a colour edge) get the same. */
  private noise: Float32Array;
  /** Fraction of the dent transmitted through the stiff window surround. */
  flex?: Float32Array;
  /** Local travel before this part bottoms out on a backing beam. */
  travel?: (x: number, y: number, max: number) => number;

  /** `side` (0..1) scales dents from hits straight from the side: a stiffer long side. `at` is the part's origin in the car. */
  constructor(
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    private side = 1,
    readonly at = new THREE.Vector3(),
  ) {
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.pos = geo.getAttribute('position') as THREE.BufferAttribute;
    this.orig = new Float32Array(this.pos.array as Float32Array);
    this.bounds.setFromArray(this.orig);
    this.disp = new Float32Array(this.orig.length);
    this.share = new Float32Array(this.pos.count).fill(1);
    const o = this.orig;
    this.noise = new Float32Array(this.pos.count);
    for (let i = 0; i < this.pos.count; i++) this.noise[i] = valueNoise(o[i * 3]! + at.x, o[i * 3 + 1]! + at.y, o[i * 3 + 2]! + at.z, DENT_CELL);
  }

  /** Lets the roll cage inside the car stop this panel. */
  brace(cage: Ball[]) {
    const g = this.mesh.geometry;
    this.near = nearCage(this.orig, ((g.userData.whole as THREE.BufferAttribute | undefined) ?? g.index!).array, cage, MAX_DENT);
    this.guarded = new Uint8Array(this.pos.count);
    for (const { v } of this.near) for (const i of v) this.guarded[i] = 1;
  }

  dent(local: THREE.Vector3, dir: THREE.Vector3, amount: number, radius: number, panelDent?: PanelDent) {
    const r2 = radius * radius;
    // The whole part is out of the hit's reach.
    if (this.bounds.distanceToPoint(onPart.copy(local).sub(this.at)) ** 2 > r2 * 5) return;
    amount *= 1 + (this.side - 1) * Math.abs(dir.x);
    let most = 0;
    for (let i = 0; i < this.pos.count; i++) {
      // Distance from the undamaged surface, so repeated hits deepen the same dent instead of creeping inward.
      const dx = this.orig[i * 3]! + this.at.x - local.x;
      const dy = this.orig[i * 3 + 1]! + this.at.y - local.y;
      const dz = this.orig[i * 3 + 2]! + this.at.z - local.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2 * 5) continue;
      if (panelDent) {
        panelDent(onPart, dx + local.x, dy + local.y, dz + local.z, this.mesh.name);
        onPart.multiplyScalar(amount);
      } else {
        const k = amount * Math.exp(-d2 / r2) * (0.7 + 0.6 * this.noise[i]!);
        onPart.copy(dir).multiplyScalar(k);
      }
      if (this.flex) onPart.multiplyScalar(this.flex[i]!);
      let x = this.disp[i * 3]! + onPart.x;
      let y = this.disp[i * 3 + 1]! + onPart.y;
      let z = this.disp[i * 3 + 2]! + onPart.z;
      const len = Math.sqrt(x * x + y * y + z * z); // Math.hypot is several times as slow
      const limit = (this.travel?.(dx + local.x, dy + local.y, MAX_DENT) ?? MAX_DENT) * (this.flex?.[i] ?? 1);
      if (len > limit) {
        const s = limit / len;
        x *= s;
        y *= s;
        z *= s;
      }
      if (this.guarded?.[i]) most = Math.max(most, Math.hypot(x - this.disp[i * 3]!, y - this.disp[i * 3 + 1]!, z - this.disp[i * 3 + 2]!));
      this.disp[i * 3] = x;
      this.disp[i * 3 + 1] = y;
      this.disp[i * 3 + 2] = z;
    }
    this.moved += most;
  }

  /** Moves the drawn part to its dents and shades it anew, unless no vertex has moved more than `least` m along an axis since it last was. */
  commit(least = 0) {
    const a = this.pos.array as Float32Array;
    const { orig, disp, share } = this;
    if (this.mounts?.broken) {
      const offset = new THREE.Vector3();
      for (let i = 0; i < a.length; i += 3) {
        this.mounts.offset(offset, orig[i]! + this.at.x);
        for (let j = 0; j < 3; j++) a[i + j] = orig[i + j]! + disp[i + j]! * share[i / 3]! + offset.getComponent(j);
      }
      this.pos.needsUpdate = true;
      shade(this.mesh.geometry);
      return;
    }
    let i = 0;
    while (i < a.length && Math.abs(orig[i]! + disp[i]! * share[(i / 3) | 0]! - a[i]!) <= least) i++;
    if (i === a.length) return;
    for (i = 0; i < a.length; i++) a[i] = orig[i]! + disp[i]! * share[(i / 3) | 0]!;
    this.pos.needsUpdate = true;
    shade(this.mesh.geometry);
  }

  reset() {
    this.disp.fill(0);
    this.share.fill(1);
    this.moved = 0;
    this.commit();
  }

  /** Shrinks the dents towards k (0 = intact), for a visible repair. They stay clear of the cage: they came in the same way. */
  scale(k: number) {
    for (let i = 0; i < this.disp.length; i++) this.disp[i]! *= k;
    this.commit();
  }
}

/**
 * Hold the glass in the cabin frame. Fade dents in over the surrounding 16 cm,
 * including seals on neighbouring panels and the wipers resting on the glass.
 * Bin glass vertices once at assembly so impacts only need a weight per vertex.
 */
export function braceWindows(panels: DeformablePart[], details: DeformablePart[], glass: number) {
  const reach = 0.16;
  const cells = new Map<number, THREE.Vector3[]>();
  const key = (x: number, y: number, z: number) =>
    Math.floor(x / reach) + 64 * Math.floor(y / reach) + 4096 * Math.floor(z / reach);
  let bottom = Infinity;
  for (const p of panels) {
    const mat = p.mesh.geometry.getAttribute('mat');
    for (let i = 0; i < mat.count; i++) {
      if (mat.getX(i) !== glass) continue;
      const v = new THREE.Vector3().fromArray(p.orig, 3 * i);
      bottom = Math.min(bottom, v.y);
      const k = key(v.x, v.y, v.z);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k)!.push(v);
    }
  }
  const v = new THREE.Vector3();
  const offsets: number[] = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) offsets.push(x + 64 * y + 4096 * z);
  for (const p of [...panels, ...details.filter(d => /wiper|mirror|^(roof)?wing$/.test(d.mesh.name))]) {
    for (let i = 0; i < p.orig.length; i += 3) {
      v.fromArray(p.orig, i).add(p.at);
      if (v.y < bottom - reach) continue;
      const k = key(v.x, v.y, v.z);
      let nearest = reach * reach;
      for (const offset of offsets) {
        const cell = cells.get(k + offset);
        if (!cell) continue;
        for (const point of cell) nearest = Math.min(nearest, point.distanceToSquared(v));
        if (nearest === 0) break;
      }
      if (nearest >= reach * reach) continue;
      p.flex ??= new Float32Array(p.orig.length / 3).fill(1);
      p.flex[i / 3] = THREE.MathUtils.smoothstep(Math.sqrt(nearest), 0.015, reach);
    }
  }
}

/** Move a rigid part with two mounts. Sample the feet of a wing, or the two halves of a lamp. */
export class RigidPart extends DeformablePart {
  override commit() {
    const wing = /^(roof)?wing$/.test(this.mesh.name);
    const size = this.bounds.getSize(new THREE.Vector3());
    const axis = wing || (size.x >= size.y && size.x >= size.z) ? 0 : size.y >= size.z ? 1 : 2;
    const middle = (this.bounds.min.getComponent(axis) + this.bounds.max.getComponent(axis)) / 2;
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    const da = new THREE.Vector3(), db = new THREE.Vector3();
    const point = new THREE.Vector3();
    let count = 0, other = 0;
    for (let i = 0; i < this.orig.length; i += 3) {
      if (wing && this.orig[i + 1]! > this.bounds.min.y + size.y * 0.2) continue;
      const first = this.orig[i + axis]! < middle;
      if (first) count++; else other++;
      (first ? a : b).add(point.fromArray(this.orig, i));
      if (this.mounts?.broken) (first ? da : db).add(this.mounts.offset(point, this.orig[i]! + this.at.x));
      (first ? da : db).addScaledVector(point.fromArray(this.disp, i), this.share[i / 3]!);
    }
    if (!count || !other) return;
    a.divideScalar(count);
    b.divideScalar(other);
    da.divideScalar(count);
    db.divideScalar(other);
    const span = point.subVectors(b, a);
    const moved = new THREE.Vector3().subVectors(db, da).add(span);
    this.mesh.quaternion.setFromUnitVectors(span.normalize(), moved.normalize());
    const centre = a.add(b).multiplyScalar(0.5);
    this.mesh.position.copy(this.at).add(centre).addScaledVector(da, 0.5).addScaledVector(db, 0.5)
      .sub(centre.applyQuaternion(this.mesh.quaternion));
  }
}

/** A glancing blow folds the housing around the inboard edge of its foot. */
export class MirrorPart extends RigidPart {
  private fold = 0;

  override dent(local: THREE.Vector3, dir: THREE.Vector3, amount: number, radius: number, panelDent?: PanelDent) {
    super.dent(local, dir, amount, radius, panelDent);
    const side = Math.sign(this.at.x);
    const pressure = Math.max(0, -side * dir.x);
    const sweep = dir.z > 0.2 ? -1 : 1;
    const reach = Math.min(radius, 0.38);
    const hit = amount * Math.exp(-this.at.distanceToSquared(local) / (reach * reach));
    this.fold += side * sweep * (pressure + Math.abs(dir.z)) * hit * 10;
  }

  override commit() {
    const side = Math.sign(this.at.x);
    const edge = side > 0 ? this.bounds.min.x : this.bounds.max.x;
    const foot = new THREE.Vector3(), move = new THREE.Vector3(), point = new THREE.Vector3();
    let count = 0;
    for (let i = 0; i < this.orig.length; i += 3) {
      if (Math.abs(this.orig[i]! - edge) > 0.012) continue;
      foot.add(point.fromArray(this.orig, i));
      move.addScaledVector(point.fromArray(this.disp, i), this.share[i / 3]!);
      count++;
    }
    foot.divideScalar(count);
    this.mesh.rotation.set(0, THREE.MathUtils.clamp(this.fold, -1.05, 1.05), 0);
    this.mesh.position.copy(this.at).addScaledVector(move, 1 / count).add(foot).sub(foot.applyQuaternion(this.mesh.quaternion));
  }

  override reset() {
    this.fold = 0;
    super.reset();
  }

  override scale(k: number) {
    this.fold *= k;
    super.scale(k);
  }
}

/**
 * The shut lines round a panel: its open edges, as lines on the panel's own vertices so they follow its dents.
 * Vertices at the same spot (a colour edge inside the panel) count as one, so only the panel's outer edges are left.
 * None along what is `black` (its index in the model's materials): a line in a light paint's colour shows on it as a scratch.
 * `paint` is the panel's own, decals and all, and the lines are lit as it is: otherwise they glow in the dark and on a darker decal.
 */
function shutLines(geo: THREE.BufferGeometry, paint: THREE.Node<'color'>, black: number): THREE.LineSegments {
  const pos = geo.getAttribute('position');
  const mat = geo.getAttribute('mat');
  const idx = geo.getIndex()!;
  const ids = new Map<string, number>();
  const spot = (i: number) => {
    const k = `${pos.getX(i)},${pos.getY(i)},${pos.getZ(i)}`;
    if (!ids.has(k)) ids.set(k, i);
    return ids.get(k)!;
  };
  const edges = new Map<string, { n: number; a: number; b: number }>();
  for (let t = 0; t < idx.count; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = idx.getX(t + e), b = idx.getX(t + ((e + 1) % 3));
      const [sa, sb] = [spot(a), spot(b)];
      const k = sa < sb ? `${sa},${sb}` : `${sb},${sa}`;
      const edge = edges.get(k);
      if (edge) edge.n++;
      else edges.set(k, { n: 1, a, b });
    }
  }
  const lines = new THREE.BufferGeometry();
  for (const key of Object.keys(geo.attributes)) lines.setAttribute(key, geo.getAttribute(key));
  lines.setIndex([...edges.values()].filter((e) => e.n === 1 && mat.getX(e.a) !== black).flatMap((e) => [e.a, e.b]));
  const ink = new THREE.MeshLambertNodeMaterial();
  ink.colorNode = paint.mul(0.3);
  // 2 mm out from the panel, so the line doesn't flicker into the paint.
  ink.positionNode = pushedOut(0.002);
  const line = new THREE.LineSegments(lines, ink);
  line.frustumCulled = false;
  line.receiveShadow = true;
  return line;
}

export const BODIES: Record<CarModel['body'], BodyShape> = {
  kvarn240,
  kvarn240Turbo,
  henryTurbo4x4,
  soraTurbo,
  ljung1600,
  corbeauGt,
  nami16,
  kaze18r,
  brenner5t,
  volpeTurbo,
  hoshi4wd,
  arashiTurbo,
  bayern3,
  soraRally,
  henryHatch,
  corbeauRally,
};

/** Every car's model from Blender (blender/); the shapes in bodies/ place the decals, dents and tail lights. */
// Separate chunks: a model is several hundred kB, so it is fetched only when the car is to be shown.
const MODEL_LOADERS: Record<CarModel['body'], () => Promise<ModelData>> = {
  soraTurbo: () => import('./models/soraTurbo').then((m) => m.soraTurbo),
  soraRally: () => import('./models/soraRally').then((m) => m.soraRally),
  henryHatch: () => import('./models/henryHatch').then((m) => m.henryHatch),
  corbeauRally: () => import('./models/corbeauRally').then((m) => m.corbeauRally),
  hoshi4wd: () => import('./models/hoshi4wd').then((m) => m.hoshi4wd),
  kvarn240: () => import('./models/kvarn240').then((m) => m.kvarn240),
  kvarn240Turbo: () => import('./models/kvarn240').then((m) => m.kvarn240),
  volpeTurbo: () => import('./models/volpeTurbo').then((m) => m.volpeTurbo),
  ljung1600: () => import('./models/ljung1600').then((m) => m.ljung1600),
  corbeauGt: () => import('./models/corbeauGt').then((m) => m.corbeauGt),
  nami16: () => import('./models/nami16').then((m) => m.nami16),
  kaze18r: () => import('./models/kaze18r').then((m) => m.kaze18r),
  brenner5t: () => import('./models/brenner5t').then((m) => m.brenner5t),
  henryTurbo4x4: () => import('./models/henryTurbo4x4').then((m) => m.henryTurbo4x4),
  arashiTurbo: () => import('./models/arashiTurbo').then((m) => m.arashiTurbo),
  bayern3: () => import('./models/bayern3').then((m) => m.bayern3),
};
/** Each car's factory rim, in a file of its own so that another car can wear it without the whole model being fetched. */
const RIM_LOADERS: typeof MODEL_LOADERS = {
  soraTurbo: () => import('./models/rims/soraTurbo').then((m) => m.soraTurbo),
  soraRally: () => import('./models/rims/soraRally').then((m) => m.soraRally),
  hoshi4wd: () => import('./models/rims/hoshi4wd').then((m) => m.hoshi4wd),
  kvarn240: () => import('./models/rims/kvarn240').then((m) => m.kvarn240),
  kvarn240Turbo: () => import('./models/rims/kvarn240Turbo').then((m) => m.kvarn240Turbo),
  volpeTurbo: () => import('./models/rims/volpeTurbo').then((m) => m.volpeTurbo),
  ljung1600: () => import('./models/rims/ljung1600').then((m) => m.ljung1600),
  corbeauGt: () => import('./models/rims/corbeauGt').then((m) => m.corbeauGt),
  nami16: () => import('./models/rims/nami16').then((m) => m.nami16),
  kaze18r: () => import('./models/rims/kaze18r').then((m) => m.kaze18r),
  brenner5t: () => import('./models/rims/brenner5t').then((m) => m.brenner5t),
  henryTurbo4x4: () => import('./models/rims/henryTurbo4x4').then((m) => m.henryTurbo4x4),
  arashiTurbo: () => import('./models/rims/arashiTurbo').then((m) => m.arashiTurbo),
  bayern3: () => import('./models/rims/bayern3').then((m) => m.bayern3),
  henryHatch: () => import('./models/rims/henryHatch').then((m) => m.henryHatch),
  corbeauRally: () => import('./models/rims/corbeauRally').then((m) => m.corbeauRally),
};

/** Model files, each fetched once. */
class Fetched {
  readonly ready: Partial<Record<CarModel['body'], ModelData>> = {};
  private readonly loading: Partial<Record<CarModel['body'], Promise<void>>> = {};

  constructor(private readonly loaders: typeof MODEL_LOADERS) {}

  load(id: CarModel['body']): Promise<void> {
    if (this.ready[id]) return Promise.resolve();
    return (this.loading[id] ??= this.loaders[id]().then(
      (data) => void (this.ready[id] = data),
      (e: unknown) => {
        delete this.loading[id]; // The next attempt fetches again, e.g. after a network error.
        throw e;
      },
    ));
  }
}
const MODELS = new Fetched(MODEL_LOADERS);
const RIMS = new Fetched(RIM_LOADERS);
const rimOf = (model: CarModel) => model.rim ?? model.body;
/** How much further out (m) a rim sits on another car than on its own: the Ljung's is hollow in from its lip, and another tyre's rubber would show there. */
export const RIM_OUT: Partial<Record<CarModel['body'], number>> = { ljung1600: 0.008 };

/** Everything used to build a car in the showroom or on a garage card. */
export const carModelKey = (m: CarModel) => JSON.stringify([m.make(), m.trim ? [m.body, m.trim] : m.body, m.rim, m.paint, m.metallic, m.rims, m.sponsors?.(), m.carbon?.(), m.livery?.(), m.decor?.()]);

/** True when the car's Blender model and its rim are fetched. */
export function carModelReady(model: CarModel): boolean {
  return !!MODELS.ready[model.body] && !!RIMS.ready[rimOf(model)];
}

/** Fetches the car's Blender model and its rim; must be done before its CarMesh is built. */
export async function loadCarModel(model: CarModel): Promise<void> {
  await Promise.all([MODELS.load(model.body), RIMS.load(rimOf(model))]);
}

const PALETTE: Record<string, THREE.Color> = {
  glass: GLASS,
  black: BLACK,
  dark: DARK,
  chrome: CHROME,
  diffuser: CHROME, // a headlamp's reflector plate: looks like chrome, but glows when the lamp is lit (modelMaterial)
  lamp: new THREE.Color(0xc9ced1),
  lens: new THREE.Color(0x9ea7ac), // never seen as a colour: a clear lens is only its cover, over what is laid inside the lamp
  amber: AMBER,
  tail: TAIL,
  parking: TAIL, // a tail light that is not a brake light too
  reverse: REVERSE,
  fog: new THREE.Color(0x8a1414), // a rear fog lamp's red lens, which is not lit
  reflector: TAIL, // red lens, including passive fields and separate stop chambers
  smoked: new THREE.Color(0x331717), // a smoked tail lamp's lens round its lit field
  smoked_reverse: new THREE.Color(0x3a302e), // the reversing lamp behind a smoked lens
  tinted: new THREE.Color(0xe0bcb8), // a clear lens tinted faintly red, such as an indicator's in a red tail lamp
  plate: PLATE,
  yellow_plate: PLATE, // Both imported plate materials use white plates in Sweden.
  gold: new THREE.Color(0xc9a243),
  rubber: new THREE.Color(0x3a3a3a),
  white: new THREE.Color(0xf2f2ee),
  red: new THREE.Color(0xc8141c), // a red trim line that is not a lamp, such as the stripe in a bumper
};

/** A car's material whose windows (`glass`) mirror what is round the car, and its `paint` and bare `metal` more faintly, the metal in its own colour; `coat` is how much of the gloss the dirt has left (0–1). */
export class GlazedMaterial extends THREE.MeshToonNodeMaterial {
  /** The colour before dirt, damage and lamp effects, for the small stills in the career menu. */
  clean?: THREE.Node<'color'>;

  private portrait = false;

  forPortrait() {
    this.portrait = true;
    this.colorNode = this.clean!;
    this.emissiveNode = null;
    if (this.transparent) this.opacityNode = float(0.94);
  }

  /** How much (0–1) the colour is kept from the picture's grade, so a lit brake light is as red in rain or at night as on a clear day. */
  pure?: THREE.Node<'float'>;
  /** The occlusion baked into the model (0–1, 1 open), which darkens the whole colour where the surface is shut in: a gap, a lamp's opening, an arch. */
  occlusion?: THREE.Node<'float'>;
  /** How much (0–1) of its colour is what it mirrors: a clear headlamp's silvered reflectors. */
  silver?: THREE.Node<'float'>;
  rain?: CarRain;
  /** Where a loose part (a wing) sits on the car, for the rain's paths. All of it gets wet, bare black plastic too; without it only paint and glass. */
  at?: ModelData['parts'][number]['at'];
  /** The paint's finish; without it glossy. A visible carbon weave keeps its clear coat. */
  finish?: Decor['finish'];
  /** How much (0–1) of a sticker covers the glass: a film mirrors less than what it is stuck on. */
  sticker?: THREE.Node<'float'>;
  constructor(private readonly glass: THREE.Node<'bool'>, private readonly paint: THREE.Node<'bool'>, private readonly metal: THREE.Node<'bool'>, public coat: THREE.Node<'float'>) {
    super();
    // A panel is a skin with no thickness: without its inside, a gap between two panels shows the road through the far
    // side of the car. Its shadow is cast as before.
    this.side = THREE.DoubleSide;
    this.shadowSide = THREE.BackSide;
  }

  // Not emissive, which would make the windows bloom like the lamps.
  override setupOutput(builder: THREE.NodeBuilder, outputNode: THREE.Node<'vec4'>) {
    if (this.portrait) {
      const strip = smoothstep(0.45, 0.9, reflectVector.y);
      const sheen = select(this.glass, 0.24, select(this.metal, 0.32, select(this.paint, 0.075, 0.01)));
      const lit = outputNode.rgb.add(vec3(0.74, 0.83, 1).mul(strip).mul(sheen));
      return vec4(lit.mul(this.occlusion ?? 1).saturate(), outputNode.a);
    }
    // Falling rain lays a film of water on it: half the gloss back where dirt had taken it
    // (gloss). The rain's sky light is turned down to keep the forest dark, but the paint mirrors the sky at full
    // strength: without more of that light in its own colour, white looks silver.
    const rain = raining;
    const coloured = outputNode.rgb.mul(select(this.paint, mix(1, 1.6, rain), 1));
    const water = this.rain && surfaceWater(this.rain, this.glass, this.at ? bool(true) : this.paint, this.transparent, this.at);
    const outside = this.gloss(coloured, rain, water);
    let rgb = mix(color(INSIDE), this.occlusion ? outside.mul(this.occlusion) : outside, float(frontFacing));
    let alpha = outputNode.a;
    // Seen from the driver's seat only the drops catch the light.
    if (this.transparent && water) {
      const inside = frontFacing.not().and(attribute('pane', 'float').equal(1)).and(raining.greaterThan(0));
      const light = water.x.sub(water.y).mul(0.7).add(0.35).saturate();
      alpha = select(inside, water.z.mul(0.44).saturate(), alpha);
      rgb = select(inside, vec3(light), rgb);
    }
    if (this.occlusion) bakedShade.assign(1);
    const shaded = super.setupOutput(builder, vec4(rgb, alpha)) as THREE.Node<'vec4'>;
    return this.pure ? vec4(mix(shaded.rgb, ungraded(shaded.rgb), this.pure), shaded.a) : shaded;
  }
  /**
   * The gloss on the colour `under`: what the surface mirrors (lighting.ts' mirroredRoundCar) by how steeply
   * it is seen, glass more than lacquer, bare metal the same from every side, and the sun's own glare in it.
   */
  private gloss(under: THREE.Node<'vec3'>, rain: THREE.Node<'float'>, water?: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
    // Let the pigment show face-on, retaining the strong sky reflection at grazing angles.
    const clear = schlick(0.085).mul(mix(0.94, 0.68, rain)).mul(this.coat.add(rain).div(rain.add(1)));
    // Matt paint scatters nearly all of it, until rain lays its film over.
    const matte = this.finish === 'matte' ? select(isCarbon(), 0, 1) : null;
    // A metallic's own shine is under its clear coat, which would hide it at full strength.
    const lacquer = matte ? clear.mul(mix(1, mix(0.12, 0.5, rain), matte)) : this.finish === 'metallic' ? clear.mul(0.6) : clear;
    const glazed = schlick(this.transparent ? 0.31 : 0.34);
    const coated = select(this.glass, this.sticker ? glazed.mul(this.sticker.mul(0.75).oneMinus()) : glazed, select(this.paint, lacquer, select(this.metal, this.coat.mul(0.4), 0)));
    const amount = this.silver ? max(coated, this.silver) : coated;
    const reflection = water ? wetReflection(water) : reflectVector;
    const toSun = reflection.dot(sunDirection).max(0);
    // A small hard glint and a wider soft one, as a clear coat over a rougher paint gives.
    const glare = sunColor.mul(sunStrength).mul(toSun.pow(900).mul(6).add(toSun.pow(60).mul(0.35)));
    // Use the existing reflection mip chain. Dust broadens the highlights as the coat fades.
    const blur = mix(2.6, 1.15, this.coat.saturate());
    const round = mirroredRoundCar(reflection, select(this.glass, this.transparent ? 0.22 : 0, select(this.metal, 4.5, matte ? mix(blur, 5, matte) : blur)));
    // In a reflector the light has bounced about between silvered walls, which evens the sky's blue out to grey.
    const seen = this.silver ? mix(round, vec3(luminance(round)), select(this.silver.greaterThan(0), 0.6, 0)) : round;
    const mirrored = seen.add(glare).mul(amount).mul(select(this.metal, (this.colorNode as unknown as THREE.Node<'vec3'>).mul(2), vec3(1)));
    const surface = under.mul(amount.oneMinus()).add(mirrored);
    if (!water) return surface;
    const cover = water.z.saturate();
    const glint = water.x.mul(0.86).sub(water.y).max(0).pow(2).add(cover.mul(0.044)).min(1);
    return surface.mul(cover.mul(0.64).oneMinus()).add(round.mul(cover.mul(0.45)))
      .add(vec3(0.83, 0.93, 1).mul(glint.mul(ambientLevel).mul(1.25)));
  }
}

/** Draw the windows after the opaque body, sharing its vertex data so dents and cracks still line up. */
export function separateWindows(panel: THREE.Mesh, glass: number, material: THREE.Material) {
  const g = panel.geometry;
  const mat = g.getAttribute('mat');
  const indices = g.getIndex()!;
  const body: number[] = [], panes: number[] = [];
  for (let i = 0; i < indices.count; i += 3) {
    const a = indices.getX(i);
    (mat.getX(a) === glass ? panes : body).push(a, indices.getX(i + 1), indices.getX(i + 2));
  }
  if (!panes.length) return;
  g.userData.whole = indices; // for shade(), after a dent
  g.setIndex(body);
  const windows = new THREE.BufferGeometry();
  for (const key of Object.keys(g.attributes)) windows.setAttribute(key, g.getAttribute(key));
  windows.setIndex(panes);
  panel.add(new THREE.Mesh(windows, material));
}

/** How far out in a lamp's glass a point is: 0 in the middle and 1 at its edges, between an ellipse and the box round it. */
const offMiddle = () => {
  const at = attribute('lens', 'vec4').xy;
  const squared = at.mul(at);
  return squared.dot(squared).pow(0.25);
};

/** A front lamp that is not lit: ribbed glass over a reflector, with the dark trees in its upper edge and the sky in its lower one, as a bowl shows them, and in a headlamp the gleam of the bulb. */
function unlitLamp(bulb: boolean): THREE.Node<'color'> {
  const lens = attribute('lens', 'vec4');
  const at = lens.xy.mul(lens.zw); // metres from the middle
  const out = offMiddle();
  const rim = smoothstep(0.58, 0.66, out);
  const dark = rim.mul(smoothstep(0.05, 0.2, lens.y));
  const bright = rim.mul(smoothstep(-0.2, -0.35, lens.y));
  let glass = mix(mix(color(0x9ea7ac), color(0x626b70), dark), color(0xe6ebee), bright) as unknown as THREE.Node<'vec3'>;
  if (bulb) {
    const gleam = at.div(lens.z.min(lens.w)).div(vec2(0.2, 0.3)).length();
    glass = mix(color(0xe6ebee), glass, smoothstep(0.5, 1.25, gleam)) as unknown as THREE.Node<'vec3'>;
  }
  // One rib a centimetre, gone where they would be finer than the pixels.
  const rib = at.x.div(0.01);
  const ribs = smoothstep(0.5, 0.75, abs(rib.fract().sub(0.5)).mul(2)).mul(smoothstep(0.5, 0.2, fwidth(rib))).mul(0.2);
  return glass.mul(ribs.oneMinus()).mul(smoothstep(0.93, 0.97, out).mul(0.5).oneMinus()) as unknown as THREE.Node<'color'>;
}

// Fade the fine bumper wires into their mean coverage at driving distance.
function volpeMesh(u: THREE.Node<'float'>, v: THREE.Node<'float'>) {
  const wire = (p: THREE.Node<'float'>) =>
    mix(smoothstep(0.78, 0.97, sin(p.mul(785))), 0.16, smoothstep(0.0015, 0.005, fwidth(p)));
  return max(wire(u), wire(v));
}

// The diagonal wires sit on the recessed black panel, behind the painted lip.
function turboTrim(data: ModelData, base: THREE.Node<'color'>, p: THREE.Node<'vec3'>) {
  const black = abs(attribute('mat', 'float').sub(data.materials.indexOf('black'))).lessThan(0.5);
  const vent = black.and(abs(p.x).greaterThan(0.35)).and(p.y.greaterThan(0.30)).and(p.z.greaterThan(1.24)).and(p.z.lessThan(1.52));  const grille = black.and(p.z.greaterThan(1.86)).and(abs(p.x).lessThan(0.333))
    .and(p.y.greaterThan(0.064)).and(p.y.lessThan(0.17));
  const wire = (d: THREE.Node<'float'>) => {
    const fade = smoothstep(0.003, 0.01, fwidth(d));
    return mix(smoothstep(0.86, 0.995, sin(d.mul(318))), 0.1, fade);
  };
  const mesh = wire(p.x.add(p.y)).mul(0.12).add(wire(p.x.sub(p.y)).mul(0.085));
  const rim = smoothstep(0.07, 0.083, p.y).mul(smoothstep(0.143, 0.162, p.y).oneMinus());
  const grilleTint = vec3(0.62, 0.74, 0.87).mul(mesh.mul(rim).add(0.009));
  const repeater = abs(attribute('mat', 'float').sub(data.materials.indexOf('amber'))).lessThan(0.5)
    .and(abs(p.x).greaterThan(0.84)).and(abs(p.z.sub(0.755)).lessThan(0.05));
  const ribs = sin(p.z.mul(1100)).mul(smoothstep(0.001, 0.004, fwidth(p.z)).oneMinus());
  const core = smoothstep(0.003, 0.016, abs(p.y.sub(0.23))).oneMinus();
  const amber = vec3(0.96, 0.2, 0.012).mul(core.mul(0.54).add(0.43).add(ribs.mul(0.19)));
  const screen = wire(p.x.add(p.z).mul(1.6)).add(wire(p.x.sub(p.z).mul(1.6)));  return select(vent, vec3(0.055, 0.075, 0.09).mul(screen.add(0.21)), select(repeater, amber, select(grille, grilleTint, base))) as THREE.Node<'color'>;
}

/** Sora coupe: the broad fluted reflector and the finely ribbed corner lens
 * share a cover. Project onto the inclined lamp axes from cast_body.py. */
function turboHeadlamp(data: ModelData, material: GlazedMaterial, point: THREE.Node<'vec3'>, glow: THREE.Node<'float'>) {
  const field = (name: string) => abs(attribute('mat', 'float').sub(data.materials.indexOf(name))).lessThan(0.5);
  const x = abs(point.x).sub(0.5318);
  const y = point.y.sub(0.141);
  const z = point.z.sub(1.8251);
  const u = x.mul(0.934).add(y.mul(0.083)).sub(z.mul(0.348));
  const v = y.mul(0.966).sub(x.mul(0.085)).sub(z.mul(0.244));
  const corner = u.greaterThan(0.156).and(field('chrome').or(field('amber')));
  const bowl = field('lamp');
  const detail = smoothstep(0.002, 0.009, fwidth(u)).oneMinus();
  // The reflector has wider panels at the grille and finer cuts near the bulb.
  const flute = u.mul(231).add(u.mul(u).mul(390)).add(v.mul(14));
  const cut = sin(flute).add(sin(flute.mul(0.42).sub(v.mul(152))).mul(0.54));
  const facets = smoothstep(-0.15, 0.15, cut).sub(0.5).mul(0.68)
    .add(sin(flute.mul(1.67).add(v.mul(270)).add(sin(u.mul(75)).mul(2))).mul(0.25));
  const band = smoothstep(0.004, 0.032, abs(v.add(sin(flute).mul(detail).mul(0.005))));
  const chrome = band.mul(0.74).add(0.09).mul(facets.mul(detail).add(1));
  const radius = length(vec2(u.sub(0.014), v));
  const shield = smoothstep(0.013, 0.017, radius);
  // Narrow, smooth inboard panel beside the grille, with a dark return.
  const seam = u.add(0.116).add(v.mul(0.11));
  const inner = smoothstep(-0.002, 0.002, seam);
  const join = smoothstep(0.001, 0.004, abs(seam));
  const panel = mix(band.mul(0.68).add(0.15), chrome, inner).mul(join);
  const main = panel.mul(shield).add(0.055).add(smoothstep(0, 0.002, abs(radius.sub(0.018))).oneMinus().mul(0.34));
  const along = x.sub(z).mul(0.707);
  const ribs = sin(along.mul(1396)).mul(smoothstep(0.001, 0.003, fwidth(along)).oneMinus());
  const side = smoothstep(0.004, 0.038, abs(y)).mul(0.46).add(0.34).mul(ribs.mul(0.29).add(1));
  const silver = vec3(0.79, 0.91, 1.09).mul(select(corner, side, main));
  // Keep the centre bright while preserving the reflector cuts at the edges.
  const hot = smoothstep(0.018, 0.116, radius).oneMinus();
  const emission = hot.mul(0.73).add(panel.mul(0.38)).add(0.27).mul(shield.mul(0.68).add(0.32));
  const lit = bowl.and(glow.greaterThan(0));
  material.emissiveNode = (material.emissiveNode as THREE.Node<'vec3'>).mul(select(lit, emission, 1));
  const optics = corner.or(bowl);
  material.colorNode = select(optics, silver.mul(select(lit, 0.26, 1)), material.colorNode as THREE.Node<'color'>) as THREE.Node<'color'>;
  if (material.occlusion) material.occlusion = select(optics, max(material.occlusion, 0.89), material.occlusion);
  if (material.silver) material.silver = select(optics, 0.24, material.silver);
}

/** The recessed Sora II projector and faceted outer reflector share a carbon housing. */
function soraHeadlamp(data: ModelData, material: GlazedMaterial, point: THREE.Node<'vec3'>, glow: THREE.Node<'float'>) {
  const field = (name: string) => abs(attribute('mat', 'float').sub(data.materials.indexOf(name))).lessThan(0.5);
  const x = abs(point.x);
  const shell = field('black');
  const unlit = field('lamp').and(glow.equal(0));
  const fabric = carbonWeave(vec3(x.sub(point.z.mul(0.52)), point.y, point.y).mul(5.4));
  const crown = smoothstep(0.15, 0.21, point.y).mul(smoothstep(0.24, 0.2, point.y));
  const carbon = mix(color(0x313943), fabric, 0.58).mul(crown.mul(0.42).add(1));
  const outer = x.greaterThan(0.607);
  const u = x.sub(select(outer, 0.664, 0.551));
  const v = point.y.sub(select(outer, 0.121, 0.118));
  const r = length(vec2(u, v)).div(select(outer, 0.034, 0.025));
  const facets = sin(u.mul(470)).mul(0.32).add(sin(v.mul(360)).mul(0.14));
  const detail = smoothstep(0.007, 0.001, max(fwidth(u), fwidth(v)));
  const silver = vec3(0.87, 0.93, 1).mul(facets.mul(detail).add(1));
  const cup = silver.mul(mix(1.42, 0.17, smoothstep(-0.013, 0.009, v))).mul(smoothstep(1.12, 0.75, r));
  const spot = smoothstep(0.012, 0.002, length(vec2(u.add(0.006), v.sub(0.009))));
  const projector = vec3(0.045, 0.095, 0.17).add(spot.mul(1.65)).add(smoothstep(0.54, 0.98, r).mul(0.52));
  const base = material.colorNode as THREE.Node<'color'>;
  material.colorNode = select(shell, carbon, select(unlit, select(outer, cup, projector), base)) as THREE.Node<'color'>;
  if (material.occlusion) material.occlusion = max(material.occlusion, select(shell, 0.38, 0.92));
  if (material.silver) material.silver = select(unlit, 0.32, material.silver);
}

/** The outer projector has a deep, dark centre behind its lower flutes.
 * The driving beam has a small bulb shield and a bright open reflector. */
function volpeHeadlamp(point: THREE.Node<'vec3'>) {
  const x = abs(point.x);
  const outer = x.greaterThan(0.538);
  const u = x.sub(select(outer, 0.616, 0.460));
  const v = point.y.sub(0.130);
  const r = length(vec2(u, v));
  const fine = smoothstep(0.001, 0.004, fwidth(u)).oneMinus();
  const ribs = sin(u.mul(925).add(v.mul(26)).add(sin(r.mul(112)).mul(0.8))).mul(fine);
  const arc = v.add(u.mul(u).mul(5)).add(ribs.mul(0.003));
  const lower = smoothstep(-0.018, -0.004, arc).oneMinus();
  const flash = smoothstep(0.001, 0.009, abs(arc.sub(0.019))).oneMinus();
  const silver = vec3(0.75, 0.88, 1.11).mul(lower.mul(0.87).add(0.72).add(flash.mul(0.53)));
  const glass = smoothstep(0.029, 0.031, r);
  const spot = length(vec2(u.add(0.008), v.sub(0.009)));
  const optic = vec3(0.059, 0.067, 0.085).add(vec3(0.41, 0.44, 0.5).mul(smoothstep(0, 0.017, spot).oneMinus()));
  const cut = smoothstep(-0.013, -0.010, v).oneMinus();
  const projector = mix(optic.add(cut.mul(ribs.mul(0.34).add(0.36))), silver.mul(0.85), glass)
    .mul(ribs.mul(lower).mul(0.28).add(1));
  const shield = smoothstep(0.009, 0.012, r);
  const driving = silver.mul(ribs.mul(0.33).add(1)).mul(shield.mul(0.75).add(0.25));
  const bowl = select(outer, projector, driving).mul(smoothstep(0.052, 0.061, r).mul(-0.46).add(1));
  const glow = select(outer, smoothstep(0.022, 0.04, r).mul(-0.84).add(1), shield.mul(0.78).add(0.22)).mul(ribs.mul(0.14).add(1));
  const vent = r.greaterThan(0.074).and(point.y.lessThan(0.096).or(point.y.greaterThan(0.17)));
  const net = vec3(volpeMesh(x.mul(1.7), v.mul(1.7)).mul(0.17).add(0.015));
  return { bowl, glow, vent, net };
}

/** The glass of a tail lamp's reversing lamp. */
const CLEAR = ['reverse', 'smoked_reverse'];

/** The light of a lit lamp's glass: round the bulb, from the reflector about it, and at the edge. */
const HEADLIGHT = [vec3(1.35, 1.22, 0.9), vec3(0.92, 0.66, 0.27), vec3(0.55, 0.33, 0.1)] as const;
/** A lit bowl is brighter than the glass it replaces: its smaller area still gives the bloom a halo like a tail light's. */
const BOWL_BLOOM = 2.5;
/** How much of a clear lamp's reflector is what it mirrors; the rest is its own shaded grey, which keeps its shape readable. */
const SILVERED = 0.65;
/** What share of a bowl's glow the reflector plate round it gives off lit: an old lamp's fluted glass scatters the bowl's light over the whole rectangle. */
const DIFFUSED = 1.8;
const REVERSING = [vec3(1.5, 1.45, 1.3), vec3(0.95, 0.88, 0.74), vec3(0.6, 0.54, 0.44)] as const;
function litLamp([core, glow, edge]: typeof HEADLIGHT, tint: THREE.Node<'vec3'> = vec3(1), bowlLit = false, out = offMiddle()) {
  // A reflector bowl behind a clear lens (its innards modelled) has the bulb's shield in its middle, so all of it burns
  // white and only its rim goes orange.
  if (bowlLit) return mix(core, glow, smoothstep(0.55, 0.95, out)).mul(BOWL_BLOOM).mul(tint).mul(mix(0.8, 1.15, positionViewDirection.dot(normalView).clamp(0, 1).pow(2)));
  // The reflector's lower half throws back more of the light than its upper one.
  const bowl = mix(glow, edge, smoothstep(-0.5, 1.1, attribute('lens', 'vec4').y).mul(0.55));
  const light = mix(mix(core, bowl, smoothstep(0.2, 0.55, out)), edge, smoothstep(0.72, 0.98, out));
  return light.mul(tint).mul(alongAxis());
}

/** A lamp throws its light along its axis: at its brightest seen straight on, and a good deal dimmer from the side. */
const alongAxis = () => mix(0.45, 1.15, positionViewDirection.dot(normalView).clamp(0, 1).pow(2));

/**
 * A clear cover over a lamp's glass, a layer of its own 4 mm out (the glass and its light go on under it): it mirrors
 * what is round the car by how steeply it is seen, more in rain (with beads of water), and takes the sun's glint. Premultiplied, so the glint
 * adds light without hiding the lamp.
 */
const COVER = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
{
  COVER.positionNode = pushedOut(0.004);
  const rain = raining;
  // Drops of rain bead on it, each a small lens that shows the surroundings more strongly.
  const beads = smoothstep(0.45, 0.6, mx_noise_float(positionLocal.mul(420))).mul(rain);
  const reflected = schlick(0.15).mul(mix(1, 1.4, rain)).add(beads.mul(0.3)).min(1);
  const toSun = reflectVector.dot(sunDirection).max(0);
  const glare = sunColor.mul(sunStrength).mul(toSun.pow(900).mul(6).add(toSun.pow(60).mul(0.35)));
  COVER.colorNode = mirroredRoundCar(reflectVector, float(0)).mul(reflected).add(glare);
  COVER.opacityNode = reflected;
}

// Mesa's pressed glass sits over the silvered bowls. The corner lens has
// fine cross prisms, the headlamp broader vertical flutes. Fade each axis
// separately when its pitch approaches two pixels.
function mesaCover(corner: boolean, side: number, rear: boolean) {
  const cover = COVER.clone();
  // Under the tail lamp's seal, which stands 4 mm over the glass: level with it the two cut through each other.
  if (rear) cover.positionNode = pushedOut(0.001);
  const u = positionLocal.x.mul(side * (corner ? 0.66 : 0.97)).sub(positionLocal.z.mul(corner ? 0.75 : 0.24));
  const v = positionLocal.y.sub(positionLocal.z.mul(corner ? 0.06 : 0.25));
  function flute(distance: THREE.Node<'float'>, pitch: number) {
    const phase = distance.div(pitch);
    const resolved = smoothstep(0.18, 0.5, fwidth(phase)).oneMinus();
    return sin(phase.mul(2 * Math.PI)).mul(resolved);
  }
  const vertical = flute(u, corner ? 0.0045 : 0.009);
  const rows = flute(v, corner ? 0.005 : 0.021);
  const ridges = vertical.mul(corner ? 0.19 : 0.52).add(rows.mul(corner ? 0.78 : 0.09));
  const scatter = rear ? vertical.mul(0.022).add(rows.mul(0.006)).add(0.030) : ridges.mul(0.16).add(corner ? 0.20 : 0.14);
  const glint = ridges.max(0).pow(4).mul(rear ? 0.05 : 0.13);
  const transmitted = scatter.oneMinus();
  cover.colorNode = (COVER.colorNode as THREE.Node<'vec3'>).mul(transmitted)
    .add(vec3(0.51, 0.56, 0.62).mul(scatter)).add(glint);
  cover.opacityNode = (COVER.opacityNode as THREE.Node<'float'>).mul(transmitted).add(scatter);
  return cover;
}

// The same material slot marks the indicator face on these cast models.
// Distances run along the glass, including the return around the corner.
// Centre, tangent and half extents in metres for each amber reflector.
const indicatorFrames = {
  ljung1600: [0.67, -0.059, 1.75, 1, 0, 0.067, 0.012],
  corbeauGt: [0.73, 0.118, 1.426, 0.53, 0.85, 0.066, 0.07],
  bayern3: [0.575, -0.074, 1.953, 0.94, 0.34, 0.084, 0.032],
  hoshi4wd: [0.706, -0.083, 1.78, 0.707, 0.707, 0.082, 0.031],
} as const;

function castIndicator(body: keyof typeof indicatorFrames, data: ModelData, base: THREE.Node<'color'>, point: THREE.Node<'vec3'>) {
  const x = abs(point.x);
  const y = point.y;
  const z = point.z;
  const rib = (d: THREE.Node<'float'>, pitch: number) => {
    const phase = d.div(pitch);
    return sin(phase.mul(2 * Math.PI)).mul(smoothstep(0.18, 0.5, fwidth(phase)).oneMinus());
  };
  const [cx, cy, cz, dx, dz, w, h] = indicatorFrames[body];
  const u = x.sub(cx).mul(dx).sub(z.sub(cz).mul(dz));
  const v = y.sub(cy);
  const radius = length(vec2(u.div(w), v.div(h)));
  const reflector = smoothstep(0.17, 1.17, radius).oneMinus().mul(0.65).add(0.28);
  const grid = rib(u, 0.005).mul(0.18).add(rib(v, 0.008).mul(0.075)).add(1);
  const tint = body === 'hoshi4wd' ? vec3(0.61, 0.105, 0.007) : vec3(0.96, 0.165, 0.006);
  const amber = abs(attribute('mat', 'float').sub(data.materials.indexOf('amber'))).lessThan(0.5);
  return select(amber, color(tint.mul(reflector).mul(grid)), base);
}

// Diagonal distance follows the Sora bumper from the fog cover to the wing.
function turboIndicator(data: ModelData, base: THREE.Node<'color'>, point: THREE.Node<'vec3'>) {
  const amber = abs(attribute('mat', 'float').sub(data.materials.indexOf('amber'))).lessThan(0.5);
  const u = abs(point.x).sub(point.z).add(1.13).mul(0.75);
  const v = point.y.add(0.0605);
  const reflector = smoothstep(0, 1, length(vec2(u.div(0.082), v.div(0.028)))).oneMinus();
  const ribs = sin(u.mul(1020)).mul(smoothstep(0.001, 0.003, fwidth(u)).oneMinus());
  const rows = sin(v.mul(1250)).mul(smoothstep(0.001, 0.0025, fwidth(v)).oneMinus());
  const bevel = smoothstep(0.016, 0.026, abs(v));
  const light = ribs.mul(0.21).add(rows.mul(0.11)).add(0.56).add(reflector.mul(0.46)).sub(bevel.mul(0.34));
  return select(amber, vec3(1, 0.19, 0.012).mul(light), base) as THREE.Node<'color'>;
}

// The pop-up's round glass has broader horizontal bands across the bulb.
// A little light scatters over the shield, but leaves the bezel dark.
function namiHeadlamp(data: ModelData, material: GlazedMaterial, point: THREE.Node<'vec3'>, glow: THREE.Node<'float'>) {
  const field = (name: string) => abs(attribute('mat', 'float').sub(data.materials.indexOf(name))).lessThan(0.5);
  const u = abs(point.x).sub(0.486);
  const v = point.y.sub(0.283);
  const radius = length(vec2(u, v));
  const unlit = field('lamp').and(glow.equal(0));
  const shield = field('chrome').and(radius.lessThan(0.024));
  const fine = smoothstep(0.001, 0.004, max(fwidth(u), fwidth(v))).oneMinus();
  const ribs = sin(u.mul(880)).mul(0.17).add(sin(v.mul(525)).mul(0.13));
  const sky = smoothstep(-0.027, 0.014, v).mul(-0.61).add(1.21);
  const ring = smoothstep(0.044, 0.065, radius).mul(0.36);
  const reflector = vec3(0.82, 0.91, 1).mul(sky.add(ring)).mul(ribs.mul(fine).add(1));
  material.colorNode = select(unlit, reflector, material.colorNode as THREE.Node<'color'>) as THREE.Node<'color'>;
  if (material.occlusion) material.occlusion = select(unlit, max(material.occlusion, 0.88), material.occlusion);
  if (material.silver) material.silver = select(unlit, 0.28, material.silver);
  const halo = vec3(1, 0.82, 0.51).mul(glow).mul(2.1);
  material.emissiveNode = (material.emissiveNode as THREE.Node<'vec3'>).add(select(shield, halo, vec3(0)));
}

// The Roadster's turn signal has a clear fluted lens over an amber bulb.
// Unroll the nose on the same radius as FRONT_VIEW in the body cast.
function namiIndicator(data: ModelData, base: THREE.Node<'color'>, point: THREE.Node<'vec3'>) {
  const lens = abs(attribute('mat', 'float').sub(data.materials.indexOf('amber'))).lessThan(0.5);
  const u = atan(abs(point.x).sub(0.35).div(point.z.sub(1.45))).mul(0.37).add(0.35);
  const v = point.y.sub(0.0825);
  const bulb = length(vec2(u.sub(0.502).div(0.049), v.div(0.047)));
  const glass = mix(vec3(0.52, 0.63, 0.8), vec3(1.2, 0.49, 0.07), smoothstep(0.54, 1.18, bulb).oneMinus());
  const ribs = sin(u.mul(1220).sub(v.mul(160))).mul(smoothstep(0.001, 0.003, fwidth(u)).oneMinus());
  const bands = sin(v.mul(240)).mul(smoothstep(0.003, 0.012, fwidth(v)).oneMinus());
  const light = ribs.mul(0.38).add(bands.mul(0.17)).add(1).mul(smoothstep(0.018, 0.036, abs(v)).mul(-0.45).add(1));
  return select(lens, glass.mul(light), base) as THREE.Node<'color'>;
}

// The amber lens wraps around the bumper. Measure across the bend so the
// moulded prisms keep their spacing along the outer edge.
function volpeIndicator(data: ModelData, base: THREE.Node<'color'>, point: THREE.Node<'vec3'>) {
  const amber = abs(attribute('mat', 'float').sub(data.materials.indexOf('amber'))).lessThan(0.5);
  const u = abs(point.x).sub(0.696).mul(0.84).sub(point.z.sub(1.745).mul(0.54));
  const v = point.y.add(0.0475);
  const edge = max(abs(u).div(0.059), abs(v).div(0.0325));
  const rim = smoothstep(0.82, 1, edge);
  const bowl = smoothstep(0.1, 1, length(vec2(u.div(0.047), v.div(0.034)))).oneMinus();
  const rows = sin(v.mul(785)).mul(smoothstep(0.001, 0.004, fwidth(v)).oneMinus());
  const facets = sin(u.mul(1047)).mul(smoothstep(0.001, 0.003, fwidth(u)).oneMinus());
  const prisms = rows.mul(0.29).add(facets.mul(0.085)).add(1);
  const tint = vec3(1.12, 0.305, 0.012).mul(bowl.mul(0.85).add(0.94)).mul(rim.mul(-0.45).add(1));
  // img-rally-front-detail-2: behind the diagonal mesh a light baffle
  // with a circular aperture adjoins the dark inner duct.
  const x = abs(point.x);
  const duct = x.greaterThan(0.389).and(x.lessThan(0.616)).and(abs(v).lessThan(0.033));
  const hole = smoothstep(0.018, 0.021, length(vec2(x.sub(0.514), v)));
  const backing = smoothstep(0.463, 0.466, x).mul(hole).mul(0.66).add(0.024);
  const net = volpeMesh(x.add(v), x.sub(v));
  const insert = color(vec3(mix(backing, 0.012, net)));
  return select(amber, tint.mul(prisms), select(duct, insert, base)) as THREE.Node<'color'>;
}

// Side repeater on the front wing. The centre of the bulb shows through
// the ribbed amber lens and the upper bevel catches a narrow highlight.
function volpeTrim(data: ModelData, base: THREE.Node<'color'>, point: THREE.Node<'vec3'>) {
  const amber = abs(attribute('mat', 'float').sub(data.materials.indexOf('amber'))).lessThan(0.5);
  const u = point.z.sub(0.76);
  const v = point.y.sub(0.254);
  const bulb = smoothstep(0.003, 0.008, length(vec2(u, v)));
  const ribs = sin(u.mul(1570)).mul(0.14).mul(smoothstep(0.001, 0.002, fwidth(u)).oneMinus());
  const rim = smoothstep(0.78, 1, length(vec2(u, v)).div(0.016));
  const tint = mix(vec3(0.78, 0.16, 0.01), vec3(1.7, 0.68, 0.028), bulb);
  const glint = smoothstep(0.001, 0.004, abs(v.sub(0.01))).oneMinus();
  const lens = tint.mul(ribs.add(1)).add(vec3(0.85, 0.62, 0.3).mul(glint)).mul(rim.mul(-0.56).add(1));
  const dark = abs(attribute('mat', 'float').sub(data.materials.indexOf('dark'))).lessThan(0.5);
  const screen = dark.and(point.z.greaterThan(1.69)).and(abs(point.x).greaterThan(0.445)).and(point.y.lessThan(-0.15));
  const weave = volpeMesh(point.x, point.y);
  const fins = dark.and(point.z.greaterThan(1.73)).and(abs(point.x).lessThan(0.35)).and(point.y.lessThan(-0.008)).and(point.y.greaterThan(-0.14));
  const lower = abs(attribute('mat', 'float').sub(data.materials.indexOf('black'))).lessThan(0.5)
    .and(point.z.greaterThan(1.69)).and(point.z.lessThan(1.71)).and(abs(point.x).lessThan(0.43))
    .and(point.y.lessThan(-0.15)).and(point.y.greaterThan(-0.26));
  const net = volpeMesh(point.x.add(point.y), point.x.sub(point.y));
  const backing = select(lower, color(vec3(net.mul(0.35).add(0.025))), base);
  const panel = select(screen, color(vec3(weave.mul(1.6).add(0.16))), select(fins, color(0xc9bfb1), backing));
  // The mesh spans the diagonal return behind each front wheel.
  const outlet = dark.and(abs(point.x).greaterThan(0.79)).and(point.z.greaterThan(0.65))
    .and(point.z.lessThan(0.75)).and(point.y.greaterThan(0.035)).and(point.y.lessThan(0.17));
  const wire = volpeMesh(abs(point.x).add(point.z).mul(0.87), point.y.mul(1.2));
  return select(amber, lens, select(outlet, color(vec3(wire.mul(0.105).add(0.012))), panel)) as THREE.Node<'color'>;
}

// Lens centre and half extents in the side view, in mm (blender/side_repeaters.py).
type Repeater = [forward: number, height: number, halfWidth: number, halfHeight: number];
const REPEATERS: Partial<Record<CarModel['body'], Repeater>> = {
  kvarn240: [563, 173, 26, 16],
  kvarn240Turbo: [563, 173, 26, 16],
  ljung1600: [545, 115, 27, 15],
  bayern3: [796, 6, 40, 11],
  henryTurbo4x4: [626, -32, 17, 17],
  hoshi4wd: [685, 214, 30, 19],
  soraRally: [754, 210, 31, 18],
  arashiTurbo: [683, 150, 40, 20],
};

// The bulb shows through the ribbed amber lens. The upper bevel catches a narrow highlight.
function sideRepeater(data: ModelData, base: THREE.Node<'color'>, point: THREE.Node<'vec3'>, body: CarModel['body']) {
  const lamp = REPEATERS[body];
  if (!lamp) return base;
  const [z, y, w, h] = lamp;
  const amber = abs(attribute('mat', 'float').sub(data.materials.indexOf('amber'))).lessThan(0.5);
  const v = point.y.sub(y / 1000);
  const u = point.z.sub(z / 1000).sub(v.mul(body === 'bayern3' ? 0.46 : 0));
  const extent = max(abs(u).div(w / 1000), abs(v).div(h / 1000));
  const bulb = smoothstep(0.003, 0.008, length(vec2(u, v)));
  const ribs = sin(u.mul(1570)).mul(0.14).mul(smoothstep(0.001, 0.002, fwidth(u)).oneMinus());
  const rim = smoothstep(0.78, 1, extent);
  const gold = body === 'ljung1600';
  const smoked = body === 'soraRally' || body === 'arashiTurbo' || body === 'bayern3';
  const tint = gold ? mix(vec3(0.78, 0.16, 0.01), vec3(1.7, 0.68, 0.028), bulb)
    : mix(vec3(0.46, 0.055, 0.005), vec3(1.35, 0.28, 0.015), bulb).mul(smoked ? 0.55 : 1);
  const glint = smoothstep(0.001, 0.004, abs(v.sub((h - 6) / 1000))).oneMinus();
  const lens = tint.mul(ribs.add(1)).add(vec3(0.85, 0.62, 0.3).mul(glint)).mul(rim.mul(-0.56).add(1));
  return select(amber.and(extent.lessThan(1.2)), lens, base) as THREE.Node<'color'>;
}

/** Unroll the Nami cover using the same cylinder as REAR_VIEW in cast_body.py. */
function namiRearLens(data: ModelData, base: THREE.Node<'color'>, point: THREE.Node<'vec3'>) {
  const mat = attribute('mat', 'float');
  const field = (name: string) => abs(mat.sub(data.materials.indexOf(name))).lessThan(0.5);
  const x = atan(abs(point.x).sub(0.35).div(point.z.negate().sub(1.5))).mul(0.33).add(0.35);
  const y = point.y.sub(0.212);
  const detail = smoothstep(0.0035, 0.0007, max(fwidth(x), fwidth(y)));
  const ribs = sin(x.mul(1750)).mul(0.26).add(sin(y.mul(1350)).mul(0.21)).mul(detail).add(1);
  const radius = length(vec2(x.sub(0.425).div(0.84), y));
  const ring = smoothstep(0.009, 0, abs(radius.sub(0.043)));
  const ruby = vec3(0.39, 0.005, 0.016).mul(ring.mul(0.58).add(0.42));
  const bands = sin(y.mul(325)).mul(0.18).mul(detail).add(1);
  const silver = vec3(base.r, base.g, base.b).mul(vec3(0.39, 0.64, 1.25))
    .mul(smoothstep(0.034, 0.015, radius).mul(0.62).add(0.38)).mul(bands);
  const bowl = length(vec2(x.sub(0.573).div(1.1), y.add(0.004)));
  const amber = vec3(0.34, 0.076, 0.003).mul(smoothstep(0.046, 0, bowl).mul(0.91).add(0.09));
  const centre = smoothstep(0.052, 0, max(abs(x.sub(0.496)), abs(y).mul(0.8)));
  const backing = vec3(0.048, 0.001, 0.005).add(vec3(0.28, 0.002, 0.006).mul(centre));
  return select(field('tail'), ruby.mul(ribs), select(field('reverse'), silver.mul(ribs),
    select(field('amber'), amber.mul(ribs), select(field('smoked'), backing.mul(ribs), base)))) as THREE.Node<'color'>;
}

/** Prismatic ribs and reflector cups across the curved Sora II rear lens. */
function soraRearLens(data: ModelData, base: THREE.Node<'color'>, point: THREE.Node<'vec3'>) {
  const mat = attribute('mat', 'float');
  const red = abs(mat.sub(data.materials.indexOf('tail'))).lessThan(0.5);
  const clear = abs(mat.sub(data.materials.indexOf('reverse'))).lessThan(0.5);
  // Project along the lens, including the section wrapping onto the flank.
  const x = soraRallyLensU(point);
  const y = point.y;
  const detail = smoothstep(0.0045, 0.001, max(fwidth(x), fwidth(y)));
  const ribs = sin(y.mul(1142)).mul(0.32).add(sin(x.mul(1745)).mul(0.06)).mul(detail).add(1);
  const cup = (u: number, v: number, w: number, h: number) =>
    smoothstep(1.15, 0.05, length(vec2(x.sub(u).div(w), y.sub(v).div(h))));
  const lower = max(max(cup(-0.15, 0.271, 0.058, 0.06), cup(-0.046, 0.27, 0.064, 0.058)),
    max(cup(0.069, 0.274, 0.074, 0.058), cup(0.185, 0.287, 0.065, 0.075)));
  const upper = cup(0.192, 0.388, 0.079, 0.081);
  const ruby = base.mul(max(lower, upper).mul(1.32).add(0.16)).mul(ribs);
  const silver = max(cup(-0.082, 0.369, 0.075, 0.055), cup(0.051, 0.381, 0.095, 0.061));
  const glass = vec3(base.r, base.g, base.b).mul(vec3(0.94, 1.13, 1.6)).mul(silver.mul(0.96).add(0.22)).mul(ribs);
  return select(red, ruby, select(clear, glass, base)) as THREE.Node<'color'>;
}

/** Coupe lens with paired reflector bars and a recessed clear reversing window. */
function turboRearLens(data: ModelData, base: THREE.Node<'color'>, point: THREE.Node<'vec3'>) {
  const mat = attribute('mat', 'float');
  const field = (name: string) => abs(mat.sub(data.materials.indexOf(name))).lessThan(0.5);
  const x = abs(point.x).add(point.z.add(2.255).mul(0.42));
  const y = point.y;
  const detail = smoothstep(0.004, 0.001, max(fwidth(x), fwidth(y)));
  const prisms = sin(x.mul(1530)).mul(0.24).add(sin(y.mul(1110)).mul(0.18)).mul(detail).add(1);
  const bars = smoothstep(0.012, 0.008, abs(abs(y.sub(0.263)).sub(0.014)))
    .mul(smoothstep(0.078, 0.065, abs(x.sub(0.498))));
  const glow = smoothstep(1.1, 0.1, length(vec2(x.sub(0.667).div(0.15), y.sub(0.27).div(0.06))));
  const edge = smoothstep(0.224, 0.239, y).mul(smoothstep(0.293, 0.326, y).oneMinus());
  const ruby = base.mul(bars.mul(0.54).add(glow.mul(0.62)).add(0.09)).mul(prisms)
    .mul(edge.mul(0.52).add(0.48)).mul(vec3(0.87, 0.48, 0.53));
  const frame = max(abs(x.sub(0.45)).div(0.044), abs(y.sub(0.194)).div(0.021));
  const ring = smoothstep(0.22, 0.04, abs(frame.sub(1)));
  const silver = select(field('reverse'), ring.mul(0.5).add(0.16), glow.mul(0.82).add(0.36));
  const clear = vec3(base.r, base.g, base.b).mul(vec3(0.78, 1.12, 1.66)).mul(silver).mul(prisms);
  return select(field('tail'), ruby, select(field('reverse').or(field('tinted')), clear, base)) as THREE.Node<'color'>;
}

/** Volpe's fluted lenses and the cross-hatched reflector beside the brake lamp.
 * Use rest coordinates so the pattern follows the lamp when it bends or falls off. */
function volpeLens(data: ModelData, base: THREE.Node<'color'>, point: THREE.Node<'vec3'>) {
  const mat = attribute('mat', 'float');
  const field = (name: string) => abs(mat.sub(data.materials.indexOf(name))).lessThan(0.5);
  // Continue the flutes round the corner instead of stretching them on the side.
  const x = abs(point.x).add(point.z.add(2.033).max(0).mul(0.88));
  const y = point.y;
  const amber = field('amber');
  const reflector = field('reflector');
  const insert = reflector.and(y.lessThan(0.17));
  const centre = select(amber, 0.217, select(reflector, 0.298, 0.122));
  const u = x.sub(0.672);
  const v = y.sub(centre);
  const radius = select(y.greaterThan(0.264),
    length(vec2(x.sub(0.65).div(0.079), y.sub(0.298).div(0.034))),
    length(vec2(u.div(0.073), v.div(0.046))));
  const fine = smoothstep(0.0007, 0.0024, max(fwidth(x), fwidth(y))).oneMinus();
  const ribs = sin(x.mul(1366)).mul(0.18).add(sin(y.mul(1570)).mul(0.15));
  const diamonds = sin(x.add(y).mul(960)).mul(sin(x.sub(y).mul(960))).mul(0.53);
  const prisms = select(insert, diamonds, select(amber, ribs, ribs.mul(0.47))).mul(fine).add(1);
  const edge = abs(y.sub(0.169)).min(abs(y.sub(0.264)));
  const bead = smoothstep(0.0008, 0.003, abs(edge.sub(0.005))).oneMinus();
  const frame = max(abs(x.sub(0.589)).div(0.029), abs(y.sub(0.123)).div(0.041));
  const border = select(insert, smoothstep(0.81, 0.96, frame), 0);
  const centreLight = smoothstep(0.12, 1.16, radius).oneMinus();
  const tint = select(amber, vec3(1.13, 0.93, 0.6), vec3(0.88, 0.37, 0.46));
  const shade = select(insert, 1.28, centreLight.mul(0.33).add(0.66)).add(bead.mul(0.33)).sub(border.mul(0.66));
  const glass = color(base.rgb.mul(tint).mul(shade).mul(prisms));
  const gain = centreLight.mul(0.66).add(0.34).mul(prisms).mul(vec3(1, 0.42, 0.55));
  return { glass: select(amber.or(reflector).or(field('tail')), glass, base) as THREE.Node<'color'>, gain };
}

// Fluted amber corner and a broad reflector behind the clear glass (DSC03794).
function arashiHeadlamp(data: ModelData, material: GlazedMaterial, point: THREE.Node<'vec3'>, light: THREE.Node<'float'>) {
  const field = (name: string) => abs(attribute('mat', 'float').sub(data.materials.indexOf(name))).lessThan(0.5);
  const x = abs(point.x);
  const y = point.y.sub(0.133);
  const u = x.sub(0.69).mul(0.72).sub(point.z.sub(1.61).mul(0.69));
  const fine = smoothstep(0.0007, 0.003, fwidth(u)).oneMinus();
  const ribs = sin(u.mul(1220)).mul(fine);
  const arc = y.sub(0.015).add(abs(u.sub(0.09)).pow(2).mul(1.9)).add(ribs.mul(0.004));
  const flash = smoothstep(0.002, 0.02, abs(arc)).oneMinus();
  const edge = smoothstep(0.038, 0.057, abs(y)).oneMinus();
  const amber = vec3(0.78, 0.135, 0.006).mul(edge.mul(0.56).add(0.48))
    .mul(ribs.mul(0.32).add(1)).add(vec3(0.68, 0.25, 0.04).mul(flash));
  const base = material.colorNode as THREE.Node<'color'>;
  const bowl = length(vec2(x.sub(0.51).div(0.145), y.div(0.055)));
  const facet = sin(x.mul(930)).mul(smoothstep(0.001, 0.004, fwidth(x)).oneMinus());
  const silver = base.mul(facet.mul(0.3).add(1.42));
  material.colorNode = select(field('amber'), color(amber), select(field('lamp'), color(silver), base));
  const glow = material.emissiveNode as THREE.Node<'vec3'>;
  const shield = field('chrome').and(bowl.lessThan(0.72));
  const lit = glow.mul(mix(0.83, 0.21, smoothstep(0.1, 1, bowl))).mul(facet.mul(0.13).add(1));
  material.emissiveNode = select(shield, vec3(1.7, 1.45, 0.95).mul(light), lit);
}

// The Lens has fine square wire over the bonnet vents and a coarser
// diamond grille below them. Fade both to their mean coverage at distance.
function hatchScreens(data: ModelData, base: THREE.Node<'color'>, p: THREE.Node<'vec3'>) {
  const mesh = abs(attribute('mat', 'float').sub(data.materials.indexOf('intercooler'))).lessThan(0.5);
  const bonnet = p.y.greaterThan(0.31);
  const upper = p.y.greaterThan(0.1);
  const u = select(bonnet, p.x, p.x.add(p.y));
  const v = select(bonnet, p.z, p.x.sub(p.y));
  const pitch = select(bonnet, 0.008, select(upper, 0.023, 0.015));
  const wire = (s: THREE.Node<'float'>) => {
    const phase = s.div(pitch);
    const fade = smoothstep(0.14, 0.5, fwidth(phase));
    return mix(smoothstep(0.86, 0.99, sin(phase.mul(2 * Math.PI))), 0.12, fade);
  };
  const screen = max(wire(u), wire(v));
  const fins = sin(p.y.mul(875)).mul(smoothstep(0.001, 0.004, fwidth(p.y)).oneMinus());
  const behind = select(upper, 0.012, fins.mul(0.024).add(0.062));
  // The lower screen continues over the stays and cooler lines. Use the same
  // pitch and phase on the metal and the core so the pattern stays aligned.
  const metal = abs(attribute('mat', 'float').sub(data.materials.indexOf('chrome'))).lessThan(0.5);
  const cooler = metal.and(p.z.greaterThan(1.92)).and(p.y.lessThan(0.03)).and(abs(p.x).lessThan(0.4));
  const ferrule = p.z.lessThan(1.986).and(abs(p.x.sub(0.278)).lessThan(0.014));
  const tube = vec3(base.r, base.g, base.b).mul(select(ferrule, vec3(0.08, 0.38, 0.68), vec3(1, 0.91, 0.78)));
  const screened = mix(tube, vec3(0.066, 0.069, 0.075), screen.mul(0.86));
  const backing = color(0xd1d6dd).mul(mix(behind, select(upper, 0.26, 0.38), screen));
  return select(mesh, backing, select(cooler, screened, base)) as THREE.Node<'color'>;
}

// The two silvered bowls sit at different heights under a single swept lens.
// The amber dome catches the light along its rim, leaving the bulb visible.
function hatchHeadlamp(data: ModelData, material: GlazedMaterial, point: THREE.Node<'vec3'>, glow: THREE.Node<'float'>) {
  const field = (name: string) => abs(attribute('mat', 'float').sub(data.materials.indexOf(name))).lessThan(0.5);
  const x = abs(point.x);
  const outer = point.z.lessThan(1.775);
  const v = point.y.sub(select(outer, 0.226, 0.217));
  const u = x.sub(select(outer, 0.617, 0.513)).mul(0.85).sub(point.z.sub(select(outer, 1.71, 1.802)).mul(0.53));
  const detail = smoothstep(0.001, 0.006, fwidth(u)).oneMinus();
  const facets = sin(u.mul(476)).mul(detail).mul(0.23).add(1);
  const bowl = vec3(0.81, 0.9, 1).mul(mix(1.35, 0.085, smoothstep(-0.02, 0.012, v))).mul(facets);
  const radius = length(vec2(x.sub(0.462), point.y.sub(0.19))).div(0.033);
  const rim = smoothstep(0.28, 0.82, radius).mul(smoothstep(0.85, 1.1, radius).oneMinus());
  const amber = vec3(1, 0.28, 0.01).mul(rim.mul(1.1).add(0.25)).mul(facets);
  const base = material.colorNode as THREE.Node<'color'>;
  const unlit = field('lamp').and(glow.equal(0));
  material.colorNode = select(field('amber'), color(amber), select(unlit, color(bowl), base));
  if (material.silver) material.silver = select(unlit, 0.28, material.silver);
}

// The same expanded mesh covers the three bumper openings and the upper grille.
// Filter the wires and cooler rows separately down to their average coverage.
function arashiIntakes(data: ModelData, base: THREE.Node<'color'>, p: THREE.Node<'vec3'>) {
  const screen = abs(attribute('mat', 'float').sub(data.materials.indexOf('intercooler'))).lessThan(0.5);
  const x = abs(p.x);
  const fine = smoothstep(0.001, 0.006, max(fwidth(p.x), fwidth(p.y))).oneMinus();
  const wire = (v: THREE.Node<'float'>) => smoothstep(0.86, 0.99, sin(v.mul(432)));
  const mesh = mix(0.24, max(wire(p.x.add(p.y)), wire(p.x.sub(p.y))), fine);
  const fins = sin(p.y.mul(975)).mul(fine).mul(0.7).add(1);
  const end = x.add(abs(p.y.add(0.125)).mul(0.18));
  const core = select(x.lessThan(0.24), fins.mul(0.22), float(0.32));
  const radiator = core.mul(smoothstep(0.006, 0.012, x));
  const bar = abs(p.y.sub(0.081).add(max(x.sub(0.22), 0).mul(0.29)));
  const back = select(p.y.greaterThan(0), smoothstep(0.001, 0.012, bar).oneMinus().mul(0.085), float(0));
  const opening = select(p.y.lessThan(0).and(end.lessThan(0.31)), radiator, back.add(0.012));
  return select(screen, color(0xe0e5f0).mul(mix(opening, 0.058, mesh)), base) as THREE.Node<'color'>;
}

/** Arashi's two red chambers and the amber corner under the same fluted cover (DSC03908).
 * Work on the undeformed lamp so the prisms stay on the glass after a hit. */
function arashiRearLens(data: ModelData, material: GlazedMaterial, point: THREE.Node<'vec3'>) {
  const field = (name: string) => abs(attribute('mat', 'float').sub(data.materials.indexOf(name))).lessThan(0.5);
  const x = abs(point.x);
  const y = point.y;
  const u = x.mul(0.82).add(point.z.add(2.39).mul(0.57));
  const fine = smoothstep(0.003, 0.0007, max(fwidth(u), fwidth(y)));
  const vertical = sin(u.mul(1230));
  const horizontal = sin(y.mul(1510));
  const flutes = vertical.mul(0.16).add(horizontal.mul(0.05)).mul(fine).add(1);
  const grid = vertical.mul(0.46).add(horizontal.mul(0.38)).mul(fine).add(1);
  const cup = (centre: THREE.Node<'float'>, height: number, width: number, radius: number) =>
    smoothstep(1.1, 0.12, length(vec2(centre.div(width), y.sub(height).div(radius))));
  const inner = cup(x.sub(0.502), 0.299, 0.048, 0.041);
  const outer = cup(x.sub(0.615), 0.26, 0.102, 0.079);
  const red = max(inner, outer);
  const amber = cup(u.sub(0.703), 0.263, 0.115, 0.069);
  const insert = cup(x.sub(0.355), 0.231, 0.056, 0.066);
  const silver = cup(x.sub(0.502), 0.239, 0.036, 0.031);
  const base = material.colorNode as THREE.Node<'color'>;
  const tint = select(field('tail'), red.mul(1.22).add(0.52).mul(flutes),
    select(field('reflector').or(field('fog')), insert.mul(1.8).add(0.73).mul(flutes), 1));
  const rgb = vec3(base.r, base.g, base.b);
  const clear = rgb.mul(vec3(0.79, 0.94, 1.18)).mul(silver.mul(0.82).add(0.32)).mul(grid);
  // The orange insert has a narrow ruby border under the curved end of the cover.
  const orange = rgb.mul(vec3(1, 0.64, 0.42)).mul(amber.mul(1.18).add(0.41));
  const corner = mix(vec3(0.18, 0.004, 0.005), orange, smoothstep(0.04, 0.17, amber)).mul(flutes);
  material.colorNode = select(field('reverse'), clear, select(field('amber'), corner, rgb.mul(tint)));
  // The unlit red plastic catches daylight, but only the main bowl emits light.
  const strength = outer.mul(1.04).add(0.16).mul(flutes);
  const glow = material.emissiveNode as THREE.Node<'vec3'>;
  material.emissiveNode = select(field('tail'), glow.mul(vec3(1, 0.38, 0.46)).mul(strength), glow);
}

/** The materials of a tail lamp that are glass, not its black housing. */
const REAR_GLASS = ['tail', 'reverse', 'smoked', 'smoked_reverse', 'tinted', 'amber', 'parking', 'fog', 'reflector'];

/**
 * The cover over the glass (the `glass` materials) of a lamp that faces `facing` (1 forward, -1 back), on the lamp's own
 * vertices so it follows its dents and comes off with it.
 */
function lensCover(g: THREE.BufferGeometry, data: ModelData, glass: string[], facing: 1 | -1, wrap = false, wrapAround = false): THREE.Mesh | null {
  const lamps = glass.map((name) => data.materials.indexOf(name));
  // A clear lens is drawn only as this cover, so it reaches further round the corner than the glass that is also drawn.
  const clear = glass.includes('lens');
  // Kaze’s rear lens curves around the quarter panel up to its black seal.
  const threshold = wrapAround ? 0 : clear ? 0.6 : 1.5;
  const mat = g.getAttribute('mat');
  const normal = g.getAttribute('normal');
  const index = g.getIndex()!;
  const faces: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (corners.every((i) => lamps.includes(mat.getX(i))) && (wrap || corners.reduce((z, i) => z + normal.getZ(i), 0) * facing > threshold)) faces.push(...corners);
  }
  if (!faces.length) return null;
  const cover = new THREE.BufferGeometry();
  cover.setAttribute('position', g.getAttribute('position'));
  cover.setAttribute('normal', normal);
  cover.setIndex(faces);
  const mesh = new THREE.Mesh(cover, COVER);
  mesh.frustumCulled = false;
  return mesh;
}

/** The four windows' crack centres and damage, as vec4 (x, y, z in car coordinates, damage 0–1) [front, rear, left, right]. */
type GlassCracks = THREE.UniformNode<'vec4', THREE.Vector4>[];

/**
 * Gives each glass vertex of a panel its window as the attribute 'pane': 1 front, 2 rear, 3 left, 4 right (Car.glass[pane - 1]),
 * 0 for everything else. A roof window (facing up) is none, so it never cracks.
 * shortcut: told apart by the normal alone, so a steeply raked rear quarter window counts as the side, an upright rear screen as the rear; check a new model's.
 */
function labelPanes(g: THREE.BufferGeometry, glass: number) {
  const mat = g.getAttribute('mat');
  const n = g.getAttribute('normal');
  const pane = new Float32Array(mat.count);
  for (let i = 0; i < pane.length; i++) {
    if (mat.getX(i) !== glass) continue;
    const [x, y, z] = [n.getX(i), n.getY(i), n.getZ(i)];
    if (Math.abs(y) > 0.95) continue;
    pane[i] = Math.abs(x) > Math.abs(z) ? (x > 0 ? 3 : 4) : z > 0 ? 1 : 2;
  }
  g.setAttribute('pane', new THREE.BufferAttribute(pane, 1));
}

const CRACK_SIZE = 512;
let crackMap: THREE.DataTexture | undefined;

/**
 * A crack network as a texture (red, 0–1): radial cracks from the middle that fork and thin out, and between them broken
 * rings, as laminated glass fractures round a hit. Drawn once with a fixed seed.
 */
function crackTexture(): THREE.DataTexture {
  if (crackMap) return crackMap;
  const n = CRACK_SIZE;
  const data = new Uint8Array(n * n * 4);
  const random = rng(0x5eed);
  // A line from (x, y) to (u, v) in a soft brush of radius r.
  const streak = (x: number, y: number, u: number, v: number, r: number, weight: number) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(u - x, v - y)));
    for (let i = 0; i <= steps; i++) {
      const px = x + ((u - x) * i) / steps;
      const py = y + ((v - y) * i) / steps;
      for (let j = Math.floor(py - r - 1); j <= Math.ceil(py + r + 1); j++) {
        for (let k = Math.floor(px - r - 1); k <= Math.ceil(px + r + 1); k++) {
          if (j < 0 || k < 0 || j >= n || k >= n) continue;
          const o = (j * n + k) * 4;
          data[o] = Math.max(data[o]!, Math.round(255 * weight * Math.min(1, Math.max(0, r + 0.5 - Math.hypot(k - px, j - py)))));
        }
      }
    }
  };
  // A crack walks outward, bending a little and pulled back towards its heading, and forks now and then.
  const crack = (x: number, y: number, heading: number, length: number, width: number, branch: boolean) => {
    let a = heading;
    for (let walked = 0; walked < length; ) {
      const step = Math.min(length - walked, 4.7 + random() * 11);
      a += (heading - a) * 0.3 + (random() - 0.5) * 0.5;
      const u = x + Math.cos(a) * step;
      const v = y + Math.sin(a) * step;
      streak(x, y, u, v, width * (1 - 0.5 * (walked / length)), 0.75 + random() * 0.25);
      if (branch && walked > 16 && random() < 0.23) crack(x, y, a + (random() < 0.5 ? -1 : 1) * (0.45 + random() * 0.85), 24 + random() * 93, width * 0.7, false);
      x = u;
      y = v;
      walked += step;
    }
  };
  const mid = n / 2;
  for (let k = 0; k < 26; k++) crack(mid, mid, (k * Math.PI * 2) / 26 + random() * 0.15, n * (0.15 + random() * 0.34), 0.6 + random() * 0.6, true);
  // Rings: short arcs at growing radii, a little off round.
  for (let k = 0; k < 18; k++) {
    let t = random() * Math.PI * 2;
    let r = 8 + random() * random() * 235;
    for (let i = 0, steps = 5 + random() * 20; i < steps; i++) {
      const t2 = t + 0.11 + random() * 0.08;
      const r2 = r + (random() - 0.5) * 0.18 * r;
      streak(mid + r * Math.cos(t), mid + r * Math.sin(t), mid + r2 * Math.cos(t2), mid + r2 * Math.sin(t2), 0.55, 0.4 + random() * 0.55);
      t = t2;
      r = r2;
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return (crackMap = tex);
}

/**
 * `base` with the cracks of a damaged window over it, round each window's crack centre (the four vec4s of `cracks`): the
 * crack network (crackTexture) out to a reach that grows with the damage, white where it catches the light. Side and rear glass are
 * tempered: small cells form and fragments fall out near the hit.
 * A windscreen is laminated: it stays whole, and a hard blow sends a second, longer network along it.
 */
function cracked(base: THREE.Node<'color'>, p: THREE.Node<'vec3'>, cracks: GlassCracks): THREE.Node<'color'> {
  const pane = attribute('pane', 'float');
  const is = (i: number) => abs(pane.sub(i)).lessThan(0.5);
  const hit = select(is(1), cracks[0]!, select(is(2), cracks[1]!, select(is(3), cracks[2]!, cracks[3]!)));
  const w = select(pane.greaterThan(0.5), hit.w, 0);
  return Fn(() => {
    const out = base.toVar();
    If(w.greaterThan(0.001), () => {
    const side = pane.greaterThan(2.5);
    const tempered = pane.greaterThan(1.5);
    const d = p.sub(hit.xyz);
    // Across the window and up it: a screen leans back, so its way up is up and back (front) or up and forward (rear).
    const up = select(side, d.y, d.y.mul(0.5).sub(d.z.mul(select(is(1), 0.87, -0.87))));
    const across = select(side, d.z, d.x);
    // Turned a little, so a side window's network does not run exactly level.
    const plane = vec2(across.mul(0.94).sub(up.mul(0.34)), across.mul(0.34).add(up.mul(0.94)));
    const radius = length(plane);
    const spread = select(side, 0.17, 0.25).add(w.mul(select(side, 0.62, 0.7)));
    const influence = smoothstep(spread.mul(0.2), spread, radius).oneMinus();
    const fracture = w.mul(influence);
    const uv = plane.div(spread.mul(2)).add(0.5);
    const network = texture(crackTexture(), uv).r;
    const border = smoothstep(0.42, 0.5, max(abs(uv.x.sub(0.5)), abs(uv.y.sub(0.5)))).oneMinus();
    let veins = border.mul(smoothstep(0.04, 0.5, network));
    // The laminated screen's second network, longer and finer, from a hard blow.
    const inner = texture(crackTexture(), plane.mul(vec2(0.38, 0.44)).add(0.5)).r;
    veins = max(veins, select(tempered, 0, smoothstep(0.05, 0.54, inner).mul(smoothstep(0.4, 0.93, w)).mul(0.85)));
    const impact = smoothstep(0.03, 0.36, w).mul(influence);
    const rim = abs(normalView.z).oneMinus();
    const light = rim.mul(0.43).add(0.4);
    const white = vec3(0.7, 0.85, 0.86).mul(light) as THREE.Node<'vec3'>;
    let colour = base as unknown as THREE.Node<'vec3'>;
    // Crazed glass: a grain of small cells, their joints white.
    const craze = smoothstep(select(tempered, 0.17, 0.54), select(tempered, 0.66, 0.92), fracture);
    const cells = mx_worley_noise_vec2(plane.mul(select(tempered, 64, 38)).add(0.63));
    const joint = smoothstep(0.22, 0.04, cells.y.sub(cells.x));
    const sparkle = mx_noise_float(vec3(plane.mul(select(tempered, 64, 38)), 3)).add(0.5).clamp(0, 1);
    colour = mix(colour, vec3(0.07, 0.1, 0.11).add(white.mul(sparkle.mul(sparkle)).mul(0.57)), craze.mul(0.8));
    veins = max(veins, joint.mul(craze).mul(0.9));
    // Leave an irregular rim of crazed glass around a real opening. Laminated glass stays in place.
    const broken = fracture.add(mx_noise_float(vec3(plane.mul(30), 7)).mul(0.16));
    Discard(tempered.and(w.greaterThanEqual(GLASS_BROKEN)).and(broken.greaterThan(0.62)));
    colour = mix(colour, vec3(0.02, 0.035, 0.047), veins.mul(0.2).mul(impact));
    out.assign(mix(colour, white, veins.mul(impact).mul(0.95).min(0.91)));
    });
    return out;
  })() as unknown as THREE.Node<'color'>;
}

/**
 * Material for a part of a Blender model: the colour from the vertex's material, the paint (with decals on the body)
 * and the seams in the paint colour. The tail lights glow with `tail`. `face` recolours one material, such as a rim's.
 * The whole car's paint goes matt with dust as the dirt grows. `lit` (0–1 each) are the lamps of a part with the attribute
 * 'lens' (addLens): the headlamps, the reversing lamps and the heat in the middle of a brake light's glass. With `metal`
 * the recoloured material mirrors as bare metal does.
 */
function modelMaterial(data: ModelData, paint: THREE.Color, dirt: Dirt, tail: THREE.Node<'float'>, painted: THREE.Node<'color'> = color(paint), face?: [string, THREE.Color], lit: { head?: THREE.Node<'float'>; reverse?: FloatUniform; brake?: FloatUniform; circuits?: ReturnType<typeof rearCircuits>; led?: boolean; warmth?: number; clear?: boolean; metal?: boolean } = {}) {
  const m = attribute('mat', 'float');
  const is = (name: string) => abs(m.sub(data.materials.indexOf(name))).lessThan(0.5);
  const colorOf = (name: string): THREE.Node<'color'> => {
    if (name === face?.[0]) return color(face[1]);
    if (name === 'paint') return painted;
    if (name === 'intercooler') {
      // Fine corrugated fins between the modelled horizontal rails.
      const rest = attribute('rest', 'vec3');
      const detail = float(1).sub(smoothstep(0.001, 0.005, fwidth(rest.x)));
      const fins = sin(rest.x.mul(785).add(sin(rest.y.mul(524)).mul(1.8)));
      return color(color(0x51555a).mul(fins.mul(detail).mul(0.74).add(0.85)));
    }
    if (name === 'shade') return color(paint.clone().multiplyScalar(0.72));
    const c = PALETTE[name];
    if (!c) throw new Error(`Unknown material in the car model: ${name}`);
    return color(c);
  };
  const metal = is('chrome').or(is('gold'));
  const mat = new GlazedMaterial(is('glass'), is('paint'), lit.metal && face ? metal.or(is(face[0])) : metal, dirt.level.mul(0.7).oneMinus());
  // Only a model exported with its occlusion baked in (blender/export.py `-- ao`) has the attribute, on every part.
  if (data.parts.every((part) => part.occ)) mat.occlusion = attribute('occ', 'float');
  mat.colorNode = data.materials.reduce<THREE.Node<'color'>>((acc, name) => select(is(name), colorOf(name), acc), color(BLACK));
  mat.clean = mat.colorNode as THREE.Node<'color'>;
  // A clear lens ('lens') is not drawn here at all: only its cover is (lensCover), so the lamp's innards show through it.
  if (data.materials.includes('lens')) {
    mat.opacityNode = select(is('lens'), 0, 1);
    mat.alphaTest = 0.5;
  }
  // The side clusters have two independent circuits. A stop strip in a
  // panel or wing has only the brake feed, even on a car with combined lamps.
  const running = lit.circuits?.running ?? bool(false);
  const brake = lit.circuits?.brake ?? is('tail');
  let red = select(running, color(TAIL).mul(tail), vec3(0));
  if (lit.brake) {
    const radius = lit.circuits?.radius ?? offMiddle();
    const bowl = smoothstep(0.98, 0.26, radius);
    const core = smoothstep(0.55, 0.08, radius);
    let stop = vec3(0.44, 0.006, 0.009).add(vec3(1.05, 0.026, 0.008).mul(bowl)).add(vec3(1.4, 0.38, 0.085).mul(core));
    if (lit.led) {
      // A row of emitters behind a diffuser, without a single hot centre.
      const lens = attribute('lens', 'vec4');
      const u = lens.x.mul(lens.z).div(0.014);
      const dots = sin(u.mul(2 * Math.PI)).mul(smoothstep(0.18, 0.5, fwidth(u)).oneMinus());
      stop = vec3(1.9, 0.042, 0.012).mul(dots.mul(0.24).add(1)).mul(smoothstep(1, 0.2, abs(lens.y)).mul(0.6).add(0.48));
    }
    const braking = select(brake, lit.brake, 0);
    red = mix(red, stop, braking);
    mat.pure = braking;
  }
  mat.emissiveNode = red.mul(alongAxis());
  // The clear glass in a front lamp is never lit; in a tail lamp it is the reversing lamp.
  for (const [name, lamp] of [['lamp', lit.head], ['reverse', lit.reverse], ['smoked_reverse', lit.reverse]] as const) {
    if (!lamp) continue;
    const on = select(is(name), lamp, 0);
    const burning = on.greaterThan(0).select(1, 0);
    if (name === 'lamp' && !lit.clear) mat.colorNode = select(is('lamp'), unlitLamp(true), select(is('reverse'), unlitLamp(false), mat.colorNode as THREE.Node<'color'>));
    // Lit, all of its colour is its own light, so it looks the same in every light and weather.
    mat.colorNode = mix(mat.colorNode as THREE.Node<'color'>, vec3(0), burning) as unknown as THREE.Node<'color'>;
    // A lit lamp's glow is not shut in by the housing round it: the baked occlusion leaves it alone.
    if (mat.occlusion) mat.occlusion = mix(mat.occlusion, 1, burning);
    mat.emissiveNode = (mat.emissiveNode as THREE.Node<'vec3'>).add((name === 'lamp' ? litLamp(HEADLIGHT, vec3(...lampTint(lit.warmth ?? 0)), data.materials.includes('lens')) : litLamp(REVERSING)).mul(on));
    mat.pure = (mat.pure ?? float(0)).max(burning);
    // A lit bowl shows its own light instead of what it mirrors.
    if (name === 'lamp' && lit.clear) mat.silver = select(is('lamp').or(is('chrome')), SILVERED, 0).mul(burning.oneMinus());
  }
  // The plate behind a headlamp's bowl ('diffuser') glows too, dimmer: an old lamp's fluted glass scatters the bowl's light over its whole rectangle.
  if (lit.head && data.materials.includes('diffuser')) {
    const on = select(is('diffuser'), lit.head, 0);
    const burning = on.greaterThan(0).select(1, 0);
    mat.colorNode = mix(mat.colorNode as THREE.Node<'color'>, vec3(0), burning.mul(0.8)) as unknown as THREE.Node<'color'>;
    if (mat.occlusion) mat.occlusion = mix(mat.occlusion, 1, burning);
    mat.emissiveNode = (mat.emissiveNode as THREE.Node<'vec3'>).add(mix(HEADLIGHT[0], HEADLIGHT[1], 0.5).mul(vec3(...lampTint(lit.warmth ?? 0))).mul(DIFFUSED).mul(alongAxis()).mul(on));
    mat.pure = (mat.pure ?? float(0)).max(burning);
  }
  // The tail lights glow always at night and under braking, so the occlusion leaves their glass alone too.
  if (mat.occlusion) mat.occlusion = max(mat.occlusion, select(running.or(brake), 1, 0));
  // No lamp glows through its back into the car.
  mat.emissiveNode = (mat.emissiveNode as THREE.Node<'vec3'>).mul(float(frontFacing));
  // The dense, irregular Meshy meshes self-shadow in blotches (worse with both sides in the shadow map). Offset only
  // the receiving sample, on top of the light's normalBias, so the car's silhouette and the scenery's shadows stay.
  // Up to 0.15 m where the light grazes the panel (a backlit side in the menu backdrop, shadow texels ~4 cm, still
  // striped at 0.05 and streaked at 0.1), down to none facing the sun, which keeps the contact shadows there.
  const grazing = normalWorld.dot(sunDirection).saturate().oneMinus();
  mat.receivedShadowPositionNode = positionWorld.add(normalWorld.mul(grazing.mul(0.15)));
  return mat;
}

/**
 * The parts of a Blender model. 'body' and 'body_…' (doors, bumpers, bonnet, boot lid) are panels that dent
 * separately and carry the decals, 'tyre' is the wheel without its rim (outside towards +x), 'disc' a brake disc of its own
 * that spins with it and 'caliper' the brake caliper that stands still beside it (modelWheel) and the rest are loose details that fall
 * off. The auxiliary light pod ('pod…') only if `pod`, the bought wing ('roofwing') only if `wing`. A part named '<part>@<trim>' is only on the cars whose body
 * says that `trim`, where it takes the place of the plain '<part>' if the model has one. A part named '<part>+<id>'
 * is only on a car with that career part among `fitted`, where it takes the plain part's place too (worn()). The rim is a
 * model of its own, `rimData`, seated with its lip where the car's own rim has it, or `rimOut` m further out.
 */
function* buildModel(data: ModelData, rimData: ModelData, rimOut: number, model: CarModel, b: BodyShape, wheelZ: Range, paint: THREE.Color, feeds: FrontFeeds, tailGlow: LampGlow, brakeGlow: LampGlow, stopGlow: FloatUniform, reverseGlow: LampGlow, decals: THREE.Texture, carbon: { parts: ModelData['parts']; decals: THREE.Texture } | undefined, pod: boolean, wing: boolean, fitted: readonly string[], dirt: Dirt, rain: CarRain, cracks: GlassCracks, rims?: THREE.Color, decor: Decor = {}, glass: GlassDecals | null = null, extras: ReturnType<typeof extraParts> = [], mounts: Mounts = {}) {
  const { body } = model;
  // Decals on the paint: the sides below the belt line, the hood, the boot lid and the roof.
  const p = attribute('rest', 'vec3');
  const side = abs(p.x).greaterThan(0.7).and(p.y.lessThan(b.belt));
  // The roof's top, down to where a curved roof's corners have dropped away under the outer sponsors' ends.
  const roof = p.y.greaterThan(b.roof - 0.08);
  const decorated = (base: THREE.Node<'color'>, tex: THREE.Texture, key: THREE.Color) => roofDecals(bodyDecals(base, p, side, b, tex, key), p.x, p.z, roof, b, tex, key);
  const coat = decor.finish === 'metallic' ? metallic(paint) : color(paint);
  let lacquered: THREE.Node<'color'> = decorated(coat, decals, paint);
  const wrap = model.livery?.().rearWrap;
  if (b === brenner5t && wrap !== undefined) {
    // quattro-side and quattro-side-2. The two diagonal cuts meet inside
    // the quarter glass. The lower edge runs through the fuel cap centre.
    const rear = p.z.negate();
    const cut = max(p.y.sub(0.33).mul(1.05).add(1.26), p.y.sub(0.55).mul(1.22).add(1.49));
    // Follow the deck down under the wing feet, leaving the blade in body colour.
    const foot = abs(p.x).greaterThan(0.64).and(abs(p.x).lessThan(0.699));
    const deck = select(foot, p.z.add(2.1).mul(0.46).add(0.531), 0.55);
    const upper = select(rear.lessThan(2.03), 0.74, deck);
    const edge = max(cut.sub(rear), float(0.329).sub(p.y));
    const width = fwidth(edge).mul(0.5).max(0.0001);
    const band = smoothstep(width.negate(), width, edge);
    lacquered = select(p.y.lessThan(upper), color(mix(color(wrap), lacquered, band)), lacquered);
  }
  // Under the decals, the dirt and the clear coat, as the paint is.
  const painted = carbon ? (select(isCarbon(), decorated(carbonWeave(p), carbon.decals, DECAL_KEY), lacquered) as THREE.Node<'color'>) : lacquered;
  const panelMaterial = modelMaterial(data, paint, dirt, float(0), painted, undefined, { brake: stopGlow, led: body === 'arashiTurbo' });
  panelMaterial.finish = decor.finish;
  if (b === brenner5t) {
    // The smoked repeater catches the sky along its upper bevel.
    const mat = attribute('mat', 'float');
    const bezel = mat.equal(data.materials.indexOf('dark'));
    const lens = mat.equal(data.materials.indexOf('black')).or(bezel);
    const u = abs(p.z.sub(1.55));
    const v = p.y.sub(0.13);
    const repeater = lens.and(u.lessThan(0.027)).and(abs(v).lessThan(0.017)).and(abs(p.x).greaterThan(0.82));
    const glint = smoothstep(0.001, 0.006, abs(v.sub(0.011))).oneMinus();
    const reflection = mirroredRoundCar(reflectVector, float(1)).mul(glint.mul(0.18).add(0.055));
    const base = panelMaterial.colorNode as THREE.Node<'color'>;
    panelMaterial.colorNode = select(repeater, color(base.rgb.add(reflection)), base);
  }
  if (b === nami16) {
    // The boot lid's brake lens has a smoked, ribbed face even in daylight.
    // Only tint its surface. The brake circuit supplies the light behind it.
    const stop = abs(attribute('mat', 'float').sub(data.materials.indexOf('tail'))).lessThan(0.5);
    const detail = smoothstep(0.003, 0.0007, max(fwidth(p.x), fwidth(p.y)));
    const ribs = sin(p.x.mul(1570)).mul(0.23).add(sin(p.y.mul(1860)).mul(0.19)).mul(detail);
    const smoked = vec3(0.094, 0.014, 0.016).mul(ribs.add(1));
    panelMaterial.colorNode = select(stop, color(smoked), panelMaterial.colorNode as THREE.Node<'color'>);
  }
  // On the glass, under its dirt and its cracks.
  const stickers = glass && onGlass(glass, p);
  if (stickers) {
    panelMaterial.colorNode = stuckOn(panelMaterial.colorNode as THREE.Node<'color'>, stickers);
    panelMaterial.sticker = stickers.a;
  }
  // The lowest panel's bottom, set once the panels are built.
  const bottom = uniform(0);
  // The dirt over a colour at `q` in car coordinates, and how thick it is there (0 clean, 1 and up covered).
  const muddy = (clean: THREE.Node<'color'>, q: THREE.Node<'vec3'>): [THREE.Node<'color'>, THREE.Node<'float'>, THREE.Node<'float'>] => {
    if (dirt.showroom) return [clean, float(0), float(0)];
    // Up from the sills to the belt line, higher towards the back where the wheels throw most, and most behind the rear wheels.
    const rear = q.z.div(-b.tail).clamp(0, 1).mul(0.15).add(smoothstep(wheelZ[1], b.tail, q.z).mul(0.25));
    const soiled = soil(q, q.y.sub(bottom).div(bottom.negate().add(b.belt).mul(1.1)).sub(rear), dirt);
    const [blotches, specks] = spatter(q, b, wheelZ, dirt);
    // The air sucked in behind the car lays dust over all that faces back, the rear window too: most of it late in the stage.
    const veil = smoothstep(b.backlight[1] + 0.1, b.backlight[0], q.z).mul(mx_noise_float(q.mul(4)).mul(0.3).add(0.7)).mul(dirt.level.mul(dirt.level));
    const filmed = mix(mix(clean, dirt.color, veil), dirt.color, soiled);
    // The spots a shade darker than the film, not black: thicker mud of the same colour.
    return [color(mix(mix(filmed, dirt.color.mul(dirt.dark.mul(-0.25).add(1)), specks), dirt.color.mul(dirt.dark.mul(-0.15).add(1)), blotches)), soiled.mul(2).add(veil).add(blotches).add(specks), veil];
  };
  const panelColour = panelMaterial.colorNode as THREE.Node<'color'>;
  const panelBase = b === kaze18r ? kazeDrivingLens(data, panelColour, p)
    : b === arashiTurbo ? arashiIntakes(data, panelColour, p)
    : b === henryHatch ? hatchScreens(data, panelColour, p) : panelColour;
  panelMaterial.clean = panelBase;
  const [panelDirt, thick, veil] = muddy(b === volpeTurbo ? volpeTrim(data, panelBase, p) : b === soraTurbo ? turboTrim(data, panelBase, p) : sideRepeater(data, panelBase, p, body), p);
  panelMaterial.colorNode = panelDirt;
  // Even the thin film takes most of the gloss.
  panelMaterial.coat = panelMaterial.coat.mul(thick.oneMinus().max(0));
  // The dust on the rear window mirrors as little as a sticker there does.
  panelMaterial.sticker = panelMaterial.sticker ? max(panelMaterial.sticker, veil) : veil;
  const windows = modelMaterial(data, paint, dirt, float(0), painted);
  if (!dirt.showroom) windows.rain = panelMaterial.rain = rain;
  windows.clean = panelBase;
  windows.colorNode = cracked(panelDirt, p, cracks);
  windows.coat = panelMaterial.coat;
  windows.transparent = true;
  windows.alphaTest = 0; // modelMaterial normally cuts out lamp lenses below 50% opacity.
  windows.depthWrite = false;
  // Darken only the rear pane, keeping the view through the windscreen clear.
  const rearPane = attribute('pane', 'float').equal(2);
  const pane = mix(0.96, select(rearPane, 0.82, b === soraTurbo ? 0.57 : 0.68), windows.coat);
  const opacity = stickers ? max(pane, stickers.a) : pane;
  windows.opacityNode = opacity;
  if (b === henryHatch) {
    windows.opacityNode = select(p.z.lessThan(-1.5), opacity.mul(0.86), opacity);
  }
  windows.sticker = panelMaterial.sticker;
  // The default shadow pass draws only back faces, which leaves holes in the shadow of a body that is an open outer
  // shell (a model without a floor or panel insides).
  panelMaterial.shadowSide = THREE.DoubleSide;
  let screen!: THREE.BufferGeometry;
  let wiperPart: DeformablePart | undefined;
  const panels: DeformablePart[] = [];
  const details = new THREE.Group();
  const bending: DeformablePart[] = [];
  let wheel: THREE.Mesh | undefined;
  let caliper: THREE.Mesh | undefined;
  let disc: THREE.Mesh | undefined;
  const own = new Set(data.parts.filter((part) => b.trim && part.name.endsWith('@' + b.trim)).map((part) => part.name.split('@')[0]));
  const variant = (part: ModelData['parts'][number]) => part.name.split('@')[0]!;
  const onCar = data.parts.filter((part) => (part.name.includes('@') ? part.name.endsWith('@' + b.trim) : !own.has(part.name)));
  const wears = worn(onCar.map(variant), fitted);
  for (const part of onCar) {
    if (dirt.showroom) yield;
    if (!wears.has(variant(part))) continue;
    const name = variant(part).split('+')[0]!;
    if (name.startsWith('pod') && !pod) continue;
    if (name === 'roofwing' && !wing) continue;
    const flap = name.startsWith('flap_') && mounts.mudflaps?.[name.startsWith('flap_front') ? 'front' : 'rear'];
    const g = flap
      ? flapGeometry(data, flap, Math.sign(part.at[0]), new THREE.Vector3(...part.at), data.materials[new Uint8Array(bytes(part.mat))[0]!]!)
      : partGeometry(part);
    if (body === 'henryHatch' && name === 'body_floor') {
      // Recess the floor behind the Lens outlet rather than spanning the bumper opening.
      const pos = g.getAttribute('position');
      const rest = g.getAttribute('rest');
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) > -1.88 || Math.abs(pos.getX(i) + 0.522) > 0.055) continue;
        pos.setZ(i, -1.81);
        rest.setZ(i, -1.81);
      }
      g.computeVertexNormals();
    }
    if (body === 'henryTurbo4x4' && name === 'body_floor') {
      // The rear corners of the floor poke through the bumper's curved return on both sides.
      const pos = g.getAttribute('position');
      const rest = g.getAttribute('rest');
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) > -2.3) continue;
        const z = pos.getZ(i) + 0.06;
        pos.setXYZ(i, pos.getX(i), -0.243, z);
        rest.setXYZ(i, pos.getX(i), -0.243, z);
      }
      g.computeVertexNormals();
    }
    if (body === 'bayern3' && name === 'body_floor') {
      // Recess the floor to the silencer behind both factory and upgraded tips.
      const pos = g.getAttribute('position');
      const rest = g.getAttribute('rest');
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) > -2.3 || Math.abs(pos.getX(i) - 0.44) > 0.15) continue;
        pos.setZ(i, -2.15);
        rest.setZ(i, -2.15);
      }
      g.computeVertexNormals();
    }
    if (body === 'kaze18r' && name === 'body_floor' && fitted.includes('exhaust2')) {
      // Recess the floor's trailing edge behind the bumper cutout so it cannot cross the polished can.
      const pos = g.getAttribute('position');
      const rest = g.getAttribute('rest');
      for (let i = 0; i < pos.count; i++) {
        const dx = Math.abs(pos.getX(i) + 0.39);
        if (pos.getZ(i) > -2.35 || dx >= 0.12) continue;
        const y = THREE.MathUtils.lerp(-0.15, pos.getY(i), THREE.MathUtils.smoothstep(dx, 0.07, 0.12));
        pos.setY(i, y);
        rest.setY(i, y);
      }
      g.computeVertexNormals();
    }
    if (name === 'body' || name.startsWith('body_')) {
      // Decals and dents are computed in car coordinates, so the panels have their origin at the car's.
      if (part.at.some((c) => c !== 0)) throw new Error(`${part.name}: the panel's origin must be at the car's origin`);
      addLens(g, data, ['tail'], -1); // a brake light in the body, such as one under the wing
      labelPanes(g, data.materials.indexOf('glass'));
      if (name === 'body_screen') screen = g;
      const woven = !!carbon?.parts.includes(part);
      if (woven) weave(data, g);
      const panel = new DeformablePart(g, panelMaterial, PANEL_SIDE);
      panel.mesh.name = name;
      if (name === 'body_bumper_front') panel.travel = FRONTS[body].beamTravel;
      if (name === 'body_bumper_rear') panel.travel = REARS[body].beamTravel;
      if (name !== 'body') panel.mesh.add(shutLines(g, woven ? color(BLACK) : painted, data.materials.indexOf('black')));
      separateWindows(panel.mesh, data.materials.indexOf('glass'), windows);
      panels.push(panel);
      continue;
    }
    const side = part.at[0] > 0 ? 0 : 1;
    // Mesa uses the silvered bowl shader under a separate fluted cover.
    const mesa = b === henryTurbo4x4;
    const mesaCorner = mesa && name.startsWith('blinker');
    const front = /^(head|fog)light/.test(name);
    const rear = /^(taillight|reverse)/.test(name);
    const namiTail = b === nami16 && name.startsWith('taillight');
    if (front) addLens(g, data, ['lamp', 'reverse'], 1);
    if (rear) addLens(g, data, ['tail', ...CLEAR], -1);
    else if (!front) addLens(g, data, ['tail'], -1); // a brake light in a loose part, such as one in the wing
    // The model's own mud flaps, in the colour chosen for them.
    const flapColour = name.startsWith('flap_') && decor.mudflaps !== undefined ? new THREE.Color(decor.mudflaps) : undefined;
    const point = p.add(vec3(...part.at));
    const head = name.startsWith('headlight') ? headlampGlow(body, point, feeds[side]) : feeds[side].bumper;
    const position = name.startsWith(positionPart(body));
    const circuits = rear ? rearCircuits(body, point,
      (key) => abs(attribute('mat', 'float').sub(data.materials.indexOf(key))).lessThan(0.5)) : undefined;
    const material = front || rear
      ? modelMaterial(data, paint, dirt, tailGlow[side], coat, undefined, front ? { head, warmth: b.lampWarmth, clear: b.clearLamps || mesa } : { brake: brakeGlow[side], reverse: reverseGlow[side], circuits })
      : modelMaterial(data, paint, dirt, float(0), coat, flapColour && ['paint', flapColour], { brake: stopGlow, led: body === 'soraTurbo' && name === 'wing' });
    material.finish = flapColour ? 'matte' : decor.finish;
    if (name === 'wing' || name === 'roofwing') {
      labelPanes(g, data.materials.indexOf('glass')); // the rain's shader reads it
      if (!dirt.showroom) material.rain = rain;
      material.at = part.at;
    }
    const clearIndicator = b === kaze18r && name.startsWith('blinker');
    if (clearIndicator) {
      material.colorNode = kazeIndicator(data, material.colorNode as THREE.Node<'color'>, point);
    }
    const brennerCorner = b === brenner5t && name.startsWith('blinker');
    if (brennerCorner) {
      // The amber insert wraps around the corner. Filter the moulded prisms at distance.
      const u = abs(point.x).sub(0.761).mul(0.68).sub(point.z.sub(1.86).mul(0.73));
      const v = point.y.add(0.058);
      const bulb = smoothstep(0.1, 1, length(vec2(u.div(0.067), v.div(0.035)))).oneMinus();
      const flutes = sin(u.mul(1100)).mul(smoothstep(0.001, 0.003, fwidth(u)).oneMinus());
      const rows = sin(v.mul(820)).mul(smoothstep(0.001, 0.004, fwidth(v)).oneMinus());
      const amber = abs(attribute('mat', 'float').sub(data.materials.indexOf('amber'))).lessThan(0.5);
      // The textured lens diffuses the hard lighting steps across the facets of its bowl.
      const axis = vec3(side === 0 ? 0.41 : -0.41, 0.06, 1).normalize();
      material.normalNode = select(amber, transformNormalToView(axis), normalView);
      // Only part of a cast shadow reaches the bowl through the fluted cover.
      material.receivedShadowNode = (shadow = vec4(1)) => mix(shadow, vec4(1), select(amber, 0.48, 0));
      const tint = vec3(1.14, 0.29, 0.012).mul(bulb.mul(0.78).add(0.87));
      material.colorNode = select(amber, tint.mul(flutes.mul(0.18).add(rows.mul(0.12)).add(1)), material.colorNode as THREE.Node<'color'>) as THREE.Node<'color'>;
      if (material.occlusion) material.occlusion = select(amber, max(material.occlusion, 0.82), material.occlusion);
    }
    if (mesaCorner) {
      const silver = abs(attribute('mat', 'float').sub(data.materials.indexOf('chrome'))).lessThan(0.5);
      material.silver = select(silver, SILVERED, 0);
    }
    const castCorner = name.startsWith('blinker') && (body === 'ljung1600' || body === 'corbeauGt' || body === 'bayern3' || body === 'hoshi4wd');
    if (castCorner) material.colorNode = castIndicator(body, data, material.colorNode as THREE.Node<'color'>, point);
    const indicator = (b === volpeTurbo || b === soraTurbo || b === nami16) && name.startsWith('blinker');
    if (name.startsWith('mirror_')) {
      const glass = abs(attribute('mat', 'float').sub(data.materials.indexOf('glass'))).lessThan(0.5);
      const reflection = mirroredRoundCar(reflectVector, float(0.8)).mul(vec3(0.76, 0.87, 0.96));
      if (b === soraRally) {
        const shell = abs(attribute('mat', 'float').sub(data.materials.indexOf('dark'))).lessThan(0.5);
        const weave = carbonWeave(vec3(p.x.add(p.z.mul(0.6)), p.y, p.z).mul(9));
        const carbon = mix(color(0x282b30), weave, 0.32);
        material.colorNode = select(shell, carbon, material.colorNode as THREE.Node<'color'>) as THREE.Node<'color'>;
      }
      material.colorNode = select(glass, color(reflection), material.colorNode as THREE.Node<'color'>);
      if (b === brenner5t && material.occlusion) material.occlusion = select(glass, 1, material.occlusion);
    }
    if (b === brenner5t && name === 'exhaust') {
      // The transverse silencer is dull steel. Only the twin tips are polished.
      const base = material.colorNode as THREE.Node<'vec3'>;
      material.colorNode = select(p.x.add(part.at[0]).lessThan(0.20), base.mul(vec3(0.48, 0.41, 0.34)), base);
    }
    if (indicator) {
      const lensTint = b === nami16 ? namiIndicator : b === soraTurbo ? turboIndicator : volpeIndicator;
      material.colorNode = lensTint(data, material.colorNode as THREE.Node<'color'>, point);
    }
    if (b === henryHatch && name.startsWith('rearfog_')) {
      material.colorNode = hatchBumperLens(data, material.colorNode as THREE.Node<'color'>, point);
    }
    if (front || rear || position) {
      // The lamps get the body's dirt where they sit, and shine dimmer through it.
      if (b === arashiTurbo && front) arashiHeadlamp(data, material, point, head);
      if (b === henryHatch && name.startsWith('headlight')) hatchHeadlamp(data, material, point, head);
      if (b === soraTurbo && name.startsWith('headlight')) turboHeadlamp(data, material, point, head);
      if (b === nami16 && name.startsWith('headlight')) namiHeadlamp(data, material, point, head);
      if (b === soraRally && name.startsWith('headlight')) soraHeadlamp(data, material, point, head);
      if (b === volpeTurbo && name.startsWith('headlight')) {
        const bowl = abs(attribute('mat', 'float').sub(data.materials.indexOf('lamp'))).lessThan(0.5);
        const unlit = bowl.and(head.equal(0));
        const optics = volpeHeadlamp(point);
        const mesh = abs(attribute('mat', 'float').sub(data.materials.indexOf('dark'))).lessThan(0.5).and(optics.vent);
        const mask = select(mesh, color(optics.net), material.colorNode as THREE.Node<'color'>);
        material.colorNode = select(unlit, color(optics.bowl), mask);
        material.emissiveNode = (material.emissiveNode as THREE.Node<'vec3'>).mul(select(bowl, optics.glow, 1));
        if (material.occlusion) material.occlusion = select(unlit, max(material.occlusion, 0.84), material.occlusion);
      }
      if (b === brenner5t && name.startsWith('headlight')) {
        const optics = brennerHeadlamp(data, point);
        const bowl = abs(attribute('mat', 'float').sub(data.materials.indexOf('lamp'))).lessThan(0.5);
        const unlit = bowl.and(head.equal(0)).or(optics.corner);
        material.colorNode = select(unlit, optics.unlit, material.colorNode as THREE.Node<'color'>);
        material.emissiveNode = (material.emissiveNode as THREE.Node<'vec3'>).mul(select(bowl, optics.glow, select(optics.surround, optics.scatter, 1)));
        if (material.occlusion) material.occlusion = select(unlit, max(material.occlusion, 0.85), material.occlusion);
      }
      if ((b === kaze18r || b === bayern3) && name.startsWith('headlight')) {
        const bowl = abs(attribute('mat', 'float').sub(data.materials.indexOf('lamp'))).lessThan(0.5);
        const unlit = bowl.and(head.equal(0));
        const optics = b === bayern3 ? bayernHeadlamp(point) : undefined;
        material.colorNode = select(unlit, optics?.unlit ?? kazeHeadlamp(point), material.colorNode as THREE.Node<'color'>);
        if (optics) material.emissiveNode = (material.emissiveNode as THREE.Node<'vec3'>).mul(optics.glow);
        if (material.occlusion) material.occlusion = select(unlit, max(material.occlusion, 0.86), material.occlusion);
      }
      if (b === arashiTurbo && name.startsWith('taillight')) arashiRearLens(data, material, point);
      const base = material.colorNode as THREE.Node<'color'>;
      let lens = base;
      if (b === kaze18r && name === 'foglight') lens = kazeFogLens(data, base, point);
      if (name.startsWith('taillight')) {
        lens = namiTail ? namiRearLens(data, base, point) : rearOptics(body, b.trim, data, base, point);
        if (b === volpeTurbo) {
          const optics = volpeLens(data, base, point);
          lens = optics.glass;
          material.emissiveNode = (material.emissiveNode as THREE.Node<'vec3'>).mul(optics.gain);
        }
        if (b === soraTurbo) lens = turboRearLens(data, base, point);
        if (b === soraRally) lens = soraRearLens(data, base, point);
        if (b === brenner5t) lens = brennerTail(data, base, point);
        if (b === kaze18r) lens = kazeLens(data, base, point);
      }
      if (position) {
        const glow = positionGlow(body, point, feeds[side].position).mul(alongAxis()).mul(float(frontFacing));
        const emission = material.emissiveNode as THREE.Node<'vec3'>;
        material.emissiveNode = emission.add(vec3(1, 0.68, 0.3).mul(glow));
        material.pure = max(material.pure ?? float(0), glow.saturate());
      }
      const [lampDirt, thick, veil] = muddy(lens, point);
      material.colorNode = lampDirt;
      material.emissiveNode = (material.emissiveNode as THREE.Node<'vec3'>).mul(thick.sub(veil).mul(0.6).oneMinus().max(0.2));
      if (material.silver) material.silver = material.silver.mul(thick.saturate().oneMinus());
    } else if (!/^(caliper|disc|tyre)/.test(name)) {
      const clean = material.colorNode as THREE.Node<'color'>;
      if (name === 'exhaust') {
        const covered = exhaustCover(dirt, p, p.y.add(part.at[1]).sub(bottom).div(0.2).saturate());
        material.colorNode = mix(clean, dirt.color, covered);
        material.coat = material.coat.mul(covered.oneMinus());
      } else {
        const [partDirt, thick] = muddy(clean, point);
        material.colorNode = partDirt;
        material.coat = material.coat.mul(thick.oneMinus().max(0));
      }
    }
    if (name === 'caliper') {
      caliper = new THREE.Mesh(g, material);
      caliper.castShadow = true;
      continue;
    }
    if (name === 'disc') {
      disc = new THREE.Mesh(g, material);
      continue;
    }
    if (name === 'tyre') {
      const [lip, edge] = part.lip!;
      const [rimPart] = rimData.parts;
      const [rimLip, rimEdge] = rimPart!.lip!;
      const rimShape = partGeometry(rimPart!);
      wheel = wheelPiece(data, g, lip, dirt, modelMaterial(data, paint, dirt, float(0)));
      const rim = wheelPiece(rimData, rimShape, rimLip, dirt, modelMaterial(rimData, paint, dirt, float(0), undefined, rims && [rimFace(rimData, rimShape), rims], { metal: decor.rimMetal }));
      rim.scale.set(1, lip / rimLip, lip / rimLip);
      rim.position.x = edge - rimEdge + rimOut;
      wheel.add(rim);
      continue;
    }
    const Part = name.startsWith('mirror_') ? MirrorPart
      : /light|lamp|blinker|reverse|^(roof)?wing$/.test(name) ? RigidPart : DeformablePart;
    const detail = new Part(g, material, PANEL_SIDE, new THREE.Vector3(...part.at));
    detail.mesh.name = name;
    if (name === 'plate_front') detail.travel = FRONTS[body].beamTravel;
    if (name === 'plate_rear') detail.travel = REARS[body].plateTravel;
    if (name === 'wipers') wiperPart = detail;
    detail.mesh.position.set(...part.at);
    const glass = clearIndicator ? ['reverse'] : namiTail || brennerCorner || (b === soraRally && name.startsWith('blinker')) ? ['lens'] : indicator || castCorner ? ['amber'] : front || mesaCorner || (mesa && rear) ? [data.materials.includes('lens') ? 'lens' : 'lamp'] : rear ? REAR_GLASS : null;
    const arashiTail = b === arashiTurbo && name.startsWith('taillight');
    const cover = glass ? lensCover(g, data, arashiTail ? ['lens', 'tail', 'reflector', 'amber'] : glass, rear ? -1 : 1, namiTail || brennerCorner || (b === brenner5t && rear) || ((mesa || b === soraRally || b === soraTurbo || b === volpeTurbo) && name.startsWith('taillight')), castCorner || clearIndicator || (b === kaze18r && name.startsWith('taillight'))) : null;
    if (cover && mesa) cover.material = mesaCover(mesaCorner, side === 0 ? 1 : -1, rear);
    if (cover) detail.mesh.add(cover);
    if (cover && decor.headTape && name.startsWith('headlight')) detail.mesh.add(headTape(cover.geometry, mounts.headTape === 'largest'));
    details.add(detail.mesh);
    bending.push(detail);
  }
  if (dirt.showroom) yield;
  braceWindows(panels, bending, data.materials.indexOf('glass'));
  if (dirt.showroom) yield;
  rain.wipers = fitWipers(screen, wiperPart?.mesh.geometry ?? screen, wiperPart?.at ?? new THREE.Vector3());
  // Decor of the player's own comes loose and falls off as the model's details do.
  for (const { name, geometry, at, colour, material: of } of extras) {
    const material = modelMaterial(data, paint, dirt, float(0), coat, colour && [of, colour]);
    material.colorNode = muddy(material.colorNode as THREE.Node<'color'>, p.add(vec3(at.x, at.y, at.z)))[0];
    const detail = new DeformablePart(geometry, material, PANEL_SIDE, at);
    detail.mesh.name = name;
    detail.mesh.position.copy(at);
    details.add(detail.mesh);
    bending.push(detail);
  }
  if (!panels.length) throw new Error('The car model has no body');
  bottom.value = Math.min(...panels.map((panel) => (panel.mesh.geometry.computeBoundingBox(), panel.mesh.geometry.boundingBox!.min.y)));
  if (!wheel) throw new Error('The car model has no tyre');
  return { panels, details, bending, wheel, caliper, disc };
}

/** The tyre or the rim, with dirt in from the rim's lip (its radius, m) to the hub, a finer edge than on the body; the tyre, with its black cuts, stays clean. */
function wheelPiece(data: ModelData, g: THREE.BufferGeometry, lip: number, dirt: Dirt, material: GlazedMaterial): THREE.Mesh {
  const p = attribute('rest', 'vec3');
  const inward = p.yz.length().div(lip).oneMinus();
  const tyre = abs(attribute('mat', 'float').sub(data.materials.indexOf('rubber'))).lessThan(0.5).or(inward.lessThan(-0.01));
  const clean = material.colorNode as THREE.Node<'color'>;
  if (!dirt.showroom) material.colorNode = select(tyre, clean, color(mix(clean, dirt.color, soil(p.mul(4), inward, dirt))));
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = true;
  return mesh;
}

/** Dirt thrown up from the road: how far it has reached (0–1 of the way from the sills to the belt line, or from a rim's lip to its hub), its colour and how dark its spots are (0–1, DIRT). */
interface Dirt {
  /** Dry indoor display, with no accumulation of road dirt. */
  showroom?: boolean;
  level: FloatUniform;
  /** Deposits from each wheel in wheel order (front left, front right, rear left, rear right). */
  spatter: THREE.UniformNode<'vec4', THREE.Vector4>;
  color: THREE.UniformNode<'color', THREE.Color>;
  dark: FloatUniform;
}

/**
 * How much the dirt covers (0–1), in two flat tones as the rest is shaded: a thick crust where `way` (0–1 along the dirt's
 * way) is low and a thinner film further on, with ragged edges.
 */
function soil(p: THREE.Node<'vec3'>, way: THREE.Node<'float'>, dirt: Dirt): THREE.Node<'float'> {
  const y = way.add(mx_noise_float(p.mul(5)).mul(0.08));
  const edge = (h: THREE.Node<'float'>) => smoothstep(h.add(0.01), h.sub(0.01), y);
  const crust = edge(dirt.level.mul(0.45)).mul(0.5);
  const film = edge(dirt.level.mul(0.9)).mul(0.35);
  return crust.add(film).mul(select(dirt.level.greaterThan(0.01), 1, 0));
}

/**
 * Spots of dirt over the film, thicker than it: flung back in a fan from the lower rear corner of each wheel arch and
 * up the tail, low on the sides. Blotches and fine specks (each 0–1 opaque) that spread and close up
 * as the dirt grows, with soft edges.
 */
function spatter(p: THREE.Node<'vec3'>, b: BodyShape, wheelZ: Range, dirt: Dirt): [THREE.Node<'float'>, THREE.Node<'float'>] {
  const ragged = mx_noise_float(p.mul(3)).mul(0.06);
  // A triangle back from (z0, y0), rising slightly and widening, fading out over `length` m.
  const fan = (z0: number, y0: number, length: number) => {
    const back = float(z0).sub(p.z);
    const off = abs(p.y.sub(y0).sub(back.mul(0.1)).add(ragged));
    return smoothstep(0, 0.05, back).mul(smoothstep(back.mul(0.22).add(0.05), back.mul(0.1), off)).mul(back.div(length).oneMinus().clamp(0, 1));
  };
  const front = wheelZ[0] - b.archR[0];
  const rear = wheelZ[1] - b.archR[1];
  // The tail takes them well over the tail lights, up the boot lid; the sides a little over halfway up from the sills.
  const top = b.bottom + (b.belt - b.bottom) * 0.6;
  const tail = smoothstep(b.tail + 0.35, b.tail + 0.15, p.z).mul(smoothstep(b.belt + 0.25, b.bottom, p.y.add(ragged)));
  const left = smoothstep(-0.3, 0.3, p.x);
  const frontLevel = mix(dirt.spatter.y, dirt.spatter.x, left);
  const rearLevel = mix(dirt.spatter.w, dirt.spatter.z, left);
  const frontSpray = fan(front, b.archY, front - wheelZ[1] - b.archR[1] + 0.3).mul(frontLevel);
  const rearSpray = fan(rear, b.archY, rear - b.tail + 0.2).mul(rearLevel);
  const sides = max(frontSpray, rearSpray).mul(smoothstep(top, top - 0.1, p.y));
  const reach = max(sides, tail.mul(rearLevel));
  // A layer starts once the reach passes `from`, then spreads and closes up over the rest of the way.
  const spots = (scale: number, shift: number, from: number, sparse: number, dense: number) => {
    const grown = reach.sub(from).div(1 - from).clamp(0, 1);
    const t = grown.mul(dense - sparse).add(sparse);
    return smoothstep(t, t.add(0.12), mx_noise_float(p.mul(scale).add(shift))).mul(smoothstep(0, 0.08, grown));
  };
  // Fine specks first, large blotches over them later.
  return [spots(10, 11, 0.2, 0.4, -0.3).mul(0.85), spots(26, 23, 0.02, 0.45, -0.4)];
}

/** The rim's face: its commonest material (white, chrome or gold in the models). */
function rimFace(data: ModelData, g: THREE.BufferGeometry): string {
  const count = new Map<number, number>();
  for (const m of g.getAttribute('mat').array) count.set(m, (count.get(m) ?? 0) + 1);
  return data.materials[[...count].sort((a, b) => b[1] - a[1])[0]![0]]!;
}

/**
 * A wheel from the model's tyre with the rim in it; mirrored on the right side, so the rim's outside faces outward. The wheel is the
 * group's first child, which is what spins, and a model's 'disc' with it. A model's 'caliper' is its brake caliper at
 * a front wheel: it steers with the wheel and stands still as it spins, behind the front axle and, turned round,
 * ahead of the rear one.
 */
function modelWheel(wheel: THREE.Mesh, left: boolean, caliper?: THREE.Mesh, front = true, disc?: THREE.Mesh): THREE.Group {
  const g = new THREE.Group();
  const m = wheel.clone();
  if (disc) m.add(disc.clone());
  m.scale.x = left ? 1 : -1;
  g.add(m);
  if (caliper) {
    const c = caliper.clone();
    c.scale.set(left ? 1 : -1, 1, front ? 1 : -1);
    g.add(c);
  }
  return g;
}

type Hit = [x: number, y: number, z: number, nx: number, ny: number, nz: number];

/** Where the damage zones are hit when the dents are drawn from the numbers: point and the direction the panel is pushed. */
function zoneHits(b: BodyShape): Record<keyof DamageState, Hit[]> {
  const { nose, tail, halfX: x, roof } = b;
  return {
    front: [[0.45, -0.1, nose, 0, 0, -1], [-0.35, 0.05, nose, 0, 0, -1]],
    rear: [[-0.4, -0.05, tail, 0, 0, 1], [0.35, 0.1, tail, 0, 0, 1]],
    left: [[x, 0.1, 0.9, -1, 0, 0], [x, 0, -1.1, -1, 0, 0]],
    right: [[-x, 0.1, 0.7, 1, 0, 0], [-x, 0, -1.3, 1, 0, 0]],
    roof: [[0.2, roof, -0.4, 0, -1, 0], [-0.25, roof, -0.9, 0, -1, 0]],
  };
}

/** A detail that comes loose when the body under it has been dented in, and then falls to the ground. */
/** Exposed crossmember, mounting flanges and the dark panel behind them.
 * Built only after the cover comes off. Dimensions follow the intact skin. */
function bumperBacking({ bounds: { min, max }, end }: BumperMounts) {
  const width = max.x - min.x;
  const tip = end > 0 ? max.z : -min.z;
  const height = max.y - min.y;
  const y = min.y + height * 0.54;
  const pieces: THREE.BufferGeometry[] = [];
  function box(x: number, dy: number, depth: number, w: number, h: number, d: number, colour: number) {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y + dy, end * (tip - depth));
    const c = new THREE.Color(colour);
    const colors = new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, c.r, c.g, c.b);
    g.setAttribute('color', colors);
    pieces.push(g);
  }
  box(0, 0, 0.32, width * 0.78, height * 0.89, 0.12, 0x26272a);
  if (end > 0) for (let i = -7; i <= 7; i++) {
    box(0, i * height * 0.052, 0.255, width * 0.46, 0.006, 0.012, 0x535559);
  }
  box(0, 0, 0.19, width * 0.82, 0.095, 0.085, 0x595c5f);
  for (const side of [-1, 1]) {
    const x = side * width * 0.32;
    box(x, 0, 0.22, 0.12, 0.135, 0.16, 0x404347);
    for (const dx of [-0.038, 0.038]) box(x + dx, 0, 0.136, 0.018, 0.018, 0.01, 0x96999a);
  }
  const mesh = new THREE.Mesh(mergeGeometries(pieces), new THREE.MeshToonMaterial({ vertexColors: true }));
  mesh.receiveShadow = mesh.castShadow = true;
  return mesh;
}

interface Bumper {
  cover: DeformablePart;
  mounts: BumperMounts;
  backing?: THREE.Mesh;
  debris?: FallingPart;
}

interface FallingPart {
  /** Samples on a large fallen panel, relative to its centre of rotation. */
  contacts?: THREE.Vector3[];
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
}

interface Detail extends FallingPart {
  mesh: THREE.Mesh;
  /** Dents the mesh along with the body for as long as it stays on. */
  part: DeformablePart;
  home: THREE.Vector3;
  dent: number;
  /** Mud flap: hangs below the body, so hits above it count and it comes loose more easily. */
  flap: boolean;
  loose: boolean;
  /** A lamp sits in a hole in the body: a dark copy, pushed in a little, left in its place once it is gone, so you don't see into the car. */
  socket?: THREE.Mesh;
}

/** How much less a body panel dents from a hit straight from the side (DeformablePart's `side`). */
const PANEL_SIDE = 0.35;

/**
 * A black deck across the car just under the windows: the models have no wheel housings, so the road, and the panels'
 * shut lines, would show through the car. It dents with the panels, or a crushed door would leave it sticking out.
 */
function cabinDeck(b: BodyShape): DeformablePart {
  const [front, back] = [b.screen[0], b.backlight[0] + 0.05];
  const deck = new THREE.PlaneGeometry(2 * b.cabinHalfX, front - back, 8, 16).rotateX(-Math.PI / 2).translate(0, b.belt - 0.05, (front + back) / 2);
  return new DeformablePart(deck, new THREE.MeshBasicMaterial({ color: INSIDE }), PANEL_SIDE);
}

type TipStyle = 'sport' | 'steel' | 'can' | 'slash' | 'brushed';

export function tailpipeStyle(body: CarModel['body'], tip?: ExhaustTip): TipStyle | undefined {
  if (tip !== 'race') return tip;
  if (body === 'henryHatch') return 'slash';
  if (body === 'corbeauRally') return 'brushed';
  // These works cars already have their competition outlets in the model.
  if (body === 'volpeTurbo' || body === 'soraRally' || body === 'brenner5t') return undefined;
  return ['kaze18r', 'nami16', 'hoshi4wd', 'soraTurbo', 'arashiTurbo'].includes(body) ? 'can' : 'steel';
}

/** How far a career tailpipe reaches behind the factory outlet. */
const TIP_OUT = { sport: 0.07, steel: 0.07, can: 0.16, slash: 0.07, brushed: 0.03 };
function twinTipRadius(body: CarModel['body'], kind: TipStyle) {
  if (body === 'bayern3') return 0.04;
  if (body === 'arashiTurbo' && kind !== 'can') return 0.0475;
  return 0;
}
const HALF_TIP_GAP = 0.003;
const TIP_INSIDE = new THREE.MeshBasicMaterial({ vertexColors: true });
/** Polished stainless steel: next to nothing but what it mirrors, and the sun's glint in it. */
const POLISHED = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
{
  const toSun = reflectVector.dot(sunDirection).max(0);
  // The mirrored room (lighting.ts) has a black floor, which hardly shows in paint but would make the underside of a can black.
  const floor = roomMirror.on.mul(smoothstep(0.1, -0.4, reflectVector.y)).mul(0.3);
  POLISHED.colorNode = mirroredRoundCar(reflectVector, float(1)).add(floor).mul(vec3(0.84, 0.82, 0.79)).add(sunColor.mul(sunStrength).mul(toSun.pow(300).mul(3)));
}
/** Wheel spray wraps around the exhaust. Dust settles evenly, mud and snow leave extra patches underneath. */
function exhaustCover(dirt: Dirt, p: THREE.Node<'vec3'>, height: THREE.Node<'float'>) {
  const flecks = smoothstep(-0.15, 0.15, mx_noise_float(p.mul(55)).sub(height.sub(0.5).mul(0.4)));
  if (dirt.showroom) return float(0);
  const rear = dirt.spatter.z.add(dirt.spatter.w).mul(0.5);
  const spray = rear.mul(0.91).add(flecks.mul(rear).mul(0.36)).saturate();
  return mix(dirt.level, spray, dirt.dark);
}

function tipMetal(kind: TipStyle, dirt: Dirt, r: number): THREE.Material {
  const covered = exhaustCover(dirt, positionLocal, positionLocal.y.div(r).add(1).mul(0.5).saturate());
  if (kind === 'sport' || kind === 'slash' || kind === 'brushed') {
    const metal = new THREE.MeshToonNodeMaterial({ side: THREE.DoubleSide });
    const satin = mix(color(CHROME), mirroredRoundCar(reflectVector, float(4.5)), 0.65);
    const finish = kind !== 'sport'
      ? mix(color(0x92908b), mirroredRoundCar(reflectVector, float(5)), 0.35)
        .mul(mx_noise_float(positionLocal.mul(vec3(1600, 1600, 12))).mul(0.08).add(1))
      : satin;
    metal.colorNode = mix(finish, dirt.color, covered);
    return metal;
  }
  const can = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  // Unlit, so the dirt takes its light from what stands round the car, far out of focus.
  const light = mirroredRoundCar(normalWorld, float(5));
  // Opaque spray takes the ambient light under the bumper, without the sky reflection of bare steel.
  const ambient = vec3(light.dot(vec3(0.3, 0.59, 0.11)));
  const diffuse = mix(ambient, ambient.mul(0.35).add(vec3(0.33, 0.24, 0.15).mul(ambientLevel)), dirt.dark);
  can.colorNode = mix(POLISHED.colorNode as THREE.Node<'vec3'>, diffuse.mul(dirt.color), covered);
  return can;
}

function replaceOutlet(geometry: THREE.BufferGeometry, outlet: number[], tip: THREE.Vector3, radius: number): number {
  const pos = geometry.getAttribute('position');
  const faces = geometry.getIndex()!.array;
  const mouths = new Set(outlet);
  let end = tip.z;
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i]!, b = faces[i + 1]!, c = faces[i + 2]!;
    if (mouths.has(a) || mouths.has(b) || mouths.has(c)) end = Math.max(end, pos.getZ(a), pos.getZ(b), pos.getZ(c));
  }
  const inPipe = (i: number) => pos.getZ(i) <= end && Math.hypot(pos.getX(i) - tip.x, pos.getY(i) - tip.y) <= radius + 0.001;
  const keep: number[] = [];
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i]!, b = faces[i + 1]!, c = faces[i + 2]!;
    if (!inPipe(a) || !inPipe(b) || !inPipe(c)) keep.push(a, b, c);
  }
  geometry.setIndex(keep);
  return end - tip.z;
}

/**
 * Sport and polished steel share a sleeve over the factory outlet. The large polished can replaces
 * the silencer. Reach runs forward to the end of the straight pipe or the front of the silencer.
 * Fit competition systems like the Nami: only the narrow tip projects through the bumper cutout.
 * Measure the gap at the cutout from that tip and check the wider can separately under the car.
 */
function tailpipe(body: CarModel['body'], kind: TipStyle, r: number, reach: number, dirt: Dirt, replaceTo: number): THREE.Group {
  const hasCan = kind === 'can';
  // Round a narrow outlet, but no wider than a real tip (~10 and ~13 cm), whatever the factory outlet's shape.
  const twin = twinTipRadius(body, kind);
  const radius = kind === 'slash' || kind === 'brushed' ? 0.0425 : twin || THREE.MathUtils.clamp(r + (hasCan ? 0.018 : 0.01), hasCan ? 0.052 : 0.04, hasCan ? 0.065 : 0.05)
    + (body === 'kvarn240Turbo' ? 0.005 : 0);
  // Normally cover up to 15 cm of straight pipe, or the full length needed to hide a joint.
  const out = TIP_OUT[kind];
  // A can goes 15 cm further in under the car than the factory part did, to look its size.
  // Both 240s need the full 32 cm outlet covered. The reach estimate includes the silencer's far face.
  const coverTo = body === 'kvarn240' || body === 'kvarn240Turbo' ? 0.32 : replaceTo;
  const over = hasCan ? Math.max(reach, 0.06) + 0.15 : Math.max(coverTo, THREE.MathUtils.clamp(reach, 0.05, 0.15));
  // The tip runs from here back to the end; the optional can covers the rest.
  const tipFrom = hasCan ? -0.1 : over;
  const g = new THREE.Group();
  const metal = tipMetal(kind, dirt, radius);
  // Roll the outer wall back into the bore. Keep the outside diameter and the lip's end position.
  const roll = 0.003;
  const bore = radius - 2 * roll;
  const ring = (r: number, depth: number) => new THREE.Vector2(r, depth - out);
  const lip = [ring(bore, 0.005)];
  for (let i = 0; i <= 8; i++) {
    const angle = Math.PI * i / 8;
    lip.push(ring(bore + roll * (1 - Math.cos(angle)), roll * (1 - Math.sin(angle))));
  }
  lip.push(ring(radius, 0.005));
  const hoshiSleeve = body === 'hoshi4wd' && !hasCan;
  // Follow the Hoshi's rising silencer past its collar, keeping the visible outlet level.
  if (hoshiSleeve) lip.push(ring(radius, 0.18), ring(radius, 0.22), ring(0.035, 0.26));
  else lip.push(ring(radius, tipFrom + out));
  const shell = new THREE.Mesh(new THREE.LatheGeometry(lip, 32).rotateX(Math.PI / 2), metal);
  if (hoshiSleeve) {
    const pos = shell.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const rise = THREE.MathUtils.smoothstep(pos.getZ(i) + out, 0.18, 0.26) * 0.025;
      pos.setY(i, pos.getY(i) + rise);
    }
    shell.geometry.computeVertexNormals();
  }
  shell.castShadow = true;
  // Soot darkens the inner wall towards the recessed end, before the stock pipe starts.
  const lining = new THREE.LatheGeometry([ring(0, 0.055), ring(bore, 0.055), ring(bore, 0.005)], 32);
  const shades = [0x090808, 0x110f0e, 0x433e38].map((c) => new THREE.Color(c));
  const colors = new THREE.BufferAttribute(new Float32Array(lining.attributes.position!.count * 3), 3);
  for (let i = 0; i < colors.count; i++) {
    const c = shades[i % shades.length]!;
    colors.setXYZ(i, c.r, c.g, c.b);
  }
  lining.setAttribute('color', colors);
  const inside = new THREE.Mesh(lining.rotateX(Math.PI / 2), TIP_INSIDE);
  if (kind === 'slash') {
    // Keep the Lens's factory rake (details.py). Cut both walls together at the rolled lip.
    for (const geometry of [shell.geometry, inside.geometry]) {
      const pos = geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) + out < 0.01) pos.setZ(i, pos.getZ(i) - 0.5 * pos.getY(i));
      }
      geometry.computeVertexNormals();
    }
  }
  g.add(shell, inside);
  if (twin) {
    const other = g.clone();
    g.position.x = -(radius + HALF_TIP_GAP);
    other.position.x = radius + HALF_TIP_GAP;
    return new THREE.Group().add(g, other);
  }
  if (hasCan) {
    // Lathed around y, which rotateX turns into z: the inlet stub in front, out to the can and in to the tip.
    const R = radius + (body === 'nami16' ? 0.015 : 0.025);
    // Twice at each end of the can: its normals are smoothed over the corners, which would make a mirror of it bulge.
    const profile = [[r, over], [r, over - 0.04], [R, over - 0.06], [R, over - 0.064], [R, tipFrom + 0.029], [R, tipFrom + 0.025], [radius, tipFrom]].map(([x, z]) => new THREE.Vector2(x, z));
    const can = new THREE.Mesh(new THREE.LatheGeometry(profile, 24).rotateX(Math.PI / 2), metal);
    if (body === 'nami16') {
      // The hidden return of the bumper sits lower than the cutout. Flatten the top
      // behind the round outlet to leave 4 mm below that return.
      const pos = can.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) > tipFrom + 0.001 && pos.getY(i) > 0.048) pos.setY(i, 0.048);
      }
      can.geometry.computeVertexNormals();
    }
    can.castShadow = true;
    g.add(can);
  }
  return g;
}

/**
 * A flame out of the tailpipe on an exhaust bang: a glowing drop 1 long and 1 wide pointing backwards from the
 * outlet, swelling just behind it and burning out to a point, with a yellow-white core in an orange one. Added to what
 * is behind it, so it hardly shows in daylight and blazes at night.
 */
function flameMesh(): THREE.Group {
  const profile = Array.from({ length: 9 }, (_, i) => {
    const y = i / 8;
    return new THREE.Vector2(0.5 * Math.sin(Math.PI * (0.12 + 0.88 * y)) ** 0.8 * (1 - 0.3 * y), y);
  });
  const drop = new THREE.LatheGeometry(profile, 12).rotateX(-Math.PI / 2);
  const g = new THREE.Group();
  for (const [width, length, colour] of [[1, 1, 0xff6a10], [0.5, 0.7, 0xffe0a0]] as const) {
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(drop, material);
    mesh.scale.set(width, width, length);
    g.add(mesh);
  }
  g.visible = false;
  return g;
}

/**
 * The attribute 'lens' on a lamp: where in its field of glass a vertex sits seen from straight ahead or behind, (0, 0) in
 * the middle and ±1 at the edges, and half the field's width and height (m), so a lit lamp can burn hotter in the middle of
 * the glass (modelMaterial). A field is glass of one of the `materials`; a lamp may have more than one.
 */
function addLens(g: THREE.BufferGeometry, data: ModelData, materials: string[], facing: 1 | -1) {
  const glass = materials.map((name) => data.materials.indexOf(name));
  const { position, mat } = g.attributes as Record<string, THREE.BufferAttribute>;
  // The lit fields: triangles of one such material joined where they share a corner (by position: a colour edge splits vertices).
  const parent = Array.from({ length: position!.count }, (_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  const join = (a: number, b: number) => void (parent[root(a)] = root(b));
  const lit = (i: number) => glass.includes(mat!.getX(i));
  const index = g.getIndex()!;
  for (let t = 0; t < index.count; t += 3) {
    const [a, b, c] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (lit(a) && lit(b) && lit(c)) (join(a, b), join(b, c));
  }
  const at = new Map<string, number>();
  for (let i = 0; i < position!.count; i++) {
    if (!lit(i)) continue;
    const key = `${mat!.getX(i)},${position!.getX(i).toFixed(3)},${position!.getY(i).toFixed(3)},${position!.getZ(i).toFixed(3)}`;
    const other = at.get(key);
    if (other === undefined) at.set(key, i);
    else join(i, other);
  }
  // Each field's extent seen from there: only its triangles that face that way, so a part of it that wraps round the
  // corner or lies under another lens doesn't pull the middle off the glass that shows.
  const fields = new Map<number, THREE.Box3>();
  const normal = g.getAttribute('normal');
  const v = new THREE.Vector3();
  for (let t = 0; t < index.count; t += 3) {
    const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (!corners.every(lit) || corners.reduce((z, i) => z + normal.getZ(i), 0) * facing < 1.5) continue;
    const r = root(corners[0]!);
    if (!fields.has(r)) fields.set(r, new THREE.Box3());
    for (const i of corners) fields.get(r)!.expandByPoint(v.fromBufferAttribute(position!, i));
  }
  const lens = new Float32Array(position!.count * 4).fill(1);
  for (let i = 0; i < position!.count; i++) {
    const box = lit(i) && fields.get(root(i));
    if (!box) continue;
    const [w, h] = [(box.max.x - box.min.x) / 2, (box.max.y - box.min.y) / 2];
    lens.set([(position!.getX(i) - box.min.x) / w - 1, (position!.getY(i) - box.min.y) / h - 1, w, h], i * 4);
  }
  g.setAttribute('lens', new THREE.BufferAttribute(lens, 4));
}

const SOCKET = new THREE.MeshToonMaterial({ color: 0x2c2c2c, side: THREE.DoubleSide });
/** The materials every car shares, which CarMesh.dispose leaves alone. */
const SHARED = new Set<THREE.Material>([SOCKET, COVER, TAPE_MATERIAL, TIP_INSIDE]);

/** How deep a hit dents per Ns of impulse, and at most (m). */
const DENT_PER_NS = 0.00009;
const MAX_HIT = 0.32;

/** Dent depth (m) at a detail before it comes loose. */
const DETACH_DENT = 0.12;
const detachAt = (d: Detail) => (d.flap ? DETACH_DENT * 0.6 : DETACH_DENT);

/**
 * A simple underside for a car whose model has none of its own (`modelUnderbody`): dark floor pan, engine and
 * gearbox, crossmember, axles to the hubs (at rest height), propshaft and diff when the rear is driven, fuel tank
 * and an exhaust pipe unless the model has one or the body hides it.
 */
function buildUnderbody(b: BodyShape, wheels: WheelDef[], frontShare: number, exhaust: boolean): THREE.Group {
  const g = new THREE.Group();
  const floor = new THREE.MeshToonMaterial({ color: 0x262626 });
  const metal = new THREE.MeshToonMaterial({ color: 0x3e3f40 });
  const pipe = new THREE.MeshToonMaterial({ color: 0x55524e });
  const y0 = b.bottom;
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m);
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  // A rod of radius r from a to b.
  const rod = (r: number, a: THREE.Vector3, c: THREE.Vector3, m: THREE.Material) => {
    const d = c.clone().sub(a);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), m);
    mesh.position.copy(a).add(c).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    g.add(mesh);
  };
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const front = wheels.filter((w) => w.front);
  const rear = wheels.filter((w) => !w.front);
  const zF = front[0]!.mount[2];
  const zR = rear[0]!.mount[2];
  // The hub sits about 0.125 m below the mount at rest (see yMount in params.ts).
  const hubY = wheels[0]!.mount[1] - 0.125;
  // Nothing may hang more than 3 cm below the floor, or it reaches the ground on low cars.
  const low = y0 - 0.03;
  const axleY = Math.max(hubY, low + 0.035);

  // The floor stays between the wheels and just past the axles, so its corners never poke out of the rounded body.
  const floorW = 2 * Math.min(...wheels.map((w) => Math.abs(w.mount[0]))) - 0.3;
  box(floorW, 0.02, zF - zR + 0.4, 0, y0 - 0.012, (zF + zR) / 2, floor);
  box(0.5, 0.06, 0.55, 0, y0, zF - 0.05, metal); // engine sump
  box(0.28, 0.05, 0.5, 0, y0, zF - 0.55, metal); // gearbox
  box(floorW, 0.04, 0.1, 0, y0, zF + 0.05, metal); // front crossmember
  for (const w of front) rod(0.025, v(0, axleY, zF), v(w.mount[0] * 0.9, axleY, zF), frontShare > 0 ? metal : pipe);
  // Rear axle tube between the hubs; a diff and a propshaft when the rear is driven.
  rod(0.035, v(rear[0]!.mount[0] * 0.9, axleY, zR), v(rear[1]!.mount[0] * 0.9, axleY, zR), metal);
  if (frontShare < 1) {
    box(0.26, 0.2, 0.24, 0, Math.max(axleY, low + 0.1), zR, metal);
    rod(0.035, v(0, y0 - 0.005, zF - 0.8), v(0, axleY, zR + 0.12), pipe);
  }
  box(0.8, 0.06, 0.42, 0, y0, zR + 0.45, metal); // fuel tank, ahead of the rear axle
  if (exhaust) rod(0.02, v(-0.32, y0 - 0.01, zF - 0.3), v(-0.32, y0 - 0.01, b.tail - 0.05), pipe);
  return g;
}

/** Measured on the exported roofs in millimetres. Heights run from the inner
 * to the outer corner of each 40 × 80 mm foot, rear edge first. The last three
 * bars sit behind the roof intake, with room for the lamp housings. */
interface LightBarMount {
  x: number;
  z: number;
  underside: number;
  roof: [rearInner: number, rearOuter: number, frontInner: number, frontOuter: number];
}

export const REMOVABLE_AERIAL = 'body_antenna_no_bar';

const kvarnBar: LightBarMount = { x: 480, z: -10, underside: 874, roof: [834, 830, 824, 819] };
const LIGHT_BAR_MOUNTS: Record<CarModel['body'], LightBarMount> = {
  kvarn240: kvarnBar,
  kvarn240Turbo: kvarnBar,
  ljung1600: { x: 440, z: -50, underside: 884, roof: [848, 842, 838, 834] },
  corbeauGt: { x: 430, z: -230, underside: 873, roof: [827, 822, 820, 814] },
  nami16: { x: 390, z: -90, underside: 776, roof: [728, 724, 721, 715] },
  kaze18r: { x: 430, z: -302, underside: 814, roof: [775, 771, 760, 755] },
  bayern3: { x: 435, z: 0, underside: 945, roof: [885, 883, 880, 876] },
  henryTurbo4x4: { x: 480, z: -220, underside: 780, roof: [742, 740, 738, 734] },
  hoshi4wd: { x: 480, z: -230, underside: 827, roof: [782, 773, 771, 763] },
  soraTurbo: { x: 475, z: -160, underside: 888, roof: [844, 838, 833, 825] },
  arashiTurbo: { x: 440, z: -250, underside: 871, roof: [825, 819, 815, 809] },
  volpeTurbo: { x: 440, z: 50, underside: 831, roof: [798, 794, 787, 783] },
  brenner5t: { x: 485, z: -180, underside: 896, roof: [850, 842, 845, 837] },
  soraRally: { x: 455, z: -435, underside: 1012, roof: [944, 941, 939, 935] },
  henryHatch: { x: 425, z: -340, underside: 982, roof: [942, 939, 939, 936] },
  corbeauRally: { x: 440, z: -405, underside: 963, roof: [922, 918, 917, 912] },
};

function auxiliaryLens(glow: FloatUniform, front = false) {
  const lens = new THREE.MeshToonNodeMaterial();
  const reflector = unlitLamp(true);
  lens.colorNode = select(glow.greaterThan(0), color(BLACK), front ? color(reflector.mul(1.7)) : reflector);
  lens.emissiveNode = litLamp(HEADLIGHT, vec3(1), false, attribute('lens', 'vec4').xy.length()).mul(glow);
  return lens;
}

/** A level bar with four round lamps and two feet fitted to the roof. */
export function buildLightBar(body: CarModel['body'], glow: FloatUniform) {
  const g = new THREE.Group();
  const w = BODIES[body].cabinHalfX * 1.5;
  const mount = LIGHT_BAR_MOUNTS[body];
  const y = mount.underside / 1000;
  const z = mount.z / 1000;
  const housing = new THREE.MeshStandardNodeMaterial({ color: 0x34383b, roughness: 0.52 });
  const lens = auxiliaryLens(glow);
  const railHeight = 0.03;
  const bar = new THREE.Mesh(new RoundedBoxGeometry(w, railHeight, 0.06, 1, 0.005), housing);
  bar.position.set(0, y + railHeight / 2, z);
  g.add(bar);
  for (const side of [-1, 1]) {
    // Seat the bottom 2 mm into the roof and the top 5 mm into the rail.
    const geometry = new THREE.BoxGeometry(0.04, 0.01, 0.08);
    const pos = geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > 0) {
        // Taper into the rail while keeping the full 40 x 80 mm contact patch.
        pos.setX(i, pos.getX(i) * 0.75);
        pos.setZ(i, pos.getZ(i) * 0.65);
        continue;
      }
      const corner = (pos.getZ(i) > 0 ? 2 : 0) + (pos.getX(i) * side > 0 ? 1 : 0);
      pos.setY(i, (mount.roof[corner]! - 2 - mount.underside) / 1000);
    }
    geometry.computeVertexNormals();
    const foot = new THREE.Mesh(geometry, housing);
    foot.position.set(side * mount.x / 1000, y, z);
    g.add(foot);
  }
  // HELLA 500 proportions in mm. The bowl narrows towards the rear, with a
  // retaining ring around the glass. The stem joins the bowl to the rail.
  const profile = ([
    [0, -30], [28, -30], [46, -25], [63, -13], [75, 0], [78, 12],
    [78, 19], [81.5, 21], [81.5, 33], [79, 37], [73, 37], [71, 34],
  ] as const).map(([radius, depth]) => new THREE.Vector2(radius / 1000, depth / 1000));
  const can = mergeGeometries([
    new THREE.LatheGeometry(profile, 32).rotateX(Math.PI / 2),
    new THREE.CylinderGeometry(0.021, 0.014, 0.023, 12).translate(0, -0.082, 0.009),
    new THREE.CylinderGeometry(0.023, 0.023, 0.006, 12).translate(0, -0.093, 0.009),
  ]);
  const radius = 0.073;
  const face = new THREE.CircleGeometry(radius, 32);
  const at = face.getAttribute('position');
  face.setAttribute('lens', new THREE.Float32BufferAttribute(Array.from({ length: at.count }, (_, i) => [at.getX(i) / radius, at.getY(i) / radius, radius, radius]).flat(), 4));
  for (const x of [-0.375, -0.125, 0.125, 0.375]) {
    const pot = new THREE.Mesh(can, housing);
    pot.position.set(x * w, y + railHeight + 0.095, z - 0.009);
    const glass = new THREE.Mesh(face, lens);
    glass.position.copy(pot.position);
    glass.position.z += 0.035;
    g.add(pot, glass);
  }
  g.traverse((o) => (o.castShadow = true));
  return g;
}

type FloatUniform = THREE.UniformNode<'float', number>;
/** How brightly a pair of lamps is lit [left, right]; local x > 0 is left. */
type LampGlow = [FloatUniform, FloatUniform];
type FrontFeeds = [ReturnType<typeof frontFeeds>, ReturnType<typeof frontFeeds>];

const SHOWROOM = Symbol('showroom');

export class CarMesh {
  readonly group = new THREE.Group();
  /** What has fallen off the car, in the world's coordinates. */
  readonly fallen = new THREE.Group();
  /** How warm this car's headlamps' light is (BodyShape.lampWarmth), for Headlights.update. */
  readonly lampWarmth: number;
  private readonly feeds: FrontFeeds = [frontFeeds(), frontFeeds()];
  /** Both sets of lenses follow the same power switch and damage. */
  private barGlow: FloatUniform = uniform(0.5);
  private lightBar?: THREE.Group;
  private frontLights?: THREE.Group;
  private droppedLights?: FallingPart;
  private removableAerial?: THREE.Mesh;
  /** The light bar as chosen for the next stage (fitLightBar), independent of the headlights. */
  private barChoice?: boolean;
  readonly headlampPositions: (THREE.Vector3 | undefined)[] = [];
  /** Running lights only. The brake signal is independent on each side. */
  private tailGlow: LampGlow = [uniform(1), uniform(1)];
  /** The tail lights' red glow on the ground behind the car, one per lamp; aimed steeply down behind the bumper, so it is brightest closest to the car. */
  readonly tailLights = [0, 1].map(() => new THREE.SpotLight(0xb00800, 0, 8, 1.3, 1, 2));
  /** Narrow cone from behind towards the bumper under each lamp, so the area between the lamps stays dark. */
  private bumperLights = [0, 1].map(() => new THREE.SpotLight(0xb00800, 0, 1.2, 0.3, 0.5, 2));
  /** The heat in the middle of a lit brake light's glass (0–1) per lamp [left, right]. */
  private brakeGlow: LampGlow = [uniform(0), uniform(0)];
  /** The same for a brake light in the body or a loose part (a wing), which is dark until the car brakes: it is no tail light. */
  private stopGlow: FloatUniform = uniform(0);
  /** How brightly the reversing lamps are lit (0–1) [left, right]. */
  private reverseGlow: LampGlow = [uniform(0), uniform(0)];
  /** The parts the model's reversing lamps are in ('taillight' or 'reverse', without the side); absent when it has none. */
  private reverseIn?: string;
  readonly wheels: THREE.Group[] = [];
  /** Half way up the windscreen, just ahead of it in the dry. In rain the driver looks through the glass. */
  readonly eye: THREE.Vector3;
  private parts!: DeformablePart[];
  private bumpers: Bumper[] = [];
  private hits: Record<keyof DamageState, Hit[]>;
  private qSteer = new THREE.Quaternion();
  private qSpin = new THREE.Quaternion();
  private yAxis = new THREE.Vector3(0, 1, 0);
  private xAxis = new THREE.Vector3(1, 0, 0);
  private detailGroup!: THREE.Group;
  private details!: Detail[];
  private mudflaps!: (Detail | undefined)[];
  private wiperDetail?: Detail;
  /** Every hit so far, merged (record). */
  private recorded = new Map<string, number[]>();
  /** The exhaust pipe (model part 'exhaust') and its outlet in car coordinates; absent when the model has no pipe. */
  private exhaust?: { detail: Detail; tip: THREE.Vector3; outlet: number[]; follow: { obj: THREE.Object3D; at: THREE.Vector3 }[] };
  /** The flame at the outlet, and how long it has left of how long it burns (s) and its size (0–1). */
  private flameMesh?: THREE.Group;
  /** What the bang lights up: from the flame, or from the rear axle where the pipe ends once the silencer is off. */
  private flameLight = new THREE.PointLight(0xff8a30, 0, 8, 2);
  private flameLeft = 0;
  private flameTime = 0;
  private flameSize = 0;
  /** Whether update() has run, so a frame has been drawn. */
  private drawn = false;
  private lastUpdate = 0;
  /** The windows' cracks (cracked) and the damage each has shown so far, to place a window's crack centre when it first cracks. */
  private cracks: GlassCracks = [0, 1, 2, 3].map(() => uniform(new THREE.Vector4()));
  private glassSeen = [0, 0, 0, 0];
  /** Where the car was last hit (not the ground), in car coordinates. */
  private lastHit?: THREE.Vector3;
  readonly rain: CarRain;
  private dirt: Dirt = { level: uniform(0), spatter: uniform(new THREE.Vector4(0, 0, 0, 0)), color: uniform(new THREE.Color()), dark: uniform(1) };
  /** The dirt gathered so far; `dirt.level` approaches 1 as it grows. */
  private dirtDepth = 0;
  private spatterDepth = new THREE.Vector4(0, 0, 0, 0);
  /** The decal texture this car holds a use of (decalTexture), until dispose. */
  private decals: THREE.Texture | null;
  /** The same for its carbon fibre panels, if it has any. */
  private carbonDecals: THREE.Texture | null = null;
  /** What is stuck on this car's glass, which no other car shares. */
  private glass: GlassDecals | null;

  constructor(
    private car: Car,
    private readonly model: CarModel,
    crew: boolean | typeof SHOWROOM = true,
  ) {
    this.dirt.showroom = crew === SHOWROOM;
    const c = new THREE.Color(model.paint);
    const shape = BODIES[model.body];
    const b = model.trim ? { ...shape, ...shape.trims?.[model.trim], trim: model.trim } : shape;
    this.rain = new CarRain(b.nose, b.bonnetLipY ?? b.belt - 0.22, b.screen);
    this.lampWarmth = b.lampWarmth ?? 0;
    // The glass bulges up to 0.1 m ahead of the straight line between its base and top.
    // In the Sora the rear view mirror hangs just behind the top of the glass.
    const inset = b === soraTurbo ? 0.36 : 0.44;
    this.eye = new THREE.Vector3(0, (b.belt + b.roof) / 2, (b.screen[0] + b.screen[1]) / 2 + (car.world.weather === 'rain' ? -inset : 0.2));
    this.hits = zoneHits(b);
    const wheels = car.params.wheels;
    const wheelZ: Range = [wheels.find((w) => w.front)!.mount[2], wheels.find((w) => !w.front)!.mount[2]];
    const data = MODELS.ready[model.body];
    const rimData = RIMS.ready[rimOf(model)];
    if (!data || !rimData) throw new Error(`Car model ${model.body} is not fetched (loadCarModel)`);
    const decor: Decor = { ...(model.metallic && { finish: 'metallic' }), ...model.decor?.() };
    const mounts = MOUNTS[model.body] ?? {};
    const number = decor.number ?? String(startNumber(car.params.name));
    const decals = (this.decals = decalTexture(b, wheelZ, c, number, model.sponsors?.() ?? [], model.livery?.(), decor.stripes, decor.plate));
    const panels = (model.carbon?.() ?? []).flatMap((panel) => carbonPart(data, panel) ?? []);
    // Without the stripes: they are paint, and end where the weave shows.
    if (panels.length) this.carbonDecals = decalTexture(b, wheelZ, DECAL_KEY, number, model.sponsors?.() ?? [], model.livery?.());
    this.glass = glassDecals(decor, mounts, model.body);
    const tier = tierOf(car.params.name);
    const parts = buildModel(data, rimData, rimOf(model) === model.body ? 0 : (RIM_OUT[rimOf(model)] ?? 0), model, b, wheelZ, c, this.feeds, this.tailGlow, this.brakeGlow, this.stopGlow, this.reverseGlow, decals, this.carbonDecals ? { parts: panels, decals: this.carbonDecals } : undefined, tier >= 2, !!car.params.roofWing, car.params.fitted ?? [], this.dirt, this.rain, this.cracks, model.rims === undefined ? undefined : new THREE.Color(model.rims), decor, this.glass, extraParts(data, mounts, decor), mounts);
    const assembly = this.assemble(parts, data, b, tier, crew === true);
    if (crew === SHOWROOM) this.pending = assembly;
    else if (!assembly.next().done) throw new Error('Unexpected pause building a driving car');
  }

  private pending?: Generator<void>;

  /** Let the browser handle input between batches of panels. Only expose the completed mesh. */
  static async forShowroom(car: Car, model: CarModel) {
    const mesh = new CarMesh(car, model, SHOWROOM);
    let start = performance.now();
    while (!mesh.pending!.next().done) {
      if (performance.now() - start < 7) continue;
      await new Promise<void>((done) => setTimeout(done, 0));
      start = performance.now();
    }
    mesh.pending = undefined;
    return mesh;
  }

  private *assemble(parts: ReturnType<typeof buildModel>, data: ModelData, b: BodyShape, tier: Tier, crew: boolean) {
    const { car, model } = this;
    const wheels = car.params.wheels;
    const built = yield* parts;
    if (this.dirt.showroom) yield;
    const clear = CLEAR.map((name) => data.materials.indexOf(name));
    this.reverseIn = ['taillight', 'reverse'].find((part) => built.bending.some(({ mesh }) => mesh.name === `${part}_L` && mesh.geometry.getAttribute('mat').array.some((m) => clear.includes(m))));
    this.parts = built.panels;
    const cage = cageBalls(rollCage(model.body, tier));
    const supports = cage.concat(FRONTS[model.body].supports, REARS[model.body].supports);
    // The wheel wells are part of the floor and surround the supports at rest.
    for (const p of this.parts) {
      if (this.dirt.showroom) yield;
      p.brace(p.mesh.name === 'body_floor' ? cage : supports);
    }
    this.parts.push(cabinDeck(b));
    this.parts.forEach((p) => this.group.add(p.mesh));
    this.detailGroup = built.details;
    this.group.add(this.detailGroup);
    if (this.dirt.showroom) yield;
    this.group.add(buildCabin(model.body, b, crew, tier, car.params.fitted));
    this.details = built.bending.map((part) => {
      const mesh = part.mesh;
      if (mesh.name === 'headlight_L' || mesh.name === 'headlight_R') {
        this.headlampPositions[mesh.position.x > 0 ? 0 : 1] = mesh.position.clone();
      }
      let socket: THREE.Mesh | undefined;
      if (/light|lamp|blinker|reverse/.test(mesh.name)) {
        // Inward: against the normal of an ellipse around the body, so a corner lamp goes in at the corner.
        const p = mesh.position;
        const at = new THREE.Vector3(-p.x / b.halfX, 0, -p.z / (p.z > 0 ? b.nose : -b.tail)).normalize().multiplyScalar(0.03).add(p);
        // A little larger, so the hole's edge doesn't show past it from the side. Dented like a panel, in car
        // coordinates: the lamp falls off a panel that has been pushed in, and the socket has to go in with the hole.
        const hole = new DeformablePart(mesh.geometry.clone().scale(1.08, 1.08, 1.08).translate(at.x, at.y, at.z), SOCKET, PANEL_SIDE);
        this.parts.push(hole);
        socket = hole.mesh;
        this.group.add(socket);
      }
      return {
        mesh,
        part,
        home: mesh.position.clone(),
        dent: 0,
        flap: mesh.name.startsWith('flap'),
        loose: false,
        socket,
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
      };
    });
    for (const end of [1, -1] as const) {
      const front = end === 1;
      const cover = this.parts.find(p => p.mesh.name === (front ? 'body_bumper_front' : 'body_bumper_rear'));
      if (!cover) continue;
      const mounts = cover.mounts = new BumperMounts(end, cover.orig);
      this.bumpers.push({ cover, mounts });
      for (const d of this.details) {
        const name = d.mesh.name;
        const plate = front ? name === 'plate_front' : name === 'plate_rear' && REARS[model.body].plateTravel;
        const lamp = /^(foglight|rearfog)/.test(name) || name.startsWith('blinker') &&
          ['soraTurbo', 'kaze18r', 'brenner5t', 'hoshi4wd', 'bayern3'].includes(model.body);
        if (!plate && !(lamp && d.home.z * end > 0)) continue;
        d.part.mounts = mounts;
        const socket = this.parts.find(p => p.mesh === d.socket);
        if (socket) socket.mounts = mounts;
      }
    }
    this.mudflaps = car.params.wheels.map(({ front, left }) => {
      const name = `flap_${front ? 'front' : 'rear'}_${left ? 'L' : 'R'}`;
      return this.details.find(d => d.mesh.name === name);
    });
    this.wiperDetail = this.details.find(d => d.mesh.name === 'wipers');
    const pipe = this.details.find((d) => d.mesh.name === 'exhaust');
    if (pipe) {
      // The outlet: the centre of the pipe's rearmost vertices (the pipe may be bent, so not the whole pipe's centre).
      // A part with a pipe either side has its outlet at the one with the rearmost vertex, not between them.
      const pos = pipe.mesh.geometry.getAttribute('position');
      let rearmost = 0;
      for (let i = 1; i < pos.count; i++) if (pos.getZ(i) < pos.getZ(rearmost)) rearmost = i;
      const tip = new THREE.Vector3();
      const outlet: number[] = [];
      // The Brenner's local origin lies between the two adjacent outlets.
      // Track the outer one so the flame follows a bore even after a hit.
      const twin = model.body === 'brenner5t' && car.params.exhaust?.tip === 'race';
      for (let i = 0; i < pos.count; i++) {
        if (twin && pos.getX(i) < 0) continue;
        if (pos.getZ(i) > pos.getZ(rearmost) + 0.02 || Math.abs(pos.getX(i) - pos.getX(rearmost)) > 0.15) continue;
        tip.x += pos.getX(i);
        tip.y += pos.getY(i);
        tip.z += pos.getZ(i);
        outlet.push(i);
      }
      tip.divideScalar(outlet.length);
      const follow: { obj: THREE.Object3D; at: THREE.Vector3 }[] = [];
      const kind = tailpipeStyle(model.body, car.params.exhaust?.tip);
      if (kind) {
        // The outlet's radius, so the tailpipe fits over the factory pipe.
        let r = 0;
        for (let i = 0; i < pos.count; i++) {
          if (pos.getZ(i) > pos.getZ(rearmost) + 0.02 || Math.abs(pos.getX(i) - pos.getX(rearmost)) > 0.15) continue;
          r = Math.max(r, Math.hypot(pos.getX(i) - tip.x, pos.getY(i) - tip.y));
        }
        // The straight end: the frontmost vertex still within the outlet's circle; and the whole part's front.
        let straight = tip.z;
        let front = tip.z;
        for (let i = 0; i < pos.count; i++) {
          if (Math.hypot(pos.getX(i) - tip.x, pos.getY(i) - tip.y) <= r + 0.005) straight = Math.max(straight, pos.getZ(i));
          front = Math.max(front, pos.getZ(i));
        }
        // Replace wide outlets (e.g. Ljung's twin pipes) including their recessed end caps.
        // Keep the vertices for dents and flame tracking, and bridge the gap to the silencer.
        // The Mesa's lowered tip also replaces the full straight pipe back to the silencer.
        const arashiTwins = model.body === 'arashiTurbo' && kind !== 'can';
        if (kind === 'slash') {
          // The last 20 mm only sample the top of the bevel. Use the actual cutout centre
          // and leave 13 mm below its -94 mm edge, with the upper lip just past the bumper.
          tip.set(-0.522, -0.1495, -1.968).sub(pipe.home);
        }
        let replaceTo = 0;
        if (arashiTwins || kind === 'slash') {
          // Keep the Arashi oval silencer or the Lens's dark casing, including its rounded corners.
          replaceTo = arashiTwins ? 0.32 : 0.10;
          const geometry = pipe.mesh.geometry;
          const mat = geometry.getAttribute('mat');
          const dark = data.materials.indexOf('dark');
          const onSilencer = (i: number) => arashiTwins ? pos.getZ(i) > 0 : mat.getX(i) === dark;
          const faces = geometry.getIndex()!.array;
          const keep: number[] = [];
          for (let i = 0; i < faces.length; i += 3) {
            const a = faces[i]!, b = faces[i + 1]!, c = faces[i + 2]!;
            if (onSilencer(a) && onSilencer(b) && onSilencer(c)) keep.push(a, b, c);
          }
          geometry.setIndex(keep);
        } else if (kind !== 'can' && (r >= 0.05 || kind === 'brushed' || model.body === 'henryTurbo4x4')) {
          replaceTo = replaceOutlet(pipe.mesh.geometry, outlet, tip, r);
        }
        // The can ends at the part's front once the pipe has moved in (below).
        const t = tailpipe(model.body, kind, r, kind === 'can' ? front - tip.z - TIP_OUT.can : straight - tip.z, this.dirt, replaceTo);
        // The can replaces the factory silencer and pipe; the part stays, hidden, to carry it and fall off with it.
        if (kind === 'can') pipe.mesh.geometry.setDrawRange(0, 0);
        if (arashiTwins) {
          // Rise from the oval silencer to the factory outlet height.
          t.rotation.x = Math.atan(0.13);
          tip.y -= TIP_OUT[kind] * Math.sin(t.rotation.x);
        }
        if (model.body === 'arashiTurbo' && kind === 'can') {
          // The lip is at -118 mm. Keep 13 mm above the 130 mm tip.
          tip.y -= 0.003;
          tip.z += 0.015;
        }
        // Align the Nami's 104 mm tip with the bumper cutout, leaving 13 mm above the tip.
        if (kind === 'can' && model.body === 'nami16') {
          tip.y -= 0.010;
          tip.z += 0.08;
        }
        // Leave 13 mm above the narrow tip at the Kaze's bumper lip (y = -174 mm).
        // The concentric can may overlap the hidden floor behind the cutout.
        if (kind === 'can' && model.body === 'kaze18r') {
          tip.y -= 0.0094;
          tip.z += 0.075;
        }
        // Centre the Sora tip under the -185 mm lip with 13 mm of air and the shoulder behind it.
        if (kind === 'can' && model.body === 'soraTurbo') {
          tip.x += 0.009;
          tip.y -= 0.0147;
          tip.z += 0.040;
        }
        // Mesa cutout at -249 mm, leaving 13 mm above the 100 mm outlet.
        if (model.body === 'henryTurbo4x4') tip.y -= 0.010;
        // Hoshi bumper lip at -108 mm: leave 13 mm above the 100 or 116 mm tip.
        if (model.body === 'hoshi4wd') {
          tip.y -= kind === 'can' ? 0.014 : 0.006;
          if (kind === 'can') {
            // Centre the can over the feed pipe at x = -540 mm, clear of the right rear tyre.
            tip.x += 0.05;
            tip.z += 0.015;
          }
        }
        t.position.copy(tip);
        // A child of the pipe, so it falls off with it.
        pipe.mesh.add(t);
        follow.push({ obj: t, at: t.position.clone() });
        // Keep the flame in one bore instead of the gap between them.
        const twin = twinTipRadius(model.body, kind);
        if (twin) tip.x += twin + HALF_TIP_GAP;
        // Compensate for the added tip length, preserving any model-specific offset.
        const out = TIP_OUT[kind];
        tip.z -= out;
        pipe.home.z += out;
        pipe.mesh.position.z += out;
      }
      // On the pipe too, so no flame comes out of thin air once it has fallen off.
      this.flameMesh = flameMesh();
      this.flameMesh.position.copy(tip);
      pipe.mesh.add(this.flameMesh);
      follow.push({ obj: this.flameMesh, at: this.flameMesh.position.clone() });
      tip.add(pipe.home);
      this.exhaust = { detail: pipe, tip, outlet, follow };
      // Always in the scene, dark between the bangs: adding a light rebuilds every shader.
      if (!this.dirt.showroom) this.group.add(this.flameLight);
    }
    if (!b.modelUnderbody) this.group.add(buildUnderbody(b, wheels, car.params.frontShare, !pipe && !b.hiddenExhaust));
    // Just behind the tail, so the body lies behind the light cone.
    // A pair of lights per tail light, in line with the lamp out at the corner.
    const tailLightY = (b.tailY[0] + b.tailY[1]) / 2;
    const tailLightX = (b.tailX + (b.tailOuterX ?? b.halfX)) / 2;
    [1, -1].forEach((s, i) => {
      const spot = this.tailLights[i]!;
      spot.position.set(s * tailLightX, tailLightY, b.tail - 0.25);
      spot.target.position.set(s * tailLightX, tailLightY - 3, b.tail - 2.2);
      const bumper = this.bumperLights[i]!;
      bumper.position.set(s * tailLightX, b.bumperY[1], b.tail - 0.6);
      bumper.target.position.set(s * tailLightX, b.bumperY[1], b.tail);
      if (!this.dirt.showroom) this.group.add(spot, spot.target, bumper, bumper.target);
    });
    if (car.params.lightBar) {
      this.lightBar = buildLightBar(model.body, this.barGlow);
      this.group.add(this.lightBar);
      this.removableAerial = this.parts.find((p) => p.mesh.name === REMOVABLE_AERIAL)?.mesh;
      if (car.lightMount === 'front') this.fitLightBar('front');
      else this.showLightBar(true);
    }
    for (let i = 0; i < 4; i++) {
      const w = modelWheel(built.wheel, car.params.wheels[i]!.mount[0] > 0, built.caliper, car.params.wheels[i]!.front, built.disc);
      // In the same light as the body, or they look sunlit on a car that stands in the trees' shade.
      w.traverse((o) => (o.receiveShadow = true));
      this.wheels.push(w);
    }
  }

  hasMudflap(wheel: number): boolean {
    const flap = this.mudflaps[wheel];
    return !!flap && !flap.loose;
  }

  /** The exhaust outlet in the world; false when the car has no visible pipe or the pipe has come off. */
  exhaustTip(out: THREE.Vector3): boolean {
    if (!this.exhaust || this.exhaust.detail.loose) return false;
    out.copy(this.exhaust.tip).applyQuaternion(this.car.quat).add(this.car.pos);
    return true;
  }

  /** A flame of `size` 0–1 out of the tailpipe, for an exhaust bang (Sound.flame); only its light once the pipe has come off. */
  flame(size: number) {
    if (!this.exhaust) return;
    this.flameTime = this.flameLeft = 0.04 + Math.random() * 0.05;
    this.flameSize = size;
  }

  addTo(scene: THREE.Object3D) {
    scene.add(this.group, this.fallen);
    this.wheels.forEach((w) => scene.add(w));
  }

  /**
   * Frees the geometry and materials this car built, which three.js otherwise keeps (and their compiled shader state)
   * for as long as the page lives, and gives back its decal texture. The shared materials and the rim texture stay.
   */
  dispose() {
    const free = (o: THREE.Object3D) =>
      o.traverse((x) => {
        if (!(x instanceof THREE.Mesh || x instanceof THREE.Line)) return;
        x.geometry.dispose();
        for (const m of [x.material].flat()) if (!SHARED.has(m)) m.dispose();
      });
    free(this.group);
    for (const b of this.bumpers) if (b.debris) free(b.debris.mesh);
    this.wheels.forEach(free);
    // A detail that has fallen off lies in `fallen`, outside the group.
    this.details.forEach((d) => free(d.mesh));
    if (this.decals) releaseDecals(this.decals);
    if (this.carbonDecals) releaseDecals(this.carbonDecals);
    this.decals = this.carbonDecals = null;
    this.rain.wipers.map.dispose();
    this.glass?.tex.dispose();
    this.glass = null;
  }

  /**
   * `fall` = false when the damage is recreated (dentFrom): loose details are then just missing, they don't fall.
   * `detach` = false when dentFrom knows which are gone.
   */
  applyDamage(events: DamageEvent[], fall = true, detach = true) {
    if (events.length === 0) return;
    if (fall && this.car.lightBarDamage === 1) this.shedLights();
    for (const e of events) {
      this.record(e);
      if (e.kind === 'object') this.lastHit = e.local.clone();
      const amount = Math.min(MAX_HIT, e.impulse * DENT_PER_NS);
      const radius = e.kind === 'ground' ? 0.5 : 0.75;
      let panelDent: PanelDent | undefined;
      if (e.kind === 'object') {
        const front = FRONTS[this.model.body], rear = REARS[this.model.body];
        if (e.local.z > front.hitFrom && e.normal.z < -0.45) panelDent = front.dent(e.local, e.normal);
        if (e.local.z < rear.hitFrom && e.normal.z > 0.45) panelDent = rear.dent(e.local, e.normal);
      }
      for (const part of this.parts) if (!part.detached) part.dent(e.local, e.normal, amount, radius, panelDent);
      for (const d of this.details) {
        // Keep tracking the mounts for a replacement headlamp even after the old one falls off.
        if (d.part.detached || d.loose && !d.mesh.name.startsWith('headlight')) continue;
        d.part.dent(e.local, e.normal, amount, radius, panelDent);
        if (d.loose) continue;
        // The mud flap sits at the body's lower edge: measure only sideways and lengthways.
        const d2 = d.flap ? (d.home.x - e.local.x) ** 2 + (d.home.z - e.local.z) ** 2 : d.home.distanceToSquared(e.local);
        d.dent += amount * Math.exp(-d2 / (radius * radius));
        if (detach && d.dent > detachAt(d)) this.detach(d, fall);
      }
    }
    // A scrape along a body already dented to its limit moves next to nothing, well within the panels' margin to the cage.
    if (this.parts.some((p) => p.moved > 0.001)) {
      holdUp([...this.parts, ...this.details.filter((d) => !d.loose).map((d) => d.part)]);
      for (const p of this.parts) p.moved = 0;
    }
    for (const part of this.parts) if (!part.detached) part.commit(UNSEEN);
    for (const d of this.details) if (!d.loose && !d.part.detached) d.part.commit(UNSEEN);
    if (detach) for (const b of this.bumpers) if (b.mounts.gone && !b.debris) this.dropBumper(b, fall);
    this.followOutlet();
  }

  /** Moves the tailpipe and flame with the dented outlet of the pipe they hang on, so they stay on its end. */
  private followOutlet() {
    if (!this.exhaust) return;
    const { detail, outlet, follow } = this.exhaust;
    const g = detail.mesh.geometry;
    const pos = g.getAttribute('position');
    const rest = g.getAttribute('rest');
    const off = new THREE.Vector3();
    for (const i of outlet) off.add({ x: pos.getX(i) - rest.getX(i), y: pos.getY(i) - rest.getY(i), z: pos.getZ(i) - rest.getZ(i) });
    off.divideScalar(outlet.length);
    for (const f of follow) f.obj.position.copy(f.at).add(off);
  }

  /**
   * Keeps a hit for hitLog(), merged with earlier ones at the same place in the same direction. Dents add up and
   * stop at MAX_DENT however they are split, so a merged hit dents the same as its parts as long as each part's
   * own cap is kept: each counts at most MAX_HIT's impulse.
   */
  private record(e: DamageEvent) {
    const r = (v: number, step: number) => Math.round(v / step) * step;
    const at = [r(e.local.x, 0.1), r(e.local.y, 0.1), r(e.local.z, 0.1), r(e.normal.x, 0.2), r(e.normal.y, 0.2), r(e.normal.z, 0.2)];
    const ground = e.kind === 'ground' ? 1 : 0;
    const key = `${at.join()},${ground}`;
    const hit = this.recorded.get(key) ?? [...at.map((v) => Math.round(v * 10) / 10), 0, ground];
    const impulse = Math.min(e.impulse, MAX_HIT / DENT_PER_NS);
    for (const b of this.bumpers) b.mounts.hit(hit, impulse);
    hit[6]! += impulse;
    this.recorded.set(key, hit);
  }

  /** The hits the dents were made by, merged (record), to draw the same dents again with dentFrom. */
  hitLog(): number[][] {
    return [...this.recorded.values()].map((h) => [...h.slice(0, 6), Math.round(h[6]!), h[7]!]);
  }

  /** Preserve both the severity and the location of each crack across a service stop. */
  glassDamage(): number[][] | undefined {
    if (!this.car.glass.some(d => d > 0)) return undefined;
    this.showGlass();
    return this.cracks.map(c => c.value.toArray());
  }

  /** Keep the service bill independent of rounded hit replays. */
  bumperClips(): [number, number] | undefined {
    const counts: [number, number] = [0, 0];
    for (const { mounts, debris } of this.bumpers) {
      if (!debris && !mounts.gone) counts[mounts.end === 1 ? 0 : 1] = mounts.broken;
    }
    return counts.some(Boolean) ? counts : undefined;
  }

  /** The names of the details that have come off. */
  lost(): string[] {
    return this.details.filter((d) => d.loose).map((d) => d.mesh.name)
      .concat(this.bumpers.filter(b => b.debris).map(b => b.cover.mesh.name));
  }

  /** Spin about the cover itself, carrying any plate and lamps still clipped to it. */
  private dropBumper(b: Bumper, fall: boolean) {
    const mesh = new THREE.Group();
    const points = b.cover.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const centre = new THREE.Box3().setFromBufferAttribute(points).getCenter(new THREE.Vector3());
    const contacts: THREE.Vector3[] = [];
    for (let i = 0; i < points.count; i += Math.ceil(points.count / 128)) {
      contacts.push(new THREE.Vector3().fromBufferAttribute(points, i).sub(centre));
    }
    for (const p of [...this.parts, ...this.details.filter(d => !d.loose).map(d => d.part)]) {
      if (p.mounts !== b.mounts) continue;
      p.detached = true;
      p.mesh.position.sub(centre);
      mesh.add(p.mesh);
    }
    const { quat, pos, vel } = this.car;
    const end = b.mounts.end;
    mesh.position.copy(centre).applyQuaternion(quat).add(pos);
    mesh.quaternion.copy(quat);
    mesh.visible = fall && !!this.group.parent;
    this.fallen.add(mesh);
    b.backing ??= bumperBacking(b.mounts);
    b.backing.visible = true;
    this.group.add(b.backing);
    b.debris = { mesh, contacts, vel: new THREE.Vector3(0, 0.6, end * 2.4).applyQuaternion(quat).add(vel),
      spin: new THREE.Vector3(end * 2.8, 1.4, 0.3) };
  }

  private detach(d: Detail, fall: boolean) {
    d.part.commit();
    d.loose = true;
    if (!fall || !this.group.parent) {
      d.mesh.visible = false;
      return;
    }
    this.group.updateMatrixWorld();
    d.mesh.applyMatrix4(this.group.matrixWorld);
    this.fallen.add(d.mesh);
    d.vel.copy(this.car.vel).add(new THREE.Vector3(Math.random() - 0.5, Math.random() + 0.5, Math.random() - 0.5));
    d.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(12);
  }

  /** Every dent smoothed out and every detail back on, but for those still `lost` (a repair not paid for). */
  repair(lost: string[] = []) {
    this.droppedLights?.mesh.removeFromParent();
    this.droppedLights = undefined;
    this.recorded.clear();
    for (const b of this.bumpers) {
      b.mounts.reset();
      if (b.backing) b.backing.visible = false;
      b.debris?.mesh.removeFromParent();
      b.debris = undefined;
    }
    for (const p of this.parts) if (p.detached) {
      p.detached = false;
      p.mesh.position.set(0, 0, 0);
      this.group.add(p.mesh);
    }
    for (const d of this.details) d.part.detached = false;
    for (const p of this.parts) p.reset();
    for (const d of this.details) {
      d.part.reset();
      if (!d.loose || !lost.includes(d.mesh.name)) this.reattach(d);
    }
    this.followOutlet();
  }

  /** Whether the car's wing has come off. */
  wingLost(): boolean {
    return this.details.some((d) => d.loose && /^(roof)?wing$/.test(d.mesh.name));
  }

  /** New headlights in a body that may still be dented. */
  refitHeadlights() {
    for (const d of this.details) if (d.mesh.name.startsWith('headlight')) this.reattach(d);
  }

  private reattach(d: Detail) {
    d.dent = 0;
    d.loose = false;
    d.mesh.visible = true;
    d.mesh.position.copy(d.home);
    d.mesh.quaternion.identity();
    if (d.part instanceof RigidPart) d.part.commit();
    this.detailGroup.add(d.mesh);
  }

  /**
   * Takes out the tail lights' glow on the ground and bumper, for a run without projected beams: three.js
   * shades every pixel of the scene for each light in it, lit or not.
   */
  dropTailGlow() {
    for (const l of [...this.tailLights, ...this.bumperLights]) this.group.remove(l, l.target);
  }

  /** Transfer the car's lamp positions and current power to the room's fixed set of lights. */
  projectRearLights(lights: THREE.SpotLight[]) {
    const sources = [...this.tailLights, ...this.bumperLights];
    lights.forEach((lamp, i) => {
      const source = sources[i]!;
      lamp.position.copy(source.position);
      lamp.target.position.copy(source.target.position);
      lamp.color.copy(source.color);
      lamp.intensity = source.intensity;
      lamp.distance = source.distance;
      lamp.angle = source.angle;
      lamp.penumbra = source.penumbra;
      lamp.decay = source.decay;
    });
  }

  private showLightBar(visible: boolean) {
    const front = this.car.lightMount === 'front';
    const mounted = visible && this.car.lightBarDamage < 1;
    if (this.lightBar) this.lightBar.visible = mounted && !front;
    if (this.frontLights) this.frontLights.visible = mounted && front;
    if (this.removableAerial) this.removableAerial.visible = !this.lightBar?.visible;
  }

  /** Select the physical kit. Switching power with L leaves it mounted. */
  fitLightBar(mode?: LightBarMode) {
    if (!this.lightBar) return;
    this.barChoice = mode === undefined ? undefined : mode !== 'off';
    this.car.lightMount = mode ?? 'roof';
    this.car.params.lightBar = mode !== 'off';
    if (mode === 'front' && !this.frontLights) {
      this.frontLights = buildFrontLights(this.model.body, new THREE.Color(this.model.paint), auxiliaryLens(this.barGlow, true));
      this.group.add(this.frontLights);
    }
    this.showLightBar(mode !== 'off');
  }

  /** Whether auxiliary lights are mounted (they may be broken). */
  get hasLightBar() {
    return !!this.lightBar && this.barChoice !== false;
  }

  get frontBeam() {
    return this.car.lightMount === 'front' ? FRONT_LIGHTS[this.model.body] : undefined;
  }

  private shedLights() {
    const bar = this.car.lightMount === 'front' ? this.frontLights : this.lightBar;
    if (!bar?.visible || this.droppedLights || !this.group.parent) return;
    // Rotate about the detached kit's own centre, not the car's origin.
    const copy = bar.clone();
    const mesh = new THREE.Group();
    mesh.position.copy(new THREE.Box3().setFromObject(copy).getCenter(new THREE.Vector3()));
    copy.position.sub(mesh.position);
    mesh.add(copy);
    this.group.updateMatrixWorld();
    mesh.applyMatrix4(this.group.matrixWorld);
    this.fallen.add(mesh);
    this.droppedLights = { mesh, vel: this.car.vel.clone().add(new THREE.Vector3(0, 1, 0)), spin: new THREE.Vector3(3, 1, 2) };
    this.showLightBar(false);
  }

  /** The auxiliary lights have a switch of their own (Car.auxiliaryIntensity). */
  setLamps(mode: LampMode, lamps: number[], braking: boolean, reversing = false, fog = false) {
    const on = mode !== false;
    const fallen = (name: string) => this.details.some((d) => d.loose && d.mesh.name === name);
    this.showLightBar(this.barChoice ?? true);
    this.barGlow.value = this.car.auxiliaryIntensity;
    this.stopGlow.value = braking ? 1 : 0;
    // Spill on the bumper, ground, smoke and dust is only needed with projected beams.
    ['_L', '_R'].forEach((tag, i) => {
      setFrontFeeds(this.feeds[i]!, this.model.body, mode, fog, lamps[i] ?? 0, tag, fallen);
      const loose = fallen('taillight' + tag);
      const reverse = reversing && !!this.reverseIn && !fallen(this.reverseIn + tag);
      this.reverseGlow[i]!.value = reverse ? 1 : 0;
      const tail = !on || loose ? 0 : braking ? 1.4 : 0.5;
      // The reversing lamp drowns the red on the ground behind the car.
      const white = on && reverse;
      this.tailLights[i]!.color.setHex(white ? 0xfff0d8 : 0xb00800);
      this.tailLights[i]!.intensity = white ? 0.7 : tail;
      this.bumperLights[i]!.intensity = tail * 0.8;
      this.tailGlow[i]!.value = on && !loose ? 1 : 0;
      this.brakeGlow[i]!.value = braking && !loose ? 1 : 0;
    });
  }

  /**
   * The dents again on a new mesh (the service tent, the next stage): from the hits that made them (hitLog()), or in
   * older saves without them from the damage numbers, with the same impulse that gave the number in Car.registerDamage.
   * `lost` are the details that had come off; without it (older saves) the redrawn dents decide.
   */
  dentFrom(d: DamageState, lost?: string[], hits?: number[][], glass?: number[][]) {
    // Merged hits have lost their order. Restore the first crack on each pane exactly.
    glass?.forEach((pane, i) => {
      this.cracks[i]!.value.fromArray(pane);
      this.glassSeen[i] = this.car.glass[i] = pane[3]!;
    });
    const events: DamageEvent[] = [];
    if (hits) {
      for (const [x, y, z, nx, ny, nz, impulse, ground] of hits) {
        const local = new THREE.Vector3(x, y, z);
        const normal = new THREE.Vector3(nx, ny, nz).normalize();
        // A merged hit in parts of at most MAX_HIT, as it was made (record).
        for (let left = impulse!; left > 0; left -= MAX_HIT / DENT_PER_NS) {
          events.push({ local, normal, impulse: Math.min(left, MAX_HIT / DENT_PER_NS), kind: ground ? 'ground' : 'object' });
        }
      }
    } else {
      for (const zone of Object.keys(this.hits) as (keyof DamageState)[]) {
        if (d[zone] <= 0) continue;
        const hits = this.hits[zone];
        const impulse = (d[zone] * this.car.params.mass * 14) / hits.length;
        for (const [x, y, z, nx, ny, nz] of hits) {
          events.push({ local: new THREE.Vector3(x, y, z), normal: new THREE.Vector3(nx, ny, nz), impulse, kind: 'object' });
        }
      }
    }
    this.applyDamage(events, false, !lost);
    if (!lost) return;
    for (const detail of this.details) {
      if (lost.includes(detail.mesh.name)) this.detach(detail, false);
      // The made-up hits may exceed the limit on a detail that stayed on; the next scrape must not take it off.
      else detail.dent = Math.min(detail.dent, detachAt(detail) / 2);
    }
    for (const b of this.bumpers) if (lost.includes(b.cover.mesh.name)) this.dropBumper(b, false);
  }

  /** Shrinks the dents towards k; called every frame during a repair. */
  heal(k: number) {
    for (const p of this.parts) p.scale(k);
    for (const d of this.details) if (!d.loose || !(d.part instanceof RigidPart)) d.part.scale(k);
    this.followOutlet();
  }

  /** The ground fallen parts lie on, as it is drawn: the game adds the holes in the snowbanks (SnowDents). */
  groundAt = (x: number, z: number): number => this.car.world.heightAt(x, z);

  /** Loose detail: falls, bounces a little on the ground and slides to a standstill. */
  private fallStep(d: FallingPart, dt: number) {
    const m = d.mesh;
    d.vel.y -= 9.81 * dt;
    m.position.addScaledVector(d.vel, dt);
    m.rotateX(d.spin.x * dt).rotateY(d.spin.y * dt).rotateZ(d.spin.z * dt);
    let ground = this.groundAt(m.position.x, m.position.z) + 0.02;
    if (d.contacts) {
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(m.quaternion.clone().invert());
      let low = 0;
      for (const point of d.contacts) low = Math.min(low, point.dot(up));
      ground -= low;
    }
    if (m.position.y < ground) {
      m.position.y = ground;
      d.vel.set(d.vel.x * 0.6, Math.abs(d.vel.y) * 0.25, d.vel.z * 0.6);
      d.spin.multiplyScalar(0.6);
    }
  }

  /** Covers the car in `depth` of one surface's dirt (1 is about two thirds of its height), as if it had driven it (dev pages). */
  soil(depth: number, surface: SurfaceId, wet: boolean) {
    this.dirtDepth = depth;
    const kind = DIRT[wet ? 'wet' : 'dry'][surface];
    this.dirt.color.value.setHex(kind?.[1] ?? 0);
    this.dirt.dark.value = kind?.[2] ?? 1;
    this.spatterDepth.setScalar(0);
    this.depositSpatter(depth, surface !== 'snowbank');
  }

  /** Keep existing spots when a flap comes off. Only new spray changes. */
  private depositSpatter(add: number, shield: boolean) {
    this.dirt.level.value = 1 - Math.exp(-this.dirtDepth);
    for (let i = 0; i < 4; i++) {
      const depth = this.spatterDepth.getComponent(i) + add * (shield && this.hasMudflap(i) ? FLAP_SPRAY : 1);
      this.spatterDepth.setComponent(i, depth);
      this.dirt.spatter.value.setComponent(i, 1 - Math.exp(-depth));
    }
  }

  /** The road's dirt climbs up the body as the car drives, faster in the wet; a ford washes it off. */
  private gatherDirt(dt: number) {
    const car = this.car;
    const surface = car.wheels.find((w) => w.contact)?.surface;
    if (!surface) return;
    const metres = car.vel.length() * dt;
    if (surface === 'water') {
      const wash = Math.exp(-metres / WASH);
      this.dirtDepth *= wash;
      this.spatterDepth.multiplyScalar(wash);
      this.depositSpatter(0, false);
      return;
    }
    const kind = DIRT[wetRoad(car.world.weather) ? 'wet' : 'dry'][surface];
    if (kind) {
      const add = metres * kind[0];
      // The colour is what was thrown up most: each surface's share of the dirt.
      if (add > 0) {
        const share = add / (this.dirtDepth + add);
        this.dirt.color.value.lerp(dirtColor.setHex(kind[1]), share);
        this.dirt.dark.value += ((kind[2] ?? 1) - this.dirt.dark.value) * share;
      }
      this.dirtDepth += add;
      this.depositSpatter(add, car.forwardSpeed > 0 && surface !== 'snowbank');
    }
  }

  /**
   * Shows Car.glass in the windows' cracks. A window's crack centre is the glass point nearest the last hit when it first
   * cracks, and stays there until it is repaired. shortcut: one centre a window; a second hit elsewhere widens the first's web.
   */
  private showGlass() {
    this.car.glass.forEach((damage, i) => {
      const seen = this.glassSeen[i]!;
      const uniformValue = this.cracks[i]!.value;
      if (damage > 0 && seen === 0) {
        const centre = this.nearestGlass(i + 1, this.lastHit);
        if (centre) uniformValue.set(centre.x, centre.y, centre.z, 0);
      }
      uniformValue.w = damage;
      this.glassSeen[i] = damage;
    });
  }

  /** The glass vertex of window `pane` (1–4) in the undented body nearest `to`, or the window's middle without a hit. */
  private nearestGlass(pane: number, to?: THREE.Vector3): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let bestD = Infinity;
    const sum = new THREE.Vector3();
    let count = 0;
    const v = new THREE.Vector3();
    for (const part of this.parts) {
      const g = part.mesh.geometry;
      const labels = g.getAttribute('pane');
      const rest = g.getAttribute('rest');
      if (!labels) continue;
      for (let i = 0; i < labels.count; i++) {
        if (labels.getX(i) !== pane) continue;
        v.fromBufferAttribute(rest, i);
        sum.add(v);
        count++;
        const dist = to ? v.distanceToSquared(to) : 0;
        if (dist < bestD) {
          bestD = dist;
          best = (best ?? new THREE.Vector3()).copy(v);
        }
      }
    }
    return to || !count ? best : best?.copy(sum.divideScalar(count)) ?? null;
  }

  /** A test scene can supply its own clock for slow motion and stills. */
  update(frameDt?: number) {
    const car = this.car;
    const now = performance.now();
    const dt = frameDt ?? Math.min(0.05, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    for (const b of this.bumpers) if (b.debris?.mesh.visible) this.fallStep(b.debris, dt);
    if (this.droppedLights) this.fallStep(this.droppedLights, dt);
    for (const d of this.details) if (d.loose && d.mesh.visible) this.fallStep(d, dt);
    // Drawn in the first frame too, behind its lamp: its shaders are built then, not when the first lamp falls off.
    for (const d of this.details) if (d.socket) d.socket.visible = d.loose || !this.drawn;
    this.drawn = true;
    if (this.flameMesh && this.exhaust) {
      const { detail, tip } = this.exhaust;
      this.flameLeft -= dt;
      const burning = this.flameLeft > 0;
      this.flameMesh.visible = burning && !detail.loose;
      this.flameLight.intensity = 0;
      if (burning) {
        // Flickers as it shrinks back into the pipe: up to ~80 cm long and 36 cm wide at full size.
        const k = this.flameLeft / this.flameTime;
        const w = 0.36 * this.flameSize * (0.5 + 0.5 * k);
        const length = 0.8 * this.flameSize * Math.sqrt(k) * (0.7 + 0.3 * Math.random());
        this.flameMesh.scale.set(w, w, length);
        this.flameLight.intensity = 3 * length;
        const rearAxle = car.params.wheels.find((wheel) => !wheel.front)!.mount[2];
        this.flameLight.position.set(tip.x, tip.y, detail.loose ? rearAxle : tip.z - length / 2);
      }
    }
    this.showGlass();
    this.gatherDirt(dt);
    if (this.wiperDetail?.loose) this.rain.wipers.stop();
    else {
      // More water hits the screen at speed, even at a steady rainfall.
      const wind = THREE.MathUtils.smoothstep(car.forwardSpeed, 5, 38);
      this.rain.wipers.update(dt, raining.value * this.rain.drops.value.y * (1 + 0.45 * wind));
    }
    if (raining.value) this.rain.update(dt, car.forwardSpeed);
    this.group.position.copy(car.pos);
    this.group.quaternion.copy(car.quat);
    car.wheels.forEach((w, i) => {
      const m = this.wheels[i]!;
      m.position.copy(w.centerW);
      this.qSteer.setFromAxisAngle(this.yAxis, w.steer);
      this.qSpin.setFromAxisAngle(this.xAxis, w.spin);
      m.quaternion.copy(car.quat).multiply(this.qSteer);
      m.children[0]!.quaternion.copy(this.qSpin); // only the wheel spins: a caliper beside it stands still
    });
  }
}
