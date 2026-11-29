import type { BodyShape } from './shape';

/**
 * Ljung 2000 16V: the kit car on the Ljung 1600 S body, with black flares over the wider track, one large lamp per
 * side and a roof scoop. The body is drawn by the model (blender/ljung2000/, built from blender/ljung1600/), so the
 * shape here is only used for the damage zones, the decals and the lamp glow, and follows the model's dimensions.
 */
export const ljung2000: BodyShape = {
  halfX: 0.88,
  bottom: -0.3,
  nose: 1.77,
  tail: -2.251,
  belt: 0.385,
  roof: 0.877,
  screen: [0.59, 0.07],
  backlight: [-2.03, -1.66],
  cabinHalfX: 0.7,
  archY: -0.2,
  archR: [0.43, 0.43],
  doorSeams: [0.475, -0.7],
  tailY: [0.2, 0.325],
  tailX: 0.5,
  tailOuterX: 0.73,
  bumperY: [-0.05, -0.03],
};
