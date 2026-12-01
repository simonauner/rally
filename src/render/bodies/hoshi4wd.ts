import type { BodyShape } from './shape';

/**
 * Hoshi 2.0 4WD: rounded three-door liftback coupé from the mid 90s with four round headlamps and a tall rear
 * spoiler. The body is drawn by the model (blender/hoshi4wd/), so this shape is only used for the damage zones, the
 * decals and the tail lamp glow, and follows the model's measurements.
 */
export const hoshi4wd: BodyShape = {
  halfX: 0.89,
  bottom: -0.27,
  nose: 1.991,
  tail: -2.362,
  belt: 0.42,
  roof: 0.82,
  screen: [0.55, -0.02],
  backlight: [-1.95, -0.98],
  cabinHalfX: 0.76,
  archY: -0.178,
  archR: [0.36, 0.365],
  doorSeams: [-0.6],
  tailY: [0.2, 0.375],
  tailX: 0.332,
  tailOuterX: 0.658,
  bumperY: [-0.25, 0.15],
  modelUnderbody: true,
};
