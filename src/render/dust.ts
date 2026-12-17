import { normalView } from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { Car } from '../physics/car';
import type { SurfaceId } from '../physics/surfaces';
import type { World } from '../physics/world';
import { lite } from '../quality';

interface DustStyle {
  color: number;
  /** Particles per second and wheel per m/s of speed. */
  perSpeed: number;
  /** Particles per second and wheel per m/s of slip (wheelspin or slide). */
  perSlip: number;
  /** Slip below this (m/s) gives no slip dust. */
  slipMin: number;
  life: number;
  size: number;
  /** How much the puff grows over its lifetime (m). */
  grow: number;
  /** Positive = falls, negative = rises. */
  gravity: number;
  drag: number;
  lift: number;
  /** Drawn see-through (water, wet grit) instead of solid. */
  clear?: boolean;
  /** Half the particles are this style instead, for two kinds thrown up together. */
  mix?: DustStyle;
}

/** Look per surface: gravel gives a haze, mud splashes, snow powder and asphalt only smoke on wheelspin. */
const STYLES: Record<SurfaceId, DustStyle> = {
  // A faint low haze that spreads, not a solid cloud: footage of dry gravel stages shows little more, thickest in a slide.
  gravel: { color: 0xcdb892, perSpeed: 0.7, perSlip: 4, slipMin: 0.5, life: 1.5, size: 0.15, grow: 0.9, gravity: -0.02, drag: 2, lift: 0.25, clear: true },
  mud: { color: 0x5a4130, perSpeed: 0.5, perSlip: 9, slipMin: 0.5, life: 0.8, size: 0.12, grow: 0.15, gravity: 9, drag: 0.8, lift: 2.5 },
  snow: { color: 0xf3f6f9, perSpeed: 0.8, perSlip: 4, slipMin: 0.5, life: 1.2, size: 0.1, grow: 0.45, gravity: 0.3, drag: 2, lift: 0.7 },
  // The banks throw up a big powder cloud, like a car ploughing into the snow edge.
  snowbank: { color: 0xf3f6f9, perSpeed: 2.5, perSlip: 6, slipMin: 0.3, life: 1.8, size: 0.16, grow: 0.9, gravity: 0.2, drag: 2.2, lift: 1.6 },
  // Fords spray water to the sides, more the faster the car goes.
  water: { color: 0xdfeef5, perSpeed: 2.5, perSlip: 5, slipMin: 0.3, life: 0.7, size: 0.1, grow: 0.25, gravity: 9, drag: 0.6, lift: 4 },
  asphalt: { color: 0xd9d9d9, perSpeed: 0, perSlip: 3, slipMin: 4, life: 1.4, size: 0.15, grow: 0.6, gravity: -0.2, drag: 1.6, lift: 0.3 },
};

/** Water thrown off a wet road: a light mist that spreads and settles quickly. */
const WATER_SPRAY: DustStyle = { color: 0xd3d9dc, perSpeed: 0, perSlip: 0, slipMin: 0, life: 0.5, size: 0.05, grow: 0.25, gravity: 3, drag: 2.2, lift: 1.4, clear: true };

/** A wet road gives no dust: rain and thaw turn the gravel's cloud into a fine spray of wet grit and water that falls straight back. */
const WET_STYLES: Record<SurfaceId, DustStyle> = {
  ...STYLES,
  // Small specks, not lumps: anything bigger than a few cm reads as round balls. Little of it: in footage of wet gravel
  // stages the car throws up next to nothing, and the wet shows on the road.
  gravel: { color: 0x7a6650, perSpeed: 0.3, perSlip: 4, slipMin: 1, life: 0.45, size: 0.025, grow: 0.01, gravity: 9, drag: 0.6, lift: 2.2, clear: true, mix: WATER_SPRAY },
};

/** Snow thrown aside by a wheel ploughing into a bank: wet clumps that fall back, and fine powder that hangs in the air. */
const PLOUGH_CLUMPS: DustStyle = { color: 0xeef3f8, perSpeed: 0, perSlip: 0, slipMin: 0, life: 0.9, size: 0.09, grow: 0.05, gravity: 9, drag: 0.4, lift: 0 };
const PLOUGH_POWDER: DustStyle = { color: 0xf8fafc, perSpeed: 0, perSlip: 0, slipMin: 0, life: 1.8, size: 0.14, grow: 0.8, gravity: 0.3, drag: 2, lift: 0 };
/** Joules of ploughing work per particle: the spray follows the power the plough drag takes, in proportion to the snow moved. */
const PLOUGH_JOULES_PER_PARTICLE = 400;
/** The share of a ploughed car's speed the snow leaves it with, to the side. */
const PLOUGH_THROW = 0.45;
const PLOUGH_MAX_RATE = 70;

/** Exhaust puffs at idle: small, light grey, rise slowly and thin out. */
const EXHAUST: DustStyle = { color: 0xd4d8dc, perSpeed: 0, perSlip: 0, slipMin: 0, life: 1.2, size: 0.025, grow: 0.09, gravity: -0.5, drag: 1.8, lift: 0.1 };
/** Puffs per second and rpm: ~1.5 per second at idle, sparse but in time with the engine. */
const PUFFS_PER_RPM = 1 / 600;

/** Particles alive at once; the oldest give way to new ones. */
const MAX = lite ? 600 : 1200;
const MAX_RATE = 60;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Dust, splashes and smoke from the wheels. Pure graphics, doesn't affect the physics. */
export class Dust {
  /** Both layers, solid and see-through; each particle shows in the one its style picks. */
  readonly mesh = new THREE.Group();
  private solid: THREE.InstancedMesh;
  private clear: THREE.InstancedMesh;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private age = new Float32Array(MAX).fill(Infinity);
  private style: DustStyle[] = new Array(MAX).fill(STYLES.gravel);
  /** The ground under each particle; NaN until first looked up. */
  private ground = new Float32Array(MAX);
  private frame = 0;
  private next = 0;
  private debt = [0, 0, 0, 0];
  private ploughDebt = [0, 0, 0, 0];
  private puffDebt = 0;
  private tip = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private fwd = new THREE.Vector3();

  constructor() {
    const geo = new THREE.IcosahedronGeometry(1, lite ? 0 : 1);
    this.solid = new THREE.InstancedMesh(geo, new THREE.MeshToonMaterial({ color: 0xffffff }), MAX);
    // No depth writes: the instances aren't sorted, so a near one drawn first would hide those behind it. Not toon: the toon
    // outline (render/outline.ts) is an opaque hull behind each mesh and would show through.
    const haze = new THREE.MeshLambertNodeMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
    // Thickest where the ball faces the camera and gone at its rim, so the puffs blend into a haze instead of bubbles.
    haze.opacityNode = normalView.z.max(0).mul(0.7);
    this.clear = new THREE.InstancedMesh(geo, haze, MAX);
    this.m.makeScale(0, 0, 0);
    for (const mesh of [this.solid, this.clear]) {
      // The particles move across the whole stage; the mesh's own bounding sphere says nothing about where they are.
      mesh.frustumCulled = false;
      for (let i = 0; i < MAX; i++) {
        mesh.setMatrixAt(i, this.m);
        mesh.setColorAt(i, this.c.setHex(0xffffff));
      }
      this.mesh.add(mesh);
    }
  }

  /** `exhaust` gives the tailpipe outlet for the idle puffs (the car may have no visible pipe). */
  update(car: Car, world: World, dt: number, exhaust?: { exhaustTip(out: THREE.Vector3): boolean }) {
    this.emit(car, dt);
    if (exhaust) this.puff(car, exhaust, dt);
    this.simulate(world, dt);
  }

  private emit(car: Car, dt: number) {
    this.fwd.set(0, 0, 1).applyQuaternion(car.quat);
    const R = car.params.wheelRadius;
    car.wheels.forEach((w, i) => {
      if (!w.contact) {
        this.debt[i] = 0;
        this.ploughDebt[i] = 0;
        return;
      }
      this.plough(car, w, i, dt);
      const st = (car.world.weather === 'rain' || car.world.weather === 'thaw' ? WET_STYLES : STYLES)[w.surface];
      const vx = Math.max(Math.abs(car.forwardSpeed), 1.5);
      const slipLong = w.omega * R - car.forwardSpeed;
      const slip = Math.hypot(slipLong, w.tanAlpha * vx);
      const rate = Math.min(MAX_RATE, st.perSpeed * car.speed + (slip > st.slipMin ? st.perSlip * slip : 0));
      this.debt[i]! += rate * dt;
      while (this.debt[i]! >= 1) {
        this.debt[i]! -= 1;
        this.spawn(st.mix && Math.random() < 0.5 ? st.mix : st, w.contactW, car, slipLong);
      }
    });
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
    this.put(EXHAUST, this.tip, this.v.set(this.v.x + r(), this.v.y + EXHAUST.lift, this.v.z + r()));
  }

  private spawn(st: DustStyle, at: THREE.Vector3, car: Car, slipLong: number) {
    const r = () => Math.random() * 2 - 1;
    const spread = 0.5 + Math.abs(slipLong) * 0.1;
    // Keep part of the car's velocity, throw backwards on wheelspin, spread randomly and lift.
    this.v.copy(car.vel).multiplyScalar(0.3).addScaledVector(this.fwd, -slipLong * 0.35);
    this.v.set(this.v.x + r() * spread, this.v.y + st.lift * (0.6 + Math.random() * 0.8), this.v.z + r() * spread);
    this.put(st, this.s.set(at.x + r() * 0.15, at.y + 0.05, at.z + r() * 0.15), this.v);
  }

  private put(st: DustStyle, at: THREE.Vector3, vel: THREE.Vector3) {
    const k = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos.set([at.x, at.y, at.z], k * 3);
    this.vel.set([vel.x, vel.y, vel.z], k * 3);
    this.age[k] = 0;
    this.style[k] = st;
    this.ground[k] = NaN;
    const [mesh, other] = st.clear ? [this.clear, this.solid] : [this.solid, this.clear];
    // The slot may have shown in the other layer last time.
    other.setMatrixAt(k, this.m.makeScale(0, 0, 0));
    mesh.setColorAt(k, this.c.setHex(st.color).multiplyScalar(0.9 + Math.random() * 0.2));
    mesh.instanceColor!.needsUpdate = true;
  }

  private simulate(world: World, dt: number) {
    this.frame++;
    for (let k = 0; k < MAX; k++) {
      const st = this.style[k]!;
      if (this.age[k]! >= st.life) continue;
      const mesh = st.clear ? this.clear : this.solid;
      const a = (this.age[k]! += dt);
      const i = k * 3;
      if (a >= st.life) {
        mesh.setMatrixAt(k, this.m.makeScale(0, 0, 0));
        continue;
      }
      const damp = Math.exp(-st.drag * dt);
      this.vel[i + 1]! -= st.gravity * dt;
      for (let j = 0; j < 3; j++) {
        this.vel[i + j]! *= damp;
        this.pos[i + j]! += this.vel[i + j]! * dt;
      }
      // A quarter of the particles look up the ground each frame: heightAt is the stage's full height query (1.2–1.7 ms
      // for a full 1200 on a fast computer), and a particle moves centimetres between lookups.
      if (Number.isNaN(this.ground[k]) || (k + this.frame) % 4 === 0) this.ground[k] = world.heightAt(this.pos[i]!, this.pos[i + 2]!);
      const ground = this.ground[k]!;
      if (this.pos[i + 1]! < ground) {
        this.pos[i + 1] = ground;
        this.vel[i + 1] = 0;
      }
      const t = a / st.life;
      const size = (st.size + st.grow * Math.sqrt(t)) * (1 - smooth(0.6, 1, t));
      this.m.compose(this.v.set(this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!), this.q, this.s.setScalar(size));
      mesh.setMatrixAt(k, this.m);
    }
    this.solid.instanceMatrix.needsUpdate = this.clear.instanceMatrix.needsUpdate = true;
  }
}
