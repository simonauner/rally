/**
 * Rocks and stumps drawn by hand where cutting a corner would pay, per stage part (RealStagePart.name) in the part's own
 * coordinates: [x, z, kind], kind 0 a rock, 1 a stump and 2 a silage bale. Written by the editor (`?webgl&etapp=<part>&hinder` on the dev
 * server, src/hazardEditor.ts); a stage whose obstacles change goes up a minor version, and its records still apply.
 */
export const HAZARDS: Record<string, [number, number, number][]> = {
};
