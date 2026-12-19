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
  /** Where the low sponsors behind the rear wheel arch begin at the rear (z), for a bumper that wraps far round the corner; without it 0.26 ahead of the tail. */
  lowRearSponsorZ?: number;
  /** A thin moulding level along the side (y from, to): a side field across it keeps to the larger part, above or under it. */
  moulding?: Range;
  /** With a strip, the doors' paint under it (y from, to), where a row of sponsors runs along the door. */
  underStrip?: Range;
  /** The side start numbers' lower and upper edge (y), for a car with a strip that would cover their foot; without it they reach from 0.38 to 0.04 under the belt. */
  doorNumberY?: Range;
  /** Height of the tail lights' red brake lens, where the brake light sources sit. */
  tailY: Range;
  /** Inner edge of the tail lights. */
  tailX: number;
  /** Outer edge of the tail lights, when they stop short of the body's side (defaults to `halfX`). */
  tailOuterX?: number;
  bumperY: Range;
  /** A flat panel across the tail (under the number plate recess, or between the tail lights): y from, to and half its width, where a sponsor goes. */
  tailPanel?: { y: Range; halfX: number };
  /** The rear bumper's upright face (or the apron under it), clear of the number plate: y from, to and half its width, where sponsors go. */
  rearBumper?: { y: Range; halfX: number };
  /** Where the boot lid's sponsors end at the rear (z), for a lid with a lip or a curve well ahead of the tail; without it 0.12 ahead of the tail. */
  lidSponsorZ?: number;
  /** The boot lid's top lies under a wing, which carries no decals: no sponsor goes on it. */
  lidUnderWing?: boolean;
  /** A raised air intake on the hood covers z from, to; the start number and sponsors are drawn outside it. */
  hoodScoopZ?: Range;
  /** The car's trim, for a model shared by several cars: it gets the model's parts named '<part>@<trim>', the others don't. */
  trim?: string;
  /** The model's rim is a flat disc whose spokes were only in the texture: its outer face (x, m) and radius, where a slotted rim is drawn. */
  discRim?: { x: number; r: number };
  /** The tailpipes are hidden in the rear bumper, so no exhaust pipe is drawn under the car. */
  hiddenExhaust?: boolean;
  /** The model has an underside of its own (engine, shafts, tank, exhaust), so none is built under it in code. */
  modelUnderbody?: boolean;
}

