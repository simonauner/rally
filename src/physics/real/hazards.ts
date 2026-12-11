/**
 * Rocks and stumps drawn by hand where cutting a corner would pay, per stage part (RealStagePart.name) in the part's own
 * coordinates: [x, z, kind], kind 0 a rock, 1 a stump and 2 a silage bale. Written by the editor (`?webgl&etapp=<part>&hinder` on the dev
 * server, src/hazardEditor.ts); a stage whose obstacles change goes up a minor version, and its records still apply.
 */
export const HAZARDS: Record<string, [number, number, number][]> = {
  'Grinsbol': [[258,-2121.4,0],[255.5,-2121.7,0],[252,-2122.9,0],[249.1,-2124.2,0],[247.5,-2124.5,0],[244.3,-2126,0],[282.1,-2139.6,1],[281.8,-2137.2,1],[276.4,-2126,1],[279.9,-2124.7,1],[272.5,-2119.2,1],[269.6,-2118.6,1],[258.2,-2139.6,2],[257,-2138.3,2],[255.5,-2137.4,2],[254.7,-2135.5,2],[254.1,-2132.1,2],[252.1,-2132,2],[-352.8,-3320.7,2],[-351.1,-3322.6,2],[-349.7,-3323.9,2],[-347.7,-3324.4,2],[-345.4,-3325.3,2],[-356,-3321.3,2],[-332.4,-3257.7,1],[-338.4,-3260.3,1],[-331.3,-3266.4,1],[-325.9,-3263.8,1],[-326.6,-3259.5,1],[-320.4,-3271.7,1],[-318.9,-3278.4,1]],
};
