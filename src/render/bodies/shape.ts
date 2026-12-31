/**
 * Body dimensions, one per car in this folder, matching the car's Blender model. They place the decals,
 * the dent zones and the tail-light glow; the body itself is the model.
 */

export type Range = readonly [number, number];

/** Body shape in car coordinates (forward = +z, origin at the centre of mass). */
export interface BodyShape {
  halfX: number;
  bottom: number;
  /** Front and rear edge of the bodywork. */
  nose: number;
  tail: number;
  /** Height of the leading edge of the bonnet above the origin, for rain on the nose. */
  bonnetLipY?: number;
  /** The belt line, straight from hood to boot lid. */
  belt: number;
  roof: number;
  /** Base and top (z) of the windscreen and rear window. */
  screen: Range;
  backlight: Range;
  cabinHalfX: number;
  /** Wheel arch centre (y) and radius, front and rear. */
  archY: number;
  archR: Range;
  /** Where the front fender's sponsors end at the front (z), for a hood whose edge drops away well before the nose; without it 0.16 behind the nose. */
  fenderSponsorZ?: number;
  /** Two points (z, y) on the front fender's top edge against the bonnet, seen from the side, when it slopes: the fender's sponsors are laid parallel under it. */
  fenderTop?: readonly [Range, Range];
  /** Door seams behind the windscreen base (z). */
  doorSeams: number[];
  /** Where the side start numbers' middle is (z), for a car whose door does not start at the windscreen's base; without it they sit half way between the two. */
  doorNumberZ?: number;
  /**
   * The upper edge (y) of a strip along the side. Sponsors stay above it: between the front wheel arch and the door
   * number and on the rear fender between the door and the rear arch, in place of the field behind the door number.
   */
  stripTop?: number;
  /** Clear space on the rear door above the strip and below the handle (y). */
  rearDoorY?: Range;
  /** Where the rear fender's sponsors over the arch begin at the rear (z), for a tail that curves in early (the side decals reach only where the body is 0.7 m out); without it 0.22 ahead of the tail. */
  rearFenderSponsorZ?: number;
  /** Where the low sponsors behind the rear wheel arch begin at the rear (z), for a bumper that wraps far round the corner; without it 0.26 ahead of the tail. */
  lowRearSponsorZ?: number;
  /** Where those low sponsors begin at the bottom (y), for a bumper whose lower lip is plastic; without it 0.1 above the body's bottom. */
  lowRearSponsorY?: number;
  /** The field that the sponsors ahead of the door number take the place of: low behind the rear wheel arch; without it the boot lid. */
  numberFrontFor?: 'lowRear';
  /** A thin moulding level along the side (y from, to): a side field across it keeps to the larger part, above or under it. */
  moulding?: Range;
  /** Parts on the side (z from, to; y from, to), such as a door handle, a repeater or a fuel cap: a side field across one keeps to the largest part above, under, behind or ahead of it. */
  clearOf?: { z: Range; y: Range }[];
  /** With a strip, the doors' paint under it (y from, to), where a row of sponsors runs along the door. */
  underStrip?: Range;
  /** The side start numbers' lower and upper edge (y), for a car with a strip that would cover their foot; without it they reach from 0.38 to 0.04 under the belt. */
  doorNumberY?: Range;
  /** A main sponsor's name along the side, under the start number, where the sill or a strip would cover some of it. */
  mainSponsorY?: Range;
  /** Height of the tail lights' red brake lens, where the brake light sources sit. */
  tailY: Range;
  /** Inner edge of the tail lights. */
  tailX: number;
  /** Outer edge of the tail lights, when they stop short of the body's side (defaults to `halfX`). */
  tailOuterX?: number;
  bumperY: Range;
  /** A flat panel across the tail (under the number plate recess, or between the tail lights): y from, to and half its width, where a sponsor goes. With a lock in the middle, half the width kept clear for it: sponsors then go on either side. */
  tailPanel?: { y: Range; halfX: number; lockHalfX?: number };
  /** The rear bumper's upright face (or the apron under it), clear of the number plate: y from, to and half its width, where sponsors go. */
  rearBumper?: { y: Range; halfX: number };
  /** The boot lid's top lies under a wing, which carries no decals: no sponsor goes on it. */
  lidUnderWing?: boolean;
  /** Where the hood's sponsors behind the number (or the intake) begin (z), for a cowl that reaches far onto the hood; without it 0.08 ahead of the windscreen (0.18 behind the middle between it and the intake). */
  hoodSponsorZ?: number;
  /** Half the clear width behind the hood number, between vents. */
  hoodBackHalfX?: number;
  /** Half the width of the hood's sponsors in front of the number, for a hood with lamps on its front corners; without it 0.14 inside the body's side. */
  hoodFrontHalfX?: number;
  /** A raised air intake on the hood covers z from, to; the start number and sponsors are drawn outside it. */
  hoodScoopZ?: Range;
  /** The car's trim, for a model shared by several cars: it gets the model's parts named '<part>@<trim>', the others don't. */
  trim?: string;
  /** What differs in the shape on the cars with a trim, such as a scoop that only one of them has. */
  trims?: Record<string, Partial<BodyShape>>;
  /** The tailpipes are hidden in the rear bumper, so no exhaust pipe is drawn under the car. */
  hiddenExhaust?: boolean;
  /** How warm the headlamps' light is, from -1 (a cold white projector or xenon lamp) through 0 (halogen) to 1 (an old yellow tungsten bulb); without it 0. */
  lampWarmth?: number;
  /** The headlamps' glass is clear, without ribs: the reflectors behind it (the model's `lamp` and `chrome`) are drawn as mirrors, in the shape the model gives them. */
  clearLamps?: boolean;
  /** The model has an underside of its own (engine, shafts, tank, exhaust), so none is built under it in code. */
  modelUnderbody?: boolean;
}

