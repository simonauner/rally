# 03: Upscaling over time

**Source:** Karis, *High Quality Temporal Supersampling*, SIGGRAPH 2014. three has it built as `TAAUNode`.

## Problem

When the graphics card can't keep up, `src/resolution.ts` lowers the resolution of the whole picture, which turns soft. The Mac
this is built on held 60 frames a second even at 3200×1800, so the gain is for slower computers and phones.

## Method

The scene is drawn small and shifted a little each frame, and a full-size picture is put together from several frames.

1. Replace `traa` in `realPicture` (`src/render/realLook.ts`) with `taau`, at scale 1. The picture must look the same.
2. Split what `resolution.ts` steers: the canvas keeps the screen's resolution, and only the scene pass is made smaller
   (`setResolutionScale`). The menus' choice and `auto` go on meaning the same to the player.
3. Go through what comes after it: speed blur and bloom now run at full size and cost more. What comes before (occlusion,
   light shafts, screen reflections, fog banks) runs small and gets coarser.
4. Compare at 75 % and 50 %: today's scaling, `taau`, and three's `FSR1Node`, which works on one frame alone.

## Watch out for

- Leaves and needles are thin and move past quickly: the worst case for this technique. The far trees' cut (`foliage.ts`)
  is fitted to today's anti-aliasing.
- Rain, dust and sparks have no motion vectors of their own to follow.
- Texture mipmaps are picked for the small picture and need a bias to stay sharp.
- `auto` changes the scale while driving, which must not flash or throw the gathered frames away visibly.

## Done when

- At 50–75 % it is clearly sharper than today's scaling at the same frame time, still and at speed.
- It has been measured on a computer or phone that needs it, not only on the Mac.
