import type { House } from '../stage';

/** Additional footprints in each map part's frame, in metres west and north
 * of its origin. Keep the same building IDs when assembling longer routes. */
export const farmBuildings: Partial<Record<string, readonly (House & { id: number })[]>> = {
  Botten: [
    // Approximate cabin behind the white board fence, gable facing the road.
    { x: -110.8, z: -112, yaw: -1.51, hl: 4.3, hd: 2.8, kind: 'house', id: 900000001152 },
  ],
  Grinsbol: [
    // OSM 431765874 is L-shaped. Fit its wings separately beside the smoothed bend,
    // keeping the nearest corner clear of the shoulder. The second id is local.
    { x: 206, z: -301.2, yaw: -0.13, hl: 5.3, hd: 3.2, kind: 'shed', id: 431765874 },
    { x: 197.6, z: -309.3, yaw: 1.47, hl: 6.7, hd: 3.5, kind: 'barn', id: 900000000874 },
    // Approximate farm footprint from the low, level return across the slope
    // at 3.6 km and the view from the road. The paddock shelter faces the field.
    { x: 259, z: -3230, yaw: 0.02, hl: 14.5, hd: 5, kind: 'house', id: 900000003600 },
    { x: 306, z: -3242, yaw: 0.15, hl: 3.4, hd: 1.8, kind: 'shed', id: 900000003590 },
    { x: 218.5, z: -264.5, yaw: 0.07, hl: 3.1, hd: 3.2, kind: 'shed', id: 431765873 },
  ],
};
