import type { Ball } from './rollCage';

/** How far the bodywork stays off the tubes (m): spheres every SPACING along a tube still cover it whole. */
const MARGIN = 0.004;
/** Metres over which a panel goes from resting on the cage to its whole dent, or it would tear at the tube. */
const DRAPE = 0.3;
/** The least a panel is moved at a time on its way in (m): well under the margin, so it cannot jump into a tube. */
const STEP = 0.002;
/** Difference in share that doesn't show: 3 mm of the deepest dent. */
const ALIKE = 0.02;
/** Rounding (m), so a panel lying against the margin is not pushed back again. */
const TOUCH = 0.0002;

/** A triangle near the cage: its vertices, and the spheres it can reach as x, y, z, radius, distance at rest. */
interface Near {
  v: [number, number, number];
  balls: Float32Array;
  /** The whole dent of its corners when `free` was worked out: the next hit moves few of them. */
  dent: Float32Array;
  free: number;
  /** Where its corners last were shown to be clear of the cage. */
  clear: Float32Array;
}

/** A part of the car whose vertices are dented by `disp`, of which the cage lets `share` (0..1) through. */
export interface Dented {
  /** Rest positions, relative to `at` in the car. */
  orig: Float32Array;
  at: { x: number; y: number; z: number };
  disp: Float32Array;
  share: Float32Array;
  /** The triangles the cage can stop; without them the part only follows the panels round it. */
  near?: Near[];
}

/** Squared distance from a point to the triangle in t (three corners); Ericson, Real-Time Collision Detection 5.1.5. */
function distanceSq(t: Float64Array, px: number, py: number, pz: number): number {
  const ax = t[0]!, ay = t[1]!, az = t[2]!;
  const abx = t[3]! - ax, aby = t[4]! - ay, abz = t[5]! - az;
  const acx = t[6]! - ax, acy = t[7]! - ay, acz = t[8]! - az;
  const x = px - ax, y = py - ay, z = pz - az;
  // The closest point is a + v·ab + w·ac.
  let v = 0, w = 0;
  const d1 = abx * x + aby * y + abz * z;
  const d2 = acx * x + acy * y + acz * z;
  if (d1 > 0 || d2 > 0) {
    const dot = abx * acx + aby * acy + abz * acz;
    const d3 = d1 - (abx * abx + aby * aby + abz * abz), d4 = d2 - dot;
    const d5 = d1 - dot, d6 = d2 - (acx * acx + acy * acy + acz * acz);
    const va = d3 * d6 - d5 * d4, vb = d5 * d2 - d1 * d6, vc = d1 * d4 - d3 * d2;
    if (d3 >= 0 && d4 <= d3) v = 1;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3);
    else if (d6 >= 0 && d5 <= d6) w = 1;
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6);
    else if (va <= 0 && d4 >= d3 && d5 >= d6) {
      w = (d4 - d3) / (d4 - d3 + (d5 - d6));
      v = 1 - w;
    } else {
      v = vb / (va + vb + vc);
      w = vc / (va + vb + vc);
    }
  }
  const dx = x - v * abx - w * acx, dy = y - v * aby - w * acy, dz = z - v * abz - w * acz;
  return dx * dx + dy * dy + dz * dz;
}

/** The triangles of a panel (at the car's origin) that a dent of at most `deepest` m can push against the cage. */
export function nearCage(orig: Float32Array, index: ArrayLike<number>, cage: Ball[], deepest: number): Near[] {
  const near: Near[] = [];
  const t = new Float64Array(9);
  // Sorted along the car, so a triangle only looks at the tubes beside it.
  const balls = [...cage].sort((a, b) => a.z - b.z);
  const widest = deepest + MARGIN + Math.max(...cage.map((b) => b.r));
  for (let i = 0; i < index.length; i += 3) {
    const v: Near['v'] = [index[i]!, index[i + 1]!, index[i + 2]!];
    for (let k = 0; k < 9; k++) t[k] = orig[v[(k / 3) | 0]! * 3 + (k % 3)]!;
    const reached: number[] = [];
    const [x0, x1] = [Math.min(t[0]!, t[3]!, t[6]!), Math.max(t[0]!, t[3]!, t[6]!)];
    const [y0, y1] = [Math.min(t[1]!, t[4]!, t[7]!), Math.max(t[1]!, t[4]!, t[7]!)];
    const [z0, z1] = [Math.min(t[2]!, t[5]!, t[8]!), Math.max(t[2]!, t[5]!, t[8]!)];
    let first = 0;
    for (let end = balls.length; first < end; ) {
      const mid = (first + end) >> 1;
      if (balls[mid]!.z < z0 - widest) first = mid + 1;
      else end = mid;
    }
    for (let k = first; k < balls.length; k++) {
      const b = balls[k]!;
      if (b.z > z1 + widest) break;
      const reach = deepest + b.r + MARGIN;
      if (b.x < x0 - reach || b.x > x1 + reach || b.y < y0 - reach || b.y > y1 + reach) continue;
      const rest = Math.sqrt(distanceSq(t, b.x, b.y, b.z));
      // A tube drawn closer to the panel than the margin holds it where it is.
      if (rest < reach) reached.push(b.x, b.y, b.z, Math.min(b.r + MARGIN, rest - TOUCH), rest);
    }
    if (reached.length) near.push({ v, balls: new Float32Array(reached), dent: new Float32Array(9), free: 1, clear: new Float32Array(9) });
  }
  return near;
}

const corners = new Float64Array(9);
const move = new Float32Array(9);
/** Puts how far a triangle's corners are pushed in `move`, the whole dent or the `share` of it. Tells whether that is as in `known`. */
function pushed({ disp, share }: Dented, v: Near['v'], whole: boolean, known: Float32Array): boolean {
  let same = true;
  for (let k = 0; k < 9; k++) {
    const i = v[(k / 3) | 0]!;
    move[k] = disp[i * 3 + (k % 3)]! * (whole ? 1 : share[i]!);
    if (Math.abs(move[k]! - known[k]!) > TOUCH) same = false;
  }
  return same;
}

/** How much of `move` (0..1) a triangle can go before it touches the cage. */
function freeWay(orig: Float32Array, { v, balls }: Near): number {
  const far = Math.max(Math.hypot(move[0]!, move[1]!, move[2]!), Math.hypot(move[3]!, move[4]!, move[5]!), Math.hypot(move[6]!, move[7]!, move[8]!));
  if (far < TOUCH) return 1;
  let free = 1;
  for (let b = 0; b < balls.length; b += 5) {
    const r = balls[b + 3]!;
    // Followed on its way in, as far at a time as there is room: a deep dent must not jump past a tube.
    let last = 0;
    let f = (balls[b + 4]! - r) / far;
    if (f >= free) continue;
    while (last < free) {
      f = Math.min(f, free);
      for (let k = 0; k < 9; k++) corners[k] = orig[v[(k / 3) | 0]! * 3 + (k % 3)]! + move[k]! * f;
      const room = Math.sqrt(distanceSq(corners, balls[b]!, balls[b + 1]!, balls[b + 2]!)) - r;
      if (room < -TOUCH) free = last;
      last = f;
      f += Math.max(STEP, room) / far;
    }
  }
  return free;
}

/**
 * Works out how much of its dents each part may show (`share`) with the rigid cage inside: a panel stops against the
 * tubes and lies over them, and what sits on it or beside it follows.
 */
export function holdUp(parts: Dented[]) {
  const pegs: Peg[] = [];
  const peg = ({ orig, at, share }: Dented, i: number) => pegs.push({ x: orig[i * 3]! + at.x, y: orig[i * 3 + 1]! + at.y, z: orig[i * 3 + 2]! + at.z, share: share[i]! });
  for (const p of parts) {
    p.share.fill(1);
    const held = new Set<number>();
    for (const t of p.near ?? []) {
      if (!pushed(p, t.v, true, t.dent)) {
        t.free = freeWay(p.orig, t);
        t.dent.set(move);
      }
      if (t.free === 1) continue;
      for (const i of t.v) {
        p.share[i] = Math.min(p.share[i]!, t.free);
        held.add(i);
      }
    }
    for (const i of held) peg(p, i);
  }
  // Corners held unevenly turn a triangle, so where they end up is looked at too. Once is enough on nearly every hit.
  for (let round = 0; pegs.length && round < 8; round++) {
    drape(parts, pegs);
    pegs.length = 0;
    for (const p of parts) {
      for (const t of p.near ?? []) {
        if (pushed(p, t.v, false, t.clear)) continue;
        const free = freeWay(p.orig, t);
        if (free === 1) t.clear.set(move);
        else {
          for (const i of t.v) {
            p.share[i]! *= free;
            peg(p, i);
          }
        }
      }
    }
  }
}

interface Peg {
  x: number;
  y: number;
  z: number;
  share: number;
}

/** Lets the dents grow to their whole depth over DRAPE m from the held points, across the gaps between the parts too. */
function drape(parts: Dented[], pegs: Peg[]) {
  // x, y, z and share of the points that hold, in one flat list: this is the innermost loop.
  const holding = new Float64Array(pegs.length * 4);
  let end = 0;
  const shareAt = (x: number, y: number, z: number, share: number) => {
    let reach = share * DRAPE;
    for (let k = 0; k < end; k += 4) {
      const room = reach - holding[k + 3]!;
      if (room <= 0) break; // the rest hold less
      const dx = x - holding[k]!, dy = y - holding[k + 1]!, dz = z - holding[k + 2]!;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < room * room) reach = holding[k + 3]! + Math.sqrt(d2);
    }
    return reach / DRAPE;
  };
  // Hardest held first; a point another one already holds about as hard adds nothing.
  let [front, back] = [-Infinity, Infinity];
  for (const p of pegs.sort((a, b) => a.share - b.share)) {
    if (shareAt(p.x, p.y, p.z, p.share + ALIKE) < p.share + ALIKE - 1e-9) continue;
    holding.set([p.x, p.y, p.z, p.share * DRAPE], end);
    end += 4;
    front = Math.max(front, p.z + DRAPE);
    back = Math.min(back, p.z - DRAPE);
  }
  for (const { orig, at, share } of parts) {
    for (let i = 0; i < share.length; i++) {
      const z = orig[i * 3 + 2]! + at.z;
      if (z < front && z > back) share[i] = shareAt(orig[i * 3]! + at.x, orig[i * 3 + 1]! + at.y, z, share[i]!);
    }
  }
}
