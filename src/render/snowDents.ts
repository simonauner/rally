import * as THREE from 'three/webgpu';
import type { Car } from '../physics/car';

/** The snow gives way this far outside the body (m), so the slope between two vertices doesn't cut into its side. */
const MARGIN = 0.1;
/** How steep the sides of the hole stand (m up per m out). It also evens out the edge, as the rows lie 75 cm apart. */
const SLOPE = 1.5;
/** Snow lying lower than this over the ground (m) is the bank's foot, which isn't pushed up onto the road. */
const FOOT = 0.1;
/** How much of what is pressed down rises beside the hole, and at most how far (m). */
const RIM = 0.15;
const RIM_MAX = 0.07;
/** Pressed down this far (m) the snow looks fully packed. */
const PACKED = 0.25;
/** How far a lump lying on the snow that gives way sinks (m): out of sight. */
const SINK = 3;

interface Bank {
  mesh: THREE.Mesh;
  /** Vertices across the road: a row's vertex k has its neighbours along the road at k ± cols. */
  cols: number;
  /** The heights as built; made with `ground` when a car first touches the mesh. */
  base?: Float32Array;
  /** The height a car drives on under each vertex, NaN until asked for: looking it up searches along the road. */
  ground?: Float32Array;
  /** The squares of the mesh that have changed, by the square metre they touch: each by its first vertex. */
  squares: Map<string, Set<number>>;
}

/**
 * Presses the drawn snowbanks down under the car's body, with a rim of pushed-up snow beside the hole. The holes lie until
 * the stage is restarted. Pure graphics: the bank holds the car as hard the next time, so times stay comparable.
 * shortcut: the banks of crossing roads (buildUnpavedWays) are not pressed; mark their meshes too if it shows.
 */
export class SnowDents {
  private banks: Bank[] = [];
  private lumps: { mesh: THREE.InstancedMesh; base?: Float32Array }[] = [];
  private o = new THREE.Vector3();
  private d = new THREE.Vector3();
  private inv = new THREE.Quaternion();
  private along = new THREE.Vector3();
  private across = new THREE.Vector3();

  constructor(stageGroup: THREE.Object3D, private readonly groundAt: (x: number, z: number) => number) {
    stageGroup.traverse((o) => {
      if (o.userData.snowbank) this.banks.push({ mesh: o as THREE.Mesh, cols: o.userData.snowbank, squares: new Map() });
      if (o.userData.snowLumps) this.lumps.push({ mesh: o as THREE.InstancedMesh });
    });
  }

  /**
   * How high snow can lie at (x, z): up to the side of the body that faces down, whichever way the car lies, and beside
   * the body as steep as the hole's sides stand. `beside`: how far outside the body the place is (m).
   */
  private room(car: Car, x: number, z: number): { top: number; beside: number } {
    const b = car.params.body;
    const cz = b.centerZ ?? 0;
    const o = this.o.set(x - car.pos.x, 0, z - car.pos.z).applyQuaternion(this.inv);
    const d = this.d.set(0, 1, 0).applyQuaternion(this.inv);
    const axes = [
      [o.x, d.x, -b.halfX, b.halfX],
      [o.y, d.y, b.bottomY, b.topY],
      [o.z, d.z, cz - b.halfZ, cz + b.halfZ],
    ] as const;
    const down = axes.reduce((p, q) => (Math.abs(q[1]) > Math.abs(p[1]) ? q : p));
    const up = ((down[1] > 0 ? down[2] : down[3]) - down[0]) / down[1];
    const out = axes.map((a) => (a === down ? 0 : Math.max(0, a[2] - MARGIN - (a[0] + a[1] * up), a[0] + a[1] * up - a[3] - MARGIN)));
    const beside = Math.hypot(...out);
    return { top: car.pos.y + up + SLOPE * beside, beside };
  }

  update(car: Car) {
    this.inv.copy(car.quat).invert();
    const b = car.params.body;
    const reach = Math.hypot(b.halfX, b.halfZ + Math.abs(b.centerZ ?? 0), b.topY) + MARGIN + 0.5;
    for (const bank of this.banks) {
      const { center, radius } = bank.mesh.geometry.boundingSphere!;
      if (center.distanceTo(car.pos) < radius + reach) this.press(bank, car, reach);
    }
    for (const l of this.lumps) {
      const { center, radius } = l.mesh.boundingSphere!;
      if (center.distanceTo(car.pos) > radius + reach) continue;
      const m = l.mesh.instanceMatrix.array as Float32Array;
      for (let i = 12; i < l.mesh.count * 16; i += 16) {
        if (Math.abs(m[i]! - car.pos.x) > reach || Math.abs(m[i + 2]! - car.pos.z) > reach) continue;
        if (m[i + 1]! <= this.room(car, m[i]!, m[i + 2]!).top) continue;
        l.base ??= m.slice();
        m[i + 1] = l.base[i + 1]! - SINK;
        l.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  private press(bank: Bank, car: Car, reach: number) {
    const { cols } = bank;
    const geo = bank.mesh.geometry;
    const p = geo.getAttribute('position').array as Float32Array;
    const packed = geo.getAttribute('lip').array as Float32Array;
    const count = packed.length;
    const hit: [v: number, top: number][] = [];
    let touched = false;
    for (let v = 0; v < count; v++) {
      const x = p[v * 3]!;
      const z = p[v * 3 + 2]!;
      if (Math.abs(x - car.pos.x) > reach || Math.abs(z - car.pos.z) > reach) continue;
      const { top, beside } = this.room(car, x, z);
      if (p[v * 3 + 1]! <= top + 1e-3) continue;
      hit.push([v, top]);
      touched ||= !beside;
    }
    // The snow beside the car only falls in once the body has dug into the bank.
    if (!touched) return;
    if (!bank.base) {
      bank.base = new Float32Array(count);
      for (let i = 0; i < count; i++) bank.base[i] = p[i * 3 + 1]!;
      bank.ground = new Float32Array(count).fill(NaN);
    }
    const moved: number[] = [];
    for (const [v, top] of hit) {
      const y = Math.max(top, this.ground(bank, v, p[v * 3]!, p[v * 3 + 2]!));
      if (p[v * 3 + 1]! <= y + 1e-3) continue;
      p[v * 3 + 1] = y;
      packed[v] = Math.min(1, Math.max(0, (bank.base[v]! - y) / PACKED));
      moved.push(v);
    }
    if (!moved.length) return;

    const base = bank.base!;
    const neighbours = (v: number) =>
      [v % cols ? v - 1 : -1, v % cols < cols - 1 ? v + 1 : -1, v - cols, v + cols].filter((n) => n >= 0 && n < count);
    const dirty = new Set(moved);
    for (const v of moved) {
      const rise = Math.min(RIM_MAX, RIM * (base[v]! - p[v * 3 + 1]!));
      for (const n of neighbours(v)) {
        if (p[n * 3 + 1]! < base[n]! || p[n * 3 + 1]! >= base[n]! + rise) continue;
        if (base[n]! - this.ground(bank, n, p[n * 3]!, p[n * 3 + 2]!) < FOOT) continue;
        p[n * 3 + 1] = base[n]! + rise;
        dirty.add(n);
      }
    }
    for (const v of dirty) this.index(bank, p, v);
    for (const v of [...dirty]) for (const n of neighbours(v)) dirty.add(n);

    const normal = geo.getAttribute('normal').array as Float32Array;
    let first = count;
    let last = 0;
    const between = (out: THREE.Vector3, a: number, b: number) =>
      out.set(p[b * 3]! - p[a * 3]!, p[b * 3 + 1]! - p[a * 3 + 1]!, p[b * 3 + 2]! - p[a * 3 + 2]!);
    for (const v of dirty) {
      first = Math.min(first, v);
      last = Math.max(last, v);
      between(this.along, v >= cols ? v - cols : v, v + cols < count ? v + cols : v);
      between(this.across, v % cols ? v - 1 : v, v % cols < cols - 1 ? v + 1 : v);
      const n = this.across.cross(this.along).normalize();
      if (n.y < 0) n.negate(); // the rows cross on the inside of a hairpin
      n.toArray(normal, v * 3);
    }
    // Only the stretch round the car goes to the graphics card.
    for (const name of ['position', 'normal', 'lip']) {
      const a = geo.getAttribute(name) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(first * a.itemSize, (last - first + 1) * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** Notes the four squares round a vertex that has moved, for heightAt. */
  private index({ cols, squares }: Bank, p: Float32Array, v: number) {
    for (const q of [v, v - 1, v - cols, v - cols - 1]) {
      if (q < 0 || q % cols === cols - 1 || (q + cols) * 3 >= p.length) continue;
      const corners = [q, q + 1, q + cols, q + cols + 1];
      const xs = corners.map((c) => Math.floor(p[c * 3]!));
      const zs = corners.map((c) => Math.floor(p[c * 3 + 2]!));
      for (let i = Math.min(...xs); i <= Math.max(...xs); i++)
        for (let j = Math.min(...zs); j <= Math.max(...zs); j++) {
          const key = `${i},${j}`;
          const cell = squares.get(key);
          if (cell) cell.add(q);
          else squares.set(key, new Set([q]));
        }
    }
  }

  /** The height of the snow as it is drawn where a car has changed it; undefined where it lies as the stage built it. */
  heightAt(x: number, z: number): number | undefined {
    let top: number | undefined;
    for (const { mesh, cols, squares } of this.banks) {
      if (!squares.size) continue;
      const cell = squares.get(`${Math.floor(x)},${Math.floor(z)}`);
      if (!cell) continue;
      const p = mesh.geometry.getAttribute('position').array;
      for (const q of cell) {
        // The same two triangles as buildFineEdge draws.
        for (const [a, b, c] of [[q, q + 1, q + cols], [q + cols, q + 1, q + cols + 1]] as const) {
          const [ax, az] = [p[a * 3]!, p[a * 3 + 2]!];
          const [bx, bz] = [p[b * 3]! - ax, p[b * 3 + 2]! - az];
          const [cx, cz] = [p[c * 3]! - ax, p[c * 3 + 2]! - az];
          const area = bx * cz - bz * cx;
          const u = ((x - ax) * cz - (z - az) * cx) / area;
          const w = (bx * (z - az) - bz * (x - ax)) / area;
          if (!(u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6)) continue;
          const y = p[a * 3 + 1]! * (1 - u - w) + p[b * 3 + 1]! * u + p[c * 3 + 1]! * w;
          top = Math.max(top ?? -Infinity, y);
        }
      }
    }
    return top;
  }

  private ground(bank: Bank, v: number, x: number, z: number): number {
    if (Number.isNaN(bank.ground![v])) bank.ground![v] = this.groundAt(x, z);
    return bank.ground![v]!;
  }

  /** Smooths every bank out again, for a new run. */
  reset() {
    for (const bank of this.banks) {
      if (!bank.base) continue;
      const geo = bank.mesh.geometry;
      const position = geo.getAttribute('position') as THREE.BufferAttribute;
      bank.base.forEach((y, v) => position.setY(v, y));
      (geo.getAttribute('lip').array as Float32Array).fill(0);
      geo.computeVertexNormals();
      for (const name of ['position', 'normal', 'lip']) {
        const a = geo.getAttribute(name) as THREE.BufferAttribute;
        a.clearUpdateRanges();
        a.needsUpdate = true;
      }
      bank.base = bank.ground = undefined;
      bank.squares.clear();
    }
    for (const l of this.lumps) {
      if (!l.base) continue;
      (l.mesh.instanceMatrix.array as Float32Array).set(l.base);
      l.mesh.instanceMatrix.needsUpdate = true;
      l.base = undefined;
    }
  }
}
