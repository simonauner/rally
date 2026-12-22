import * as THREE from 'three/webgpu';
import { Fn, If, abs, attribute, cameraPosition, color, float, frontFacing, fwidth, length, luminance, max, min, mix, modelWorldMatrix, modelWorldMatrixInverse, mx_noise_float, mx_worley_noise_vec2, normalLocal, normalView, normalWorld, positionLocal, positionPrevious, positionViewDirection, positionWorld, reflectVector, select, smoothstep, step, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { LAMP_BROKEN, type Car, type DamageState } from '../physics/car';
import type { DamageEvent } from '../physics/collision';
import type { SurfaceId } from '../physics/surfaces';
import type { CarModel, WheelDef } from '../physics/params';
import { rng } from '../physics/rng';
import { tierOf } from '../career/career';
import { bodyDecals, decalTexture, releaseDecals, roofDecals, startNumber } from './decals';
import type { BodyShape, Range } from './bodies/shape';
import { kvarn240 } from './bodies/kvarn240';
import { kvarn240Turbo } from './bodies/kvarn240Turbo';
import { henryTurbo4x4 } from './bodies/henryTurbo4x4';
import { soraTurbo } from './bodies/soraTurbo';
import { ljung1600 } from './bodies/ljung1600';
import { corbeauGt } from './bodies/corbeauGt';
import { nami16 } from './bodies/nami16';
import { kaze18r } from './bodies/kaze18r';
import { brenner5t } from './bodies/brenner5t';
import { volpeTurbo } from './bodies/volpeTurbo';
import { hoshi4wd } from './bodies/hoshi4wd';
import { corbeauRally } from './bodies/corbeauRally';
import { soraRally } from './bodies/soraRally';
import { henryHatch } from './bodies/henryHatch';
import { arashiTurbo } from './bodies/arashiTurbo';
import { bayern3 } from './bodies/bayern3';
import { partGeometry, shade, type ModelData } from './models/model';
import { worn } from './variants';
import { bakedShade } from './realLook';
import { ambientLevel, lampTint, mirroredRoundCar, schlick, sunDirection, ungraded } from './lighting';
import { sunColor, sunStrength } from './sunRays';
import { slush, wetness } from './weather';


/** The dark cabin behind the windows; their light comes from what they mirror (GlazedMaterial). */
const GLASS = new THREE.Color(0x141a1e);
const DARK = new THREE.Color(0x3a3a3a);
const BLACK = new THREE.Color(0x1b1b1b);
/** The inside of the body's shell, seen through a gap between two panels. */
const INSIDE = new THREE.Color(0x0c0c0c);
/**
 * Dirt per surface, dry and in rain or thaw: how much of it each metre throws up (1 is about two thirds of its height,
 * so a few km of gravel and under a km of mud), its colour: pale dust off dry gravel, brown mud, grey slush, and how
 * much darker its spots are than the film (1 unless given; dry dust spots stay as pale as the film).
 */
const DIRT: Record<'dry' | 'wet', Partial<Record<SurfaceId, [perMetre: number, color: number, dark?: number]>>> = {
  dry: { gravel: [1 / 2500, 0xc4ae88, 0], mud: [1 / 700, 0x5a4130], snow: [1 / 3000, 0xe2e6e7], snowbank: [1 / 1200, 0xeef2f4] },
  wet: { gravel: [1 / 1000, 0x6e5a42], mud: [1 / 600, 0x4e3828], snow: [1 / 1200, 0x8d867a], snowbank: [1 / 800, 0x9a948a], asphalt: [1 / 6000, 0x5b5a55] },
};
/** A ford washes the dirt off over about this many metres. */
const WASH = 15;
const dirtColor = new THREE.Color();
const CHROME = new THREE.Color(0xb9bec2);
const AMBER = new THREE.Color(0xe8902a);
const TAIL = new THREE.Color(0xa01818);
const REVERSE = new THREE.Color(0xd9d4cc);
const PLATE = new THREE.Color(0xeeeeea);


function hash(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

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
const MAX_DENT = 0.15;
/** Dent strength varies smoothly over the panel in cells of this size, so it gets uneven but coarse. */
const DENT_CELL = 0.35;

/** A body part whose vertices can move when the car is damaged. */
class DeformablePart {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private orig: Float32Array;
  private disp: Float32Array;
  /** Dent strength per vertex, from smooth spatial noise: vertices at the same position (at a colour edge) get the same. */
  private noise: Float32Array;

  /** `side` (0..1) scales dents from hits straight from the side: a stiffer long side. `at` is the part's origin in the car. */
  constructor(
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    private side = 1,
    private at = new THREE.Vector3(),
  ) {
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.pos = geo.getAttribute('position') as THREE.BufferAttribute;
    this.orig = new Float32Array(this.pos.array as Float32Array);
    this.disp = new Float32Array(this.orig.length);
    const o = this.orig;
    this.noise = new Float32Array(this.pos.count);
    for (let i = 0; i < this.pos.count; i++) this.noise[i] = valueNoise(o[i * 3]! + at.x, o[i * 3 + 1]! + at.y, o[i * 3 + 2]! + at.z, DENT_CELL);
  }

  dent(local: THREE.Vector3, dir: THREE.Vector3, amount: number, radius: number) {
    const r2 = radius * radius;
    amount *= 1 + (this.side - 1) * Math.abs(dir.x);
    for (let i = 0; i < this.pos.count; i++) {
      // Distance from the undamaged surface, so repeated hits deepen the same dent instead of creeping inward.
      const dx = this.orig[i * 3]! + this.at.x - local.x;
      const dy = this.orig[i * 3 + 1]! + this.at.y - local.y;
      const dz = this.orig[i * 3 + 2]! + this.at.z - local.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2 * 5) continue;
      const k = amount * Math.exp(-d2 / r2) * (0.7 + 0.6 * this.noise[i]!);
      let x = this.disp[i * 3]! + dir.x * k;
      let y = this.disp[i * 3 + 1]! + dir.y * k;
      let z = this.disp[i * 3 + 2]! + dir.z * k;
      const len = Math.hypot(x, y, z);
      if (len > MAX_DENT) {
        const s = MAX_DENT / len;
        x *= s;
        y *= s;
        z *= s;
      }
      this.disp[i * 3] = x;
      this.disp[i * 3 + 1] = y;
      this.disp[i * 3 + 2] = z;
    }
  }

  commit() {
    const a = this.pos.array as Float32Array;
    for (let i = 0; i < a.length; i++) a[i] = this.orig[i]! + this.disp[i]!;
    this.pos.needsUpdate = true;
    shade(this.mesh.geometry);
  }

  reset() {
    this.disp.fill(0);
    this.commit();
  }

  /** Shrinks the dents towards k (0 = intact), for a visible repair. */
  scale(k: number) {
    for (let i = 0; i < this.disp.length; i++) this.disp[i]! *= k;
    this.commit();
  }
}

/**
 * A layer's position `metres` out from the surface it lies on. Last frame's position moves out with it: three takes that
 * from the bare geometry, so the gathering over frames (realLook.ts) would see the layer moving out in every frame and shake it.
 */
const pushedOut = (metres: number) =>
  Fn(() => {
    const out = normalLocal.mul(metres);
    positionPrevious.assign(positionPrevious.add(out));
    return positionLocal.add(out);
  })();

/**
 * The shut lines round a panel: its open edges, as lines on the panel's own vertices so they follow its dents.
 * Vertices at the same spot (a colour edge inside the panel) count as one, so only the panel's outer edges are left.
 * None along what is `black` (its index in the model's materials): a line in a light paint's colour shows on it as a scratch.
 */
function shutLines(geo: THREE.BufferGeometry, paint: THREE.Color, black: number): THREE.LineSegments {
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
  lines.setAttribute('position', pos);
  lines.setAttribute('normal', geo.getAttribute('normal'));
  lines.setIndex([...edges.values()].filter((e) => e.n === 1 && mat.getX(e.a) !== black).flatMap((e) => [e.a, e.b]));
  const ink = new THREE.LineBasicNodeMaterial();
  ink.colorNode = color(paint.clone().multiplyScalar(0.3)).mul(ambientLevel);
  // 2 mm out from the panel, so the line doesn't flicker into the paint.
  ink.positionNode = pushedOut(0.002);
  const line = new THREE.LineSegments(lines, ink);
  line.frustumCulled = false;
  return line;
}

const BODIES: Record<CarModel['body'], BodyShape> = {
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
const MODELS: Partial<Record<CarModel['body'], ModelData>> = {};
const loading: Partial<Record<CarModel['body'], Promise<void>>> = {};

/** True when the car's Blender model is fetched. */
export function carModelReady(model: CarModel): boolean {
  return !!MODELS[model.body];
}

/** Fetches the car's Blender model; must be done before its CarMesh is built. */
export function loadCarModel(model: CarModel): Promise<void> {
  if (MODELS[model.body]) return Promise.resolve();
  return (loading[model.body] ??= MODEL_LOADERS[model.body]().then(
    (data) => void (MODELS[model.body] = data),
    (e: unknown) => {
      delete loading[model.body]; // The next attempt fetches again, e.g. after a network error.
      throw e;
    },
  ));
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
  reflector: TAIL, // the part of a tail lamp's red lens that is not lit: the red of the part that is
  smoked: new THREE.Color(0x331717), // a smoked tail lamp's lens round its lit field
  smoked_reverse: new THREE.Color(0x3a302e), // the reversing lamp behind a smoked lens
  tinted: new THREE.Color(0xe0bcb8), // a clear lens tinted faintly red, such as an indicator's in a red tail lamp
  plate: PLATE,
  gold: new THREE.Color(0xc9a243),
  rubber: new THREE.Color(0x242424),
  white: new THREE.Color(0xf2f2ee),
  red: new THREE.Color(0xc8141c), // a red trim line that is not a lamp, such as the stripe in a bumper
};

/** A car's material whose windows (`glass`) mirror what is round the car, and its `paint` more faintly; `coat` is how much of the gloss the dirt has left (0–1). */
class GlazedMaterial extends THREE.MeshToonNodeMaterial {
  /** How much (0–1) the colour is kept from the picture's grade, so a lit brake light is as orange in rain or at night as on a clear day. */
  pure?: THREE.Node<'float'>;
  /** The occlusion baked into the model (0–1, 1 open), which darkens the whole colour where the surface is shut in: a gap, a lamp's opening, an arch. */
  occlusion?: THREE.Node<'float'>;
  /** How much (0–1) of its colour is what it mirrors: a clear headlamp's silvered reflectors. */
  silver?: THREE.Node<'float'>;
  /** The light that comes out through clear windows (cabinSeen); without it they are dark. */
  seen?: THREE.Node<'vec3'>;

  constructor(private readonly glass: THREE.Node<'bool'>, private readonly paint: THREE.Node<'bool'>, public coat: THREE.Node<'float'>) {
    super();
    // A panel is a skin with no thickness: without its inside, a gap between two panels shows the road through the far
    // side of the car. Its shadow is cast as before.
    this.side = THREE.DoubleSide;
    this.shadowSide = THREE.BackSide;
  }

  // Not emissive, which would make the windows bloom like the lamps.
  override setupOutput(builder: THREE.NodeBuilder, outputNode: THREE.Node<'vec4'>) {
    // Rain (not thaw, when nothing falls) lays a film of water on it: half the gloss back where dirt had taken it
    // (gloss). The rain's sky light is turned down to keep the forest dark, but the paint mirrors the sky at full
    // strength: without more of that light in its own colour, white looks silver.
    const rain = wetness.sub(slush);
    const coloured = outputNode.rgb.mul(select(this.paint, mix(1, 1.6, rain), 1));
    const under = this.seen ? coloured.add(select(this.glass, this.seen.mul(this.coat), vec3(0))) : coloured;
    const outside = this.gloss(under, rain);
    if (this.occlusion) bakedShade.assign(1);
    const shaded = super.setupOutput(builder, vec4(mix(color(INSIDE), this.occlusion ? outside.mul(this.occlusion) : outside, float(frontFacing)), outputNode.a)) as THREE.Node<'vec4'>;
    return this.pure ? vec4(mix(shaded.rgb, ungraded(shaded.rgb), this.pure), shaded.a) : shaded;
  }
  /**
   * The gloss on the colour `under`: what the surface mirrors (lighting.ts' mirroredRoundCar) by how steeply
   * it is seen, glass more than lacquer and a film of rain in between, and the sun's own glare in it.
   */
  private gloss(under: THREE.Node<'vec3'>, rain: THREE.Node<'float'>): THREE.Node<'vec3'> {
    // A clear coat shows far more of what is round the car than bare lacquer would, also looking straight at it.
    const lacquer = mix(schlick(0.2), schlick(0.26), rain).mul(mix(0.85, 1, rain)).mul(this.coat.add(rain).div(rain.add(1)));
    const coated = select(this.glass, schlick(this.seen ? 0.14 : 0.3), select(this.paint, lacquer, 0));
    const amount = this.silver ? max(coated, this.silver) : coated;
    const toSun = reflectVector.dot(sunDirection).max(0);
    // A small hard glint and a wider soft one, as a clear coat over a rougher paint gives.
    const glare = sunColor.mul(sunStrength).mul(toSun.pow(900).mul(6).add(toSun.pow(60).mul(0.35)));
    // Glass mirrors sharply; a rally car's lacquer, scratched and dusty, a little out of focus.
    const round = mirroredRoundCar(reflectVector, select(this.glass, this.seen ? 1 : 0, 2.5));
    // In a reflector the light has bounced about between silvered walls, which evens the sky's blue out to grey.
    const seen = this.silver ? mix(round, vec3(luminance(round)), select(this.silver.greaterThan(0), 0.6, 0)) : round;
    const mirrored = seen.add(glare).mul(amount);
    return under.mul(amount.oneMinus()).add(mirrored);
  }
}

/**
 * The light that comes out through a window at `p` (car coordinates): the line of sight is followed through the cabin,
 * a box between the belt line and the roof, to the seats, the inside of a door or the roof, or out through a window
 * on the other side, where what stands there shows through two tinted panes.
 */
function cabinSeen(p: THREE.Node<'vec3'>, b: BodyShape, cabin: NonNullable<BodyShape['cabin']>): THREE.Node<'vec3'> {
  const way = p.sub(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz).normalize();
  // Never quite along an axis: the line is divided by it.
  const d = way.add(1e-5);
  /** How far along the line it leaves a box with the middle `c` and half its size `h` (m). */
  const leaves = (c: [number, number, number], h: [number, number, number]) => {
    const far = max(vec3(...c).sub(vec3(...h)).sub(p).div(d), vec3(...c).add(vec3(...h)).sub(p).div(d));
    return min(far.x, min(far.y, far.z));
  };
  /** Whether the line goes through a cushion with the middle `c`, half its size `h` and corners rounded by `r` (m) seen from the front: 0 to 1, soft at its rim. */
  const meets = (c: [number, number, number], h: [number, number, number], r: number) => {
    const [near, far] = [c[2] - h[2], c[2] + h[2]].map((z) => float(z).sub(p.z).div(d.z)) as [THREE.Node<'float'>, THREE.Node<'float'>];
    // At its front, at its back and where the line comes nearest its middle between them.
    return [near, far, float(c[0]).sub(p.x).div(d.x).clamp(min(near, far), max(near, far))]
      .map((at) => {
        const off = p.xy.add(d.xy.mul(at)).sub(vec2(c[0], c[1])).abs().sub(vec2(h[0] - r, h[1] - r)).max(0);
        return smoothstep(r, r - 0.015, off.length()).mul(step(0, at));
      })
      .reduce((most, one) => max(most, one));
  };
  const [front, back] = [(b.screen[0] + b.screen[1]) / 2, (b.backlight[0] + b.backlight[1]) / 2];
  const out = p.add(d.mul(leaves([0, (b.belt + b.roof) / 2 - 0.3, (front + back) / 2], [cabin.x, (b.roof - b.belt) / 2 + 0.3, (front - back) / 2]).max(0)));
  // Out through the glass: over the belt line, under the roof's edge, and at the side clear of the posts.
  const aside = smoothstep(cabin.x - 0.02, cabin.x - 0.01, abs(out.x));
  const post = smoothstep(0.035, 0.05, abs(out.z.sub(cabin.pillar))).mul(smoothstep(front - 0.1, front - 0.14, out.z)).mul(smoothstep(back + 0.1, back + 0.14, out.z));
  const corner = smoothstep(cabin.x - 0.06, cabin.x - 0.09, abs(out.x));
  const open = smoothstep(b.belt + 0.01, b.belt + 0.03, out.y).mul(smoothstep(b.roof - 0.05, b.roof - 0.07, out.y)).mul(mix(corner, post, aside));
  const bench = meets([0, b.belt - 0.22, cabin.bench], [0.62, 0.25, 0.08], 0.08);
  // A broad back with square shoulders and a low, wide headrest on its post: round ones look like a pair of ears.
  const seats = [-1, 1].flatMap((at) => [
    meets([at * 0.34, b.belt - 0.24, cabin.seat], [0.24, 0.3, 0.07], 0.09),
    meets([at * 0.34, b.belt + 0.07, cabin.seat - 0.02], [0.05, 0.05, 0.02], 0.02),
    meets([at * 0.34, b.belt + 0.14, cabin.seat - 0.02], [0.125, 0.055, 0.04], 0.035),
  ]).reduce((most, one) => max(most, one));
  const seat = max(bench, seats);
  // Not straight up, where the treeline's direction would be a vector of no length, which WebGPU refuses.
  const sky = mirroredRoundCar(vec3(0.1, 0.99, 0), float(5));
  // The cloth of the seats is a little lighter than the doors' insides and the floor, all lit from the windows, and the
  // bench under the rear window the lightest. Whichever stands nearer hides the other.
  const cloth = select(d.z.greaterThan(0), mix(mix(0.05, 0.08, seats), 0.12, bench), mix(mix(0.05, 0.12, bench), 0.08, seats));
  const inside = sky.mul(cloth);
  const beyond = mirroredRoundCar(modelWorldMatrix.mul(vec4(way, 0)).xyz.normalize(), float(1)).mul(vec3(0.5, 0.56, 0.53));
  return mix(inside, beyond, open.mul(seat.oneMinus()));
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
function litLamp([core, glow, edge]: typeof HEADLIGHT, tint: THREE.Node<'vec3'> = vec3(1), bowlLit = false) {
  const out = offMiddle();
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
  const rain = wetness.sub(slush);
  // Drops of rain bead on it, each a small lens that shows the surroundings more strongly.
  const beads = smoothstep(0.45, 0.6, mx_noise_float(positionLocal.mul(420))).mul(rain);
  const reflected = schlick(0.15).mul(mix(1, 1.4, rain)).add(beads.mul(0.3)).min(1);
  const toSun = reflectVector.dot(sunDirection).max(0);
  const glare = sunColor.mul(sunStrength).mul(toSun.pow(900).mul(6).add(toSun.pow(60).mul(0.35)));
  COVER.colorNode = mirroredRoundCar(reflectVector, float(0)).mul(reflected).add(glare);
  COVER.opacityNode = reflected;
}

/** The materials of a tail lamp that are glass, not its black housing. */
const REAR_GLASS = ['tail', 'reverse', 'smoked', 'smoked_reverse', 'tinted', 'amber', 'parking', 'fog', 'reflector'];

/**
 * The cover over the glass (the `glass` materials) of a lamp that faces `facing` (1 forward, -1 back), on the lamp's own
 * vertices so it follows its dents and comes off with it.
 */
function lensCover(g: THREE.BufferGeometry, data: ModelData, glass: string[], facing: 1 | -1): THREE.Mesh | null {
  const lamps = glass.map((name) => data.materials.indexOf(name));
  // A clear lens is drawn only as this cover, so it reaches further round the corner than the glass that is also drawn.
  const clear = glass.includes('lens');
  const mat = g.getAttribute('mat');
  const normal = g.getAttribute('normal');
  const index = g.getIndex()!;
  const faces: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (corners.every((i) => lamps.includes(mat.getX(i))) && corners.reduce((z, i) => z + normal.getZ(i), 0) * facing > (clear ? 0.6 : 1.5)) faces.push(...corners);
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
 * crack network (crackTexture) out to a reach that grows with the damage, white where it catches the light. A side window is
 * tempered: past a point it crazes into a grain of small cells, and past that the cells nearest its sill fall out, dark.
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
    veins = max(veins, select(side, 0, smoothstep(0.05, 0.54, inner).mul(smoothstep(0.4, 0.93, w)).mul(0.85)));
    const impact = smoothstep(0.03, 0.36, w).mul(influence);
    const rim = abs(normalView.z).oneMinus();
    const light = rim.mul(0.43).add(0.4);
    let white = vec3(0.7, 0.85, 0.86).mul(light) as THREE.Node<'vec3'>;
    let colour = base as unknown as THREE.Node<'vec3'>;
    // Crazed glass: a grain of small cells, their joints white.
    const craze = smoothstep(select(side, 0.17, 0.54), select(side, 0.66, 0.92), fracture);
    const cells = mx_worley_noise_vec2(plane.mul(select(side, 64, 38)).add(0.63));
    const joint = smoothstep(0.22, 0.04, cells.y.sub(cells.x));
    const sparkle = mx_noise_float(vec3(plane.mul(select(side, 64, 38)), 3)).add(0.5).clamp(0, 1);
    colour = mix(colour, vec3(0.07, 0.1, 0.11).add(white.mul(sparkle.mul(sparkle)).mul(0.57)), craze.mul(0.8));
    veins = max(veins, joint.mul(craze).mul(0.9));
    // Tempered fragments nearest the sill shake free first: dark cells where the glass is gone.
    const loss = select(side, smoothstep(0.73, 0.97, fracture.add(mx_noise_float(vec3(plane.mul(30), 7)).mul(0.18))), 0);
    colour = mix(colour, vec3(0.012, 0.017, 0.024), loss);
    veins = veins.mul(loss.oneMinus());
    white = white.mul(loss.oneMinus());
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
 * 'lens' (addLens): the headlamps, the reversing lamps and the heat in the middle of a brake light's glass.
 */
function modelMaterial(data: ModelData, paint: THREE.Color, dirt: Dirt, tail: THREE.Node<'float'>, painted: THREE.Node<'color'> = color(paint), face?: [string, THREE.Color], lit: { head?: FloatUniform; reverse?: FloatUniform; brake?: FloatUniform; warmth?: number; clear?: boolean } = {}) {
  const m = attribute('mat', 'float');
  const is = (name: string) => abs(m.sub(data.materials.indexOf(name))).lessThan(0.5);
  const colorOf = (name: string): THREE.Node<'color'> => {
    if (name === face?.[0]) return color(face[1]);
    if (name === 'paint') return painted;
    if (name === 'shade') return color(paint.clone().multiplyScalar(0.72));
    const c = PALETTE[name];
    if (!c) throw new Error(`Unknown material in the car model: ${name}`);
    return color(c);
  };
  const mat = new GlazedMaterial(is('glass'), is('paint'), dirt.level.mul(0.7).oneMinus());
  // Only a model exported with its occlusion baked in (blender/export.py `-- ao`) has the attribute, on every part.
  if (data.parts.every((part) => part.occ)) mat.occlusion = attribute('occ', 'float');
  mat.colorNode = data.materials.reduce<THREE.Node<'color'>>((acc, name) => select(is(name), colorOf(name), acc), color(BLACK));
  // A clear lens ('lens') is not drawn here at all: only its cover is (lensCover), so the lamp's innards show through it.
  if (data.materials.includes('lens')) {
    mat.opacityNode = select(is('lens'), 0, 1);
    mat.alphaTest = 0.5;
  }
  // A bright tail light burns out towards a hot orange-red in the middle, like an overexposed lamp at night.
  const tailCore = vec3(1, 0.3, 0.2).mul(max(tail.sub(2), 0).mul(0.2));
  // Orange over most of the glass and a deeper red along its edges, as a lit lamp looks on camera.
  const hot = (heat: FloatUniform) => {
    // 0 in the middle of the field and 1 at its edges, between an ellipse and the box round it.
    const middle = smoothstep(1, 0.1, offMiddle());
    // Without the dimmer edge the red is at its brightest over the whole glass, which flattens it to pink.
    return mix(color(TAIL).mul(-0.8), vec3(0.5, 0.2, 0), middle).mul(heat);
  };
  const tailLight = select(is('tail'), color(TAIL).mul(tail).add(tailCore).add(lit.brake ? hot(lit.brake) : vec3(0)), vec3(0));
  // Only braking takes `tail` over 1. In a lamp with a tail light of its own ('parking'), `tail` is the brake light alone.
  const redLight = data.materials.includes('parking') ? select(tail.greaterThan(1), tailLight, vec3(0)) : tailLight;
  mat.emissiveNode = select(is('parking'), color(TAIL).mul(tail.min(1)), redLight).mul(alongAxis());
  if (lit.brake) mat.pure = select(is('tail'), lit.brake, 0);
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
  if (mat.occlusion) mat.occlusion = max(mat.occlusion, select(is('tail').or(is('parking')), 1, 0));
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
 * separately and carry the decals, 'wheel' is the whole wheel (outside towards +x), 'disc' a brake disc of its own
 * that spins with it and 'caliper' the brake caliper that stands still beside it (modelWheel), 'rim'
 * only the rim (fitted in a tyre built in code) and the rest are loose details that fall
 * off. The auxiliary light pod ('pod…') only if `pod`, the bought wing ('roofwing') only if `wing`. A part named '<part>@<trim>' is only on the cars whose body
 * says that `trim`, where it takes the place of the plain '<part>' if the model has one. A part named '<part>+<id>'
 * is only on a car with that career part among `fitted`, where it takes the plain part's place too (worn()).
 */
function buildModel(data: ModelData, b: BodyShape, wheelZ: Range, paint: THREE.Color, lampGlow: LampGlow, tailGlow: FloatUniform, brakeGlow: LampGlow, stopGlow: FloatUniform, reverseGlow: LampGlow, decals: THREE.Texture, pod: boolean, wing: boolean, fitted: readonly string[], dirt: Dirt, cracks: GlassCracks, rims?: THREE.Color) {
  // Decals on the paint: the sides below the belt line, the hood, the boot lid and the roof.
  const p = attribute('rest', 'vec3');
  const side = abs(p.x).greaterThan(0.7).and(p.y.lessThan(b.belt));
  // The roof's top, down to where a curved roof's corners have dropped away under the outer sponsors' ends.
  const roof = p.y.greaterThan(b.roof - 0.08);
  const painted = roofDecals(bodyDecals(color(paint), p, side, b, decals, paint), p.x, p.z, roof, b, decals, paint);
  const panelMaterial = modelMaterial(data, paint, dirt, stopGlow.mul(BRAKE_GLOW), painted, undefined, { brake: stopGlow });
  // The lowest panel's bottom, set once the panels are built.
  const bottom = uniform(0);
  // The dirt over a colour at `q` in car coordinates, and how thick it is there (0 clean, 1 and up covered).
  const muddy = (clean: THREE.Node<'color'>, q: THREE.Node<'vec3'>): [THREE.Node<'color'>, THREE.Node<'float'>] => {
    // Up from the sills to the belt line, higher towards the back where the wheels throw most, and most behind the rear wheels.
    const rear = q.z.div(-b.tail).clamp(0, 1).mul(0.15).add(smoothstep(wheelZ[1], b.tail, q.z).mul(0.25));
    const soiled = soil(q, q.y.sub(bottom).div(bottom.negate().add(b.belt).mul(1.1)).sub(rear), dirt);
    const [blotches, specks] = spatter(q, b, wheelZ, dirt);
    const filmed = mix(clean, dirt.color, soiled);
    // The spots a shade darker than the film, not black: thicker mud of the same colour.
    return [color(mix(mix(filmed, dirt.color.mul(dirt.dark.mul(-0.25).add(1)), specks), dirt.color.mul(dirt.dark.mul(-0.15).add(1)), blotches)), soiled.mul(2).add(blotches).add(specks)];
  };
  const [panelDirt, thick] = muddy(panelMaterial.colorNode as THREE.Node<'color'>, p);
  panelMaterial.colorNode = cracked(panelDirt, p, cracks);
  // Even the thin film takes most of the gloss.
  panelMaterial.coat = panelMaterial.coat.mul(thick.oneMinus().max(0));
  if (b.cabin) panelMaterial.seen = cabinSeen(p, b, b.cabin);
  // The default shadow pass draws only back faces, which leaves holes in the shadow of a body that is an open outer
  // shell (a model without a floor or panel insides).
  panelMaterial.shadowSide = THREE.DoubleSide;
  const panels: DeformablePart[] = [];
  let rim: THREE.Mesh | undefined;
  const details = new THREE.Group();
  const bending: DeformablePart[] = [];
  let wheel: THREE.Mesh | null = null;
  let caliper: THREE.Mesh | undefined;
  let disc: THREE.Mesh | undefined;
  const own = new Set(data.parts.filter((part) => b.trim && part.name.endsWith('@' + b.trim)).map((part) => part.name.split('@')[0]));
  const variant = (part: ModelData['parts'][number]) => part.name.split('@')[0]!;
  const onCar = data.parts.filter((part) => (part.name.includes('@') ? part.name.endsWith('@' + b.trim) : !own.has(part.name)));
  const wears = worn(onCar.map(variant), fitted);
  for (const part of onCar) {
    if (!wears.has(variant(part))) continue;
    const name = variant(part).split('+')[0]!;
    if (name.startsWith('pod') && !pod) continue;
    if (name === 'roofwing' && !wing) continue;
    const g = partGeometry(part);
    if (name === 'rim') {
      // Flat faces: the rim's sharp edges shouldn't be rounded off by smooth normals.
      const flat = g.toNonIndexed();
      flat.computeVertexNormals();
      rim = new THREE.Mesh(flat, modelMaterial(data, paint, dirt, tailGlow, undefined, rims && [rimFace(data, g), rims]));
      rim.castShadow = true;
      continue;
    }
    if (name === 'body' || name.startsWith('body_')) {
      // Decals and dents are computed in car coordinates, so the panels have their origin at the car's.
      if (part.at.some((c) => c !== 0)) throw new Error(`${part.name}: the panel's origin must be at the car's origin`);
      addLens(g, data, ['tail'], -1); // a brake light in the body, such as one under the wing
      labelPanes(g, data.materials.indexOf('glass'));
      const panel = new DeformablePart(g, panelMaterial, PANEL_SIDE);
      if (name !== 'body') panel.mesh.add(shutLines(g, paint, data.materials.indexOf('black')));
      panels.push(panel);
      continue;
    }
    const side = part.at[0] > 0 ? 0 : 1;
    const front = /^(head|fog)light/.test(name);
    const rear = /^(taillight|reverse)/.test(name);
    if (front) addLens(g, data, ['lamp', 'reverse'], 1);
    if (rear) addLens(g, data, ['tail', ...CLEAR], -1);
    else if (!front) addLens(g, data, ['tail'], -1); // a brake light in a loose part, such as one in the wing
    const material = front || rear
      ? modelMaterial(data, paint, dirt, tailGlow, undefined, undefined, front ? { head: lampGlow[side], warmth: b.lampWarmth, clear: b.clearLamps } : { brake: brakeGlow[side], reverse: reverseGlow[side] })
      : modelMaterial(data, paint, dirt, stopGlow.mul(BRAKE_GLOW), undefined, undefined, { brake: stopGlow });
    if (front || rear) {
      // The lamps get the body's dirt where they sit, and shine dimmer through it.
      const [lampDirt, thick] = muddy(material.colorNode as THREE.Node<'color'>, p.add(vec3(...part.at)));
      material.colorNode = lampDirt;
      material.emissiveNode = (material.emissiveNode as THREE.Node<'vec3'>).mul(thick.mul(0.6).oneMinus().max(0.2));
      if (material.silver) material.silver = material.silver.mul(thick.saturate().oneMinus());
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
    if (name === 'wheel') {
      const rimMaterial = modelMaterial(data, paint, dirt, tailGlow, undefined, rims && [rimFace(data, g), rims]);
      // In from the rim's lip to the hub, with a finer edge than on the body; the tyre, with its black cuts, stays clean.
      const inward = p.yz.length().div(rimRadius(data, g)).oneMinus();
      const tyre = abs(attribute('mat', 'float').sub(data.materials.indexOf('rubber'))).lessThan(0.5).or(inward.lessThan(-0.01));
      const clean = rimMaterial.colorNode as THREE.Node<'color'>;
      rimMaterial.colorNode = select(tyre, clean, color(mix(clean, dirt.color, soil(p.mul(4), inward, dirt))));
      wheel = new THREE.Mesh(g, rimMaterial);
      wheel.castShadow = true;
      continue;
    }
    const detail = new DeformablePart(g, material, PANEL_SIDE, new THREE.Vector3(...part.at));
    detail.mesh.name = name;
    detail.mesh.position.set(...part.at);
    const cover = front ? lensCover(g, data, [data.materials.includes('lens') ? 'lens' : 'lamp'], 1) : rear ? lensCover(g, data, REAR_GLASS, -1) : null;
    if (cover) detail.mesh.add(cover);
    details.add(detail.mesh);
    bending.push(detail);
  }
  if (!panels.length) throw new Error('The car model has no body');
  bottom.value = Math.min(...panels.map((panel) => (panel.mesh.geometry.computeBoundingBox(), panel.mesh.geometry.boundingBox!.min.y)));
  if (!wheel && !rim) throw new Error('The car model has neither a wheel nor a rim');
  return { panels, details, bending, wheel, rim, caliper, disc };
}

/** Dirt thrown up from the road: how far it has reached (0–1 of the way from the sills to the belt line, or from a rim's lip to its hub), its colour and how dark its spots are (0–1, DIRT). */
interface Dirt {
  level: FloatUniform;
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
  const sides = max(fan(front, b.archY, front - wheelZ[1] - b.archR[1] + 0.3), fan(rear, b.archY, rear - b.tail + 0.2)).mul(smoothstep(top, top - 0.1, p.y));
  const reach = max(sides, tail).mul(dirt.level);
  // A layer starts once the reach passes `from`, then spreads and closes up over the rest of the way.
  const spots = (scale: number, shift: number, from: number, sparse: number, dense: number) => {
    const grown = reach.sub(from).div(1 - from).clamp(0, 1);
    const t = grown.mul(dense - sparse).add(sparse);
    return smoothstep(t, t.add(0.12), mx_noise_float(p.mul(scale).add(shift))).mul(smoothstep(0, 0.08, grown));
  };
  // Fine specks first, large blotches over them later.
  return [spots(10, 11, 0.2, 0.4, -0.3).mul(0.85), spots(26, 23, 0.02, 0.45, -0.4)];
}

/** How far out from the hub the rim reaches: the outermost vertex of its face (a tyre has other colours than rubber, in its cuts). */
function rimRadius(data: ModelData, g: THREE.BufferGeometry): number {
  const { position, mat } = g.attributes as Record<string, THREE.BufferAttribute>;
  const face = data.materials.indexOf(rimFace(data, g));
  let r = 0;
  for (let i = 0; i < position!.count; i++) if (mat!.getX(i) === face) r = Math.max(r, Math.hypot(position!.getY(i), position!.getZ(i)));
  return r;
}

/** The rim's face: the wheel's commonest material besides the tyre's rubber and black cuts (white, chrome or gold in the models). */
function rimFace(data: ModelData, g: THREE.BufferGeometry): string {
  const count = new Map<number, number>();
  for (const m of g.getAttribute('mat').array) count.set(m, (count.get(m) ?? 0) + 1);
  for (const tyre of ['rubber', 'black']) count.delete(data.materials.indexOf(tyre));
  return data.materials[[...count].sort((a, b) => b[1] - a[1])[0]![0]]!;
}

/** A slotted white rally rim, drawn once: a ring of small holes at the lip, radial slots and a hub with four nuts. */
let rimTexture: THREE.CanvasTexture | undefined;
function slottedRim(): THREE.CanvasTexture {
  if (rimTexture) return rimTexture;
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d')!;
  g.translate(S / 2, S / 2);
  const R = S / 2;
  const ring = (r: number, fill: string) => {
    g.beginPath();
    g.arc(0, 0, r * R, 0, 2 * Math.PI);
    g.fillStyle = fill;
    g.fill();
  };
  // A hole between radii r0..r1 that is w0..w1 wide (in radians) at each end, at angle a.
  const hole = (a: number, r0: number, r1: number, w0: number, w1: number) => {
    g.beginPath();
    g.arc(0, 0, r1 * R, a - w1 / 2, a + w1 / 2);
    g.arc(0, 0, r0 * R, a + w0 / 2, a - w0 / 2, true);
    g.fill();
  };
  ring(1, '#cfcfcb'); // the lip
  ring(0.94, '#f2f2ee');
  g.fillStyle = '#2b2b2b';
  const n = 20;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    hole(a + Math.PI / n, 0.8, 0.9, 0.17, 0.2);
    hole(a, 0.38, 0.76, 0.06, 0.12);
  }
  ring(0.3, '#e2e2de');
  g.fillStyle = '#555';
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 2 * Math.PI;
    g.beginPath();
    g.arc(Math.cos(a) * 0.18 * R, Math.sin(a) * 0.18 * R, 0.045 * R, 0, 2 * Math.PI);
    g.fill();
  }
  ring(0.09, '#9a9a96');
  rimTexture = new THREE.CanvasTexture(canvas);
  rimTexture.colorSpace = THREE.SRGBColorSpace;
  return rimTexture;
}

/**
 * A wheel from the model's wheel; mirrored on the right side, so the rim's outside faces outward. The wheel is the
 * group's first child, which is what spins, and a model's 'disc' with it. A model's 'caliper' is its brake caliper at
 * a front wheel: it steers with the wheel and stands still as it spins, behind the front axle and, turned round,
 * ahead of the rear one.
 */
function modelWheel(wheel: THREE.Mesh, left: boolean, discRim: BodyShape['discRim'], caliper?: THREE.Mesh, front = true, disc?: THREE.Mesh): THREE.Group {
  const g = new THREE.Group();
  const m = wheel.clone();
  if (discRim) {
    const face = new THREE.Mesh(new THREE.CircleGeometry(discRim.r, 40).rotateY(Math.PI / 2), new THREE.MeshToonMaterial({ map: slottedRim() }));
    face.position.x = discRim.x + 0.002;
    m.add(face);
  }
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
interface Detail {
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
  vel: THREE.Vector3;
  spin: THREE.Vector3;
}

/** How much less a body panel dents from a hit straight from the side (DeformablePart's `side`). */
const PANEL_SIDE = 0.35;

/** How far a career tailpipe reaches behind the factory outlet. */
const TIP_OUT = { sport: 0.07, race: 0.16 };
const TIP_INSIDE = new THREE.MeshToonMaterial({ color: 0x141414 });
const TIP_METAL = {
  sport: new THREE.MeshToonMaterial({ color: CHROME, side: THREE.DoubleSide }),
  race: new THREE.MeshToonMaterial({ color: 0x5e5f6e, side: THREE.DoubleSide }),
};

/**
 * The tailpipe of a career exhaust system, centred on the factory outlet of radius `r` and pointing backwards: a
 * plain chrome tip over the factory pipe for a sports system; for a competition system a silencer can with an inlet
 * stub, chamfered ends and a heat-blued tip out of its back, in place of the factory silencer. `reach` is how far
 * forward of the outlet the tailpipe goes: the factory pipe's straight end for a sports tip, the factory part's
 * front for a can.
 */
function tailpipe(kind: 'sport' | 'race', r: number, reach: number): THREE.Group {
  const race = kind === 'race';
  // Round a narrow outlet, but no wider than a real tip (~10 and ~13 cm), whatever the factory outlet's shape.
  const radius = THREE.MathUtils.clamp(r + (race ? 0.018 : 0.01), race ? 0.052 : 0.04, race ? 0.065 : 0.05);
  // A sports tip goes over the factory pipe's straight end, up to 15 cm, so no thin stub shows in front of it.
  const out = TIP_OUT[kind];
  // A can goes 15 cm further in under the car than the factory part did, to look its size.
  const over = race ? Math.max(reach, 0.06) + 0.15 : THREE.MathUtils.clamp(reach, 0.05, 0.15);
  // The tip runs from here back to the end; on a competition system the can covers the rest.
  const tipFrom = race ? -0.1 : over;
  const g = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, tipFrom + out, 24, 1, true).rotateX(Math.PI / 2), TIP_METAL[kind]);
  shell.position.z = (tipFrom - out) / 2;
  shell.castShadow = true;
  // The dark inside, a little way in from the end.
  const inside = new THREE.Mesh(new THREE.CircleGeometry(radius, 24).rotateY(Math.PI), TIP_INSIDE);
  inside.position.z = -out + 0.03;
  g.add(shell, inside);
  if (race) {
    // Lathed around y, which rotateX turns into z: the inlet stub in front, out to the can and in to the tip.
    const R = radius + 0.025;
    const profile = [[r, over], [r, over - 0.04], [R, over - 0.06], [R, tipFrom + 0.025], [radius, tipFrom]].map(([x, z]) => new THREE.Vector2(x, z));
    const can = new THREE.Mesh(new THREE.LatheGeometry(profile, 24).rotateX(Math.PI / 2), TIP_METAL[kind]);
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

/** How brightly a brake light's lens glows. */
const BRAKE_GLOW = 1.9;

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
const SHARED = new Set<THREE.Material>([SOCKET, COVER, TIP_INSIDE, TIP_METAL.sport, TIP_METAL.race]);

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

/** A hollow tyre around a modelled rim (inner radius 0.205 m), so the recessed spokes show. */
function buildModelWheel(radius: number, rim: THREE.Mesh): THREE.Group {
  const inner = 0.205;
  const profile = [
    [inner, -0.105], [0.25, -0.11], [radius - 0.02, -0.108], [radius, -0.09],
    [radius, 0.09], [radius - 0.02, 0.108], [0.25, 0.11], [inner, 0.105], [inner, -0.105],
  ].map(([r, x]) => new THREE.Vector2(r, x));
  const tyre = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 28).rotateZ(Math.PI / 2),
    new THREE.MeshToonMaterial({ color: 0x242424, side: THREE.DoubleSide }),
  );
  tyre.castShadow = true;
  const g = new THREE.Group();
  g.add(new THREE.Group().add(tyre, rim.clone())); // the first child is what spins
  return g;
}

/** A black bar with four round lamps across the front of the roof. */
function buildLightBar(b: BodyShape, glow: FloatUniform) {
  const g = new THREE.Group();
  const w = b.cabinHalfX * 1.5;
  const y = b.roof + 0.07;
  // Just behind the windscreen's top edge, where the roof is flat.
  const z = b.screen[1] - 0.12;
  const housing = new THREE.MeshToonNodeMaterial({ color: BLACK });
  const lens = new THREE.MeshToonNodeMaterial();
  lens.colorNode = select(glow.greaterThan(0), color(BLACK), unlitLamp(true));
  lens.emissiveNode = litLamp(HEADLIGHT).mul(glow);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.06), housing);
  bar.position.set(0, y - 0.03, z);
  g.add(bar);
  // Two feet down onto the roof.
  for (const x of [-0.42, 0.42]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.08), housing);
    foot.position.set(x * w, y - 0.07, z);
    g.add(foot);
  }
  const can = new THREE.CylinderGeometry(0.085, 0.075, 0.1, 20).rotateX(Math.PI / 2);
  const face = new THREE.CircleGeometry(0.075, 20);
  const at = face.getAttribute('position');
  face.setAttribute('lens', new THREE.Float32BufferAttribute(Array.from({ length: at.count }, (_, i) => [at.getX(i) / 0.075, at.getY(i) / 0.075, 0.075, 0.075]).flat(), 4));
  for (const x of [-0.375, -0.125, 0.125, 0.375]) {
    const pot = new THREE.Mesh(can, housing);
    pot.position.set(x * w, y + 0.04, z + 0.02);
    const glass = new THREE.Mesh(face, lens);
    glass.position.set(x * w, y + 0.04, z + 0.071);
    g.add(pot, glass);
  }
  g.traverse((o) => (o.castShadow = true));
  return g;
}

type FloatUniform = THREE.UniformNode<'float', number>;
/** How brightly a pair of lamps is lit [left, right]; local x > 0 is left. */
type LampGlow = [FloatUniform, FloatUniform];

export class CarMesh {
  readonly group = new THREE.Group();
  /** What has fallen off the car, in the world's coordinates. */
  readonly fallen = new THREE.Group();
  /** How warm this car's headlamps' light is (BodyShape.lampWarmth), for Headlights.update. */
  readonly lampWarmth: number;
  private lampGlow: LampGlow = [uniform(0), uniform(0)];
  /** The roof light bar's lenses; only on cars with the bar. */
  private barGlow: FloatUniform = uniform(0.5);
  private lightBar?: THREE.Group;
  /** The light bar as chosen for the next stage (fitLightBar), on the roof or off whatever the light. */
  private barChoice?: boolean;
  /** The tail lights' red glow: always on, brighter with the headlights and much brighter under braking. */
  private tailGlow: FloatUniform = uniform(0.9);
  /** The tail lights' red glow on the ground behind the car, one per lamp; aimed steeply down behind the bumper, so it is brightest closest to the car. */
  private tailLights = [0, 1].map(() => new THREE.SpotLight(0xb00800, 0, 8, 1.3, 1, 2));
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
  /** Where the driver view's camera sits (car coordinates): half way up the windscreen, and just ahead of it as the glass is opaque. */
  readonly eye: THREE.Vector3;
  private parts: DeformablePart[];
  private hits: Record<keyof DamageState, Hit[]>;
  private qSteer = new THREE.Quaternion();
  private qSpin = new THREE.Quaternion();
  private yAxis = new THREE.Vector3(0, 1, 0);
  private xAxis = new THREE.Vector3(1, 0, 0);
  private detailGroup: THREE.Group;
  private details: Detail[];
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
  private dirt: Dirt = { level: uniform(0), color: uniform(new THREE.Color()), dark: uniform(1) };
  /** The dirt gathered so far; `dirt.level` approaches 1 as it grows. */
  private dirtDepth = 0;
  /** The decal texture this car holds a use of (decalTexture), until dispose. */
  private decals: THREE.Texture | null;

  constructor(
    private car: Car,
    model: CarModel,
  ) {
    const c = new THREE.Color(model.paint);
    const b = BODIES[model.body];
    this.lampWarmth = b.lampWarmth ?? 0;
    // The glass bulges up to 0.1 m ahead of the straight line between its base and top.
    this.eye = new THREE.Vector3(0, (b.belt + b.roof) / 2, (b.screen[0] + b.screen[1]) / 2 + 0.2);
    this.hits = zoneHits(b);
    const wheels = car.params.wheels;
    const wheelZ: Range = [wheels.find((w) => w.front)!.mount[2], wheels.find((w) => !w.front)!.mount[2]];
    const data = MODELS[model.body];
    if (!data) throw new Error(`Car model ${model.body} is not fetched (loadCarModel)`);
    const decals = (this.decals = decalTexture(b, wheelZ, c, startNumber(car.params.name), model.sponsors?.() ?? [], model.livery?.()));
    const built = buildModel(data, b, wheelZ, c, this.lampGlow, this.tailGlow, this.brakeGlow, this.stopGlow, this.reverseGlow, decals, tierOf(car.params.name) >= 2, !!car.params.roofWing, car.params.fitted ?? [], this.dirt, this.cracks, model.rims === undefined ? undefined : new THREE.Color(model.rims));
    const clear = CLEAR.map((name) => data.materials.indexOf(name));
    this.reverseIn = ['taillight', 'reverse'].find((part) => built.bending.some(({ mesh }) => mesh.name === `${part}_L` && mesh.geometry.getAttribute('mat').array.some((m) => clear.includes(m))));
    this.parts = built.panels;
    this.parts.forEach((p) => this.group.add(p.mesh));
    this.detailGroup = built.details;
    this.group.add(this.detailGroup);
    this.details = built.bending.map((part) => {
      const mesh = part.mesh;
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
    const pipe = this.details.find((d) => d.mesh.name === 'exhaust');
    if (pipe) {
      // The outlet: the centre of the pipe's rearmost vertices (the pipe may be bent, so not the whole pipe's centre).
      // A part with a pipe either side has its outlet at the one with the rearmost vertex, not between them.
      const pos = pipe.mesh.geometry.getAttribute('position');
      let rearmost = 0;
      for (let i = 1; i < pos.count; i++) if (pos.getZ(i) < pos.getZ(rearmost)) rearmost = i;
      const tip = new THREE.Vector3();
      const outlet: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) > pos.getZ(rearmost) + 0.02 || Math.abs(pos.getX(i) - pos.getX(rearmost)) > 0.15) continue;
        tip.x += pos.getX(i);
        tip.y += pos.getY(i);
        tip.z += pos.getZ(i);
        outlet.push(i);
      }
      tip.divideScalar(outlet.length);
      const follow: { obj: THREE.Object3D; at: THREE.Vector3 }[] = [];
      const kind = car.params.exhaust?.tip;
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
        // The can ends at the part's front once the pipe has moved in (below).
        const t = tailpipe(kind, r, kind === 'race' ? front - tip.z - TIP_OUT.race : straight - tip.z);
        // The can replaces the factory silencer and pipe; the part stays, hidden, to carry it and fall off with it.
        if (kind === 'race') pipe.mesh.geometry.setDrawRange(0, 0);
        t.position.copy(tip);
        // A child of the pipe, so it falls off with it.
        pipe.mesh.add(t);
        follow.push({ obj: t, at: t.position.clone() });
        // The whole pipe moves in by as much as the tailpipe sticks out, so it ends where the factory pipe did.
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
      this.group.add(this.flameLight);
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
      this.group.add(spot, spot.target, bumper, bumper.target);
    });
    if (car.params.lightBar) this.group.add((this.lightBar = buildLightBar(b, this.barGlow)));
    for (let i = 0; i < 4; i++) {
      const w = built.wheel
        ? modelWheel(built.wheel, car.params.wheels[i]!.mount[0] > 0, b.discRim, built.caliper, car.params.wheels[i]!.front, built.disc)
        : buildModelWheel(car.params.wheelRadius, built.rim!);
      // In the same light as the body, or they look sunlit on a car that stands in the trees' shade.
      w.traverse((o) => (o.receiveShadow = true));
      this.wheels.push(w);
    }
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
    this.wheels.forEach(free);
    // A detail that has fallen off lies in `fallen`, outside the group.
    this.details.forEach((d) => free(d.mesh));
    if (this.decals) releaseDecals(this.decals);
    this.decals = null;
  }

  /**
   * `fall` = false when the damage is recreated (dentFrom): loose details are then just missing, they don't fall.
   * `detach` = false when dentFrom knows which are gone.
   */
  applyDamage(events: DamageEvent[], fall = true, detach = true) {
    if (events.length === 0) return;
    for (const e of events) {
      this.record(e);
      if (e.kind === 'object') this.lastHit = e.local.clone();
      const amount = Math.min(MAX_HIT, e.impulse * DENT_PER_NS);
      const radius = e.kind === 'ground' ? 0.5 : 0.75;
      for (const part of this.parts) part.dent(e.local, e.normal, amount, radius);
      for (const d of this.details) {
        if (d.loose) continue;
        d.part.dent(e.local, e.normal, amount, radius);
        // The mud flap sits at the body's lower edge: measure only sideways and lengthways.
        const d2 = d.flap ? (d.home.x - e.local.x) ** 2 + (d.home.z - e.local.z) ** 2 : d.home.distanceToSquared(e.local);
        d.dent += amount * Math.exp(-d2 / (radius * radius));
        if (detach && d.dent > detachAt(d)) this.detach(d, fall);
      }
    }
    for (const part of this.parts) part.commit();
    for (const d of this.details) d.part.commit();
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
    hit[6]! += Math.min(e.impulse, MAX_HIT / DENT_PER_NS);
    this.recorded.set(key, hit);
  }

  /** The hits the dents were made by, merged (record), to draw the same dents again with dentFrom. */
  hitLog(): number[][] {
    return [...this.recorded.values()].map((h) => [...h.slice(0, 6), Math.round(h[6]!), h[7]!]);
  }

  /** The names of the details that have come off. */
  lost(): string[] {
    return this.details.filter((d) => d.loose).map((d) => d.mesh.name);
  }

  private detach(d: Detail, fall: boolean) {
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
    this.recorded.clear();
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
    this.detailGroup.add(d.mesh);
  }

  /**
   * Takes out the tail lights' glow on the ground and bumper, for a run whose lamps are never `on` (setLamps): three.js
   * shades every pixel of the scene for each light in it, lit or not.
   */
  dropTailGlow() {
    for (const l of [...this.tailLights, ...this.bumperLights]) this.group.remove(l, l.target);
  }

  /** Puts the car's light bar on the roof or takes it off, its lamp with it: the setup's choice for the next stage, seen in the service tent. */
  fitLightBar(on: boolean) {
    if (!this.lightBar) return;
    this.barChoice = on;
    this.car.params.lightBar = on;
  }

  /** The lamps' glass: the headlamps lit with the headlights `on` unless broken, the tail lights always. */
  setLamps(on: boolean, lamps: number[], braking: boolean, reversing = false) {
    lamps.forEach((l, i) => (this.lampGlow[i]!.value = !on || l >= LAMP_BROKEN ? 0 : 1 - 0.6 * l));
    // Unchosen, fitted only with the lights on, so the garage puts it on the roof when its lights go out.
    if (this.lightBar) this.lightBar.visible = this.barChoice ?? on;
    const roof = this.car.damage.roof;
    this.barGlow.value = roof >= LAMP_BROKEN ? 0 : 1 - 0.6 * roof;
    // The lens glows with the headlights on and brighter under braking, always below 2 where the hot core starts
    // (modelMaterial), so it stays a deep red in the dark and sunlight on top doesn't wash it out to pink.
    this.tailGlow.value = braking ? BRAKE_GLOW : on ? 1.0 : 0.9;
    this.stopGlow.value = braking ? 1 : 0;
    // The glow on the bumper, ground, smoke and dust shows with the headlights on, much stronger under braking. By day
    // only then: on pale dust close to the lamp the tail lights' own would pass for a brake light.
    // A lamp that has fallen off lights nothing.
    const fallen = (name: string) => this.details.some((d) => d.loose && d.mesh.name === name);
    ['_L', '_R'].forEach((tag, i) => {
      const loose = fallen('taillight' + tag);
      const reverse = reversing && !!this.reverseIn && !fallen(this.reverseIn + tag);
      this.reverseGlow[i]!.value = reverse ? 1 : 0;
      const tail = !on || loose ? 0 : braking ? 1.4 : 0.5;
      // The reversing lamp drowns the red on the ground behind the car.
      const white = on && reverse;
      this.tailLights[i]!.color.setHex(white ? 0xfff0d8 : 0xb00800);
      this.tailLights[i]!.intensity = white ? 0.7 : tail;
      this.bumperLights[i]!.intensity = tail * 0.8;
      this.brakeGlow[i]!.value = braking && !loose ? 1 : 0;
    });
  }

  /**
   * The dents again on a new mesh (the service tent, the next stage): from the hits that made them (hitLog()), or in
   * older saves without them from the damage numbers, with the same impulse that gave the number in Car.registerDamage.
   * `lost` are the details that had come off; without it (older saves) the redrawn dents decide.
   */
  dentFrom(d: DamageState, lost?: string[], hits?: number[][]) {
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
  }

  /** Shrinks the dents towards k; called every frame during a repair. */
  heal(k: number) {
    for (const p of this.parts) p.scale(k);
    for (const d of this.details) d.part.scale(k);
    this.followOutlet();
  }

  /** Loose detail: falls, bounces a little on the ground and slides to a standstill. */
  private fallStep(d: Detail, dt: number) {
    const m = d.mesh;
    d.vel.y -= 9.81 * dt;
    m.position.addScaledVector(d.vel, dt);
    m.rotateX(d.spin.x * dt).rotateY(d.spin.y * dt).rotateZ(d.spin.z * dt);
    const ground = this.car.world.heightAt(m.position.x, m.position.z) + 0.02;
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
  }

  /** The road's dirt climbs up the body as the car drives, faster in the wet; a ford washes it off. */
  private gatherDirt(dt: number) {
    const car = this.car;
    const surface = car.wheels.find((w) => w.contact)?.surface;
    if (!surface) return;
    const metres = car.vel.length() * dt;
    if (surface === 'water') this.dirtDepth *= Math.exp(-metres / WASH);
    const kind = DIRT[car.world.weather === 'rain' || car.world.weather === 'thaw' ? 'wet' : 'dry'][surface];
    if (kind) {
      const add = metres * kind[0];
      // The colour is what was thrown up most: each surface's share of the dirt.
      if (add > 0) {
        const share = add / (this.dirtDepth + add);
        this.dirt.color.value.lerp(dirtColor.setHex(kind[1]), share);
        this.dirt.dark.value += ((kind[2] ?? 1) - this.dirt.dark.value) * share;
      }
      this.dirtDepth += add;
    }
    this.dirt.level.value = 1 - Math.exp(-this.dirtDepth);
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

  update() {
    const car = this.car;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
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
