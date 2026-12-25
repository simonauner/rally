/**
 * Where the sponsor boards stand beside the road at a start or finish line and along the runout: boards of a few formats
 * on legs, angled towards the arriving car, and a tall L-shaped sign on each side. Drawn by render/sponsorSigns.ts,
 * knocked about by Barriers.
 */

import type { Stage } from './stage';

/** Board formats: width, height and lower edge above the ground (m), the legs' thickness, and the whole sign's mass (kg). */
export const FORMATS = {
  low: { w: 3.2, h: 1, y: 0.3, leg: 0.08, mass: 35 },
  long: { w: 6, h: 0.8, y: 0.25, leg: 0.08, mass: 50 },
  poster: { w: 2.2, h: 1.5, y: 1.1, leg: 0.1, mass: 40 },
};
/** The tall sign: its upright's width, height and foot (below the ground), and its head, reaching in towards the road. */
export const TALL = { w: 0.9, h: 4.2, y: -0.3, head: { w: 2.6, h: 1.1, x: 0.85, y: 4.4 }, mass: 80 };
type Board = [at: number, format: keyof typeof FORMATS];

/** Where the boards stand along the road, in metres from the finish line: low ones at the line, then the runout. */
export const FINISH_BOARDS: Board[] = [
  ...[-22, -16, -10, -4, 5, 11].map((at): Board => [at, 'low']),
  [24, 'long'], [36, 'poster'], [50, 'low'], [66, 'poster'], [80, 'long'], [95, 'poster'],
  [112, 'low'], [130, 'poster'], [148, 'long'], [168, 'poster'], [190, 'low'],
];
/** At the start they stand before the line, from the road's beginning (20 m back) past the waiting car (8 m back). */
export const START_BOARDS: Board[] = [[-18, 'low'], [-12, 'low'], [-6, 'low']];
const TALL_AT = 2.5;
/** Clear space from the road edge to a sign's nearest end (m). The trees start 7 m out. */
const CLEAR = 2;
/** How far a low board is turned from facing straight back along the road, towards the road (rad). */
const TURN = 0.6;

/** A sign's foot, its front facing +z turned by `yaw`; `side` 1 = left of the road, `line` the line it belongs to (m). */
export interface Sign {
  x: number;
  y: number;
  z: number;
  yaw: number;
  side: number;
  format: keyof typeof FORMATS | 'tall';
  line: number;
  /** Which sponsor is on it, counted from the first at its line. */
  sponsor: number;
}

/** The signs around the line at `line` m along the road, low boards at `boards` m from it; the tall ones if `tall`. */
export function placeSigns(stage: Stage, line: number, boards: Board[], tall: boolean): Sign[] {
  const signs: Sign[] = [];
  /** A sign with its middle `out` m outside the road's edge, unless that is on a crossing road or in water. */
  const stand = (s: number, side: number, out: number, turn: number, format: Sign['format']) => {
    const p = stage.poseAt(s);
    const on = stage.project(p.x, p.z);
    const off = side * (on.width / 2 + out);
    const x = p.x + Math.cos(p.heading) * off;
    const z = p.z - Math.sin(p.heading) * off;
    const near = stage.roadAt(x, z);
    if (near.d < near.width / 2 + CLEAR || stage.waterAt(x, z) !== null || stage.inStream(x, z) || on.surface === 'water') return;
    signs.push({ x, y: stage.heightAt(x, z), z, yaw: p.heading + Math.PI + side * turn, side, format, line, sponsor: signs.length });
  };
  for (const side of [1, -1]) {
    for (const [at, format] of boards) {
      if (line + at > stage.length - 5) continue; // a stage with a shorter runout
      stand(line + at, side, CLEAR + (FORMATS[format].w / 2) * Math.cos(TURN), TURN, format);
    }
    if (tall) stand(line + TALL_AT, side, CLEAR + 2, 0, 'tall');
  }
  return signs;
}
