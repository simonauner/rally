import { attribute, float, instancedDynamicBufferAttribute, mx_noise_float, normalLocal, normalView, positionLocal, vec3 } from 'three/tsl';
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
  /** Drawn as a lumpy toon-lit puff that noise eats away over its life, instead of shrinking. */
  puff?: boolean;
  /** Half the particles are this style instead, for two kinds thrown up together. */
  mix?: DustStyle;
}

/** Look per surface: gravel gives a haze, mud splashes, snow powder and asphalt only smoke on wheelspin. */
const STYLES: Record<SurfaceId, DustStyle> = {
  // Fewer, bigger puffs that clump behind the wheel and break up into flakes, like stylised smoke.
  gravel: { color: 0xd8c8a4, perSpeed: 0.25, perSlip: 2, slipMin: 0.5, life: 1.4, size: 0.2, grow: 0.8, gravity: -0.3, drag: 2, lift: 0.6, puff: true },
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

/**
 * Opaque, toon-lit puffs in hard bands, eaten away by noise from the rim in as they age (alpha erosion), the noise
 * twirling faster and faster: stylised smoke that needs no sorting. `data` gives per instance the share of life gone,
 * a seed and the radius.
 */
function puffMaterial(data: THREE.InstancedBufferAttribute) {
  const steps = new THREE.DataTexture(new Uint8Array([120, 190, 255, 255]), 4, 1, THREE.RedFormat);
  steps.magFilter = steps.minFilter = THREE.NearestFilter;
  steps.needsUpdate = true;
  const material = new THREE.MeshToonNodeMaterial({ color: 0xffffff, gradientMap: steps });
  // The outline pass draws a hull round every toon material, which would show the whole ball round an eroded puff.
  Object.assign(material, { isMeshToonMaterial: false, isMeshToonNodeMaterial: false });
  const puff = instancedDynamicBufferAttribute(data, 'vec3') as THREE.Node<'vec3'>;
  const t = puff.x;
  const seed = puff.y.mul(97);
  // The unit ball's own point: three places the instance before positionNode runs, so positionLocal is already moved.
  const p = attribute('position', 'vec3');
  // A lumpy ball, not a round one.
  material.positionNode = positionLocal.add(normalLocal.normalize().mul(mx_noise_float(p.mul(1.4).add(seed)).mul(puff.z).mul(0.15)));
  // Twirl the noise round the puff's axis, faster with age and with height.
  const angle = t.mul(t).mul(5).add(p.y.mul(0.4)).add(seed);
  const c = angle.cos();
  const s = angle.sin();
  const q = vec3(p.x.mul(c).sub(p.z.mul(s)), p.y, p.x.mul(s).add(p.z.mul(c)));
  // Thinnest at the rim, so it frays from the outside in, from the start: the chase camera sees each puff's first half second.
  material.opacityNode = mx_noise_float(q.mul(1.8).add(seed)).mul(0.5).add(0.5).add(normalView.z.mul(0.4));
  material.alphaTestNode = float(t.pow(0.8).mul(1.4).add(0.1));
  return material;
}

/** Dust, splashes and smoke from the wheels. Pure graphics, doesn't affect the physics. */
export class Dust {
  /** Both layers, solid and see-through; each particle shows in the one its style picks. */
  readonly mesh = new THREE.Group();
  private solid: THREE.InstancedMesh;
  private clear: THREE.InstancedMesh;
  private puffs: THREE.InstancedMesh;
  /** Per puff: the share of its life gone, a random seed for its shape, and its radius. */
  private puffData = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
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
  private right = new THREE.Vector3();
  private up = new THREE.Vector3();

  constructor() {
    const geo = new THREE.IcosahedronGeometry(1, lite ? 0 : 1);
    this.solid = new THREE.InstancedMesh(geo, new THREE.MeshToonMaterial({ color: 0xffffff }), MAX);
    // No depth writes: the instances aren't sorted, so a near one drawn first would hide those behind it. Not toon: the toon
    // outline (render/outline.ts) is an opaque hull behind each mesh and would show through.
    const haze = new THREE.MeshLambertNodeMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
    // Thickest where the ball faces the camera and gone at its rim, so the puffs blend into a haze instead of bubbles.
    haze.opacityNode = normalView.z.max(0).mul(0.7);
    this.clear = new THREE.InstancedMesh(geo, haze, MAX);
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, lite ? 1 : 2), puffMaterial(this.puffData), MAX);
    this.m.makeScale(0, 0, 0);
    for (const mesh of [this.solid, this.clear, this.puffs]) {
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
    this.simulate(car, world, dt);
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
    const mesh = this.layer(st);
    // The slot may have shown in another layer last time.
    for (const other of [this.solid, this.clear, this.puffs]) if (other !== mesh) other.setMatrixAt(k, this.m.makeScale(0, 0, 0));
    this.puffData.setY(k, Math.random());
    mesh.setColorAt(k, this.c.setHex(st.color).multiplyScalar(0.9 + Math.random() * 0.2));
    mesh.instanceColor!.needsUpdate = true;
  }

  private simulate(car: Car, world: World, dt: number) {
    this.frame++;
    const body = car.params.body;
    this.fwd.set(0, 0, 1).applyQuaternion(car.quat);
    this.right.set(1, 0, 0).applyQuaternion(car.quat);
    this.up.set(0, 1, 0).applyQuaternion(car.quat);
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
      let size = (st.size + st.grow * Math.sqrt(t)) * (st.puff ? 1 : 1 - smooth(0.6, 1, t));
      if (st.puff) this.puffData.setX(k, t).setZ(k, (size = this.underBody(car, body, i, size)));
      this.m.compose(this.v.set(this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!), this.q, this.s.setScalar(size));
      mesh.setMatrixAt(k, this.m);
    }
    this.solid.instanceMatrix.needsUpdate = this.clear.instanceMatrix.needsUpdate = this.puffs.instanceMatrix.needsUpdate = true;
    this.puffData.needsUpdate = true;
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
    return st.puff ? this.puffs : st.clear ? this.clear : this.solid;
  }
}
