# 02: Wind in the trees

**Source:** Sousa, *Vegetation Procedural Animation and Shading in Crysis*, GPU Gems 3, chapter 16, 2007.

## Problem

Trees, bushes and grass stand perfectly still, while fog, rain and flags move.

## Method

The chapter bends the whole plant by its height, then lets the leaves' edges tremble, all in the vertex shader with smoothed
triangle waves instead of sines.

1. One shared wind (direction, strength, gusts) as uniforms, set from the weather. `fogBanks.ts` and `turbines.ts` have
   their own directions today; use one.
2. Bend: move a vertex along the wind by the square of its height over the root, and keep its distance to the root. Gusts
   travel over the forest: the phase comes from the tree's place in the world.
3. Tremble: only on cards (`card` = `CARD` in `foliage.ts`), more towards the tip of a bough. Whatever it needs per vertex goes into the `card`
   attribute (two numbers today, room for four): a tinted tree in a large tile already uses all eight of WebGPU's vertex buffers.
4. Order: the trees by the road, then bushes and grass. Trees far off stay still.

## Watch out for

- **Motion vectors.** The anti-aliasing follows what moves by where it was a frame ago. The bend must also be worked out for the
  last frame's time (`positionPrevious`), or the crowns smear. Check first how three orders instancing and `positionNode`.
- **Shadows.** The second and third cascades are drawn every second and third frame, so moving shadows there step. Begin
  with shadows that stand still; move only the nearest cascade's if the difference shows.
- Felled trees (`barriers.ts`) and the roots must stay in place.
- Culling uses the tiles' spheres: the bend must be smaller than their margin.
- More vertex work on 1.3–1.8 million triangles, and again for the shadows. Measure before the tremble is added.

## Done when

- The forest moves visibly at the start line in a breeze and more in rain, with no smearing or sparkle in the crowns.
- Under 0.5 ms a frame. Off in `?lite` if it costs more there.
