import { MathUtils, type Vector3 } from 'three';
import type { CarModel } from '../physics/params';
import type { Ball } from './rollCage';

const { lerp, smoothstep } = MathUtils;

/**
 * Metres in the intact model. Lay the rails inboard of the wing seams above the wheel wells.
 * The ridge sits between the axle and the leading edge, ahead of any separate scoop.
 * Beam height follows the plate recess (or the bumper face on cars without a plate).
 * The supports and crush travel approximate the space behind the skin, not simulated chassis parts.
 */
function front(
  [railX, railY, rear, tip]: [number, number, number, number],
  [ridge, lip, halfHood]: [number, number, number],
  [beamY, bottom, travel, plateHalf]: [number, number, number, number],
) {
  // Same sphere spacing as the cage, including the end of each rail.
  const supports: Ball[] = [];
  const steps = Math.ceil((tip - rear) / 0.025);
  for (const side of [-1, 1]) {
    for (let i = 0; i <= steps; i++) {
      supports.push({ x: side * railX, y: railY, z: lerp(rear, tip, i / steps), r: 0.042 });
    }
  }

  // Ease back to full travel around the corners and below the beam.
  function beamTravel(x: number, y: number, max: number) {
    const away = Math.max(smoothstep(Math.abs(x), railX - 0.22, railX + 0.04), smoothstep(Math.abs(y - beamY), 0.08, 0.2));
    return lerp(travel, max, away);
  }

  const anchor = rear - 0.1;
  const length = (lip - ridge) / 0.37;
  const width = railX / 0.64;
  const lipDepth = Math.min(0.23, beamY - bottom);

  /** One displacement field per strike so adjoining panels, sockets and lenses stay aligned. */
  function dent(hit: Vector3, dir: Vector3) {
    const crush = (x: number) => Math.max(0, 1 - Math.max(0, Math.abs(x - hit.x) / width - 0.13) / 0.65);
    const left = crush(plateHalf), right = crush(-plateHalf);
    return (out: Vector3, x: number, y: number, z: number, panel: string) => {
      if (z <= anchor) return out.set(0, 0, 0);
      let depth = crush(x);
      // The plate and the bumper behind it follow the line between the two mounts.
      if (Math.abs(x) < plateHalf) {
        const line = lerp(right, left, (x + plateHalf) / (2 * plateHalf));
        const below = beamY - y;
        depth = lerp(depth, line, smoothstep(below, -0.11, -0.06) * (1 - smoothstep(below, 0.07, 0.15)));
      }
      out.set(dir.x, dir.y * 0.25, dir.z).multiplyScalar(depth * smoothstep(z, anchor, tip + 0.07));
      if (panel === 'body_bonnet' || panel === 'body_scoop') {
        // Peak and reverse fold, opening the front seam while leaving the hinges in place.
        const d = (z - ridge - 0.18 * hit.x * (x - hit.x)) / length;
        const peak = Math.max(0, 1 - Math.abs(d) / (d < 0 ? 0.38 : 0.18));
        const valley = Math.max(0, 1 - Math.abs(d - 0.18) / 0.1);
        const edge = smoothstep(z, lip - 0.26 * length, lip);
        const fold = (1.05 * peak - 0.12 * valley) * (1 - smoothstep(Math.abs(x), halfHood - 0.21, halfHood));
        out.y -= dir.z * depth * (fold + 0.23 * edge);
      } else if (panel.startsWith('body_wing_') || panel.startsWith('body_flare_front_')) {
        // The outer skin kinks out in front of the arch.
        const crease = Math.max(0, 1 - Math.abs(z - tip + 0.08 + 0.5 * (y - railY + 0.075)) / 0.15);
        out.x -= Math.sign(x) * dir.z * depth * 0.42 * crease * smoothstep(Math.abs(x), railX + 0.03, railX + 0.15);
      } else if (panel === 'body_bumper_front' || panel === 'body_valance' || panel === 'body_spoiler') {
        out.y += dir.z * depth * 0.10 * smoothstep(Math.abs(x), railX - 0.30, railX + 0.08);
        const lower = lipDepth <= 0.09 ? 0 : smoothstep(beamY - y, 0.09, lipDepth) * Math.max(0, 1 - Math.abs(x - hit.x) / 0.35);
        out.y -= dir.z * lower * 0.29;
        out.z += dir.z * lower * 0.35;
      }
      return out;
    };
  }
  return { supports, beamTravel, dent, hitFrom: tip - 0.1 };
}

type Front = ReturnType<typeof front>;
export type FrontDent = ReturnType<Front['dent']>;

const kvarn = front([0.63, 0.19, 1.00, 1.75], [1.50, 1.91, 0.70], [-0.094, -0.294, 0.10, 0.28]);

export const FRONTS: Record<CarModel['body'], Front> = {
  //                       Rail x, y, rear, tip      Bonnet ridge, lip, half width   Beam y, bottom, travel, plate half width
  kvarn240: kvarn,
  kvarn240Turbo: kvarn,
  henryTurbo4x4: front([0.64, 0.075, 0.95, 1.55], [1.37, 1.74, 0.69], [-0.17, -0.447, 0.095, 0.28]),
  ljung1600:     front([0.66, 0.16, 0.81, 1.44], [1.28, 1.62, 0.70], [-0.065, -0.42, 0.085, 0]),
  corbeauGt:     front([0.65, 0.12, 0.79, 1.24], [1.18, 1.46, 0.70], [-0.075, -0.25, 0.075, 0.28]),
  nami16:        front([0.57, 0.12, 1.02, 1.46], [1.35, 1.70, 0.59], [-0.06, -0.279, 0.09, 0]),
  kaze18r:       front([0.63, 0.10, 0.84, 1.34], [1.24, 1.62, 0.68], [-0.007, -0.305, 0.105, 0.28]),
  bayern3:       front([0.64, 0.15, 1.09, 1.65], [1.54, 1.96, 0.71], [-0.072, -0.317, 0.085, 0.28]),
  hoshi4wd:      front([0.67, 0.16, 0.94, 1.54], [1.43, 1.75, 0.73], [-0.105, -0.253, 0.105, 0.17]),
  soraTurbo:     front([0.65, 0.13, 0.95, 1.58], [1.49, 1.89, 0.70], [-0.062, -0.327, 0.11, 0.17]),
  arashiTurbo:   front([0.65, 0.14, 0.88, 1.42], [1.36, 1.70, 0.71], [-0.073, -0.351, 0.09, 0.17]),
  volpeTurbo:    front([0.63, 0.16, 0.94, 1.46], [1.40, 1.72, 0.68], [-0.075, -0.361, 0.085, 0.28]),
  brenner5t:     front([0.67, 0.16, 0.92, 1.67], [1.46, 1.88, 0.71], [-0.068, -0.282, 0.10, 0.28]),
  soraRally:     front([0.65, 0.14, 1.01, 1.59], [1.53, 1.94, 0.71], [-0.06, -0.331, 0.115, 0]),
  henryHatch:    front([0.66, 0.19, 1.14, 1.62], [1.59, 1.94, 0.70], [-0.191, -0.247, 0.10, 0.28]),
  corbeauRally:  front([0.61, 0.135, 0.95, 1.43], [1.39, 1.74, 0.67], [-0.085, -0.349, 0.10, 0]),
};
