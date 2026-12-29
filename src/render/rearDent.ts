import { MathUtils, type Vector3 } from 'three';
import type { CarModel } from '../physics/params';
import { impactSupport, type PanelDent } from './impactSupport';

const { lerp, smoothstep } = MathUtils;

/**
 * Metres on the intact shell, with longitudinal distances measured aft (-z).
 * The rails approximate the space inboard of the rear arches. Fold long lids across
 * the deck behind the window. Short, upright gates buckle below the window instead.
 * Plate positions follow the model's mounts, independent of the bumper beam height.
 */
function rear(
  [railX, railY, start, tip]: [number, number, number, number],
  [beamY, travel, bottom]: [number, number, number],
  [glass, sill, edge, halfLid]: [number, number, number, number],
  plate?: [height: number, halfWidth: number, mount: 'bumper' | 'lid' | 'tail'],
) {
  const support = impactSupport(railX, railY, -start, -tip, beamY, travel);
  const deck = edge - glass > 0.24;
  const [plateY, plateHalf, carrier] = plate ?? [0, 0, undefined];
  const plateTravel = carrier === 'bumper' ? support.beamTravel : undefined;
  const span = edge - glass;

  function dent(hit: Vector3, dir: Vector3): PanelDent {
    const crush = (x: number) => Math.max(0, 1 - Math.max(0, Math.abs(x - hit.x) - 0.12) / railX);
    const left = crush(plateHalf), right = crush(-plateHalf);
    const wingX = halfLid - 0.04;
    const wingLeft = crush(wingX), wingRight = crush(-wingX);
    return (out, x, y, z, panel) => {
      const aft = -z;
      if (aft <= start || panel === 'body_backlight') return out.set(0, 0, 0);
      const side = Math.abs(x);
      const offset = x - hit.x;
      const lid = panel === 'body_bootlid' || panel === 'body_tailgate' || panel === 'body_hatch';
      const bumper = panel === 'body_bumper_rear';
      const recess = panel === 'plate_rear' || (carrier === 'lid' && lid) || (carrier === 'bumper' && bumper)
        || (carrier === 'tail' && (panel === 'body_tail' || panel === 'body_rear' || panel === 'body_garnish'));
      // Keep the plate and the recess on one line. The sheet folds around the mounts.
      const mount = recess && plateHalf ? (1 - smoothstep(Math.abs(y - plateY), 0.08, 0.15)) * (1 - smoothstep(side, plateHalf, plateHalf + 0.08)) : 0;
      let depth = crush(x);
      if (mount) depth = lerp(depth, lerp(right, left, MathUtils.clamp((x + plateHalf) / (2 * plateHalf), 0, 1)), mount);
      // A raised blade follows its two feet. Only a low spoiler follows the crease across the lid.
      const wing = panel === 'wing' || panel === 'roofwing';
      const blade = wing ? smoothstep(y, sill, sill + 0.10) : 0;
      if (blade) depth = lerp(depth, lerp(wingRight, wingLeft, MathUtils.clamp((x + wingX) / (2 * wingX), 0, 1)), blade);
      const push = depth * smoothstep(aft, start, tip + 0.07);
      const force = dir.z * push;
      out.set(dir.x * push, dir.y * 0.24 * push, force);
      const hinge = smoothstep(aft, glass, glass + span * 0.55);
      if (lid || wing) {
        out.multiplyScalar(hinge);
        const lift = force * hinge * (1 - blade) * (1 - smoothstep(side, halfLid - 0.17, halfLid));
        if (deck) {
          const ridge = glass + span * 0.52 + 0.13 * hit.x * offset;
          const fold = Math.max(0, 1 - Math.abs(aft - ridge) / (span * 0.38));
          out.y += lift * (0.18 + Math.min(0.85, 1.65 * span) * fold);
        } else {
          const fold = Math.max(0, 1 - Math.abs(y - beamY - 0.35 - 0.17 * hit.x * offset) / 0.14);
          out.z -= lift * fold * 0.55;
          out.y += lift * (0.21 + 0.27 * fold);
        }
      } else if (panel.startsWith('body_quarter_') || panel.startsWith('body_flare_rear_') || panel === 'body_shell') {
        // The skin kicks out across a diagonal crease behind the arch.
        const crease = Math.max(0, 1 - Math.abs(aft - tip + 0.06 + 0.46 * (y - railY)) / 0.17);
        out.x += Math.sign(x) * force * 0.54 * crease * smoothstep(side, railX, railX + 0.14);
      } else if (bumper) {
        const lip = smoothstep(beamY - y, 0.05, beamY - bottom) * Math.max(0, 1 - Math.abs(offset) / 0.36);
        out.y += force * (0.31 * lip - 0.11 * smoothstep(side, 0.32, 0.72));
        out.z += force * lip * 0.28;
      }
      // Keep the pillars, lamp sockets and wipers with the glass above the belt line.
      if (!lid && !wing) out.multiplyScalar(lerp(1, hinge, smoothstep(y, sill - 0.16, sill)));
      if (mount) {
        const rise = carrier === 'lid' ? 0.15 * dir.z : 0;
        out.x = lerp(out.x, depth * dir.x, mount);
        out.y = lerp(out.y, depth * (dir.y * 0.24 + rise), mount);
        out.z = lerp(out.z, depth * dir.z, mount);
      }
      return out;
    };
  }
  return { ...support, plateTravel, dent, hitFrom: -tip + 0.1 };
}

const kvarn = rear([0.63, 0.13, 1.66, 2.45], [-0.08, 0.10, -0.177], [1.88, 0.447, 2.72, 0.71], [0.111, 0.28, 'tail']);

export const REARS: Record<CarModel['body'], ReturnType<typeof rear>> = {
  //                  Rail x, y, start, tip      Beam y, travel, bottom    Glass z and y, edge, half width    Plate y, half width, mount
  kvarn240: kvarn,
  kvarn240Turbo: kvarn,
  henryTurbo4x4: rear([0.63, 0.09, 1.64, 2.22], [-0.15, 0.095, -0.339], [1.86, 0.384, 2.48, 0.66], [0.117, 0.28, 'tail']),
  ljung1600:     rear([0.61, 0.14, 1.61, 1.98], [-0.04, 0.08, -0.122], [2.05, 0.475, 2.176, 0.70]),
  corbeauGt:     rear([0.60, 0.11, 1.54, 1.80], [-0.03, 0.075, -0.254], [1.83, 0.416, 2.02, 0.65], [-0.131, 0.28, 'bumper']),
  nami16:        rear([0.58, 0.11, 1.29, 1.71], [-0.06, 0.09, -0.227], [1.29, 0.455, 1.90, 0.51], [0.188, 0.17, 'tail']),
  kaze18r:       rear([0.62, 0.15, 1.70, 2.19], [-0.045, 0.10, -0.214], [2.08, 0.505, 2.43, 0.62], [-0.045, 0.28, 'bumper']),
  bayern3:       rear([0.64, 0.16, 1.49, 2.10], [-0.025, 0.09, -0.243], [1.89, 0.488, 2.32, 0.73], [0.224, 0.28, 'lid']),
  hoshi4wd:      rear([0.63, 0.18, 1.58, 2.02], [0.055, 0.10, -0.128], [1.95, 0.489, 2.24, 0.68], [0.270, 0.17, 'tail']),
  soraTurbo:     rear([0.64, 0.14, 1.56, 2.03], [-0.10, 0.10, -0.298], [1.81, 0.459, 2.29, 0.62], [-0.10, 0.17, 'bumper']),
  arashiTurbo:   rear([0.65, 0.15, 1.61, 2.15], [-0.06, 0.105, -0.288], [1.90, 0.456, 2.41, 0.66], [0.240, 0.17, 'lid']),
  volpeTurbo:    rear([0.64, 0.12, 1.52, 1.87], [-0.05, 0.085, -0.248], [1.94, 0.466, 2.07, 0.68], [0.250, 0.28, 'lid']),
  brenner5t:     rear([0.65, 0.15, 1.56, 2.13], [-0.04, 0.10, -0.235], [2.19, 0.503, 2.33, 0.70], [0.281, 0.28, 'lid']),
  soraRally:     rear([0.65, 0.21, 1.51, 2.04], [-0.02, 0.11, -0.229], [1.84, 0.56, 2.30, 0.64], [-0.039, 0.28, 'bumper']),
  henryHatch:    rear([0.63, 0.19, 1.46, 1.82], [0.015, 0.09, -0.199], [1.95, 0.577, 2.055, 0.69], [0.366, 0.28, 'lid']),
  corbeauRally:  rear([0.64, 0.20, 1.51, 1.79], [0.025, 0.105, -0.231], [1.88, 0.506, 1.995, 0.66], [0.283, 0.28, 'lid']),
};
