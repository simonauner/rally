import { Quaternion, Vector3 } from 'three';
import type { Car } from './car';
import { FORMATS, TALL, type Sign } from './signs';
import type { Stage } from './stage';
import { rng } from './rng';
import { TREE_TOP, type Trunk } from './world';

/** How a hit throws the pieces: seeded, so a run (and a test) goes the same way every time. */
const random = rng(7);

/** A whole barrier: two wooden posts and boards (kg). Light compared with the car, but noticeable. */
const MASS = 40;
/** The barrier and the car bump each other with this restitution when it is shoved, not broken. */
const BARRIER_BOUNCE = 0.2;
const HEIGHT = 1.1;
const POST = 0.12;
const BOARD_Y = 0.85;
const BOARD_H = 0.3;
const BOARD_T = 0.06;
/** Where the stage turns, the barrier is taller, with a board of arrows above the bales in front of it (2 * BALE_RADIUS). */
const ARROW_HEIGHT = 2.35;
const ARROW_H = 0.8;
const heightOf = (r: Stage['barriers'][number]) => (r.arrow ? ARROW_HEIGHT : HEIGHT);
/** Half the depth within which a hit counts; thicker than the board so the car can't skip past it in one step. */
const HIT_DEPTH = 0.3;
/** The speed straight at the barrier (m/s, about 18 km/h) that breaks it in pieces, or sends a sign flying; slower, the car shoves it along whole. */
const BARRIER_BREAK = 5;
const GRAVITY = 9.81;
/** Quadratic air drag per metre of flight (1/m): light boards with a big face slow down quickly. */
const DRAG = 0.04;
/** Sliding friction of wood on gravel. */
const FRICTION = 0.6;
/** Corners within this height (m) of a part's lowest one count as touching the ground together. */
const CONTACT = 0.08;
/** A part lying with its weight this far (m) from its contact points is still tipping, not at rest. */
const TIP_REST = 0.4;
/** A thrown board with its centre within this height (m) of the ground lies flat. */
const FLAT = 0.2;
/** The edge posts along the road (stage.poles): a stake the car barely notices (kg). */
export const POLE_RADIUS = 0.07;
export const POLE_HEIGHT = 1.1;
const POLE_MASS = 3;
/** Grid cell (m) for finding the posts and fence sections near the car. */
const CELL = 10;
/**
 * A roundpole fence section (stage props of kind 'fence'), as drawn in landmarks.ts: a stake, and a rail slanting
 * from its foot (bottom face `y` up, tilted about its local x). It gives way when the car comes at the fence line
 * faster than FENCE_BREAK (m/s); slower, the car bounces off or slides along it (collision.ts).
 */
export const FENCE_POST = { w: 0.09, h: 1.3 };
export const FENCE_SLAT = { y: 0.55, w: 0.07, len: 2.9, tilt: -0.5 };
const FENCE_MASS = 15;
const FENCE_BREAK = 7;
/** How far ahead of the body a fence post is checked, so it breaks before the collision bounces the car off it. */
const FENCE_REACH = 0.4;
/**
 * Young trees, drawn with a stem thinner than SNAP_STEM (m across at the foot): it snaps when the car comes at it faster
 * than `snapSpeed`, and the tree falls; slower, it holds like any trunk (collision.ts). Wood's bending strength grows
 * with the cube of the stem, so the speed needed rises steeply: about 30 km/h at 15 cm, 65 km/h at 25 cm.
 */
const SNAP_STEM = 0.25;
const SNAP_SPEED = 18;
/** The drawn stem's width at the foot (m) per unit of the tree's scale (render/trees.ts). */
const STEM = 0.36;
/** What the car loses its speed to at SNAP_STEM (kg): breaking the stem and shoving the tree. As the strength, by the cube. */
const SNAP_MASS = 400;
/** How far a felled tree leans (rad) when it lies: its crown holds it up a little. */
const FELLED = 1.45;
/** The speed (m/s) at which the car snaps this trunk; Infinity for a tree too thick to give, a rock, a stump or a post. */
export const snapSpeed = (t: Trunk) => (t.hidden || t.scale * STEM >= SNAP_STEM ? Infinity : SNAP_SPEED * ((t.scale * STEM) / SNAP_STEM) ** 1.5);
/**
 * A round silage bale (stage props of kind 'bale'), lying on its side as drawn in landmarks.ts: heavy enough to dent
 * the car, light enough to be shoved away. Bales and the car bump each other with this restitution.
 */
export const BALE_RADIUS = 0.75;
const BALE_LENGTH = 1.25;
const BALE_MASS = 300;
const BALE_BOUNCE = 0.3;
/** The hay gives, so only a knock above this impulse (N s, about 5 m/s) dents the car. */
const BALE_SOFT = 1500;

/** One drawn part of a barrier: it follows the piece of the barrier it belongs to. */
interface BarrierPart {
  size: Vector3;
  /** 'left' and 'right': a white board with a red arrow, seen from the stage (its -z side). */
  color: 'post' | 'red' | 'white' | 'left' | 'right';
  pos: Vector3;
  quat: Quaternion;
  home: { pos: Vector3; quat: Quaternion };
  resting: boolean;
}

/** Something moving: a piece of a barrier, or a knocked-over edge post or fence part. */
interface Flying {
  size: Vector3;
  pos: Vector3;
  quat: Quaternion;
  vel: Vector3;
  spin: Vector3;
  resting: boolean;
  /** Height of its centre above the ground when lying there, for a round part (a bale on its side). Others rest on their lowest corner. */
  rest?: number;
  /** A thrown board, which comes to rest only flat on the ground, never on edge. */
  flat?: boolean;
  /** A felled tree, which turns about its foot (`pos`) instead of flying: about `axis`, `angle` so far at `rate` (rad/s). */
  topple?: { axis: Vector3; angle: number; rate: number };
}

/** A barrier, or a piece of a broken one, moving as one: its parts (index in Barriers.parts) at `off` in its own frame. */
type Piece = Flying & { parts: { i: number; off: Vector3 }[] };

interface BarrierGroup {
  from: number;
  to: number;
  /** Broken in pieces: the car no longer meets it. */
  down: boolean;
  /** The whole barrier standing, shoved about upright; the pieces once it is down. */
  pieces: Piece[];
}

/** A sponsor sign, moving as one; `down`: knocked over, the car no longer meets it. */
type MovingSign = Flying & { mass: number; down: boolean };

/** What a fallen part was: `id` is the index in stage.poles for a pole, in stage.trunks for a tree, in stage.props for the rest. */
type FallenKind = 'pole' | 'fencePost' | 'fenceSlat' | 'bale' | 'tree';

/** A small tree under the forest's (drawn by render/stage.ts), thin enough that the car doesn't feel it. */
export interface Sapling { x: number; y: number; z: number; height: number }
/** The car's bumper meets a sapling this high up (m) and pushes it over at its own speed; slower than SAPLING_SPEED (m/s) it lets it stand. */
const BUMPER = 0.6;
const SAPLING_SPEED = 1;

const cellKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
const addToGrid = (grid: Map<number, number[]>, x: number, z: number, i: number) => {
  const key = cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
  let list = grid.get(key);
  if (!list) grid.set(key, (list = []));
  list.push(i);
};
const UP = new Vector3(0, 1, 0);
const ACROSS = new Vector3(1, 0, 0);
const ALONG = new Vector3(0, 0, 1);

const tmpP = new Vector3();
const tmpR = new Vector3();
const tmpJ = new Vector3();
const tmpV = new Vector3();
const tmpQ = new Quaternion();
const tmpAxis = new Vector3();
const tmpC = new Vector3();
const tmpN = new Vector3();
const tmpK = new Vector3();
const tmpA = new Vector3();
const ZERO = new Vector3();

/**
 * A sign as it stands: a box from the ground to its top edge.
 * shortcut: the tall one's head, above any car, is left out and can dip into the ground as it tumbles;
 * give it boxes of its own, as a barrier's parts, if that shows.
 */
function standing(s: Sign): MovingSign {
  const [w, h, mass] = s.format === 'tall' ? [TALL.w, TALL.head.y + TALL.head.h / 2, TALL.mass] : [FORMATS[s.format].w, FORMATS[s.format].y + FORMATS[s.format].h, FORMATS[s.format].mass];
  return {
    size: new Vector3(w, h, POST), mass, down: false, pos: new Vector3(s.x, s.y + h / 2, s.z),
    quat: new Quaternion().setFromAxisAngle(UP, s.yaw), vel: new Vector3(), spin: new Vector3(), resting: true,
  };
}

/** A thrown part's start: the car's velocity scaled by k, some lift and a random spread and spin. */
function thrown(v: Vector3, k: number, lift: number, spread: number, spin: number): Pick<Flying, 'vel' | 'spin' | 'resting'> {
  return {
    vel: new Vector3(v.x * k + (random() - 0.5) * spread, lift * (1 + random()) + v.length() * 0.1, v.z * k + (random() - 0.5) * spread),
    spin: new Vector3((random() - 0.5) * spin, (random() - 0.5) * spin * 0.4, (random() - 0.5) * spin),
    resting: false,
  };
}

/**
 * The barriers at the junctions, the edge posts along the road and the fences on the fields. They stay up until
 * the car drives into them; then the car takes a hit matching their mass and the parts fly off. A barrier stands
 * loose: a slow car shoves it along, a fast one breaks it in two or three pieces. The sponsor signs stand as loose,
 * but a fast car sends them flying whole.
 */
export class Barriers {
  readonly parts: BarrierPart[] = [];
  /** The parts in `parts` belonging to each barrier, and how it lies. */
  readonly groups: BarrierGroup[] = [];
  /** The knocked-over edge posts and fence parts in the order they fell. */
  readonly fallen: (Flying & { kind: FallenKind; id: number })[] = [];
  /** The sponsor signs, as stage.signs. */
  signs: MovingSign[] = [];
  /** The saplings the car has run down, by index in what `plant` was given. */
  readonly flattened = new Map<number, Flying>();
  private saplings: Sapling[] = [];
  private saplingGrid = new Map<number, number[]>();
  private poleDown: Uint8Array;
  private poleGrid = new Map<number, number[]>();
  private fenceGrid = new Map<number, number[]>();
  private baleGrid = new Map<number, number[]>();
  /** The trunks that can snap, by index in stage.trunks. */
  private treeGrid = new Map<number, number[]>();
  /** The bales that have been touched, by index in stage.props; they are in `fallen` and move from there. */
  private bales = new Map<number, Flying & { kind: FallenKind; id: number }>();

  constructor(private stage: Stage) {
    this.poleDown = new Uint8Array(stage.poles.length);
    stage.poles.forEach((p, i) => addToGrid(this.poleGrid, p.x, p.z, i));
    stage.props.forEach((p, i) => p.kind === 'fence' && p.trunk && addToGrid(this.fenceGrid, p.x, p.z, i));
    stage.props.forEach((p, i) => p.kind === 'bale' && addToGrid(this.baleGrid, p.x, p.z, i));
    stage.trunks.forEach((t, i) => snapSpeed(t) < Infinity && addToGrid(this.treeGrid, t.x, t.z, i));
    for (const r of stage.barriers) {
      const from = this.parts.length;
      const height = heightOf(r);
      const rot = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), r.yaw);
      const add = (lx: number, ly: number, size: Vector3, color: BarrierPart['color']) => {
        const pos = new Vector3(lx, ly, 0).applyQuaternion(rot).add(new Vector3(r.x, r.y, r.z));
        this.parts.push({ size, color, pos: pos.clone(), quat: rot.clone(), home: { pos, quat: rot }, resting: true });
      };
      for (const k of [-1, 1]) add(r.halfWidth * k, height / 2, new Vector3(POST, height, POST), 'post');
      const n = Math.round(r.halfWidth * 2);
      for (let i = 0; i < n; i++) {
        const x = -r.halfWidth + ((i + 0.5) * r.halfWidth * 2) / n;
        add(x, BOARD_Y, new Vector3((r.halfWidth * 2) / n, BOARD_H, BOARD_T), i % 2 ? 'white' : 'red');
        if (r.arrow) add(x, ARROW_HEIGHT - ARROW_H / 2, new Vector3((r.halfWidth * 2) / n, ARROW_H, BOARD_T), r.arrow > 0 ? 'left' : 'right');
      }
      this.groups.push({ from, to: this.parts.length, down: false, pieces: [] });
    }
    this.reset();
  }

  /** The saplings that fall when the car drives into them. Only for show: they never slow the car, so times don't depend on them. */
  plant(saplings: Sapling[]) {
    this.saplings = saplings;
    saplings.forEach((t, i) => addToGrid(this.saplingGrid, t.x, t.z, i));
  }

  /** Puts all barriers back up. */
  reset() {
    this.stage.barriers.forEach((r, k) => {
      const g = this.groups[k]!;
      const quat = new Quaternion().setFromAxisAngle(UP, r.yaw);
      const inv = quat.clone().invert();
      // Its centre, half its height above the foot, the height it slides at.
      const pos = new Vector3(r.x, r.y + heightOf(r) / 2, r.z);
      const parts = [];
      for (let i = g.from; i < g.to; i++) parts.push({ i, off: this.parts[i]!.home.pos.clone().sub(pos).applyQuaternion(inv) });
      const whole = { size: new Vector3(r.halfWidth * 2, heightOf(r), POST), pos, quat, vel: new Vector3(), spin: new Vector3(), resting: true, parts };
      g.down = false;
      g.pieces = [whole];
      this.place(whole);
    });
    this.signs = this.stage.signs.map(standing);
    this.poleDown.fill(0);
    for (const p of this.stage.props) if (p.trunk) p.trunk.broken = false;
    for (const list of this.treeGrid.values()) for (const k of list) this.stage.trunks[k]!.broken = false;
    this.fallen.length = 0;
    this.flattened.clear();
    this.bales.clear();
  }

  /** One physics step: hits from the car and parts in the air. */
  update(car: Car, dt: number) {
    let reach = 0;
    for (const lp of car.collisionPoints) reach = Math.max(reach, lp.length());
    for (const g of this.groups) if (!g.down && this.hitBarrier(g.pieces[0]!, MASS, car, reach)) this.knock(g, car, tmpP);
    for (const s of this.signs) {
      if (!s.down && this.hitBarrier(s, s.mass, car, reach)) {
        s.down = true;
        const v = this.hitCar(car, tmpP, s.mass);
        Object.assign(s, thrown(v, 0.7 + random() * 0.3, 1.5, 2, 3), { flat: true });
        // Bowled over the way the car drives.
        s.spin.addScaledVector(tmpC.crossVectors(UP, v).normalize(), 3);
      }
      this.fly(s, dt);
    }

    const cx = Math.floor(car.pos.x / CELL);
    const cz = Math.floor(car.pos.z / CELL);
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cz - 1; j <= cz + 1; j++) {
        for (const k of this.poleGrid.get(cellKey(i, j)) ?? []) if (!this.poleDown[k]) this.hitPole(k, car);
        for (const k of this.fenceGrid.get(cellKey(i, j)) ?? []) this.hitFence(k, car);
        for (const k of this.baleGrid.get(cellKey(i, j)) ?? []) if (!this.bales.has(k)) this.bumpBale(k, car);
        for (const k of this.treeGrid.get(cellKey(i, j)) ?? []) this.hitTree(k, car);
        for (const k of this.saplingGrid.get(cellKey(i, j)) ?? []) if (!this.flattened.has(k)) this.hitSapling(k, car);
      }
    // The moving bales: against the car wherever they have got to, and against each other.
    for (const [k, bale] of this.bales) {
      this.bumpBale(k, car);
      if (bale.resting) continue;
      const bx = Math.floor(bale.pos.x / CELL);
      const bz = Math.floor(bale.pos.z / CELL);
      for (let i = bx - 1; i <= bx + 1; i++) for (let j = bz - 1; j <= bz + 1; j++) for (const o of this.baleGrid.get(cellKey(i, j)) ?? []) if (o !== k) this.baleOnBale(bale, o);
    }

    for (const g of this.groups)
      for (const p of g.pieces)
        if (!p.resting) {
          this.fly(p, dt);
          this.place(p);
        }
    for (const p of this.fallen) (p.topple ? this.fell(p, dt) : this.fly(p, dt));
    for (const p of this.flattened.values()) this.fell(p, dt);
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
    const v = this.hitCar(car, tmpP, POLE_MASS);
    this.fallen.push({
      kind: 'pole',
      id: k,
      size: new Vector3(POLE_RADIUS * 2, POLE_HEIGHT, POLE_RADIUS * 2),
      pos: new Vector3(pole.x, pole.y + POLE_HEIGHT / 2, pole.z),
      quat: new Quaternion(),
      ...thrown(v, 1 + random() * 0.6, 1, 2, 20),
    });
  }

  /** Breaks the fence section if the car comes at the fence line hard, just before the collision would bounce it off. */
  private hitFence(k: number, car: Car) {
    const prop = this.stage.props[k]!;
    const t = prop.trunk!;
    if (t.broken) return;
    const b = car.params.body;
    if (car.pos.y + b.bottomY > t.y + FENCE_POST.h) return;
    // The post in the car's frame, seen from above.
    tmpV.set(t.x - car.pos.x, 0, t.z - car.pos.z).applyQuaternion(car.quatInv);
    const reach = t.r + FENCE_REACH;
    if (Math.abs(tmpV.x) > b.halfX + reach || Math.abs(tmpV.z - (b.centerZ ?? 0)) > b.halfZ + reach) return;
    // The speed straight at the fence line, from the car's side of it.
    const nx = Math.cos(prop.yaw);
    const nz = -Math.sin(prop.yaw);
    const side = Math.sign((car.pos.x - t.x) * nx + (car.pos.z - t.z) * nz) || 1;
    if (-side * (car.vel.x * nx + car.vel.z * nz) < FENCE_BREAK) return;
    t.broken = true;
    const v = this.hitCar(car, tmpP.set(t.x, car.pos.y, t.z), FENCE_MASS);
    const yaw = new Quaternion().setFromAxisAngle(UP, prop.yaw);
    const slat = yaw.clone().multiply(new Quaternion().setFromAxisAngle(ACROSS, FENCE_SLAT.tilt));
    const foot = new Vector3(prop.x, prop.y, prop.z);
    this.fallen.push(
      {
        kind: 'fencePost',
        id: k,
        size: new Vector3(FENCE_POST.w, FENCE_POST.h, FENCE_POST.w),
        pos: foot.clone().setY(prop.y + FENCE_POST.h / 2),
        quat: yaw,
        ...thrown(v, 0.6 + random() * 0.4, 1, 2, 12),
      },
      {
        kind: 'fenceSlat',
        id: k,
        size: new Vector3(FENCE_SLAT.w, FENCE_SLAT.w, FENCE_SLAT.len),
        pos: new Vector3(0, FENCE_SLAT.w / 2, 0).applyQuaternion(slat).add(foot).setY(prop.y + FENCE_SLAT.y + FENCE_SLAT.w / 2),
        quat: slat,
        ...thrown(v, 0.8 + random() * 0.5, 1.5, 3, 10),
      },
    );
  }

  /** Snaps a young tree if the car comes at it fast enough, just before the collision would bounce the car off it. */
  private hitTree(k: number, car: Car) {
    const t = this.stage.trunks[k]!;
    if (t.broken) return;
    const b = car.params.body;
    // A tree up on a bank stands above a car in the cut below it.
    if (car.pos.y + b.topY < t.y) return;
    tmpV.set(t.x - car.pos.x, 0, t.z - car.pos.z).applyQuaternion(car.quatInv);
    const reach = t.r + FENCE_REACH;
    if (Math.abs(tmpV.x) > b.halfX + reach || Math.abs(tmpV.z - (b.centerZ ?? 0)) > b.halfZ + reach) return;
    // The speed straight at the stem, from the car's middle: a car brushing past it with its side doesn't snap it.
    tmpN.set(t.x - car.pos.x, 0, t.z - car.pos.z).normalize();
    const at = car.vel.x * tmpN.x + car.vel.z * tmpN.z;
    const need = snapSpeed(t);
    if (at < need) return;
    t.broken = true;
    const stem = t.scale * STEM;
    const v = this.hitCar(car, tmpP.set(t.x, car.pos.y, t.z), SNAP_MASS * (stem / SNAP_STEM) ** 3);
    const height = (t.tall ?? t.scale) * TREE_TOP;
    // It falls the way the car drives, pushed at bumper height and pulled down by its own weight.
    const way = tmpC.set(v.x, 0, v.z).normalize();
    this.fallen.push({
      kind: 'tree',
      id: k,
      size: new Vector3(stem, height, stem),
      pos: new Vector3(t.x, t.y, t.z),
      quat: new Quaternion(),
      vel: new Vector3(),
      spin: new Vector3(),
      resting: false,
      topple: { axis: new Vector3().crossVectors(UP, way).normalize(), angle: 0, rate: (at * 0.5) / height },
    });
  }

  /** Runs a sapling down if it is under the car's body and the car moves. */
  private hitSapling(k: number, car: Car) {
    const t = this.saplings[k]!;
    const b = car.params.body;
    if (car.pos.y + b.topY < t.y || car.pos.y + b.bottomY > t.y + t.height) return;
    tmpV.set(t.x - car.pos.x, 0, t.z - car.pos.z).applyQuaternion(car.quatInv);
    if (Math.abs(tmpV.x) > b.halfX || Math.abs(tmpV.z - (b.centerZ ?? 0)) > b.halfZ) return;
    const way = tmpC.set(car.vel.x, 0, car.vel.z);
    const speed = way.length();
    if (speed < SAPLING_SPEED) return;
    this.flattened.set(k, {
      size: new Vector3(0, t.height, 0),
      pos: new Vector3(t.x, t.y, t.z),
      quat: new Quaternion(),
      vel: new Vector3(),
      spin: new Vector3(),
      resting: false,
      topple: { axis: new Vector3().crossVectors(UP, way).normalize(), angle: 0, rate: speed / BUMPER },
    });
  }

  /** One step of a felled tree falling over about its foot, as a rod: faster the further it leans. */
  private fell(p: Flying, dt: number) {
    const f = p.topple!;
    if (p.resting) return;
    f.rate += ((1.5 * GRAVITY) / p.size.y) * Math.sin(f.angle) * dt;
    f.angle = Math.min(FELLED, f.angle + f.rate * dt);
    if (f.angle === FELLED) p.resting = true;
    p.quat.setFromAxisAngle(f.axis, f.angle);
  }

  /** The bale's centre: where it lies, or where it has been shoved to. */
  private baleAt(k: number, out: Vector3) {
    const moved = this.bales.get(k);
    if (moved) return out.copy(moved.pos);
    const p = this.stage.props[k]!;
    return out.set(p.x, p.y + BALE_RADIUS, p.z);
  }

  /** The bale as a moving part, put in `fallen` the first time it is touched. */
  private bale(k: number) {
    let b = this.bales.get(k);
    if (!b) {
      const p = this.stage.props[k]!;
      // As drawn: a cylinder with its axis along y, laid on its side about z, then turned by the yaw.
      const quat = new Quaternion().setFromAxisAngle(UP, p.yaw).multiply(new Quaternion().setFromAxisAngle(ALONG, Math.PI / 2));
      b = { kind: 'bale', id: k, size: new Vector3(BALE_RADIUS * 2, BALE_LENGTH, BALE_RADIUS * 2), rest: BALE_RADIUS, pos: this.baleAt(k, new Vector3()), quat, vel: new Vector3(), spin: new Vector3(), resting: true };
      this.bales.set(k, b);
      this.fallen.push(b);
    }
    return b;
  }

  /** The car against a bale, seen from above as the body's rectangle against a circle: both bounce, the car takes the knock. */
  private bumpBale(k: number, car: Car) {
    const c = this.baleAt(k, tmpC);
    const b = car.params.body;
    if (car.pos.y + b.bottomY > c.y + BALE_RADIUS) return;
    const cz = b.centerZ ?? 0;
    tmpV.set(c.x - car.pos.x, 0, c.z - car.pos.z).applyQuaternion(car.quatInv);
    const px = Math.min(b.halfX, Math.max(-b.halfX, tmpV.x));
    const pz = Math.min(b.halfZ, Math.max(-b.halfZ, tmpV.z - cz)) + cz;
    const d = Math.hypot(tmpV.x - px, tmpV.z - pz);
    if (d >= BALE_RADIUS) return;
    // The normal from the body towards the bale; straight ahead or back if its centre is inside the body.
    if (d > 1e-6) tmpN.set((tmpV.x - px) / d, 0, (tmpV.z - pz) / d);
    else tmpN.set(0, 0, Math.sign(tmpV.z - cz) || 1);
    tmpR.set(px, (b.bottomY + b.topY) / 2, pz).applyQuaternion(car.quat);
    tmpN.applyQuaternion(car.quat).setY(0).normalize();
    const bale = this.bale(k);
    bale.pos.addScaledVector(tmpN, BALE_RADIUS - d);
    const vRel = car.pointVelocity(tmpR, tmpP).dot(tmpN) - bale.vel.dot(tmpN);
    if (vRel <= 0) return;
    const j = ((1 + BALE_BOUNCE) * vRel * BALE_MASS * car.params.mass) / (BALE_MASS + car.params.mass);
    car.applyImpulse(tmpJ.copy(tmpN).multiplyScalar(-j), tmpR);
    this.dent(car, tmpR, tmpJ, BALE_SOFT);
    bale.vel.addScaledVector(tmpN, j / BALE_MASS);
    bale.spin.y += (random() - 0.5) * vRel * 0.3;
    bale.resting = false;
  }

  /** A moving bale against another one, the same mass: they bounce off each other. */
  private baleOnBale(a: Flying, k: number) {
    const c = this.baleAt(k, tmpC);
    tmpN.set(c.x - a.pos.x, 0, c.z - a.pos.z);
    const d = tmpN.length();
    if (d >= BALE_RADIUS * 2 || d < 1e-6 || Math.abs(c.y - a.pos.y) > BALE_RADIUS * 2) return;
    tmpN.divideScalar(d);
    const b = this.bale(k);
    a.pos.addScaledVector(tmpN, -(BALE_RADIUS * 2 - d) / 2);
    b.pos.addScaledVector(tmpN, (BALE_RADIUS * 2 - d) / 2);
    const vRel = a.vel.dot(tmpN) - b.vel.dot(tmpN);
    if (vRel <= 0) return;
    const dv = ((1 + BALE_BOUNCE) * vRel) / 2;
    a.vel.addScaledVector(tmpN, -dv);
    b.vel.addScaledVector(tmpN, dv);
    b.resting = false;
  }

  /** Damage from an impulse J on the car at r (world, relative to the car), if it is a hard knock. */
  private dent(car: Car, r: Vector3, J: Vector3, min = 250) {
    const impulse = J.length();
    if (impulse < min) return;
    const inv = car.quat.clone().invert();
    const local = r.clone().applyQuaternion(inv);
    car.damageEvents.push({ local, normal: J.clone().normalize().applyQuaternion(inv), impulse, kind: 'object' });
    car.registerDamage(local, impulse, 'object', false);
  }

  /**
   * A perfectly inelastic hit at `at` along the car's motion: the car gives a mass of `mass` its velocity,
   * and takes damage if that is a hard knock. Returns the car's velocity there.
   */
  private hitCar(car: Car, at: Vector3, mass: number) {
    const m = car.params.mass;
    tmpR.copy(at).sub(car.pos);
    const v = car.pointVelocity(tmpR, new Vector3());
    tmpJ.copy(v).multiplyScalar((-mass * m) / (mass + m));
    tmpJ.y = 0;
    car.applyImpulse(tmpJ, tmpR);
    this.dent(car, tmpR, tmpJ);
    return v;
  }

  /** One step of a part in the air or sliding on the ground. */
  private fly(p: Flying, dt: number) {
    if (p.resting) return;
    p.vel.y -= GRAVITY * dt;
    p.vel.multiplyScalar(1 / (1 + DRAG * p.vel.length() * dt));
    p.pos.addScaledVector(p.vel, dt);
    const w = p.spin.length();
    if (w > 1e-4) p.quat.premultiply(tmpQ.setFromAxisAngle(tmpAxis.copy(p.spin).divideScalar(w), w * dt));
    // shortcut: the ground is the height under the centre, flat across the part; upgrade if pieces must lie right on steep verges.
    const ground = this.stage.heightAt(p.pos.x, p.pos.z);
    const low = p.rest === undefined ? this.lowest(p, tmpA) : p.pos.y - p.rest;
    if (low >= ground) return;
    p.pos.y += ground - low;
    // Coulomb friction: the ground's normal impulse (a bounce, or carrying the weight while sliding) brakes the part.
    const normal = p.vel.y < 0 ? -1.3 * p.vel.y : 0;
    if (p.vel.y < 0) p.vel.y *= -0.3;
    const h = Math.hypot(p.vel.x, p.vel.z);
    const f = h > 0 ? Math.max(0, 1 - (FRICTION * normal) / h) : 0;
    p.vel.x *= f;
    p.vel.z *= f;
    // Its weight, off its contact points, tips it over them until it lies on a face: a rod's moment of inertia about that point.
    let offset = 0;
    if (p.rest === undefined) {
      const rx = p.pos.x - tmpA.x;
      const rz = p.pos.z - tmpA.z;
      const inertia = rx * rx + rz * rz + (p.pos.y - ground) ** 2 + p.size.lengthSq() / 12;
      p.spin.x += ((GRAVITY * rz) / inertia) * dt;
      p.spin.z -= ((GRAVITY * rx) / inertia) * dt;
      offset = Math.hypot(rx, rz);
    }
    p.spin.multiplyScalar(Math.max(0, 1 - 6 * dt));
    if (p.vel.lengthSq() < 0.05 && w < 0.3 && offset < TIP_REST && !(p.flat && p.pos.y - ground > FLAT)) p.resting = true;
  }

  /**
   * The height of the part's lowest corner (the corners of its boxes, turned with it); `at` gets the middle of the
   * corners touching down with it, to tip the part about.
   */
  private lowest(p: Flying, at: Vector3) {
    const parts = (p as Partial<Piece>).parts;
    const each = (fn: (c: Vector3) => void) => {
      for (let k = 0; k < (parts?.length ?? 1); k++) {
        const size = parts ? this.parts[parts[k]!.i]!.size : p.size;
        const off = parts ? parts[k]!.off : ZERO;
        for (let c = 0; c < 8; c++) {
          tmpK.set((c & 1 ? 0.5 : -0.5) * size.x + off.x, (c & 2 ? 0.5 : -0.5) * size.y + off.y, (c & 4 ? 0.5 : -0.5) * size.z + off.z);
          fn(tmpK.applyQuaternion(p.quat).add(p.pos));
        }
      }
    };
    let min = Infinity;
    each((c) => (min = Math.min(min, c.y)));
    let n = 0;
    at.set(0, 0, 0);
    each((c) => c.y < min + CONTACT && (at.add(c), n++));
    at.divideScalar(n);
    return min;
  }

  /** Moves the piece's parts with it. */
  private place(p: Piece) {
    for (const { i, off } of p.parts) {
      const part = this.parts[i]!;
      part.pos.copy(off).applyQuaternion(p.quat).add(p.pos);
      part.quat.copy(p.quat);
      part.resting = p.resting;
    }
  }

  /**
   * The car against a standing barrier or sign, seen as a board with the car's side as its front: a point past that
   * face shoves it along. Returns true, with the point in tmpP, if the car comes at it fast enough to knock it down.
   */
  private hitBarrier(b: Flying, mass: number, car: Car, reach: number): boolean {
    const halfWidth = b.size.x / 2;
    // No collision point can be inside a barrier whose box lies farther away than the car's farthest point.
    const far = reach + halfWidth + HIT_DEPTH;
    if ((car.pos.x - b.pos.x) ** 2 + (car.pos.z - b.pos.z) ** 2 > far * far) return false;
    // It stays upright, turned only about y.
    const yaw = 2 * Math.atan2(b.quat.y, b.quat.w);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const side = Math.sign((car.pos.x - b.pos.x) * sin + (car.pos.z - b.pos.z) * cos) || 1;
    // The point furthest past the face on the car's side; HIT_DEPTH beyond it the car has gone through in one step.
    let deepest = Infinity;
    for (const lp of car.collisionPoints) {
      tmpV.copy(lp).applyQuaternion(car.quat).add(car.pos);
      const dx = tmpV.x - b.pos.x;
      const dz = tmpV.z - b.pos.z;
      const along = side * (dx * sin + dz * cos);
      const up = tmpV.y - b.pos.y + b.size.y / 2;
      if (Math.abs(dx * cos - dz * sin) > halfWidth || along > POST / 2 || along < -HIT_DEPTH || up < 0 || up > b.size.y || along >= deepest) continue;
      deepest = along;
      tmpP.copy(tmpV);
    }
    if (deepest === Infinity) return false;
    // From the car into the barrier.
    tmpN.set(-side * sin, 0, -side * cos);
    tmpR.copy(tmpP).sub(car.pos);
    const closing = car.pointVelocity(tmpR, tmpV).sub(b.vel).dot(tmpN);
    if (closing >= BARRIER_BREAK) return true;
    b.pos.addScaledVector(tmpN, POST / 2 - deepest);
    b.resting = false;
    if (closing <= 0) return false;
    const j = ((1 + BARRIER_BOUNCE) * closing * mass * car.params.mass) / (mass + car.params.mass);
    car.applyImpulse(tmpJ.copy(tmpN).multiplyScalar(-j), tmpR);
    this.dent(car, tmpR, tmpJ);
    b.vel.addScaledVector(tmpN, j / mass);
    // Pushed off its middle, it turns: a rod's moment of inertia about its centre.
    const arm = tmpC.copy(tmpP).sub(b.pos).cross(tmpJ.negate());
    b.spin.y += arm.y / ((mass * (2 * halfWidth) ** 2) / 12);
    return false;
  }

  /** Breaks the barrier in two or three pieces across its width, thrown off by the car. */
  private knock(g: BarrierGroup, car: Car, at: Vector3) {
    g.down = true;
    const whole = g.pieces[0]!;
    const v = this.hitCar(car, at, MASS);
    const count = random() < 0.5 ? 2 : 3;
    const halfWidth = whole.size.x / 2;
    g.pieces = [];
    for (let k = 0; k < count; k++) {
      const parts = whole.parts.filter(({ off }) => Math.min(count - 1, Math.floor(((off.x + halfWidth) / (2 * halfWidth)) * count)) === k);
      if (!parts.length) continue;
      const mid = parts.reduce((m, { off }) => m.add(off), new Vector3()).divideScalar(parts.length);
      const piece: Piece = {
        size: new Vector3((2 * halfWidth) / count, whole.size.y, POST),
        pos: mid.clone().applyQuaternion(whole.quat).add(whole.pos),
        quat: whole.quat.clone(),
        parts: parts.map(({ i, off }) => ({ i, off: off.clone().sub(mid) })),
        ...thrown(v, 0.9 + random() * 0.5, 1.5, 3, 10),
      };
      g.pieces.push(piece);
    }
  }
}
