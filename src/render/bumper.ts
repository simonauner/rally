import { Box3, MathUtils, Vector3 } from 'three';

/** Six attachment points across a flexible cover. Keep load additive so merged
 * hits at a service stop reproduce the same broken clips in any order. */
export class BumperMounts {
  private readonly clips = [-1, -0.67, -0.22, 0.22, 0.67, 1];
  private readonly loads = this.clips.map(() => 0);
  private readonly width: number;
  private readonly tip: number;
  private readonly reach: number;
  readonly bounds: Box3;
  broken = 0;

  constructor(readonly end: 1 | -1, positions: Float32Array) {
    this.bounds = new Box3().setFromArray(positions);
    const { min, max } = this.bounds;
    this.width = (max.x - min.x) / 2;
    this.tip = end === 1 ? max.z : -min.z;
    this.reach = max.z - min.z;
  }

  get gone() { return this.broken === this.clips.length; }

  reset() {
    this.loads.fill(0);
    this.broken = 0;
  }

  /** Use the same coordinates and capped impulse as the dent log. A glancing
   * hit pulls the return away more easily than a straight push against the beam. */
  hit([x, y, z, nx, ny, nz]: number[], impulse: number) {
    if (this.gone) return;
    const { min, max } = this.bounds;
    const side = MathUtils.smoothstep(Math.abs(x) / this.width, 0.58, 0.95);
    const behind = this.tip - z * this.end - side * this.reach;
    // A trunk contact on the collision box is reported at mid-height,
    // even when the obstacle spans the entire cover.
    const distance = Math.max(behind - 0.16, z * this.end - this.tip - 0.1,
      min.y - 0.14 - y, y - Math.max(max.y, 0.23), 0);
    const contact = 1 - MathUtils.smoothstep(distance, 0.04, 0.31);
    if (!contact) return;
    const pull = Math.abs(nx) * side + Math.abs(ny) * 0.55 + Math.max(0, nz * this.end);
    const load = impulse * contact * (1 + 0.75 * pull);
    this.clips.forEach((clip, i) => {
      if (this.loads[i] >= 1) return;
      const dx = (x - clip * this.width) / 0.38;
      // Even the far clips carry some tension as the whole cover is pulled.
      const strength = Math.abs(clip) === 1 ? 1450 : 2100;
      this.loads[i] += load * (0.17 + 0.83 * Math.exp(-dx * dx)) / strength;
      if (this.loads[i] >= 1) this.broken++;
    });
  }

  /** Keep each surviving attachment pinned. The unsupported ends peel out
   * and droop further as the free span grows. */
  offset(out: Vector3, x: number) {
    if (!this.broken || this.gone) return out.set(0, 0, 0);
    // A span with both ends secured stays flush.
    const u = x / this.width;
    let right = 0;
    while (right < this.clips.length && this.clips[right] < u) right++;
    if (right > 0 && this.loads[right - 1] < 1 && this.loads[right] < 1) return out.set(0, 0, 0);
    let distance = Infinity;
    for (let i = 0; i < this.clips.length; i++) {
      if (this.loads[i] < 1) distance = Math.min(distance, Math.abs(x - this.clips[i] * this.width));
    }
    const drop = Math.min(0.29, distance * (0.19 + this.broken * 0.037));
    // Halve the sag towards the corners without changing how far they peel out.
    const sag = drop * (1 - 0.5 * MathUtils.smoothstep(Math.abs(u), 0.22, 0.9));
    return out.set(x * drop * 0.48, -sag, this.end * drop * 0.64);
  }
}
