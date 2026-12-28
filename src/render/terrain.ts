import type { Stage } from '../physics/stage';

export const COLORS: Record<string, number> = {
  // Packed, sun-bleached gravel: a pale grey with a little warmth, as on a Swedish forest road in summer.
  gravel: 0xb4afa5,
  asphalt: 0x777a82,
  mud: 0x5f4532,
  // Packed road snow is greyer than the loose snow in the banks.
  snow: 0xe3e6e7,
  snowbank: 0xfafcfd,
  // Stone bed in fords, below the water surface.
  water: 0x5d6660,
};

/**
 * Lakes and streams: dark, as the light goes down into the depth and little comes back, so what the water mirrors
 * shows even looking down into it; in winter clear black ice, the dark water showing through.
 */
export const waterColor = (stage: Stage) => (stage.def.winter ? 0x2c5468 : 0x1f3c44);

/** The conifers' tones, on their own colours: no two beside each other quite alike, some yellower and some bluer; the first three are greys, which snow can wear. */
export const TONES = [0xffffff, 0xe8e8e8, 0xd4d4d4, 0xf6f0cc, 0xccdcd8];

/**
 * The default tile size (m) for bushes and the edge forest (dense trees use smaller tiles), and the road in pieces this long, so the ones
 * out of sight are culled. A tile is drawn whole once any of it is within the fog's reach, so smaller tiles draw less in
 * fog and at night; a tile each costs its own draw calls, so smaller ones draw more. On Grinsbol 400 m drew 7.6 M triangles
 * in clear weather, 200 m 4.7 M for the same draw calls, 128 m 4.1 M for a fifth more, and 80 m 3.5 M for three quarters more.
 */
export const TILE = 200;
