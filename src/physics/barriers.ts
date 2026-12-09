import { Quaternion, Vector3 } from 'three';
import type { Car } from './car';
import type { Stage } from './stage';

/** A whole barrier: two wooden posts and boards (kg). Light compared with the car, but noticeable. */
const MASS = 40;
const HEIGHT = 1.1;
const POST = 0.12;
const BOARD_Y = 0.85;
const BOARD_H = 0.3;
const BOARD_T = 0.06;
/** Half the depth within which a hit counts; thicker than the board so the car can't skip past it in one step. */
const HIT_DEPTH = 0.3;
const GRAVITY = 9.81;
/** Quadratic air drag per metre of flight (1/m): light boards with a big face slow down quickly. */
const DRAG = 0.04;
/** Sliding friction of wood on gravel. */
const FRICTION = 0.6;
/** The edge posts along the road (stage.poles): a stake the car barely notices (kg). */
export const POLE_RADIUS = 0.07;
export const POLE_HEIGHT = 1.1;
const POLE_MASS = 3;
/** Grid cell (m) for finding the posts near the car. */
const POLE_CELL = 10;

export interface BarrierPart {
  size: Vector3;
  color: 'post' | 'red' | 'white';
  pos: Vector3;
  quat: Quaternion;
  vel: Vector3;
  spin: Vector3;
  home: { pos: Vector3; quat: Quaternion };
  resting: boolean;
}

/** A part in flight: a barrier part, or a knocked-over edge post. */
type Flying = Pick<BarrierPart, 'size' | 'pos' | 'quat' | 'vel' | 'spin' | 'resting'>;

const poleKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

const tmpP = new Vector3();
const tmpR = new Vector3();
const tmpJ = new Vector3();
const tmpV = new Vector3();
const tmpQ = new Quaternion();
const tmpAxis = new Vector3();

/**
 * The barriers at the junctions and the edge posts along the road. They stay up until the car drives into
 * them; then the car takes a hit matching their mass and the parts fly off.
 */
export class Barriers {
  readonly parts: BarrierPart[] = [];
  /** The parts in `parts` belonging to each barrier, and whether it has been knocked down. */
  private groups: { from: number; to: number; down: boolean }[] = [];
  /** The knocked-over edge posts in the order they fell; `pole` is the index in stage.poles. */
  readonly fallen: (Flying & { pole: number })[] = [];
  private poleDown: Uint8Array;
  private poleGrid = new Map<number, number[]>();

  constructor(private stage: Stage) {
    this.poleDown = new Uint8Array(stage.poles.length);
    stage.poles.forEach((p, i) => {
      const key = poleKey(Math.floor(p.x / POLE_CELL), Math.floor(p.z / POLE_CELL));
      let list = this.poleGrid.get(key);
      if (!list) this.poleGrid.set(key, (list = []));
      list.push(i);
    });
    for (const r of stage.barriers) {
      const from = this.parts.length;
      const rot = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), r.yaw);
      const add = (lx: number, ly: number, size: Vector3, color: BarrierPart['color']) => {
        const pos = new Vector3(lx, ly, 0).applyQuaternion(rot).add(new Vector3(r.x, r.y, r.z));
        this.parts.push({ size, color, pos: pos.clone(), quat: rot.clone(), vel: new Vector3(), spin: new Vector3(), home: { pos, quat: rot }, resting: true });
      };
      for (const k of [-1, 1]) add(r.halfWidth * k, HEIGHT / 2, new Vector3(POST, HEIGHT, POST), 'post');
      const n = Math.round(r.halfWidth * 2);
      for (let i = 0; i < n; i++)
        add(-r.halfWidth + ((i + 0.5) * r.halfWidth * 2) / n, BOARD_Y, new Vector3((r.halfWidth * 2) / n, BOARD_H, BOARD_T), i % 2 ? 'white' : 'red');
      this.groups.push({ from, to: this.parts.length, down: false });
    }
    this.reset();
  }

  /** Puts all barriers back up. */
  reset() {
    for (const p of this.parts) {
      p.pos.copy(p.home.pos);
      p.quat.copy(p.home.quat);
      p.vel.set(0, 0, 0);
      p.spin.set(0, 0, 0);
      p.resting = true;
    }
    for (const g of this.groups) g.down = false;
    this.poleDown.fill(0);
    this.fallen.length = 0;
  }

  /** One physics step: hits from the car and parts in the air. */
  update(car: Car, dt: number) {
    this.stage.barriers.forEach((r, i) => {
      const g = this.groups[i]!;
      if (g.down) return;
      const cos = Math.cos(r.yaw);
      const sin = Math.sin(r.yaw);
      for (const lp of car.collisionPoints) {
        tmpP.copy(lp).applyQuaternion(car.quat).add(car.pos);
        const dx = tmpP.x - r.x;
        const dz = tmpP.z - r.z;
        const across = dx * cos - dz * sin;
        const along = dx * sin + dz * cos;
        const up = tmpP.y - r.y;
        if (Math.abs(across) > r.halfWidth || Math.abs(along) > HIT_DEPTH || up < 0 || up > HEIGHT) continue;
        this.knock(g, car, tmpP);
        return;
      }
    });

    const cx = Math.floor(car.pos.x / POLE_CELL);
    const cz = Math.floor(car.pos.z / POLE_CELL);
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cz - 1; j <= cz + 1; j++) for (const k of this.poleGrid.get(poleKey(i, j)) ?? []) if (!this.poleDown[k]) this.hitPole(k, car);

    for (const p of this.parts) this.fly(p, dt);
    for (const p of this.fallen) this.fly(p, dt);
  }

  /** Knocks the post over if it is inside the car's body box. */
  private hitPole(k: number, car: Car) {
    const pole = this.stage.poles[k]!;
    const b = car.params.body;
    // The post's point at the car's height, in the car's frame.
    tmpP.set(pole.x, Math.min(Math.max(car.pos.y, pole.y), pole.y + POLE_HEIGHT), pole.z);
    tmpR.copy(tmpP).sub(car.pos);
    tmpV.copy(tmpR).applyQuaternion(car.quatInv);
    if (Math.abs(tmpV.x) > b.halfX + POLE_RADIUS || Math.abs(tmpV.z - (b.centerZ ?? 0)) > b.halfZ + POLE_RADIUS || tmpV.y < b.bottomY || tmpV.y > b.topY) return;
    this.poleDown[k] = 1;
    const v = car.pointVelocity(tmpR, new Vector3());
    tmpJ.copy(v).multiplyScalar((-POLE_MASS * car.params.mass) / (POLE_MASS + car.params.mass));
    tmpJ.y = 0;
    car.applyImpulse(tmpJ, tmpR);
    const s = 1 + Math.random() * 0.6;
    this.fallen.push({
      pole: k,
      size: new Vector3(POLE_RADIUS * 2, POLE_HEIGHT, POLE_RADIUS * 2),
      pos: new Vector3(pole.x, pole.y + POLE_HEIGHT / 2, pole.z),
      quat: new Quaternion(),
      vel: new Vector3(v.x * s + (Math.random() - 0.5) * 2, 1 + Math.random() * 2 + v.length() * 0.1, v.z * s + (Math.random() - 0.5) * 2),
      spin: new Vector3((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 20),
      resting: false,
    });
  }

  /** One step of a part in the air or sliding on the ground. */
  private fly(p: Flying, dt: number) {
    if (p.resting) return;
    p.vel.y -= GRAVITY * dt;
    p.vel.multiplyScalar(1 / (1 + DRAG * p.vel.length() * dt));
    p.pos.addScaledVector(p.vel, dt);
    const w = p.spin.length();
    if (w > 1e-4) p.quat.premultiply(tmpQ.setFromAxisAngle(tmpAxis.copy(p.spin).divideScalar(w), w * dt));
    const ground = this.stage.heightAt(p.pos.x, p.pos.z) + Math.min(p.size.x, p.size.y, p.size.z) / 2;
    if (p.pos.y < ground) {
      p.pos.y = ground;
      // Coulomb friction: the ground's normal impulse (a bounce, or carrying the weight while sliding) brakes the part.
      const normal = p.vel.y < 0 ? -1.3 * p.vel.y : 0;
      if (p.vel.y < 0) p.vel.y *= -0.3;
      const h = Math.hypot(p.vel.x, p.vel.z);
      const f = h > 0 ? Math.max(0, 1 - (FRICTION * normal) / h) : 0;
      p.vel.x *= f;
      p.vel.z *= f;
      p.spin.multiplyScalar(Math.max(0, 1 - 6 * dt));
      if (p.vel.lengthSq() < 0.05 && w < 0.3) p.resting = true;
    }
  }

  private knock(g: { from: number; to: number; down: boolean }, car: Car, at: Vector3) {
    g.down = true;
    // Perfectly inelastic impact along the car's motion: the car gives the barrier its velocity.
    const m = car.params.mass;
    tmpR.copy(at).sub(car.pos);
    const v = car.pointVelocity(tmpR, new Vector3());
    tmpJ.copy(v).multiplyScalar((-MASS * m) / (MASS + m));
    tmpJ.y = 0;
    car.applyImpulse(tmpJ, tmpR);
    const impulse = tmpJ.length();
    const local = tmpR.clone().applyQuaternion(car.quat.clone().invert());
    if (impulse >= 250) {
      const normal = tmpJ.clone().normalize().applyQuaternion(car.quat.clone().invert());
      car.damageEvents.push({ local, normal, impulse, kind: 'object' });
      car.registerDamage(local, impulse, 'object', false);
    }
    for (let i = g.from; i < g.to; i++) {
      const p = this.parts[i]!;
      const k = 0.9 + Math.random() * 0.5;
      p.vel.set(v.x * k + (Math.random() - 0.5) * 3, 1.5 + Math.random() * 3 + v.length() * 0.1, v.z * k + (Math.random() - 0.5) * 3);
      p.spin.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 16);
      p.resting = false;
    }
  }
}
