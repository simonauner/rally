/**
 * Ruins beside the road that the map gives only as an outline, per stage part (RealStagePart.name) in the part's own
 * coordinates.
 *
 * Trummelsberg: the pillars of the ironworks' two charcoal houses and the stump of its roasting furnace. The pillars'
 * places and widths are measured off the plan in Västmanlands läns museum's report on their restoration ("Ruinvård vid
 * Trummelsbergs bruk", 2020:B6), set down on the level ground the laser heights and the map's outline have for them,
 * about 12 m from where the report's site plan puts them. From the road the bank hides them but for glimpses through
 * the trees; the furnace stands down by it. The open ground is what the site plan has as cleared, no more. The pillars'
 * heights are counted in courses off the report's photos, or taken from its text (28 and 34), and those not seen
 * clearly are estimated, as is the place of the short one listed last.
 */
export interface Ruin {
  /** The pillars' turn about y (rad), as Prop.yaw. */
  yaw: number;
  /** Each pillar's place, width (m) and height in courses of slag stone. */
  pillars: [x: number, z: number, width: number, courses: number][];
  /** A round furnace: its place, radius and height (m). */
  kiln: [x: number, z: number, r: number, h: number];
  /** Cleared ground: middle and radius (m). Between the circles trees still stand. */
  open: [x: number, z: number, r: number][];
}

/** A course of slag stone with its joint (m). */
export const COURSE = 0.26;

export const RUINS: Record<string, Ruin> = {
  'Trummelsberg': {
    yaw: 0.464,
    pillars: [
      [-562.5, 144.7, 1.67, 21], [-565.2, 139.3, 1.5, 19], [-567.9, 134.1, 1.5, 18], [-570.5, 128.9, 1.5, 17], [-573.1, 123.6, 1.5, 18],
      [-575.8, 118.3, 1.67, 20], [-557.3, 142.1, 1.5, 19], [-562.6, 131.5, 1.05, 13], [-570.5, 115.7, 1.5, 19], [-552.7, 139.8, 1.5, 18],
      [-565.9, 113.4, 1.5, 18], [-548.0, 137.5, 1.5, 19], [-553.4, 126.8, 1.05, 9], [-556.0, 121.6, 1.05, 9], [-561.3, 111.0, 1.5, 18],
      [-542.9, 134.9, 1.67, 21], [-545.6, 129.5, 1.5, 17], [-548.2, 124.2, 1.5, 18], [-550.8, 119.0, 1.5, 19], [-553.4, 113.8, 1.5, 17],
      [-556.1, 108.5, 1.67, 20], [-577.7, 114.5, 1.67, 18], [-579.9, 109.9, 1.5, 17], [-582.5, 104.8, 1.5, 16], [-585.1, 99.5, 1.5, 16],
      [-587.4, 95.1, 1.67, 18], [-572.4, 111.9, 1.5, 19], [-574.7, 107.3, 1.3, 16], [-577.3, 102.1, 1.05, 11], [-579.9, 96.9, 1.3, 9],
      [-582.2, 92.5, 1.5, 17], [-567.2, 109.3, 1.5, 16], [-569.5, 104.7, 1.3, 15], [-572.1, 99.5, 1.05, 9], [-574.7, 94.3, 1.3, 12],
      [-576.9, 89.8, 1.5, 16], [-562.0, 106.7, 1.5, 18], [-564.3, 102.1, 1.3, 16], [-566.9, 96.9, 1.05, 11], [-571.7, 87.2, 1.5, 17],
      [-556.8, 104.0, 1.5, 17], [-559.0, 99.5, 1.3, 14], [-564.2, 89.1, 1.3, 15], [-566.5, 84.6, 1.5, 16], [-551.6, 101.5, 1.5, 16],
      [-553.9, 96.9, 1.3, 13], [-559.1, 86.5, 1.3, 12], [-561.3, 82.0, 1.5, 17], [-546.4, 98.8, 1.67, 19], [-556.1, 79.4, 1.67, 19],
      [-565.2, 126.3, 1.05, 4],
    ],
    kiln: [-575.1, 47.6, 1.85, 2.6],
    open: [
      [-559.3, 126.6, 22], [-566.9, 97, 20], [-559, 93, 17], [-574.7, 100.9, 17],
      [-556, 67, 11], [-570, 62, 11], [-575, 47, 10], [-561, 43, 10], [-583, 73, 11], [-591, 52, 10], [-597, 78, 10], [-608, 42, 9],
      [-556, 29, 9], [-572, 30, 9], [-588, 32, 9],
    ],
  },
};
