import * as THREE from 'three/webgpu';
import { attribute, step, smoothstep, uniform, uv } from 'three/tsl';
import type { Car } from '../physics/car';
import type { SurfaceId } from '../physics/surfaces';
import { lite } from '../quality';

/** What a tyre leaves on a surface. */
interface MarkStyle {
  color: number;
  /** How dark the mark of a wheel that just rolls is (0–1). */
  roll: number;
  /** The slip (m/s) at which a mark starts to show and at which it is at its darkest, `most`. */
  slip: [from: number, to: number];
  most: number;
  /** Seconds a mark lies, fading over the second half. */
  life: number;
  /** Seconds the mark of a wheel that just rolls lies, where shorter than `life`. */
  rollLife?: number;
}

/** Rubber on tarmac, the damp grit under the loose gravel, soil where the grass is pressed down, and packed snow. */
const DRY: Partial<Record<SurfaceId, MarkStyle>> = {
  asphalt: { color: 0x0b0b0d, roll: 0, slip: [2.5, 7], most: 0.7, life: 30 },
  gravel: { color: 0x5a4f40, roll: 0, slip: [2.5, 8], most: 0.4, life: 20 },
  mud: { color: 0x3e2b1e, roll: 0.5, slip: [1, 6], most: 0.85, life: 40 },
  snow: { color: 0xaab6c6, roll: 0, slip: [2, 7], most: 0.4, life: 30 },
  snowbank: { color: 0xaab6c6, roll: 0.35, slip: [1, 6], most: 0.55, life: 40 },
};
/** In rain and thaw: rubber takes less on wet tarmac, where a rolling tyre leaves a print that closes in seconds; soil is darker. */
const WET: Partial<Record<SurfaceId, MarkStyle>> = {
  ...DRY,
  asphalt: { color: 0x0b0b0d, roll: 0.12, slip: [3, 8], most: 0.45, life: 30, rollLife: 3 },
  gravel: { color: 0x3b352c, roll: 0.1, slip: [2.5, 8], most: 0.45, life: 20, rollLife: 4 },
  mud: { color: 0x2a1c13, roll: 0.65, slip: [1, 6], most: 0.9, life: 40 },
};

/** Stretches of mark that lie at once; the oldest give way to new ones. */
const MAX = lite ? 600 : 2400;
/** Half a tyre's width (m), and how far over the ground a mark is drawn (m). */
const HALF = 0.1;
const LIFT = 0.015;
/** A wheel that moved further than this between two frames (m) was put there: its mark starts anew. */
const JUMP = 2;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Where a wheel's mark last ended: the band's two corners there, how dark it was and on what. */
interface End {
  at: THREE.Vector3;
  left: THREE.Vector3;
  right: THREE.Vector3;
  strength: number;
  surface: SurfaceId | null;
}

/**
 * The marks the wheels leave on the ground: rubber where they slide on tarmac, prints in the wet, scraped gravel and snow,
 * and tracks of soil in the grass. A band per wheel, laid in stretches from where it last ended to where the wheel is.
 * Pure graphics, doesn't affect the physics.
 */
export class TyreMarks {
  readonly mesh: THREE.Mesh;
  private place = new THREE.BufferAttribute(new Float32Array(MAX * 12), 3).setUsage(THREE.DynamicDrawUsage);
  /** Per corner: the colour, and how dark the mark is there. */
  private ink = new THREE.BufferAttribute(new Float32Array(MAX * 16), 4).setUsage(THREE.DynamicDrawUsage);
  /** Per corner: when the stretch was laid, and how long it lies. */
  private span = new THREE.BufferAttribute(new Float32Array(MAX * 8), 2).setUsage(THREE.DynamicDrawUsage);
  private now = uniform(0);
  private next = 0;
  private ends: End[] = [];
  private dir = new THREE.Vector3();
  private normal = new THREE.Vector3();
  private across = new THREE.Vector3();
  private left = new THREE.Vector3();
  private right = new THREE.Vector3();
  private c = new THREE.Color();

  constructor() {
    const geometry = new THREE.BufferGeometry();
    const across = new Float32Array(MAX * 8);
    const up = new Float32Array(MAX * 12);
    const index: number[] = [];
    for (let q = 0; q < MAX; q++) {
      // Corners: start left, start right, end left, end right.
      across.set([0, 0, 1, 0, 0, 1, 1, 1], q * 8);
      for (let v = 0; v < 4; v++) up[(q * 4 + v) * 3 + 1] = 1;
      index.push(q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 1, q * 4 + 2, q * 4 + 3);
    }
    geometry.setAttribute('position', this.place).setAttribute('ink', this.ink).setAttribute('span', this.span);
    geometry.setAttribute('uv', new THREE.BufferAttribute(across, 2)).setAttribute('normal', new THREE.BufferAttribute(up, 3));
    geometry.setIndex(index);
    const material = new THREE.MeshToonNodeMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    // The outline pass draws a hull round every toon material, which would frame each stretch.
    Object.assign(material, { isMeshToonMaterial: false, isMeshToonNodeMaterial: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const ink = attribute('ink', 'vec4');
    const span = attribute('span', 'vec2');
    const off = uv().x.mul(2).sub(1).abs();
    // Thinner towards its edges, with the tread's two grooves, and fading over the second half of its time.
    const tread = step(0.6, off.mul(11).sin()).mul(-0.3).add(1);
    const left = smoothstep(1, 0.5, this.now.sub(span.x).div(span.y.max(0.01)));
    material.colorNode = ink.rgb;
    material.opacityNode = ink.a.mul(smoothstep(1, 0.7, off)).mul(tread).mul(left);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    // Under the dust, which is see-through too and would otherwise be drawn first, under the marks.
    this.mesh.renderOrder = -1;
  }

  /** `dt`: the game's time since the last frame (s), which the marks age by. */
  update(car: Car, dt: number) {
    const time = (this.now.value += dt);
    const styles = car.world.weather === 'rain' || car.world.weather === 'thaw' ? WET : DRY;
    const R = car.params.wheelRadius;
    const vx = Math.max(Math.abs(car.forwardSpeed), 1.5);
    const first = this.next;
    car.wheels.forEach((w, i) => {
      const end = (this.ends[i] ??= { at: new THREE.Vector3(), left: new THREE.Vector3(), right: new THREE.Vector3(), strength: 0, surface: null });
      const st = w.contact ? styles[w.surface] : undefined;
      if (!st) {
        end.surface = null;
        return;
      }
      const moved = this.dir.copy(w.contactW).sub(end.at).length();
      // Short stretches where the car turns slowly, longer ones at speed: a stretch a frame would use the marks up in seconds.
      if (end.surface && moved < JUMP && moved < Math.min(0.6, Math.max(0.2, car.speed * 0.02))) return;
      const sliding = smooth(st.slip[0], st.slip[1], Math.hypot(w.omega * R - car.forwardSpeed, w.tanAlpha * vx));
      const strength = Math.max(st.roll, sliding * st.most);
      car.world.normalAt(w.contactW.x, w.contactW.z, this.normal);
      // The band lies across the way the wheel goes, not across the car: a wheel sliding sideways leaves one as wide.
      if (moved > 1e-3) this.across.crossVectors(this.normal, this.dir).normalize().multiplyScalar(HALF);
      this.left.copy(w.contactW).addScaledVector(this.normal, LIFT).add(this.across);
      this.right.copy(w.contactW).addScaledVector(this.normal, LIFT).sub(this.across);
      // A mark starts from nothing where the wheel came down, was put, or came onto another surface.
      const from = end.surface === w.surface && moved < JUMP ? end.strength : 0;
      if (end.surface && moved < JUMP && (strength > 0.02 || from > 0.02)) {
        const k = (this.next++ % MAX) * 4;
        this.c.setHex(st.color);
        [end.left, end.right, this.left, this.right].forEach((p, v) => {
          this.place.setXYZ(k + v, p.x, p.y, p.z);
          this.ink.setXYZW(k + v, this.c.r, this.c.g, this.c.b, v < 2 ? from : strength);
          this.span.setXY(k + v, time, sliding * st.most >= st.roll ? st.life : (st.rollLife ?? st.life));
        });
      }
      end.at.copy(w.contactW);
      end.left.copy(this.left);
      end.right.copy(this.right);
      end.strength = strength;
      end.surface = w.surface;
    });
    if (this.next === first) return;
    // Only the stretches laid this frame go to the graphics card: all of them would be half a megabyte a frame.
    for (const a of [this.place, this.ink, this.span]) {
      a.clearUpdateRanges();
      const from = first % MAX;
      const count = Math.min(this.next - first, MAX);
      const head = Math.min(count, MAX - from);
      a.addUpdateRange(from * 4 * a.itemSize, head * 4 * a.itemSize);
      if (head < count) a.addUpdateRange(0, (count - head) * 4 * a.itemSize);
      a.needsUpdate = true;
    }
  }
}
