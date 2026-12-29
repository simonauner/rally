/**
 * Where a car's model takes the player's decor (docs/garage/10.md), measured on each model. What a model has no place for
 * is not offered for it. Plain data without three, as the garage reads it too; tests/decor.test.ts checks it against the models.
 */
import type { CarModel } from '../physics/params';
import type { Range } from './bodies/shape';

import { FLAP_MOUNTS, type FlapPair } from './mudflaps';

export interface Mounts {
  /** The crew's names and flags on the rear side windows: an upright field (z and y from, to) wholly on glass, the same on both sides. */
  crew?: { z: Range; y: Range };
  /** The strip along the top of the windscreen: from this height (y) up to the glass's top edge at the middle. */
  windscreen?: Range;
  /** Where a tow hook leaves the bumper (x, y), front and rear. How far out the bumper is there is read off the model. */
  towHooks?: { front: Range; rear: Range };
  /** A bonnet pin on the car's left (x, z), with its twin on the right. The bonnet's height there is read off the model. */
  bonnetPin?: Range;
  /** Mud flaps behind every wheel; the model's own, where it has them. */
  mudflaps?: FlapPair;
  /** The headlamps show a cross of tape on each glass, or only on the largest where the other is a corner lamp. */
  headTape?: boolean | 'largest';
}

/** A works car takes only the crew's names, and keeps the flaps it has. The garage limits the rest to road cars. */
export const MOUNTS: Partial<Record<CarModel['body'], Mounts>> = {
  kvarn240: { crew: { z: [-1.12, -0.64], y: [0.435, 0.555] }, windscreen: [0.735, 0.824], towHooks: { front: [0.4, -0.2], rear: [-0.5, -0.1] }, bonnetPin: [0.6, 1.8], mudflaps: FLAP_MOUNTS.kvarn240, headTape: true },
  kvarn240Turbo: { crew: { z: [-1.12, -0.64], y: [0.435, 0.555] }, windscreen: [0.735, 0.824], towHooks: { front: [0.4, -0.2], rear: [-0.5, -0.1] }, bonnetPin: [0.6, 1.8], mudflaps: FLAP_MOUNTS.kvarn240Turbo, headTape: true },
  ljung1600: { crew: { z: [-1.5, -1.03], y: [0.425, 0.535] }, windscreen: [0.71, 0.798], towHooks: { front: [0.4, -0.25], rear: [-0.5, -0.2] }, bonnetPin: [0.58, 1.52], mudflaps: FLAP_MOUNTS.ljung1600, headTape: true },
  corbeauGt: { crew: { z: [-1.27, -0.81], y: [0.475, 0.595] }, windscreen: [0.68, 0.769], towHooks: { front: [0.4, -0.15], rear: [-0.5, -0.12] }, bonnetPin: [0.55, 1.28], mudflaps: FLAP_MOUNTS.corbeauGt, headTape: true },
  nami16: { crew: { z: [-0.56, -0.09], y: [0.365, 0.465] }, windscreen: [0.615, 0.698], towHooks: { front: [0.42, -0.17], rear: [-0.5, -0.12] }, bonnetPin: [0.3, 1.6], mudflaps: FLAP_MOUNTS.nami16, headTape: true },
  kaze18r: { crew: { z: [-1.23, -0.88], y: [0.475, 0.595] }, windscreen: [0.65, 0.732], towHooks: { front: [0.42, -0.25], rear: [-0.5, -0.07] }, bonnetPin: [0.52, 1.5], mudflaps: FLAP_MOUNTS.kaze18r, headTape: true },
  bayern3: { crew: { z: [-1.18, -0.7], y: [0.445, 0.565] }, windscreen: [0.775, 0.862], towHooks: { front: [0.4, -0.17], rear: [-0.5, -0.17] }, bonnetPin: [0.58, 1.82], mudflaps: FLAP_MOUNTS.bayern3, headTape: true },
  henryTurbo4x4: { crew: { z: [-1.12, -0.65], y: [0.34, 0.445] }, windscreen: [0.64, 0.728], towHooks: { front: [0.4, -0.2], rear: [-0.5, -0.15] }, bonnetPin: [0.58, 1.6], mudflaps: FLAP_MOUNTS.henryTurbo4x4, headTape: true },
  hoshi4wd: { crew: { z: [-1.16, -0.7], y: [0.485, 0.595] }, windscreen: [0.675, 0.761], towHooks: { front: [0.42, -0.05], rear: [-0.5, -0.1] }, bonnetPin: [0.5, 1.62], mudflaps: FLAP_MOUNTS.hoshi4wd, headTape: true },
  soraTurbo: { crew: { z: [-1.28, -0.82], y: [0.45, 0.555] }, windscreen: [0.725, 0.81], towHooks: { front: [0.42, -0.17], rear: [-0.5, -0.13] }, bonnetPin: [0.55, 1.72], mudflaps: FLAP_MOUNTS.soraTurbo, headTape: 'largest' },
  arashiTurbo: { crew: { z: [-1.14, -0.66], y: [0.435, 0.555] }, windscreen: [0.705, 0.791], towHooks: { front: [0.4, -0.15], rear: [-0.5, -0.1] }, bonnetPin: [0.55, 1.5], mudflaps: FLAP_MOUNTS.arashiTurbo, headTape: true },
  volpeTurbo: { crew: { z: [-1.02, -0.54], y: [0.42, 0.54] }, mudflaps: FLAP_MOUNTS.volpeTurbo },
  brenner5t: { crew: { z: [-1.24, -0.76], y: [0.49, 0.61] } },
  soraRally: { crew: { z: [-1.06, -0.58], y: [0.555, 0.675] }, mudflaps: FLAP_MOUNTS.soraRally },
  henryHatch: { crew: { z: [-1.2, -0.72], y: [0.61, 0.73] }, mudflaps: FLAP_MOUNTS.henryHatch },
  corbeauRally: { crew: { z: [-1.15, -0.7], y: [0.635, 0.755] } },
};
