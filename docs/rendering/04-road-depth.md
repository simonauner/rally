# 04: Depth in the road

**Source:** Tatarchuk, *Practical Parallax Occlusion Mapping with Approximate Soft Shadows*, SIGGRAPH 2006 course, chapter 5.

## Problem

The road's stones and ruts are lit as relief (`bumped`, `src/render/stage.ts`) but lie flat: a stone never hides what is
behind it, which shows in the bonnet view and at the start line.

## Method

The shader follows the line of sight down through a height picture and colours the pixel by where it hits. The chapter takes
8–50 reads a pixel, more at a slant, and goes over to plain relief farther away.

1. Only the photographed stones (`photographed` in `photoSurfaces.ts`), which have a height picture. The ruts and lumps are
   noise worked out in the shader, far too dear to follow a ray through; they stay as they are.
2. Find the hit once from the gravel's height, and use the moved place for every read of the photographs, colour and height.
3. Within about 8 m of the camera, faded into today's relief well before the wheel tracks' own end. Skip the reads beyond it.
4. Leave out the chapter's soft shadows between the stones until the rest has proved itself.

## Watch out for

- The camera looks along the road at a slant, where the technique costs most and swims easily.
- Two layings of each photograph take turns in patches. Both must move alike, or the seams show.
- Water in the hollows (`pond`), tyre marks and loose stones (`roadStones.ts`) lie at the old height and may seem to float.
- The shader is already the game's largest. Check how long it takes to compile.

## Done when

- The difference is plain in the bonnet view when standing still and at 30 km/h. If it only shows in a still picture, throw it away.
- Under 1 ms at full Retina resolution. Off in `?lite`, which has no photographs.
