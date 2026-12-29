import { MathUtils, type Vector3 } from 'three';
import type { Ball } from '../rollCage';
import type { BodyShape } from './shape';

/**
 * Henry Mesa 2.0 Turbo 4x4: four-door saloon from around 1990. The body is drawn by the model (blender/henryTurbo4x4/),
 * so the shape here is only used for the damage zones, the decals and the tail-light glow, and follows the model's
 * dimensions.
 */
export const henryTurbo4x4: BodyShape = {
  halfX: 0.85,
  bottom: -0.37,
  nose: 1.905,
  tail: -2.52,
  belt: 0.268,
  roof: 0.796,
  screen: [0.588, -0.029],
  backlight: [-1.846, -1.3785],
  cabinHalfX: 0.76,
  archY: -0.28,
  archR: [0.335, 0.358],
  doorSeams: [-0.49, -1.4],
  stripTop: -0.03, // the black rubbing strip's upper edge where it is highest, at the rear door, measured on the model
  doorNumberY: [-0.02, 0.24], // between the rubbing strip and the window
  fenderSponsorZ: 1.45, // in front of it the flank turns round the nose
  fenderTop: [[0.6, 0.345], [1.5, 0.178]], // the bonnet's shut line, measured on the model
  clearOf: [{ z: [-1.965, -1.795], y: [0.025, 0.2] }], // the fuel cap, measured on the model
  mainSponsorY: [-0.31, -0.125], // under the rubbing strip, measured on the model
  tailY: [0.061, 0.192],
  tailX: 0.61, // the brake lamps' fields: the reversing and fog lamps are inside them, the indicators outside
  tailOuterX: 0.73,
  bumperY: [-0.06, -0.01],
  rearBumper: { y: [-0.205, -0.115], halfX: 0.58 }, // under its thin black line, measured on the model
  modelUnderbody: true, // blender/henryTurbo4x4/cast_body.py hangs it under the car
  lampWarmth: 0.3, // 80s halogen lamps
};

/** Approximate the rigid core behind the Mesa's crush space, along the upper wheel houses.
 * The outer panels use the same contact test as the cage. */
export function mesaFrontSupports(): Ball[] {
  const balls: Ball[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 24; i++) {
      balls.push({ x: side * 0.64, y: 0.075, z: 0.95 + i * 0.025, r: 0.042 });
    }
  }
  return balls;
}

/** Along the bumper beam the fascia and plate can travel 95 mm before bottoming
 * out. Ease back to full travel around the corners and below the beam. */
export function mesaBeamTravel(x: number, y: number, max: number) {
  const away = Math.max(MathUtils.smoothstep(Math.abs(x), 0.42, 0.68), MathUtils.smoothstep(Math.abs(y + 0.17), 0.08, 0.2));
  return MathUtils.lerp(0.095, max, away);
}

/** One profile across the Mesa's nose keeps the lamps and their sockets together. Distances
 * are measured on the intact model. The caller accumulates and limits the displacement. */
export function mesaFrontDent(hit: Vector3, dir: Vector3) {
  const { lerp, smoothstep } = MathUtils;
  const crush = (x: number) => Math.max(0, 1 - Math.max(0, Math.abs(x - hit.x) - 0.13) / 0.65);
  const left = crush(0.28), right = crush(-0.28);
  return (out: Vector3, x: number, y: number, z: number, panel: string) => {
    if (z <= 0.85) return out.set(0, 0, 0);
    let depth = crush(x);
    // Keep the plate and the bumper behind it on the line between the two mounts.
    if (Math.abs(x) < 0.28 && y < -0.06) {
      const line = lerp(right, left, (x + 0.28) / 0.56);
      depth = lerp(depth, line, smoothstep(-y, 0.06, 0.11) * (1 - smoothstep(-y, 0.24, 0.32)));
    }
    // Limit vertical shear across the grille and progressively anchor the wings behind the axle.
    out.set(dir.x, dir.y * 0.25, dir.z).multiplyScalar(depth * smoothstep(z, 0.85, 1.62));
    if (panel === 'body_bonnet') {
      // A peak followed by a short reverse fold. Lift the leading edge off the
      // grille where the latch has yielded, leaving the rear hinges in place.
      const ridge = 1.37 + 0.18 * hit.x * (x - hit.x);
      const d = z - ridge;
      const peak = Math.max(0, 1 - Math.abs(d) / (d < 0 ? 0.38 : 0.18));
      const valley = Math.max(0, 1 - Math.abs(d - 0.18) / 0.1);
      const edge = smoothstep(z, 1.48, 1.74);
      const fold = (1.05 * peak - 0.12 * valley) * (1 - smoothstep(Math.abs(x), 0.48, 0.69));
      out.y -= dir.z * depth * (fold + 0.23 * edge);
    } else if (panel.startsWith('body_wing_')) {
      // The outer skin kinks out in front of the arch.
      const crease = Math.max(0, 1 - Math.abs(z - 1.47 + 0.5 * y) / 0.15);
      out.x -= Math.sign(x) * dir.z * depth * 0.42 * crease * smoothstep(Math.abs(x), 0.67, 0.79);
    } else if (panel === 'body_bumper_front') {
      out.y += dir.z * depth * 0.10 * smoothstep(Math.abs(x), 0.34, 0.72);
      // The unsupported lip folds under the intake, clear of the fog lamps.
      const lip = smoothstep(-y, 0.26, 0.4) * Math.max(0, 1 - Math.abs(x - hit.x) / 0.35);
      out.y -= dir.z * lip * 0.29;
      out.z += dir.z * lip * 0.35;
    }
    return out;
  };
}
