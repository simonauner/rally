import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { shade } from './models/model';

// Project onto a 45° plane. x runs across the glass, y up it, z measures
// the crown of the windscreen. The rain shader uses the same projection.
const K = Math.SQRT1_2;
const WIDTH = 512, HEIGHT = 320;
export const WIPE_SCALE = 300;
export const WIPE_X = WIDTH / 2, WIPE_Y = 128;

function projected(g: THREE.BufferGeometry, at: THREE.Vector3) {
  const rest = g.getAttribute('rest');
  return Array.from({ length: rest.count }, (_, i) => {
    const p = new THREE.Vector3().fromBufferAttribute(rest, i).add(at);
    return p.set(p.x, (p.y - p.z) * K, (p.y + p.z) * K);
  });
}

// Bucket the actual glass triangles so the rubber can follow the changing
// curvature from sill to roof without raycasting the car each frame.
function surface(screen: THREE.BufferGeometry) {
  const points = projected(screen, new THREE.Vector3());
  const index = (screen.userData.whole ?? screen.index).array as Uint16Array;
  const pane = screen.getAttribute('pane');
  const bins = new Map<number, THREE.Triangle[]>();
  const cell = (x: number) => Math.floor(x * 16);
  for (let i = 0; i < index.length; i += 3) {
    if (pane.getX(index[i]) !== 1) continue;
    const [a, b, c] = [points[index[i]], points[index[i + 1]], points[index[i + 2]]];
    const triangle = new THREE.Triangle(a, b, c);
    for (let x = cell(Math.min(a.x, b.x, c.x)); x <= cell(Math.max(a.x, b.x, c.x)); x++) {
      for (let y = cell(Math.min(a.y, b.y, c.y)); y <= cell(Math.max(a.y, b.y, c.y)); y++) {
        const key = x + 64 * y;
        if (!bins.has(key)) bins.set(key, []);
        bins.get(key)!.push(triangle);
      }
    }
  }
  return (x: number, y: number) => {
    const bin = bins.get(cell(x) + 64 * cell(y));
    if (bin)
      for (const { a, b, c } of bin) {
        const det = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        const u = ((x - a.x) * (c.y - a.y) - (y - a.y) * (c.x - a.x)) / det;
        const v = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / det;
        if (u >= 0 && v >= 0 && u + v <= 1) return a.z + u * (b.z - a.z) + v * (c.z - a.z);
      }
    return undefined;
  };
}

// The export joins both arms. Recover the disconnected strips, clips and
// spindles by triangle connectivity. Kvarn's surrounds reach the roof and
// Arashi's rear assembly is behind the cabin.
function assemblies(g: THREE.BufferGeometry, points: THREE.Vector3[]) {
  const roots = points.map((_, i) => i);
  const root = (i: number): number => (roots[i] === i ? i : (roots[i] = root(roots[i])));
  const index = (g.userData.whole ?? g.index).array as Uint16Array;
  for (let i = 0; i < index.length; i += 3) {
    const a = root(index[i]);
    roots[root(index[i + 1])] = a;
    roots[root(index[i + 2])] = a;
  }
  const groups = new Map<number, number[]>();
  points.forEach((_, i) => {
    const key = root(i);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(i);
  });
  const pieces = [...groups.values()]
    .map((ids) => {
      const box = new THREE.Box3().setFromPoints(ids.map((i) => points[i]));
      return { ids, centre: box.getCenter(new THREE.Vector3()), width: box.max.x - box.min.x };
    })
    .filter((p) => p.centre.z > 0 && p.centre.y < 0.1);
  // Standard framed wipers (blender/front_wipers.py) have 17 four-point
  // sections. Nami and Kaze have plain strips and separate end caps.
  const blades = pieces.filter((p) => p.width > 0.3 && [68, 80, 24].includes(p.ids.length));
  const framed = blades.some((p) => p.ids.length === 68);
  const leftToRight = (a: (typeof pieces)[number], b: (typeof pieces)[number]) => a.centre.x - b.centre.x;
  const edges = (framed ? blades.filter((p) => p.ids.length === 68) : blades).sort(leftToRight);
  // The spindle is wider than the clip. Nami has two rings per spindle.
  const hubs = pieces
    .filter((p) => p.width < 0.04 && p.width >= (edges[0]?.ids.length === 80 ? 0.024 : 0.021) && [16, 20].includes(p.ids.length))
    .sort(leftToRight);
  if (edges.length !== 2 || hubs.length < 2) throw new Error('Expected two front blades and spindles');
  return edges.map((edge, side) => {
    const pivot = hubs[side ? hubs.length - 1 : 0].centre;
    const ids = pieces
      .filter((p) => {
        if (!framed) {
          // Plain assemblies are disjoint. Split halfway between the
          // inboard spindle and the tip of the neighbouring blade.
          const split =
            edge.centre.x > pivot.x
              ? (edges[0].centre.x + edges[0].width / 2 + hubs[hubs.length - 1].centre.x) / 2
              : (edges[1].centre.x - edges[1].width / 2 + hubs[0].centre.x) / 2;
          return side === 0 ? p.centre.x < split : p.centre.x >= split;
        }
        const pair = pieces.filter((q) => q.ids.length === p.ids.length).sort(leftToRight);
        return p === pair[side];
      })
      .flatMap((p) => p.ids);
    const direction = Math.sign(edge.centre.x - pivot.x);
    // Average each four-vertex cross section of the wiping strip.
    const samples = edge.ids.map((i) => points[i].clone().sub(pivot)).sort((a, b) => direction * (a.x - b.x));
    const curve: THREE.Vector3[] = [];
    for (let i = 0; i < samples.length; i += 4) {
      curve.push(
        samples
          .slice(i, i + 4)
          .reduce((sum, p) => sum.add(p), new THREE.Vector3())
          .multiplyScalar(0.25),
      );
    }
    return { ids, pivot, curve, limit: 0, direction };
  });
}

export class Wipers {
  // Each channel stores the outward passage time of one blade. Zero is
  // unswept. Keeping both times lets the later pass win where they overlap.
  readonly map = new THREE.DataTexture(new Uint8Array(WIDTH * HEIGHT * 2), WIDTH, HEIGHT, THREE.RGFormat);
  // Seconds since the cycle began, duration of both strokes, preceding pause.
  readonly clock = uniform(new THREE.Vector3(-1, 0, 0));
  private elapsed = 0;
  private duration = 0;
  private pause = 0;
  // Pause before this stroke. Start with a fully wet screen.
  private previous = 10;
  speed = 0;

  constructor(private readonly pose: (fraction: number) => void) {}

  stop() {
    this.elapsed = this.duration = this.speed = 0;
    this.previous = 10;
    this.clock.value.x = -1;
  }

  update(dt: number, amount: number) {
    this.speed = 0;
    if (!this.duration && amount <= 0) return;
    if (!this.duration) {
      this.duration = THREE.MathUtils.clamp(1.55 - 0.55 * amount, 0.65, 1.4);
      this.pause = Math.max(0, 0.8 - amount) * 4;
    }
    this.elapsed += dt;
    const phase = Math.min(1, this.elapsed / this.duration);
    const angle = 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
    if (this.elapsed - dt < this.duration) this.pose(angle);
    this.speed = phase === 1 ? 0 : Math.sin(2 * Math.PI * phase) / this.duration;
    this.clock.value.set(this.elapsed, this.duration, this.previous);
    if (amount <= 0 && phase === 1) {
      this.stop();
    } else if (this.elapsed >= this.duration + this.pause) {
      this.elapsed -= this.duration + this.pause;
      this.previous = this.pause;
      this.duration = 0;
    }
  }
}

export function fitWipers(screen: THREE.BufferGeometry, g: THREE.BufferGeometry, at: THREE.Vector3) {
  const depth = surface(screen);
  const points = projected(g, at);
  const arms = assemblies(g, points);
  // Stop short of the roof seal or pillar, whichever the tip reaches first.
  for (const arm of arms) {
    const { curve, pivot, direction } = arm;
    const tip = curve[curve.length - 1];
    for (let d = 1; d <= 96; d++) {
      const a = ((d * Math.PI) / 180) * direction;
      const x = pivot.x + tip.x * Math.cos(a) - tip.y * Math.sin(a);
      const y = pivot.y + tip.x * Math.sin(a) + tip.y * Math.cos(a);
      if (d > 20 && depth(x, y) === undefined) break;
      arm.limit = Math.abs(a);
    }
  }
  const pos = g.getAttribute('position');
  const rest = g.getAttribute('rest');
  // At a seal one corner of the strip can extend a few millimetres
  // beyond the last glass triangle. Use the depth just inside that edge.
  const onGlass = (x: number, y: number) => depth(x, y) ?? depth(x * 0.986, y - 0.009) ?? depth(x * 0.97, y - 0.02);
  const offsets = points.map((p) => p.z - (onGlass(p.x, p.y) ?? p.z));
  const wipers = new Wipers((fraction) => {
    for (const { ids, pivot, direction, limit } of arms) {
      const angle = direction * fraction * limit;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      for (const i of ids) {
        const p = points[i];
        if (!fraction) {
          pos.setXYZ(i, rest.getX(i), rest.getY(i), rest.getZ(i));
          continue;
        }
        const x = pivot.x + cos * (p.x - pivot.x) - sin * (p.y - pivot.y);
        const y = pivot.y + sin * (p.x - pivot.x) + cos * (p.y - pivot.y);
        const z = (onGlass(x, y) ?? p.z - offsets[i]) + offsets[i];
        pos.setXYZ(i, x - at.x, (y + z) * K - at.y, (z - y) * K - at.z);
      }
    }
    pos.needsUpdate = true;
    shade(g);
  });
  arms.forEach(({ pivot, direction, curve: strip, limit }, side) => {
    // Tabulate the parked edge angle at each radius, including the curve
    // of the blade. A rotation adds the same angle at every radius.
    const curve = strip.map((p) => ({ r: Math.hypot(p.x, p.y), angle: Math.atan2(p.y, direction * p.x) }));
    curve.sort((a, b) => a.r - b.r);
    const angles = new Float32Array(1024).fill(NaN);
    for (let i = 1; i < curve.length; i++) {
      const a = curve[i - 1],
        b = curve[i];
      for (let j = Math.round(a.r * 1000); j <= Math.round(b.r * 1000); j++)
        angles[j] = THREE.MathUtils.lerp(a.angle, b.angle, (j / 1000 - a.r) / (b.r - a.r));
    }
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const dx = (x + 0.5 - WIPE_X) / WIPE_SCALE - pivot.x,
          dy = (y + 0.5 - WIPE_Y) / WIPE_SCALE - pivot.y;
        const base = angles[Math.round(Math.sqrt(dx * dx + dy * dy) * 1000)];
        if (!Number.isFinite(base)) continue;
        const turn = (Math.atan2(dy, direction * dx) - base) / limit;
        if (turn >= 0 && turn <= 1)
          wipers.map.image.data![2 * (y * WIDTH + x) + side] = 1 + Math.round((254 * Math.acos(1 - 2 * turn)) / Math.PI);
      }
    }
  });
  wipers.map.needsUpdate = true;
  return wipers;
}
