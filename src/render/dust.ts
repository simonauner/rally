import { attribute, cameraPosition, cameraViewMatrix, float, instancedDynamicBufferAttribute, mx_noise_float, normalLocal, normalViewGeometry, normalWorld, positionLocal, positionWorld, step, vec2, vec3, vec4 } from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { Car } from '../physics/car';
import type { SurfaceId } from '../physics/surfaces';
import { smooth, type World } from '../physics/world';
import { wetRoad } from '../physics/weather';
import { lite } from '../quality';
import { ambientLevel, sunDirection } from './lighting';

export interface DustStyle {
  color: number;
  /** Particles per second and wheel per m/s of speed (over `speedMin`). */
  perSpeed: number;
  /** Speed (m/s) below which rolling throws nothing: only the speed over it counts for `perSpeed`. */
  speedMin?: number;
  /** Particles per second and wheel per m/s of slip (wheelspin or slide). */
  perSlip: number;
  /** Slip below this (m/s) gives no slip dust. */
  slipMin: number;
  /** Seconds a wheel must have slipped over `slipMin` before its slip dust starts. */
  slipDelay?: number;
  life: number;
  size: number;
  /** How much the puff grows over its lifetime (m). */
  grow: number;
  /** Positive = falls, negative = rises. */
  gravity: number;
  drag: number;
  /** Upward speed (m/s) it leaves with; what is thrown off a `tread` gets its own from the car's speed. */
  lift?: number;
  /** The share of the car's velocity a particle leaves with (default 0.3): more keeps it close behind the wheel. */
  carry?: number;
  /** The share (0–1) pressed out to the side of the tyre in a wave, as water too deep for the tread to take. */
  side?: number;
  /** The rest lets go of the tread as it turns up behind the wheel, anywhere up to this many degrees from the road. */
  tread?: number;
  /** A `sheet` drawn see-through (water) instead of solid. */
  clear?: boolean;
  /** Drawn as a lumpy toon-lit puff that noise eats away over its life, instead of shrinking. */
  puff?: boolean;
  /** A puff that flies as a clod, drawn this much longer along its velocity per m/s. */
  stretch?: number;
  /** A puff that lands as a flat splat, which noise eats away over this many seconds; it doesn't erode in the air. */
  splat?: number;
  /** A puff drawn as a flat, ragged splatter turned to the camera, as mud splashes in sheets with tendrils and holes. */
  sheet?: boolean;
  /** A solid `sheet` broken up into grains and speckled, as gravel rather than mud. */
  grain?: boolean;
  /** How bright a highlight the puff has where it mirrors the sun (0–1), for wet grit and mud. */
  wet?: number;
  /**
   * A second kind thrown up together with this one. With a rate of its own (`perSpeed` or `perSlip`) it is thrown on its
   * own; otherwise half of this style's particles (or `mixShare` of them) are it instead.
   */
  mix?: DustStyle;
  mixShare?: number;
  /** Not kept under the floor (underBody): flies up over the body, or is small and low enough not to reach it. */
  over?: boolean;
  /** Flies on its own way, not pulled along by the air behind the car: snow the car ploughs aside. */
  still?: boolean;
}

/**
 * Grit thrown off a dry gravel road: small grey splatters like the mud's, that skim the road, rise a little behind the
 * wheel like a wave's crest and are gone before they land. Kept close to the car, they would stay shrunk under its floor
 * until they had risen and then show in mid-air. A little while the wheels roll, much more when they spin or slide; the
 * dust grows with speed, so the grit stands out most at low speed.
 */
const GRAVEL_SPRAY: DustStyle = { color: 0x7d7a74, perSpeed: 0.4, perSlip: 2.5, slipMin: 0.5, life: 0.5, size: 0.14, grow: 0.2, gravity: 9, drag: 1.5, lift: 2.5, carry: 0.6, puff: true, sheet: true, stretch: 0.03, over: true, grain: true };

/** Look per surface: gravel gives a haze, mud splashes, snow powder and asphalt only smoke on wheelspin. */
export const STYLES: Record<SurfaceId, DustStyle> = {
  // Fewer, bigger puffs that clump behind the wheel and break up into flakes, like stylised smoke: from a wheel that spins
  // or slides, and from every wheel once the car goes fast, none from one that just rolls slowly. With a low spray of grit.
  gravel: { color: 0xd8c8a4, perSpeed: 1.2, speedMin: 8, perSlip: 1.5, slipMin: 0.5, life: 1.4, size: 0.2, grow: 0.8, gravity: -0.3, drag: 2, lift: 0.6, puff: true, mix: GRAVEL_SPRAY },
  // Dry soil off the road: gravel's puffs, browner. A little while the wheels roll, more when they spin.
  mud: { color: 0x8a7258, perSpeed: 0.04, perSlip: 1.5, slipMin: 1, life: 1.1, size: 0.15, grow: 0.5, gravity: -0.3, drag: 2, lift: 0.5, puff: true },
  // Powder in puffs like the gravel's dust, white.
  snow: { color: 0xf3f6f9, perSpeed: 0.4, perSlip: 3, slipMin: 0.5, life: 1.3, size: 0.15, grow: 0.6, gravity: 0.3, drag: 2, lift: 0.7, puff: true },
  // The banks throw up a big powder cloud, like a car ploughing into the snow edge.
  snowbank: { color: 0xf3f6f9, perSpeed: 1.5, perSlip: 5, slipMin: 0.3, life: 1.8, size: 0.2, grow: 0.9, gravity: 0.2, drag: 2.2, lift: 1.6, puff: true },
  // Fords spray water to the sides, more the faster the car goes.
  water: { color: 0xdfeef5, perSpeed: 2.5, perSlip: 5, slipMin: 0.3, life: 0.7, size: 0.1, grow: 0.25, gravity: 9, drag: 0.6, side: 0.8, tread: 15 },
  // Tyre smoke only once a wheel has spun or slid for half a second: a few blue-grey puffs, near the road's own colour.
  asphalt: { color: 0x6c7078, perSpeed: 0, perSlip: 1, slipMin: 4, slipDelay: 0.5, life: 1.6, size: 0.15, grow: 0.6, gravity: -0.3, drag: 1.6, lift: 0.4, puff: true },
};

/** Water thrown off a wet road: see-through sheets that tear apart in the air. */
const WATER_SHEET: DustStyle = { color: 0xeef3f6, perSpeed: 0, perSlip: 0, slipMin: 0, life: 0.6, size: 0.18, grow: 0.3, gravity: 6, drag: 1.2, tread: 10, puff: true, sheet: true, clear: true, stretch: 0.15 };

/** A sheet of wet mud thrown off a wheel: torn into tendrils and islands in the air, gone before it lands. */
const MUD_SHEET: DustStyle = { color: 0x30211a, perSpeed: 0, perSlip: 0, slipMin: 0, life: 0.8, size: 0.25, grow: 0.35, gravity: 6, drag: 1.2, tread: 20, puff: true, sheet: true, stretch: 0.15, wet: 1 };

/** A wet road gives no dust: rain and thaw turn the gravel's cloud into a fine spray of wet grit and water that falls straight back. */
export const WET_STYLES: Record<SurfaceId, DustStyle> = {
  ...STYLES,
  // Sheets of water torn apart in the air, with small chips of light gravel. Little in all: in footage of wet gravel
  // stages the car throws up next to nothing, and the wet shows on the road.
  gravel: { color: 0xa8a497, perSpeed: 0.6, perSlip: 8, slipMin: 1, life: 0.8, size: 0.022, grow: 0.01, gravity: 9, drag: 0.6, tread: 18, puff: true, sheet: true, stretch: 0.15, mix: WATER_SHEET },
  // Wet soil off the road: small flat flecks that splat where they land, and now and then a sheet of mud. A few while
  // the wheels roll, a spray when they spin.
  mud: { color: 0x2a1c13, perSpeed: 0.25, perSlip: 20, slipMin: 1, life: 2.5, size: 0.03, grow: 0, gravity: 9, drag: 0.6, tread: 22, puff: true, sheet: true, stretch: 0.2, splat: 1.5, wet: 1, mix: MUD_SHEET, mixShare: 0.3 },
  // Water off wet tarmac: the gravel's sheets without the grit, more the faster the wheels roll, and no tyre smoke.
  asphalt: { ...WATER_SHEET, perSpeed: 1.2, speedMin: 5, perSlip: 3, slipMin: 1 },
};

/** The share of a tyre's slip over the road that what it throws leaves with. */
const SLIP_THROW = 0.35;
/** The share of a sheet's speed past the car that it is stretched by: `stretch` was fitted to sheets that left with 0.3 of the car's. */
const STREAK = 0.3;

/** Snow thrown aside by a wheel ploughing into a bank: wet clumps that fall back, and fine powder that hangs in the air. */
const PLOUGH_CLUMPS: DustStyle = { color: 0xeef3f8, perSpeed: 0, perSlip: 0, slipMin: 0, life: 2, size: 0.07, grow: 0.02, gravity: 9, drag: 0.4, lift: 0, puff: true, stretch: 0.12, splat: 1, still: true };
const PLOUGH_POWDER: DustStyle = { color: 0xf8fafc, perSpeed: 0, perSlip: 0, slipMin: 0, life: 1.8, size: 0.16, grow: 0.8, gravity: 0.3, drag: 2, lift: 0, puff: true, still: true };
/** Joules of ploughing work per particle: the spray follows the power the plough drag takes, in proportion to the snow moved. */
const PLOUGH_JOULES_PER_PARTICLE = 400;
/** The share of a ploughed car's speed the snow leaves it with, to the side. */
const PLOUGH_THROW = 0.45;
const PLOUGH_MAX_RATE = 70;
/** Powder the front bumper throws up over the bonnet and roof when the nose ploughs into a bank. */
const HOOD_POWDER: DustStyle = { color: 0xf8fafc, perSpeed: 0, perSlip: 0, slipMin: 0, life: 1.6, size: 0.18, grow: 0.7, gravity: 0.4, drag: 1.6, lift: 0, puff: true, over: true, still: true };
/** Particles per second per m/s into the snow and m of snow above the bumper's underside, at each front corner. */
const HOOD_RATE = 8;
const HOOD_MAX_RATE = 40;
/** Snow (m) above the bumper's underside in the deep powder past the bank. */
const DEEP_POWDER = 0.3;

/** How much of the car's speed the air right behind it has, and over how many metres that fades to a third. */
const WAKE_DRAW = 0.6;
const WAKE_LENGTH = 5;
/** The speed of the two swirls behind the rear corners and of the uneven billows, as shares of the car's. */
const WAKE_SWIRL = 0.22;
const WAKE_BILLOW = 0.25;
/** How many times its `drag` a light particle (dust, powder, smoke) follows that air with, where the wake is strongest. */
const WAKE_GRIP = 5;
/** The billows: a block of `BILLOW_N`³ velocities, `BILLOW_CELL` m apart, that repeats in every direction. */
const BILLOW_N = 16;
const BILLOW_CELL = 0.3;
/**
 * Curl noise worked out once: waves whose air moves across the way they run, so it nowhere gathers or thins out what it
 * carries. Whole numbers of waves per block make it repeat without a seam.
 */
const billows = (() => {
  const out = new Float32Array(BILLOW_N ** 3 * 3);
  const k = new THREE.Vector3();
  const v = new THREE.Vector3();
  const whole = () => Math.round(Math.random() * 6 - 3);
  for (let wave = 0; wave < 12; wave++) {
    do k.set(whole(), whole(), whole());
    while (!k.lengthSq());
    // The longer waves blow harder, as in real turbulence.
    do v.randomDirection().cross(k);
    while (v.lengthSq() < 0.01);
    v.setLength(0.7 / Math.sqrt(k.length()));
    const phase = Math.random() * Math.PI * 2;
    for (let i = 0, z = 0; z < BILLOW_N; z++)
      for (let y = 0; y < BILLOW_N; y++)
        for (let x = 0; x < BILLOW_N; x++, i += 3) {
          const a = Math.sin(((k.x * x + k.y * y + k.z * z) * 2 * Math.PI) / BILLOW_N + phase);
          out[i]! += v.x * a;
          out[i + 1]! += v.y * a;
          out[i + 2]! += v.z * a;
        }
  }
  return out;
})();

/** Exhaust puffs at idle: small, light grey, rise slowly and thin out. */
const EXHAUST: DustStyle = { color: 0xd4d8dc, perSpeed: 0, perSlip: 0, slipMin: 0, life: 1.2, size: 0.025, grow: 0.09, gravity: -0.5, drag: 1.8, lift: 0.1, puff: true };
/** Puffs per second and rpm: ~1.5 per second at idle, sparse but in time with the engine. */
const PUFFS_PER_RPM = 1 / 600;

/** Particles alive at once; the oldest give way to new ones. */
const MAX = lite ? 600 : 1200;
const MAX_RATE = 60;
/** How many wisps a style's rate of puffs of haze stands for (clods and sheets are as many as the rate says). */
const WISPS = lite ? 1 : 2.5;

/**
 * Opaque, toon-lit puffs in hard bands, eaten away by noise from the rim in as they age (alpha erosion), the noise
 * twirling faster and faster: stylised smoke that needs no sorting. `data` gives per instance how far it is eaten
 * (0–1), a seed, the radius and how wet it is (0–1). A `sheet` is the ball flattened along its z into a splatter: no
 * lumps, mottled, and eaten from its edge in through warped noise, which leaves tendrils, holes and islands. A `clear`
 * sheet is see-through, for water: it then can't be sorted, so it writes no depth.
 */
function puffMaterial(data: THREE.InstancedBufferAttribute, sheet = false, clear = false, grain = false) {
  const steps = new THREE.DataTexture(new Uint8Array([120, 190, 255, 255]), 4, 1, THREE.RedFormat);
  steps.magFilter = steps.minFilter = THREE.NearestFilter;
  steps.needsUpdate = true;
  const material = new THREE.MeshToonNodeMaterial({ color: 0xffffff, gradientMap: steps });
  const puff = instancedDynamicBufferAttribute(data, 'vec4') as THREE.Node<'vec4'>;
  const t = puff.x;
  const seed = puff.y.mul(97);
  // The unit ball's own point: three places the instance before positionNode runs, so positionLocal is already moved.
  const p = attribute('position', 'vec3');
  const edge = float(t.pow(0.8).mul(1.4).add(0.1));
  material.alphaTestNode = edge;
  if (sheet) {
    // Twirl the splatter in its own plane, warp it, and keep it thickest in the middle.
    const angle = t.mul(1.5).add(seed);
    const c = angle.cos();
    const s = angle.sin();
    const q = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
    const warp = vec2(mx_noise_float(q.mul(1.3).add(seed)), mx_noise_float(q.mul(1.3).add(seed).add(17)));
    let mask = mx_noise_float(q.mul(3).add(warp.mul(1.3)).add(seed)).mul(0.5).add(0.5).add(p.xy.length().oneMinus().mul(0.6)).sub(0.3);
    // Fine noise breaks a grainy splatter into grains as it is eaten away.
    if (grain) mask = mask.add(mx_noise_float(q.mul(14).add(seed)).mul(0.5));
    material.opacityNode = mask;
    if (clear) {
      // The same shape, all of it equally see-through.
      Object.assign(material, { transparent: true, depthWrite: false });
      material.opacityNode = step(edge, mask).mul(0.6);
      material.alphaTestNode = float(0.01);
    }
    // Patches of darker and lighter mud, and where it's wet the lightest of them shine a little.
    const mottle = mx_noise_float(p.mul(grain ? 12 : 2.5).add(seed));
    material.colorNode = vec3(mottle.mul(0.45).add(1));
    material.emissiveNode = vec3(0.12, 0.08, 0.05).mul(step(0.4, mottle).mul(puff.w).mul(ambientLevel));
    return material;
  }
  // A lumpy ball, not a round one.
  material.positionNode = positionLocal.add(normalLocal.normalize().mul(mx_noise_float(p.mul(1.4).add(seed)).mul(puff.z).mul(0.15)));
  // A puff is a flat wisp facing the camera, many of them thin over each other: seen from the camera the
  // ball is a disc, and its normal says where in the disc a point is. Thickest in the middle, torn by noise that
  // turns slowly and differently in each, thinner with age (a wet one is a solid clod). See-through, so it can't
  // be sorted and writes no depth, as the water's sheets: puffs of one colour look the same in any order.
  // The ball's own normal: the one the light sees is set below.
  const facing = normalViewGeometry;
  const turn = seed.add(t.mul(seed.sin()).mul(1.7));
  const disc = vec2(facing.x.mul(turn.cos()).sub(facing.y.mul(turn.sin())), facing.x.mul(turn.sin()).add(facing.y.mul(turn.cos())));
  const wisp = mx_noise_float(vec3(disc.mul(1.3), seed)).mul(0.9).add(mx_noise_float(vec3(disc.mul(3.1), seed.add(7))).mul(0.5)).add(0.55).max(0);
  Object.assign(material, { transparent: true, depthWrite: false });
  material.opacityNode = facing.z.max(0).pow(3).mul(wisp).mul(t.oneMinus()).mul(t.mul(-0.6).add(1)).mul(1.1).min(0.7).add(puff.w).min(1);
  material.alphaTestNode = float(0.004);
  // Lit evenly, as the ground under it is: a wisp has no dark side.
  material.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize();
  // Wet mud: one hard glint where it mirrors the sun, dimmed with the light at dusk and night.
  const half = sunDirection.add(cameraPosition.sub(positionWorld).normalize()).normalize();
  material.emissiveNode = vec3(step(0.95, normalWorld.dot(half)).mul(puff.w).mul(ambientLevel).mul(0.5));
  return material;
}

/** Dust, splashes and smoke from the wheels. Pure graphics, doesn't affect the physics. */
export class Dust {
  /** Every layer: solid balls, puffs, and sheets solid, see-through and grainy; each particle shows in the one its style picks. */
  readonly mesh = new THREE.Group();
  private solid: THREE.InstancedMesh;
  private puffs: THREE.InstancedMesh;
  private sheets: THREE.InstancedMesh;
  private clearSheets: THREE.InstancedMesh;
  private grainSheets: THREE.InstancedMesh;
  private layers: THREE.InstancedMesh[];
  /** Where the camera is, to turn the sheets to it. */
  private eye = new THREE.Vector3();
  /** The layers with a particle alive in them; the others aren't drawn. */
  private shown = new Set<THREE.InstancedMesh>();
  /** Per puff: how far it is eaten (0–1), a random seed for its shape, its radius and wetness. */
  private puffData = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  /** The age at which each splatting clod landed; NaN while it flies. */
  private landed = new Float32Array(MAX);
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  /** The car's velocity as each particle was thrown off a tread: a car that stops dead must not swing the sheets already in the air. */
  private thrownFrom = new Float32Array(MAX * 3);
  private age = new Float32Array(MAX).fill(Infinity);
  private style: DustStyle[] = new Array(MAX).fill(STYLES.gravel);
  /** The ground under each particle; NaN until first looked up. */
  private ground = new Float32Array(MAX);
  private frame = 0;
  private next = 0;
  private debt = [0, 0, 0, 0];
  /** The same for a `mix` thrown on its own. */
  private mixDebt = [0, 0, 0, 0];
  /** How long each wheel has slipped over its surface's `slipMin`. */
  private slipTime = [0, 0, 0, 0];
  private ploughDebt = [0, 0, 0, 0];
  private hoodDebt = [0, 0];
  private puffDebt = 0;
  private tip = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private turn = new THREE.Quaternion();
  private across = new THREE.Vector3();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private up = new THREE.Vector3();
  private air = new THREE.Vector3();
  private along = new THREE.Vector3();
  private side = new THREE.Vector3();

  constructor() {
    this.solid = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, lite ? 0 : 1), new THREE.MeshToonMaterial({ color: 0xffffff }), MAX);
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, lite ? 1 : 2), puffMaterial(this.puffData), MAX);
    this.sheets = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, lite ? 1 : 2), puffMaterial(this.puffData, true), MAX);
    this.clearSheets = new THREE.InstancedMesh(this.sheets.geometry, puffMaterial(this.puffData, true, true), MAX);
    this.grainSheets = new THREE.InstancedMesh(this.sheets.geometry, puffMaterial(this.puffData, true, false, true), MAX);
    this.layers = [this.solid, this.puffs, this.sheets, this.clearSheets, this.grainSheets];
    this.m.makeScale(0, 0, 0);
    for (const mesh of this.layers) {
      // The particles move across the whole stage; the mesh's own bounding sphere says nothing about where they are.
      mesh.frustumCulled = false;
      // Every slot is drawn, alive or not, so an empty layer is hidden (simulate).
      mesh.visible = false;
      for (let i = 0; i < MAX; i++) {
        mesh.setMatrixAt(i, this.m);
        mesh.setColorAt(i, this.c.setHex(0xffffff));
      }
      this.mesh.add(mesh);
    }
  }

  /** `eye` is the camera's position; `exhaust` gives the tailpipe outlet for the idle puffs (the car may have no visible pipe). */
  update(car: Car, world: World, dt: number, eye: THREE.Vector3, exhaust?: { exhaustTip(out: THREE.Vector3): boolean }) {
    this.eye.copy(eye);
    this.emit(car, dt);
    this.hood(car, world, dt);
    if (exhaust) this.puff(car, exhaust, dt);
    this.simulate(car, world, dt);
  }

  private emit(car: Car, dt: number) {
    this.fwd.set(0, 0, 1).applyQuaternion(car.quat);
    const R = car.params.wheelRadius;
    car.wheels.forEach((w, i) => {
      if (!w.contact) {
        this.debt[i] = this.mixDebt[i] = 0;
        this.ploughDebt[i] = 0;
        return;
      }
      this.plough(car, w, i, dt);
      const st = (wetRoad(car.world.weather) ? WET_STYLES : STYLES)[w.surface];
      const vx = Math.max(Math.abs(car.forwardSpeed), 1.5);
      const slipLong = w.omega * R - car.forwardSpeed;
      const slip = Math.hypot(slipLong, w.tanAlpha * vx);
      this.slipTime[i] = slip > st.slipMin ? this.slipTime[i]! + dt : 0;
      const slipping = this.slipTime[i]! > (st.slipDelay ?? 0);
      const own = st.mix && (st.mix.perSpeed || st.mix.perSlip) ? st.mix : undefined;
      this.debt[i]! += this.rate(st, car.speed, slipping ? slip : 0) * dt;
      while (this.debt[i]! >= 1) {
        this.debt[i]! -= 1;
        this.spawn(!own && st.mix && Math.random() < (st.mixShare ?? 0.5) ? st.mix : st, i, car, slipLong);
      }
      if (!own) return;
      this.mixDebt[i]! += this.rate(own, car.speed, slip > own.slipMin ? slip : 0) * dt;
      while (this.mixDebt[i]! >= 1) {
        this.mixDebt[i]! -= 1;
        this.spawn(own, i, car, slipLong);
      }
    });
  }

  /** Particles per second a wheel throws of `st`, at `speed` with `slip` (0 when not slipping enough). */
  private rate(st: DustStyle, speed: number, slip: number) {
    // Dust and smoke are many thin wisps.
    const thin = st.puff && !st.sheet && st.stretch === undefined ? WISPS : 1;
    return Math.min(MAX_RATE, st.perSpeed * Math.max(0, speed - (st.speedMin ?? 0)) + st.perSlip * slip) * thin;
  }

  /**
   * Snow thrown to the side of a wheel that ploughs into a bank. The rate follows the power of the plough drag (the work of
   * moving the snow); each particle leaves at a share of the car's speed, out from the car's side with an upward angle,
   * so it lands as far out as a thrown lump does (range ~ v² sin 2θ / g): further the faster the car goes.
   */
  private plough(car: Car, w: Car['wheels'][number], i: number, dt: number) {
    if (w.plough <= 0) {
      this.ploughDebt[i] = 0;
      return;
    }
    this.ploughDebt[i]! += Math.min(PLOUGH_MAX_RATE, (w.plough * car.speed) / PLOUGH_JOULES_PER_PARTICLE) * dt;
    const side = this.s.set(1, 0, 0).applyQuaternion(car.quat).multiplyScalar(car.params.wheels[i]!.left ? 1 : -1);
    while (this.ploughDebt[i]! >= 1) {
      this.ploughDebt[i]! -= 1;
      const throwSpeed = car.speed * PLOUGH_THROW * (0.4 + Math.random() * 0.8);
      const powder = Math.random() < 0.6;
      const st = powder ? PLOUGH_POWDER : PLOUGH_CLUMPS;
      // Mostly out to the side, some of the car's own motion carried on, and up at about 40° for the lumps.
      this.v.copy(car.vel).multiplyScalar(0.25).addScaledVector(side, throwSpeed * (powder ? 0.5 : 1)).setY(car.vel.y + throwSpeed * (powder ? 0.4 : 0.8));
      const r = (Math.random() * 2 - 1) * 0.2;
      this.v.set(this.v.x + r * throwSpeed * 0.3, this.v.y, this.v.z + r * throwSpeed * 0.3);
      this.put(st, this.tip.set(w.contactW.x + side.x * 0.3, w.contactW.y + 0.1, w.contactW.z + side.z * 0.3), this.v);
    }
  }

  /**
   * Snow over the bonnet: where a front corner of the bumper meets snow piled higher than its underside, the bumper
   * scoops it up. It leaves with only part of the car's speed and climbs steeply, so the car drives in under the cloud
   * and it rolls back over the bonnet and roof.
   */
  private hood(car: Car, world: World, dt: number) {
    const b = car.params.body;
    const vf = car.forwardSpeed;
    for (let c = 0; c < 2; c++) {
      const x = (c ? -1 : 1) * b.halfX * 0.8;
      this.tip.set(x, b.bottomY, (b.centerZ ?? 0) + b.halfZ).applyQuaternion(car.quat).add(car.pos);
      // Only snow: a nose dug into a gravel stage's ditch throws no white cloud. Past the bank the powder is deep
      // without lying higher than the ground the car drives on.
      const surface = world.surfaceAt(this.tip.x, this.tip.z);
      const deep = surface === 'snowbank' ? DEEP_POWDER : surface === 'snow' ? Math.min(0.8, world.heightAt(this.tip.x, this.tip.z) - this.tip.y) : 0;
      if (vf < 2 || deep <= 0) {
        this.hoodDebt[c] = 0;
        continue;
      }
      this.hoodDebt[c]! += Math.min(HOOD_MAX_RATE, HOOD_RATE * vf * deep) * dt;
      while (this.hoodDebt[c]! >= 1) {
        this.hoodDebt[c]! -= 1;
        const r = () => Math.random() * 2 - 1;
        // Up from the bumper's top edge, anywhere along its half, a little ahead of it.
        this.s.set(x * (0.3 + Math.random() * 0.7), b.bottomY + 0.3, (b.centerZ ?? 0) + b.halfZ + 0.15).applyQuaternion(car.quat).add(car.pos);
        const up = vf * (0.25 + Math.random() * 0.25) * Math.min(1, deep * 2) + 1.5;
        this.v.copy(car.vel).multiplyScalar(0.3 + Math.random() * 0.4);
        this.put(HOOD_POWDER, this.s, this.v.set(this.v.x + r() * 1.5, this.v.y + up, this.v.z + r() * 1.5));
      }
    }
  }

  /** Exhaust puffs from the pipe when the car stands still at idle, e.g. after the finish. */
  private puff(car: Car, exhaust: { exhaustTip(out: THREE.Vector3): boolean }, dt: number) {
    if (car.speed > 0.5 || !exhaust.exhaustTip(this.tip)) {
      this.puffDebt = 0;
      return;
    }
    // Slightly uneven, like a burbling engine.
    this.puffDebt += car.drivetrain.rpm * PUFFS_PER_RPM * dt * (0.6 + Math.random() * 0.8);
    if (this.puffDebt < 1) return;
    this.puffDebt -= 1;
    this.fwd.set(0, 0, 1).applyQuaternion(car.quat);
    const r = () => (Math.random() * 2 - 1) * 0.08;
    this.v.copy(this.fwd).multiplyScalar(-0.9 - Math.random() * 0.4);
    this.put(EXHAUST, this.tip, this.v.set(this.v.x + r(), this.v.y + (EXHAUST.lift ?? 0), this.v.z + r()));
  }

  private spawn(st: DustStyle, wheel: number, car: Car, slipLong: number) {
    const at = car.wheels[wheel]!.contactW;
    const r = () => Math.random() * 2 - 1;
    const spread = 0.5 + Math.abs(slipLong) * 0.1;
    if (st.tread !== undefined) return this.throwOff(st, wheel, car, slipLong, spread);
    // Keep part of the car's velocity, throw backwards on wheelspin, spread randomly and lift.
    this.v.copy(car.vel).multiplyScalar(st.carry ?? 0.3).addScaledVector(this.fwd, -slipLong * 0.35);
    this.v.set(this.v.x + r() * spread, this.v.y + (st.lift ?? 0) * (0.6 + Math.random() * 0.8), this.v.z + r() * spread);
    this.put(st, this.s.set(at.x + r() * 0.15, at.y + 0.05, at.z + r() * 0.15), this.v);
  }

  /**
   * Water, mud and grit leave the tyre the ways the American road administration's report on splash and spray gives
   * (docs/rendering/06-spray-and-wake.md), at speeds that follow the car's: a wave to the side, 15–20° out from the way
   * the wheel rolls and 10–15° up, or off the tread along its turning. What leaves a rolling tread near the road has next
   * to no speed over the ground; the higher up it lets go, the more it flies up and after the car.
   */
  private throwOff(st: DustStyle, wheel: number, car: Car, slipLong: number, spread: number) {
    const w = car.wheels[wheel]!;
    const r = () => (Math.random() * 2 - 1) * spread * 0.5;
    // The way the wheel points, and out from the car across it.
    const out = car.params.wheels[wheel]!.left ? 1 : -1;
    const along = this.along.set(Math.sin(w.steer), 0, Math.cos(w.steer)).applyQuaternion(car.quat);
    const side = this.side.set(out * Math.cos(w.steer), 0, -out * Math.sin(w.steer)).applyQuaternion(car.quat);
    const forward = car.vel.dot(along);
    this.v.copy(side).multiplyScalar(car.vel.dot(side) * SLIP_THROW);
    this.s.copy(w.contactW);
    if (Math.random() < (st.side ?? 0)) {
      this.v.addScaledVector(side, Math.abs(forward) * (0.27 + Math.random() * 0.09));
      this.v.y += Math.abs(forward) * (0.18 + Math.random() * 0.09);
      this.s.addScaledVector(side, 0.1);
    } else {
      // Most lets go low: the mudguard and its flap stop what comes higher up.
      const angle = THREE.MathUtils.degToRad(st.tread!) * Math.random() ** 1.5;
      const speed = forward + slipLong * SLIP_THROW;
      const R = car.params.wheelRadius;
      this.v.addScaledVector(along, forward - speed * Math.cos(angle));
      this.v.y += Math.abs(speed) * Math.sin(angle);
      this.s.addScaledVector(along, -Math.sign(speed) * R * Math.sin(angle)).addScaledVector(side, (Math.random() - 0.5) * 0.2);
      this.s.y += R * (1 - Math.cos(angle));
    }
    this.s.y += 0.05;
    car.vel.toArray(this.thrownFrom, this.next * 3);
    this.put(st, this.s, this.v.set(this.v.x + r(), this.v.y + Math.abs(r()), this.v.z + r()));
  }

  private put(st: DustStyle, at: THREE.Vector3, vel: THREE.Vector3) {
    const k = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos.set([at.x, at.y, at.z], k * 3);
    this.vel.set([vel.x, vel.y, vel.z], k * 3);
    this.age[k] = 0;
    this.style[k] = st;
    this.ground[k] = NaN;
    const mesh = this.layer(st);
    // The slot may have shown in another layer last time.
    for (const other of this.layers) if (other !== mesh) other.setMatrixAt(k, this.m.makeScale(0, 0, 0));
    // A clod is no haze: it stays solid, as a wet puff does.
    this.puffData.setY(k, Math.random()).setW(k, st.wet ?? (st.stretch !== undefined && !st.sheet ? 1 : 0));
    this.landed[k] = NaN;
    mesh.setColorAt(k, this.c.setHex(st.color).multiplyScalar(0.9 + Math.random() * 0.2));
    mesh.instanceColor!.needsUpdate = true;
  }

  private simulate(car: Car, world: World, dt: number) {
    this.frame++;
    const body = car.params.body;
    this.fwd.set(0, 0, 1).applyQuaternion(car.quat);
    this.right.set(1, 0, 0).applyQuaternion(car.quat);
    this.up.set(0, 1, 0).applyQuaternion(car.quat);
    this.shown.clear();
    // The wake lies along the way the car travels, not the way it points.
    const airSpeed = Math.hypot(car.vel.x, car.vel.z);
    if (airSpeed > 0.5) this.along.set(car.vel.x / airSpeed, 0, car.vel.z / airSpeed);
    for (let k = 0; k < MAX; k++) {
      const st = this.style[k]!;
      if (this.age[k]! >= st.life) continue;
      const mesh = this.layer(st);
      const a = (this.age[k]! += dt);
      const i = k * 3;
      if (a >= st.life) {
        mesh.setMatrixAt(k, this.m.makeScale(0, 0, 0));
        continue;
      }
      // A splat lies where it landed.
      const since = a - this.landed[k]!;
      if (st.splat !== undefined && since >= st.splat) {
        this.age[k] = st.life;
        mesh.setMatrixAt(k, this.m.makeScale(0, 0, 0));
        continue;
      }
      if (!(since >= 0)) this.vel[i + 1]! -= st.gravity * dt;
      this.air.set(0, 0, 0);
      const wake = airSpeed > 0.5 && !st.still && !(since >= 0) ? this.airAt(car, i, airSpeed) : 0;
      const damp = Math.exp(-st.drag * (st.gravity < 1 ? 1 + wake * (WAKE_GRIP - 1) : 1) * dt);
      for (let j = 0; j < 3; j++) {
        const air = this.air.getComponent(j);
        this.vel[i + j] = air + (this.vel[i + j]! - air) * damp;
        this.pos[i + j]! += this.vel[i + j]! * dt;
      }
      // A quarter of the particles look up the ground each frame: heightAt is the stage's full height query (1.2–1.7 ms
      // for a full 1200 on a fast computer), and a particle moves centimetres between lookups.
      if (Number.isNaN(this.ground[k]) || (k + this.frame) % 4 === 0) this.ground[k] = world.heightAt(this.pos[i]!, this.pos[i + 2]!);
      const ground = this.ground[k]!;
      if (this.pos[i + 1]! < ground) {
        this.pos[i + 1] = ground;
        this.vel[i + 1] = 0;
        if (st.splat !== undefined && Number.isNaN(this.landed[k])) {
          this.landed[k] = a;
          this.vel.fill(0, i, i + 3);
        }
      }
      const t = a / st.life;
      let size = (st.size + st.grow * Math.sqrt(t)) * (st.puff ? 1 : 1 - smooth(0.6, 1, t));
      // A sheet turned to the camera would fill the screen as it flies past it.
      if (st.sheet) size *= smooth(0.5, 2.5, Math.hypot(this.pos[i]! - this.eye.x, this.pos[i + 1]! - this.eye.y, this.pos[i + 2]! - this.eye.z));
      const splat = st.splat === undefined ? -1 : since >= 0 ? since / st.splat : 0;
      if (st.puff) this.puffData.setX(k, splat < 0 ? t : splat).setZ(k, (size = st.over ? size : this.underBody(car, body, i, size)));
      this.s.setScalar(size);
      this.turn.identity();
      const speed = Math.hypot(this.vel[i]!, this.vel[i + 1]!, this.vel[i + 2]!);
      if (splat > 0) {
        // Flat on the ground, spreading a little as it goes; a sheet lies down on its back.
        const wide = size * (1.6 + splat * 0.5);
        if (st.sheet) this.turn.setFromAxisAngle(this.v.set(1, 0, 0), -Math.PI / 2);
        this.s.set(wide, st.sheet ? wide : size * 0.3, st.sheet ? size * 0.05 : wide);
      } else if (st.sheet) {
        this.facing(i, speed, size, st);
      } else if (st.stretch && speed > 0.1) {
        // Long along the way it flies, thinner across, keeping its volume.
        const e = 1 + speed * st.stretch;
        this.turn.setFromUnitVectors(this.v.set(0, 1, 0), this.s.set(this.vel[i]! / speed, this.vel[i + 1]! / speed, this.vel[i + 2]! / speed));
        this.s.set(size / Math.sqrt(e), size * e, size / Math.sqrt(e));
      }
      this.m.compose(this.v.set(this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!), this.turn, this.s);
      mesh.setMatrixAt(k, this.m);
      this.shown.add(mesh);
    }
    // A hidden layer's matrices go up whole once it shows again. The first frame, behind the loading screen, draws every
    // layer, so none has its shaders built mid-run.
    for (const mesh of this.layers) mesh.instanceMatrix.needsUpdate = mesh.visible = this.frame === 1 || this.shown.has(mesh);
    this.puffData.needsUpdate = true;
  }

  /**
   * The air's velocity at particle `i` behind a car travelling along `along`, into `air`: drawn along after the car, in two
   * swirls that turn inwards along the road and up in the middle, and in uneven billows. All of it fades with the
   * distance behind the car and out to the sides. Returns how much of it is left there (0–1).
   */
  private airAt(car: Car, i: number, speed: number) {
    const { halfX, halfZ, topY, bottomY } = car.params.body;
    const { x: ax, z: az } = this.along;
    const dx = this.pos[i]! - car.pos.x;
    const dy = this.pos[i + 1]! - car.pos.y;
    const dz = this.pos[i + 2]! - car.pos.z;
    const behind = -(dx * ax + dz * az) - halfZ;
    if (behind < -halfZ || behind > WAKE_LENGTH * 4) return 0;
    const x = dx * az - dz * ax;
    // Out from the middle in half-widths of the car, a little wider further back, and up from the middle of its height.
    const wide = halfX * (1.2 + Math.max(0, behind) * 0.08);
    const u = x / wide;
    const h = (dy - bottomY) / (topY - bottomY);
    const near = Math.exp(-Math.max(0, behind) / WAKE_LENGTH) * smooth(-halfZ, 0.5, behind) * Math.exp(-u * u - Math.max(0, h - 0.5) ** 2 * 2);
    const fade = speed * near;
    const draw = fade * WAKE_DRAW;
    // A swirl round each point 0.8 half-widths out, half the car's height up.
    const swirl = fade * WAKE_SWIRL * 2;
    const inwards = (h - 0.5) * swirl * Math.tanh(u * 3);
    const cell = (v: number) => Math.floor(v / BILLOW_CELL) & (BILLOW_N - 1);
    const b = ((cell(this.pos[i + 2]!) * BILLOW_N + cell(this.pos[i + 1]!)) * BILLOW_N + cell(this.pos[i]!)) * 3;
    const billow = fade * WAKE_BILLOW;
    this.air.set(
      ax * draw + az * inwards + billows[b]! * billow,
      (0.8 - Math.abs(u)) * swirl * 0.5 + billows[b + 1]! * billow,
      az * draw - ax * inwards + billows[b + 2]! * billow,
    );
    return near;
  }

  /** A flying sheet: flat side to the camera, long along the way it flies. Sets `turn` and `s`. */
  private facing(i: number, speed: number, size: number, st: DustStyle) {
    const along = this.v.set(this.vel[i]!, this.vel[i + 1]!, this.vel[i + 2]!);
    // As it streaks past seen from the car: over the ground, what leaves a rolling tread flies nearly straight up.
    if (st.tread !== undefined) speed = along.sub(this.s.fromArray(this.thrownFrom, i)).length() * STREAK;
    if (speed > 0.1) along.normalize();
    else along.set(1, 0, 0);
    const toEye = this.s.set(this.eye.x - this.pos[i]!, this.eye.y - this.pos[i + 1]!, this.eye.z - this.pos[i + 2]!);
    toEye.addScaledVector(along, -toEye.dot(along));
    if (toEye.lengthSq() < 1e-6) toEye.set(0, 1, 0).addScaledVector(along, -along.y);
    toEye.normalize();
    this.m.makeBasis(along, this.across.crossVectors(toEye, along), toEye);
    this.turn.setFromRotationMatrix(this.m);
    const e = 1 + speed * (st.stretch ?? 0);
    this.s.set(size * e, size / Math.sqrt(e), size * 0.05);
  }

  /**
   * A solid puff under the car may not reach up through the floor: it keeps below the body's underside, and grows out
   * as it leaves from behind the bumper, so the cloud rolls out from under the car instead of rising through the boot.
   */
  private underBody(car: Car, body: Car['params']['body'], i: number, size: number) {
    const d = this.v.set(this.pos[i]! - car.pos.x, this.pos[i + 1]! - car.pos.y, this.pos[i + 2]! - car.pos.z);
    const z = d.dot(this.fwd) - (body.centerZ ?? 0);
    if (Math.abs(d.dot(this.right)) > body.halfX || z > body.halfZ) return size;
    // 0.85: the lumps reach 15 % past the radius.
    const room = (body.bottomY - d.dot(this.up) + Math.max(0, -body.halfZ - z) * 1.2) * 0.85;
    return Math.min(size, Math.max(0.04, room));
  }

  private layer(st: DustStyle) {
    return st.sheet ? (st.clear ? this.clearSheets : st.grain ? this.grainSheets : this.sheets) : st.puff ? this.puffs : this.solid;
  }
}
