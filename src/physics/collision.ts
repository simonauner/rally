import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Car } from './car';
import type { World } from './world';

export interface DamageEvent {
  /** Hit point in the body's local coordinates. */
  local: Vector3;
  /** Direction the body is pushed away, local. */
  normal: Vector3;
  /** Impuls (Ns). */
  impulse: number;
  kind: 'object' | 'ground';
}

interface Contact {
  r: Vector3;
  rLocal: Vector3;
  n: Vector3;
  depth: number;
  lambda: number;
  tangent: Vector3;
  vTarget: number;
  denomN: number;
  mu: number;
  kind: 'object' | 'ground';
  /** How far the soil gives way under a body hitting a steep bank or road cut: 0 not at all, 1 fully. */
  give: number;
}

/** Soil starts to give way under a body hitting a bank steeper than this (30°: no road is that steep)... */
const BANK_SOFT = Math.cos(Math.PI / 6);
/** ...and gives way fully at 40°. Gradually, so that a bank just past 30° does not stop a car dead in one step. */
const BANK_FULL = Math.cos((40 * Math.PI) / 180);
/** How fast a body has to hit such a bank for the soil to give way (m/s). */
const BANK_DIG = 1;

const tmpV = new Vector3();
const tmpW = new Vector3();
const tmpA = new Vector3();
const tmpB = new Vector3();
const tmpC = new Vector3();
const tmpQ = new Quaternion();
const tmpL = new Vector3();

function invMassTerm(car: Car, r: Vector3, n: Vector3): number {
  // 1/m + n · ((I^-1 (r × n)) × r)
  tmpA.crossVectors(r, n);
  car.invInertiaWorld(tmpA, tmpB);
  tmpC.crossVectors(tmpB, r);
  return 1 / car.params.mass + n.dot(tmpC);
}

/** Sequential impulse solver against the ground (underbody, roof) and static boxes. */
export function collide(car: Car, world: World, dt: number) {
  const contacts: Contact[] = [];
  const pw = new Vector3();
  const n = new Vector3();
  const body = car.params.body;
  // Only near the edge is the wall looked up for every point; it costs a search along the road each time.
  const nearWall = world.wallClearance(car.pos.x, car.pos.z) < Math.hypot(body.halfX, body.halfZ + Math.abs(body.centerZ ?? 0)) + 1;

  for (const lp of car.collisionPoints) {
    pw.copy(lp).applyQuaternion(car.quat).add(car.pos);

    const h = world.groundAt(pw.x, pw.z);
    if (pw.y < h) {
      world.normalAt(pw.x, pw.z, n);
      pushContact(car, contacts, lp, pw, n, h - pw.y, 0.6, 'ground');
    }

    for (const b of world.boxes) {
      if (pw.x < b.minX || pw.x > b.maxX || pw.y < b.minY || pw.y > b.maxY || pw.z < b.minZ || pw.z > b.maxZ) continue;
      // The smallest penetration decides the surface normal.
      const d = [pw.x - b.minX, b.maxX - pw.x, pw.y - b.minY, b.maxY - pw.y, pw.z - b.minZ, b.maxZ - pw.z];
      let k = 0;
      for (let i = 1; i < 6; i++) if (d[i]! < d[k]!) k = i;
      n.set(0, 0, 0);
      if (k === 0) n.x = -1;
      else if (k === 1) n.x = 1;
      else if (k === 2) n.y = -1;
      else if (k === 3) n.y = 1;
      else if (k === 4) n.z = -1;
      else n.z = 1;
      pushContact(car, contacts, lp, pw, n, d[k]!, 0.4, 'object');
    }

    if (nearWall) {
      const depth = world.corridorWall(pw.x, pw.z, n);
      if (depth > 0) pushContact(car, contacts, lp, pw, n, depth, 0.4, 'object');
    }
  }
  collideTrunks(car, world, contacts);
  if (contacts.length === 0) return;

  for (const c of contacts) {
    const closing = -car.pointVelocity(c.r, tmpV).dot(c.n);
    // A body that hits a steep bank digs into the soil, which gives way: it holds the car back, not up, so it is no
    // ramp. A body pressing on it slowly, as climbing out of a ditch, it bears.
    if (c.kind === 'ground' && c.n.y < BANK_SOFT && closing > BANK_DIG) {
      c.give = Math.min(1, (BANK_SOFT - c.n.y) / (BANK_SOFT - BANK_FULL));
      c.n.y *= 1 - c.give;
      c.n.normalize();
    }
    c.denomN = invMassTerm(car, c.r, c.n);
    const bounce = closing > 1.5 ? 0.15 * (1 - c.give) * (closing - 1.5) : 0;
    const bias = Math.min(2, Math.max(0, (0.12 * (c.depth - 0.005)) / dt));
    c.vTarget = bounce + bias;
  }

  const fric = new Map<Contact, Vector3>();
  for (let iter = 0; iter < 8; iter++) {
    for (const c of contacts) {
      const vp = car.pointVelocity(c.r, tmpV);
      const vn = vp.dot(c.n);
      const dl = (c.vTarget - vn) / c.denomN;
      const next = Math.max(0, c.lambda + dl);
      const d = next - c.lambda;
      c.lambda = next;
      if (d !== 0) car.applyImpulse(tmpW.copy(c.n).multiplyScalar(d), c.r);

      // Friction
      const vt = car.pointVelocity(c.r, tmpV);
      vt.addScaledVector(c.n, -vt.dot(c.n));
      const len = vt.length();
      if (len > 1e-5 && c.lambda > 0) {
        tmpW.copy(vt).multiplyScalar(-1 / len);
        const dn = invMassTerm(car, c.r, tmpW);
        let acc = fric.get(c);
        if (!acc) {
          acc = new Vector3();
          fric.set(c, acc);
        }
        const want = tmpB.copy(acc).addScaledVector(tmpW, len / dn);
        const cap = c.mu * c.lambda;
        if (want.length() > cap) want.setLength(cap);
        const delta = want.clone().sub(acc);
        acc.copy(want);
        car.applyImpulse(delta, c.r);
      }
    }
  }

  // The soil a body digs out of a bank holds the car back as hard as the bank pushes it away: at the centre of mass,
  // so it scrubs speed without tripping the car over.
  let dig = 0;
  for (const c of contacts) dig += c.give * c.lambda;
  tmpV.copy(car.vel).setY(0);
  const vh = tmpV.length();
  if (dig > 0 && vh > 1e-3) car.vel.addScaledVector(tmpV, -Math.min(dig / car.params.mass, vh) / vh);

  // Push the body out of deep penetrations.
  let deepest: Contact | null = null;
  for (const c of contacts) if (!deepest || c.depth > deepest.depth) deepest = c;
  if (deepest && deepest.depth > 0.04) car.pos.addScaledVector(deepest.n, (deepest.depth - 0.02) * 0.6);

  for (const c of contacts) {
    if (c.lambda < 250) continue;
    const localN = c.n.clone().applyQuaternion(car.quatInv.copy(car.quat).invert());
    car.damageEvents.push({ local: c.rLocal.clone(), normal: localN, impulse: c.lambda, kind: c.kind });
    car.registerDamage(c.rLocal, c.lambda, c.kind);
  }
}

/** Trunks per square of TRUNK_CELL m, so a step only looks at the trees around the car, not a stage's tens of thousands. */
const TRUNK_CELL = 8;
const trunkGrids = new WeakMap<World, { count: number; cells: Map<number, number[]> }>();
const cellKey = (i: number, j: number) => (i + 32768) * 65536 + j + 32768;

/** The indices in world.trunks by square, rebuilt when trunks are added or removed. */
function trunkGrid(world: World): Map<number, number[]> {
  let g = trunkGrids.get(world);
  // shortcut: a list changed without changing its length (trunks moved or swapped) keeps the old grid; rebuild then.
  if (g?.count !== world.trunks.length) {
    g = { count: world.trunks.length, cells: new Map() };
    for (const [k, t] of world.trunks.entries()) {
      const key = cellKey(Math.floor(t.x / TRUNK_CELL), Math.floor(t.z / TRUNK_CELL));
      let cell = g.cells.get(key);
      if (!cell) g.cells.set(key, (cell = []));
      cell.push(k);
    }
    trunkGrids.set(world, g);
  }
  return g.cells;
}

/**
 * Tree trunks against the body seen from above as a rectangle. The trunks are narrower than the spacing
 * between the collision points, so the points alone are not enough.
 */
function collideTrunks(car: Car, world: World, contacts: Contact[]) {
  const b = car.params.body;
  const cz = b.centerZ ?? 0;
  const hy = (b.topY - b.bottomY) / 2;
  const reach = Math.hypot(b.halfX, b.halfZ + Math.abs(cz), hy) + 1;
  // The rectangle is the tilted body's outline from above, in a frame turned only to the car's heading: the trunk is
  // vertical, so on a car rolled onto its side it meets the roof or the floor, not the side the upright car shows.
  const fwd = tmpA.set(0, 0, 1).applyQuaternion(car.quat);
  const heading = Math.atan2(fwd.x, fwd.z);
  const yaw = new Quaternion().setFromAxisAngle(tmpA.set(0, 1, 0), heading);
  const unyaw = yaw.clone().invert();
  const tilt = tmpQ.copy(unyaw).multiply(car.quat);
  const center = new Vector3(0, (b.bottomY + b.topY) / 2, cz).applyQuaternion(tilt);
  const e = new Matrix4().makeRotationFromQuaternion(tilt).elements;
  // Half the extent of the tilted box along each axis of the heading frame (e is column-major).
  const ext = (row: number) => Math.abs(e[row]!) * b.halfX + Math.abs(e[4 + row]!) * hy + Math.abs(e[8 + row]!) * b.halfZ;
  const ex = ext(0);
  const ey = ext(1);
  const ez = ext(2);
  const inv = car.quat.clone().invert();
  const grid = trunkGrid(world);
  const near: number[] = [];
  for (let i = Math.floor((car.pos.x - reach) / TRUNK_CELL); i <= Math.floor((car.pos.x + reach) / TRUNK_CELL); i++)
    for (let j = Math.floor((car.pos.z - reach) / TRUNK_CELL); j <= Math.floor((car.pos.z + reach) / TRUNK_CELL); j++) near.push(...(grid.get(cellKey(i, j)) ?? []));
  // In the list's order, as when every trunk was looked at: the contacts come in the same order.
  for (const t of near.sort((a, b) => a - b).map((k) => world.trunks[k]!)) {
    if (t.broken || Math.abs(t.x - car.pos.x) > reach || Math.abs(t.z - car.pos.z) > reach) continue;
    // A low obstacle stops only a car whose underbody is below its top; one flying over it passes.
    if (t.top !== undefined && car.pos.y + center.y - ey > t.y + t.top) continue;
    // A tree up on a bank stands above a car in the cut below it.
    if (car.pos.y + center.y + ey < t.y) continue;
    // The trunk centre in the heading frame, relative to the box centre, which may sit offset along the car.
    const c = tmpL.set(t.x - car.pos.x, 0, t.z - car.pos.z).applyQuaternion(unyaw).sub(center);
    const px = Math.min(ex, Math.max(-ex, c.x));
    const pz = Math.min(ez, Math.max(-ez, c.z));
    const dx = px - c.x;
    const dz = pz - c.z;
    const dist = Math.hypot(dx, dz);
    let depth: number;
    const n = new Vector3();
    // A low obstacle hits the underbody and the wheels, low down: the knock pitches and rolls the car too.
    const hit = new Vector3(px, t.top !== undefined ? -ey : 0, pz);
    if (dist > 1e-6) {
      if (dist >= t.r) continue;
      depth = t.r - dist;
      n.set(dx / dist, 0, dz / dist);
    } else if (ex - Math.abs(c.x) < ez - Math.abs(c.z)) {
      // The trunk centre is inside the body: out through the nearest side.
      const sx = Math.sign(c.x) || 1;
      depth = ex - Math.abs(c.x) + t.r;
      n.set(-sx, 0, 0);
      hit.x = sx * ex;
    } else {
      const sz = Math.sign(c.z) || 1;
      depth = ez - Math.abs(c.z) + t.r;
      n.set(0, 0, -sz);
      hit.z = sz * ez;
    }
    n.applyQuaternion(yaw);
    let mu = 0.4;
    if (t.line !== undefined) {
      // A fence post: push straight out from the fence line, from the corner furthest past it, so a glancing
      // hit slides along the fence instead of snagging on each post.
      const s = Math.sign((car.pos.x - t.x) * Math.cos(t.line) - (car.pos.z - t.z) * Math.sin(t.line)) || 1;
      n.set(s * Math.cos(t.line), 0, -s * Math.sin(t.line));
      const nl = tmpA.copy(n).applyQuaternion(unyaw);
      hit.x = -Math.sign(nl.x) * ex;
      hit.z = -Math.sign(nl.z) * ez;
      depth = t.r - ((hit.x - c.x) * nl.x + (hit.z - c.z) * nl.z);
      if (depth <= 0) continue;
      mu = 0.15;
    }
    const pw = hit.add(center).applyQuaternion(yaw).add(car.pos);
    const lp = pw.clone().sub(car.pos).applyQuaternion(inv);
    pushContact(car, contacts, lp, pw, n, depth, mu, 'object');
  }
}

function pushContact(car: Car, out: Contact[], lp: Vector3, pw: Vector3, n: Vector3, depth: number, mu: number, kind: 'object' | 'ground') {
  out.push({
    r: pw.clone().sub(car.pos),
    rLocal: lp.clone(),
    n: n.clone(),
    depth,
    lambda: 0,
    tangent: new Vector3(),
    vTarget: 0,
    denomN: 1,
    mu,
    kind,
    give: 0,
  });
}
