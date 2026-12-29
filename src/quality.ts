import { touchCapable } from './touch';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const param = query?.get('lite') ?? null;

/**
 * The lighter graphics for phones and tablets: two shadow cascades instead of three, half-size shadow maps, no bloom
 * around the lamps, half the dust and rain, and at most 1.5 rendered pixels per screen point. On by itself on a
 * touch screen; `?lite` turns it on and `?lite=0` off, to compare on a computer.
 */
export const lite = param === null ? touchCapable() : param !== '0';

/**
 * `?taau` draws the scene small and gathers it over the frames into a picture of the screen's own size, instead of
 * shrinking the whole picture (resolution.ts). Temporary, to compare the two (docs/rendering/03-upscaling.md).
 */
export const upscale = query?.has('taau') ?? false;

/**
 * The speed blur worked out at half the picture's size: always with `?taau`, and with `?halvblur` on today's scaling too,
 * so the two can be compared alike. Temporary, as `upscale`.
 */
export const halfBlur = upscale || (query?.has('halvblur') ?? false);

/** The size of a shadow map's side, in texels. */
export const SHADOW_SIZE = lite ? 1024 : 2048;
