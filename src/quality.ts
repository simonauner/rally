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
 * Whether the scene is drawn small and gathered over the frames into a picture of the screen's own size, instead of the
 * whole picture shrinking (resolution.ts). Not in the lighter graphics, where it has yet to be tried: `?taau` turns it
 * on there, and `?taau=0` off on a computer, to compare (docs/rendering/03-upscaling.md).
 */
const taau = query?.get('taau') ?? null;
export const upscale = taau === null ? !lite : taau !== '0';

/** The size of a shadow map's side, in texels. */
export const SHADOW_SIZE = lite ? 1024 : 2048;
