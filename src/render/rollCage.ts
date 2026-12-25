import type { CarModel } from '../physics/params';
import type { Tier } from '../career/career';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type Point = [number, number, number];
/** Sides of a tube. */
const SIDES = 10;

/** Centreline bends in car coordinates. Keep the long runs straight between the bends. */
function bentTube(points: Point[], radius: number, bend: number) {
  const path = points.map(p => new THREE.Vector3(...p));
  if (path.length === 2) return new THREE.TubeGeometry(new THREE.LineCurve3(path[0]!, path[1]!), 1, radius, SIDES);
  const curve = new THREE.CurvePath<THREE.Vector3>();
  let start = path[0]!;
  for (let i = 1; i < path.length; i++) {
    const corner = path[i]!;
    const next = path[i + 1];
    const end = next ? corner.clone().lerp(start, bend / corner.distanceTo(start)) : corner;
    curve.add(new THREE.LineCurve3(start, end));
    if (next) {
      start = corner.clone().lerp(next, bend / corner.distanceTo(next));
      curve.add(new THREE.QuadraticBezierCurve3(end, corner, start));
    }
  }
  // Sweep in one pass so adjacent runs share rings through every bend.
  // TubeGeometry samples equal steps in u. Map these to one span per
  // straight run and five per bend, using the path's cumulative lengths.
  const rings = [0];
  for (const [i, length] of curve.getCurveLengths().entries()) {
    const from = rings[rings.length - 1]!;
    const steps = i % 2 ? 5 : 1;
    for (let j = 1; j <= steps; j++) rings.push(from + (length - from) * j / steps);
  }
  const spans = rings.length - 1;
  curve.getUtoTmapping = u => rings[Math.round(u * spans)]! / curve.getLength();
  return new THREE.TubeGeometry(curve, spans, radius, SIDES);
}

export interface Ball { x: number; y: number; z: number; r: number }
/** Metres between the spheres along a tube. */
const SPACING = 0.025;

/** The cage as spheres along its tubes, for what must not pass through it (cageHold.ts). */
export function cageBalls({ steel, padding }: { steel: THREE.BufferGeometry; padding: THREE.BufferGeometry }): Ball[] {
  const balls: Ball[] = [];
  const v = new THREE.Vector3();
  for (const g of [steel, padding]) {
    const pos = g.getAttribute('position');
    const centre = (ring: number) => {
      const c = new THREE.Vector3();
      for (let i = 0; i < SIDES; i++) c.add(v.fromBufferAttribute(pos, ring + i));
      return c.divideScalar(SIDES);
    };
    // Every span of a tube is SIDES quads between two rings, each with its first vertex twice.
    for (let i = 0; i < g.index!.count; i += SIDES * 6) {
      const ring = g.index!.getX(i);
      const [from, to] = [centre(ring), centre(ring + SIDES + 1)];
      const r = from.distanceTo(v.fromBufferAttribute(pos, ring));
      const n = Math.ceil(from.distanceTo(to) / SPACING);
      for (let k = 0; k <= n; k++) {
        v.lerpVectors(from, to, k / n);
        balls.push({ x: v.x, y: v.y, z: v.z, r });
      }
    }
  }
  return balls;
}

/** Henry Lens. The rear braces cross between the main hoop and the two rear towers.
 * The lower feet terminate under the opaque cabin deck. */
function henryRollCage() {
  const tubes: THREE.BufferGeometry[] = [];
  const pads: THREE.BufferGeometry[] = [];
  const bar = (a: Point, b: Point) => tubes.push(bentTube([a, b], .020, 0));
  tubes.push(bentTube([
    [-.663, .35, -.545], [-.551, .874, -.58],
    [.551, .874, -.58], [.663, .35, -.545],
  ], .023, .082));
  bar([-.52, .845, .057], [.52, .845, .057]);
  const tower: Point = [.49, .393, -1.436];
  bar([-tower[0], tower[1], tower[2]], tower);
  bar([-.645, .445, -.551], [.645, .445, -.551]);
  for (const sign of [-1, 1]) {
    const side = (x: number, y: number, z: number): Point => [sign * x, y, z];
    const mount = side(...tower);
    const shoulder = side(.515, .868, -.58);
    tubes.push(bentTube([
      shoulder, side(.517, .853, .061), side(.63, .477, .693), side(.64, .35, .695),
    ], .022, .068));
    bar(shoulder, mount);
    bar(mount, side(.49, .353, -1.436));
    bar(side(-.509, .869, -.58), mount);
    // Main hoop diagonals, door bars and roof cross.
    bar(side(.561, .814, -.576), side(-.674, .277, -.54));
    bar(side(.6, .645, -.565), side(.636, .35, .695));
    bar(side(.644, .35, -.545), side(.615, .526, .61));
    bar(side(.46, .874, -.58), side(-.46, .845, .057));
    pads.push(bentTube([side(.519, .866, -.438), side(.517, .856, -.059)], .031, 0));
    pads.push(bentTube([side(.531, .806, .14), side(.557, .721, .283)], .03, 0));
  }
  return { tower, steel: mergeGeometries(tubes), padding: mergeGeometries(pads) };
}

/** Side profile of a cage in car coordinates. Mirror the bends, keeping the
 * main hoop and windscreen header continuous across the cabin. */
type CageProfile = {
  foot: Point;
  top: Point;
  rail: Point;
  pillar: Point;
  sill: Point;
  tower: Point;
  doorBend?: Point;
  braces: 'single' | 'doors' | 'cross' | 'works';
  seatOffset?: number;
};

function buildCage({ foot, top, rail, pillar, sill, tower, doorBend, braces }: CageProfile) {
  const opposite = ([x, y, z]: Point): Point => [-x, y, z];
  const along = (a: Point, b: Point, t: number): Point =>
    [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
  const tubes = [bentTube([opposite(foot), opposite(top), top, foot], .023, .074)];
  const pads: THREE.BufferGeometry[] = [];
  const bar = (a: Point, b: Point) => tubes.push(bentTube([a, b], .02, 0));
  const shoulder = along(top, opposite(top), .035);
  const belt = along(foot, top, .22);
  bar(belt, opposite(belt));
  bar(rail, opposite(rail));
  bar(tower, opposite(tower));
  bar(shoulder, opposite(rail));
  for (const side of [(p: Point) => p, opposite]) {
    const upper = side(shoulder);
    tubes.push(bentTube([upper, side(rail), side(pillar), side(sill)], .022, .059));
    bar(upper, side(tower));
    bar(side(tower), side([tower[0], sill[1], tower[2]]));
    if (doorBend) {
      tubes.push(bentTube([side(along(foot, top, .56)), side(doorBend), side(sill)], .02, .04));
    } else bar(side(along(foot, top, .56)), side(sill));
    if (braces === 'cross' || braces === 'works') bar(upper, opposite(side(tower)));
    if (braces !== 'single') {
      bar(side(foot), side(along(pillar, rail, .14)));
    }
    pads.push(bentTube([along(upper, side(rail), .19), along(upper, side(rail), .81)], .031, 0));
  }
  bar(along(top, foot, .13), opposite(foot));
  if (braces === 'works') {
    bar(opposite(shoulder), rail);
    bar(opposite(along(top, foot, .13)), foot);
  }
  return { tower, steel: mergeGeometries(tubes), padding: mergeGeometries(pads) };
}

// The 240 saloons share one shell. The Mesa and Hoshi get additional
// diagonals in works trim without moving the mounts on their shared shells.
const kvarn: CageProfile = {
  foot: [.684, .32, -.622], top: [.56, .8, -.622],
  rail: [.546, .773, .006], pillar: [.675, .416, .342], sill: [.679, .316, .345],
  tower: [.537, .415, -1.485], braces: 'single',
};

const profiles: Record<Exclude<CarModel['body'], 'henryHatch'>, CageProfile> = {
  kvarn240: kvarn,
  kvarn240Turbo: kvarn,
  ljung1600: {
    foot: [.68, .305, -.702], top: [.525, .797, -.708],
    rail: [.51, .765, -.018], pillar: [.642, .41, .367], sill: [.65, .302, .37],
    tower: [.51, .392, -1.48], doorBend: [.651, .55, -.533], braces: 'single',
  },
  nami16: {
    // Short stays inside the hardtop, just behind the two seats.
    foot: [.59, .285, -.548], top: [.431, .686, -.551],
    rail: [.43, .655, -.028], pillar: [.555, .38, .335], sill: [.567, .279, .34],
    tower: [.418, .374, -.926], doorBend: [.564, .471, -.411], braces: 'single',
  },
  corbeauGt: {
    foot: [.642, .263, -.734], top: [.488, .788, -.748],
    rail: [.479, .73, -.126], pillar: [.596, .364, .289], sill: [.62, .258, .29],
    tower: [.463, .369, -1.387], doorBend: [.632, .507, -.54], braces: 'single',
  },
  bayern3: {
    foot: [.684, .311, -.537], top: [.53, .847, -.541],
    rail: [.517, .803, .127], pillar: [.664, .428, .51], sill: [.679, .314, .519],
    tower: [.512, .427, -1.433], braces: 'doors',
  },
  brenner5t: {
    foot: [.69, .327, -.707], top: [.481, .803, -.707],
    rail: [.49, .758, -.074], pillar: [.653, .439, .37], sill: [.66, .321, .377],
    tower: [.514, .426, -1.522], doorBend: [.663, .551, -.542], braces: 'single',
  },
  volpeTurbo: {
    foot: [.665, .26, -.515], top: [.509, .759, -.527],
    rail: [.493, .716, .096], pillar: [.645, .389, .464], sill: [.65, .261, .466],
    tower: [.514, .385, -1.376], doorBend: [.645, .498, -.361], braces: 'doors',
  },
  henryTurbo4x4: {
    foot: [.691, .181, -.734], top: [.496, .722, -.734],
    rail: [.485, .682, -.119], pillar: [.629, .327, .387], sill: [.646, .18, .392],
    tower: [.523, .328, -1.414], doorBend: [.661, .458, -.58], braces: 'single',
  },
  hoshi4wd: {
    foot: [.667, .336, -.626], top: [.485, .74, -.635],
    rail: [.48, .696, -.109], pillar: [.644, .427, .348], sill: [.65, .328, .355],
    tower: [.46, .426, -1.291], braces: 'doors',
  },
  kaze18r: {
    foot: [.645, .308, -.801], top: [.482, .731, -.806],
    rail: [.463, .682, -.224], pillar: [.603, .414, .237], sill: [.63, .31, .244],
    tower: [.47, .421, -1.421], braces: 'cross',
  },
  arashiTurbo: {
    foot: [.666, .3, -.65], top: [.507, .792, -.663],
    rail: [.479, .744, -.118], pillar: [.643, .403, .407], sill: [.656, .3, .417],
    tower: [.517, .42, -1.456], doorBend: [.64, .541, -.474], braces: 'cross',
  },
  soraTurbo: {
    foot: [.631, .342, -.686], top: [.482, .811, -.695],
    rail: [.473, .771, -.042], pillar: [.638, .448, .296], sill: [.638, .34, .296],
    tower: [.482, .411, -1.353], doorBend: [.635, .54, -.49], braces: 'cross', seatOffset: .31,
  },
  soraRally: {
    foot: [.672, .365, -.586], top: [.536, .889, -.594],
    rail: [.515, .842, .018], pillar: [.637, .481, .437], sill: [.651, .367, .441],
    tower: [.513, .448, -1.394], doorBend: [.66, .601, -.417], braces: 'works',
  },
  corbeauRally: {
    foot: [.669, .33, -.67], top: [.5, .867, -.672],
    rail: [.465, .802, -.006], pillar: [.621, .452, .498], sill: [.634, .332, .504],
    tower: [.478, .426, -1.349], doorBend: [.647, .574, -.446], braces: 'works',
  },
};

export function rollCage(body: CarModel['body'], tier: Tier) {
  if (body === 'henryHatch') return { ...henryRollCage(), seatOffset: .34 };
  const profile = profiles[body];
  const works = tier === 4 && (body === 'henryTurbo4x4' || body === 'hoshi4wd');
  return {
    ...buildCage(works ? { ...profile, braces: 'cross' } : profile),
    seatOffset: profile.seatOffset ?? .34,
  };
}
