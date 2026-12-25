# 02: Wind in the trees

**Source:** Sousa, *Vegetation Procedural Animation and Shading in Crysis*, GPU Gems 3, chapter 16, 2007.

## Problem

Trees, bushes and grass stand perfectly still, while fog, rain and flags move.

## Method

The chapter bends the whole plant by its height, then lets the leaves' edges tremble, all in the vertex shader with smoothed
triangle waves instead of sines.

1. One shared wind (direction, strength, gusts) as uniforms, set from the weather. `fogBanks.ts` and `turbines.ts` have
   their own directions today; use one.
2. Bend: move a vertex along the wind by the square of its height over the root. Gusts travel over the forest: the phase
   comes from the tree's place in the world.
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

## Built, 25 Dec

Kept, in `src/render/wind.ts`: the trees by the road bend and their boughs tremble, and bushes, tussocks and meadow grass
follow. The weather sets the strength, least in fog and most in rain,
and chance makes it half to one and a half times that on each stage. The user saw no difference at speed, but found it a fine
effect standing still and below 30–50 km/h.

What the plan had wrong or left out:

- three r187 places the instances first and runs `positionNode` afterwards, on both `positionLocal` and `positionPrevious`. So
  `positionNode` adds the last frame's bend to `positionPrevious` itself, and the motion vectors come out right.
- By then the root is lost, so the shader reads it as the last column of the instance's matrix. It shares the matrix's own
  buffer: a tinted tree stays at eight. A buffer of its own made nine and an invalid pipeline.
- The tremble needs nothing in `card`: how far out a vertex is from the stem, and its place in the tree, are enough. It moves
  the wood and the snow with the needles; on cards alone the boughs would come off their needles.
- The square of the height bows the tallest trees double. Far up the bend follows the height instead.
- Keeping the distance to the root is left out: a 20 m tree that leans 2 m would come down some 15 cm. The chapter also moves
  the root a little (it squares the height plus one); here the root stands still.
- Plain sines instead of smoothed triangle waves: the cost cannot be measured.
- `castShadowPositionNode` keeps the shadows still in every cascade. A felled tree wears the still material.
- The fog banks and the rain now drift the wind's way too, which is the way the turbines face from.

| Grinsbol 1500 m, 1600 × 900 points, everything swaying | Without | Control | With wind |
| --- | --- | --- | --- |
| Frame, 1 pixel a point | 32–34 ms | +0.2, +0.3 ms | +0.2, +0.2 ms |
| Frame, 2 pixels a point (Retina, loaded computer) | 76.8 ms | +1.0 ms | -0.6 ms |
| Frame, `?lite` | 13.8 ms | -0.1 ms | +0.1 ms |
| CPU | 13.6–14.5 ms | 13.9–14.2 ms | 13.3–14.9 ms |
| Page opened to its 25th frame, median of three | 14.8 s | | 12.6 s |

The computer was shared with other work, so only the differences within a row say anything. 22 more pipelines were built,
some of them only for the test's switch.

A moving frame against the same moment held still until it has settled (of 255, the upper half of the picture):

| | Wind off | With wind | Sway left out of the motion vectors |
| --- | --- | --- | --- |
| Sun | 1.4 | 3.2 | 5.7 |
| Rain | 6.0 | 7.1 | 8.4 |

While the autopilot drives, the difference is no larger with wind than without (sun 2.5 against 3.3, rain 9.1 against 8.2, places
vary more than that; measured at two thirds of the present strength). Rain, fog, night, winter and `?lite` draw without shader errors.
