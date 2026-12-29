// Where a road's wheel tracks, loose gravel and pools lie. The ground's shader (FineEdgeMaterial) draws them by these numbers,
// and roadUnder works out the same for one point, so that what a wheel throws up fits what is drawn under it. Pure
// arithmetic, without a browser: a change to how the shader puts them together must be made here too.
import type { Stage } from '../physics/stage';
import { smooth } from '../physics/world';

/** The wheel tracks' wander to the left of the road's middle (m), s m along the stage: `a * sin(s * f + p)` per [a, f, p]. */
export const TRACK_DRIFT = [[0.25, 0.013, 1.3], [0.08, 0.051, 0]] as const;
/** From the pair's middle to each wheel track's (m). */
export const TRACK_MID = 0.74;
/** Metres from the middle of a wheel track to where the gravel stops being packed, and to where none is. */
export const PACKED_HALF = [0.3, 0.62] as const;
/** Metres from the middle of the strip between two wheel tracks to where it is all loose, and to where it ends. */
export const RIDGE_HALF = [0.12, 0.4] as const;
/** A paved road at least this wide (m) has two lanes, each with its own pair of wheel tracks (FineEdgeMaterial). */
export const TWO_LANES = 5.5;
/**
 * How far each lane's pair of wheel tracks lies from the middle of a gravel or winter road hw m wide on each side (m):
 * one pair down the middle up to 6 m wide, splitting in two as the road widens to one per lane at 7 m, so the tracks
 * don't jump where the width changes.
 */
export const unpavedLaneMiddle = (hw: number) => smooth(6, 7, hw * 2) * (hw / 2);
/** How loose the gravel is on the road beside the wheel tracks and in the ridge between them, 0–1 (1 along the edges). */
export const LOOSE_BODY = 0.22;
export const LOOSE_RIDGE = 0.55;
/** The height (m) of the swells a metre long and of the lumps on them, of the packed tracks and of the ridge between them. */
export const SWELLS = 0.09;
export const LUMPS = 0.03;
export const GRAVEL_RUT = -0.12;
export const GRAVEL_RIDGE = 0.06;
export const ASPHALT_RUT = -0.015;
/** How much of the swells and lumps asphalt has. */
export const ASPHALT_LUMPS = 0.08;
/** Metres below the gravel road's middle that rain fills with water (FineEdgeMaterial): the lowest stretches of the wheel tracks. */
export const POND_LEVEL = -0.15;
/** The same on asphalt, in its shallow ruts. */
export const ASPHALT_POND_LEVEL = -0.018;

/** The noise repeats after this many whole numbers, a power of two: the shader reads its slopes from a picture (groundNoise.ts). */
export const NOISE_REPEAT = 256;

/** The shader's groundNoise, which is three.js's MaterialX Perlin noise, at one point. */
export function roadNoise(x: number, y: number): number {
  const X = Math.floor(x);
  const Y = Math.floor(y);
  const fx = x - X;
  const fy = y - Y;
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const u = fade(fx);
  const v = fade(fy);
  const low = corner(X, Y, fx, fy) * (1 - u) + corner(X + 1, Y, fx - 1, fy) * u;
  const high = corner(X, Y + 1, fx, fy - 1) * (1 - u) + corner(X + 1, Y + 1, fx - 1, fy - 1) * u;
  return 0.6616 * (low * (1 - v) + high * v);
}

const rotl = (x: number, k: number) => (x << k) | (x >>> (32 - k));
const HALF = NOISE_REPEAT / 2;
/** The whole number from -HALF to HALF - 1 that stands for `n`, so that the noise round the stage's origin is MaterialX's own. */
const wrap = (n: number) => ((n + HALF) & (NOISE_REPEAT - 1)) - HALF;

/** One lattice corner's slope at (x, y) from it. */
function corner(X: number, Y: number, x: number, y: number): number {
  const [a, b] = noiseSlope(X, Y);
  return a * x + b * y;
}

/** The noise's slope along x and y at a whole number, one of them 1 steep and the other 2: Bob Jenkins' hash picks one of eight. */
export function noiseSlope(X: number, Y: number): [number, number] {
  let c = (0xdeadbeef + 8 + 13) | 0;
  let a = (c + wrap(X)) | 0;
  let b = (c + wrap(Y)) | 0;
  c = ((c ^ b) - rotl(b, 14)) | 0;
  a = ((a ^ c) - rotl(c, 11)) | 0;
  b = ((b ^ a) - rotl(a, 25)) | 0;
  c = ((c ^ b) - rotl(b, 16)) | 0;
  a = ((a ^ c) - rotl(c, 4)) | 0;
  b = ((b ^ a) - rotl(a, 14)) | 0;
  c = ((c ^ b) - rotl(b, 24)) | 0;
  const one = c & 1 ? -1 : 1;
  const two = c & 2 ? -2 : 2;
  return c & 4 ? [two, one] : [one, two];
}

/** What a wheel stands on: how loose the gravel or snow is (0 = packed, 1 = all loose), and whether water stands there on a wet road. */
export interface RoadUnder {
  loose: number;
  pool: boolean;
}

/**
 * The road at world (x, z), on the stage's own road of gravel, snow or asphalt; null anywhere else. The stones, which the
 * shader takes from photographs, are left out: a pool's edge is right to within a few centimetres.
 */
export function roadUnder(stage: Stage, x: number, z: number): RoadUnder | null {
  const { s, d, width, surface, side } = stage.project(x, z);
  const hw = width / 2;
  const gravel = surface === 'gravel';
  if (d > hw || (!gravel && surface !== 'snow' && surface !== 'asphalt')) return null;
  const drift = TRACK_DRIFT.reduce((sum, [a, f, p]) => sum + a * Math.sin(s * f + p), 0);
  const lane = gravel || surface === 'snow' ? unpavedLaneMiddle(hw) : hw >= TWO_LANES / 2 ? hw / 2 : 0;
  const across = Math.abs(side * d - drift);
  const pair = Math.abs(across - lane);
  const track = Math.abs(pair - TRACK_MID);
  const packed = 1 - smooth(PACKED_HALF[0], PACKED_HALF[1], track + roadNoise(x * 1.1 + 2.7, z * 1.1 + 2.7) * 0.1);
  const inner = lane - (2 * TRACK_MID - RIDGE_HALF[0]);
  const ridge = Math.max(1 - smooth(RIDGE_HALF[0], RIDGE_HALF[1], pair), 1 - smooth(inner, inner + RIDGE_HALF[1] - RIDGE_HALF[0], across));
  const lumps = roadNoise(x * 1.1 + 5.3, z * 1.1 + 5.3) * SWELLS + roadNoise(x * 3.7 + 1.9, z * 3.7 + 1.9) * LUMPS;
  // Approximate the thaw hollows in FineEdgeMaterial without bank clods or junction streaks.
  if (surface === 'snow') return { loose: 1 - packed, pool: -0.05 * packed + 0.04 * ridge + 0.4 * lumps < -0.06 };
  if (!gravel) return { loose: 0, pool: packed * ASPHALT_RUT + lumps * ASPHALT_LUMPS < ASPHALT_POND_LEVEL };
  const shoulder = smooth(-1.5, -0.5, d - hw + roadNoise(x * 0.9 + 7.3, z * 0.9 + 7.3) * 0.4);
  return {
    loose: Math.max(shoulder, ridge * LOOSE_RIDGE, LOOSE_BODY) * (1 - packed),
    pool: lumps + packed * GRAVEL_RUT + ridge * GRAVEL_RIDGE < POND_LEVEL,
  };
}
