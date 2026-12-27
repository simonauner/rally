import type { Stage } from '../physics/stage';
import { smooth } from '../physics/world';

type Site = Pick<ReturnType<Stage['roadAt']>, 's' | 'side' | 'width' | 'd' | 'way'>;
export type BankExposure = (hit: Site) => number;

// Sample across the road so its longitudinal grade and jumps don't look like cuts.
// Negative in hollows, positive on crests and steep faces. This is a planting
// and colour cue, not a measurement of soil moisture.
export function exposure(inner: number, here: number, outer: number) {
  const bend = here - (inner + outer) / 2;
  const face = smooth(0.13, 0.52, Math.abs(outer - inner) / 2);
  const hollow = smooth(0.015, 0.16, -bend);
  const crown = smooth(0.025, 0.16, bend);
  return Math.max(crown, face) * (1 - hollow) - hollow;
}

/** Lazy cross sections every two metres along each verge. Shared by the
 * ground and plants during stage construction only, including cached loads. */
export function bankExposure(stage: Stage): BankExposure {
  const end = stage.xs.length - 1;
  const reach = 11;
  const rows: Float32Array[] = [];
  function row(i: number, side: number) {
    const key = i * 2 + (side > 0 ? 1 : 0);
    if (rows[key]) return rows[key];
    const values = new Float32Array(reach + 1);
    rows[key] = values;
    const s = Math.min(end, i * 2);
    if (!stage.onFineGround(s)) return values;
    const p = stage.poseAt(s);
    if (stage.underBridge(p.x, p.z) || stage.landingWidth(s, side)) return values;
    const half = stage.widths[s]! / 2;
    const dx = side * Math.cos(p.heading);
    const dz = -side * Math.sin(p.heading);
    // groundAt excludes ploughed snow. Don't sample the bank as a natural ridge.
    const height = (d: number) => stage.groundAt(p.x + dx * (half + d), p.z + dz * (half + d));
    let inner = height(0);
    let here = height(1);
    for (let d = 1; d < reach; d++) {
      const outer = height(d + 1);
      values[d] = exposure(inner, here, outer);
      inner = here;
      here = outer;
    }
    return values;
  }
  return (hit) => {
    const d = hit.d - hit.width / 2;
    if (hit.way >= 0 || d <= 0 || d >= reach || !stage.onFineGround(hit.s)) return 0;
    const i = Math.floor(hit.s / 2);
    const j = Math.floor(d);
    const a = row(i, hit.side);
    const b = row(i + 1, hit.side);
    const u = d - j;
    const v = hit.s / 2 - i;
    return ((1 - u) * a[j]! + u * a[j + 1]!) * (1 - v) + ((1 - u) * b[j]! + u * b[j + 1]!) * v;
  };
}
