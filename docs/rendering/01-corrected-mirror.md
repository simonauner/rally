# 01: Distance-corrected mirror

**Source:** Lagarde and Zanuttini, *Local Image-based Lighting with Parallax-corrected Cubemaps*, SIGGRAPH 2012.

**Status:** done (`whereDrawn` in `src/render/lighting.ts`). Two things differ from the method below: the surroundings are straight
walls 10 m to each side of the car, not a round shape, as that slid the open sky in the rear window; and step 4 was not needed.
From the side at 90 km/h the windows' mean distance from the right picture fell from 1.59 to 0.71 grey levels, in no measurable time.

## Problem

`mirrorSurroundings` (`src/render/lighting.ts`) draws one of the cube's six sides a frame, so a side is 3–15 frames old.
`mirroredRoundCar` reads the cube by direction alone, as if everything stood infinitely far off. A side's picture therefore
stands still on the car until it is drawn anew, and then jumps. The user saw it in the doors at 20 km/h.

## Method

The paper meets the mirrored ray with a simple shape round the cube and reads the cube towards that point. Ours needs one
thing more: each side was drawn from a place of its own.

1. Keep, for each side, where the cube's camera stood when the side was drawn, and give the shader how far the car has come since.
2. In `mirroredRoundCar`, pick the side from the largest axis of `way`, and read the cube towards `way * R + moved[side]`,
   where `R` is how far off the surroundings are taken to stand. Between two drawings the picture then glides.
3. Fit `R`. Begin at 10 m for what stands beside the road. The sky and the clouds are far off and must not slide, so `R`
   grows as `way` points upwards.
4. Only if it is needed: add the shaded point's own place on the car, so the bonnet and the boot mirror different trees.

## Watch out for

- The corrected direction can cross into the neighbouring side, which was drawn from another place. Look for seams.
- The function is used by paint, glass, chrome, rims and the wet road. All read with an explicit mipmap level; keep that.
- Car screens (`src/carSelect.ts`) stand still and must look as before. So must a car that has just been put back on the road.
- The first six frames, before the cube is whole (`surrounded`), and a jump in the car's place: no movement may be carried over.

## Done when

- In the side view, the picture in doors and windows moves a little every frame, and the largest jumps are clearly smaller
  than before, at 20 and at 90 km/h.
- It lies nearer the right picture (all six sides drawn from the car's place now) than before at three places on Grinsbol.
- The extra time per frame is within what the control row varies by.
- The user has driven it.

**After that, as a change of its own:** try drawing a side every other frame again. It saved 1.4 of 12.5 ms on the
processor, and was thrown away only because the reflections jumped.
