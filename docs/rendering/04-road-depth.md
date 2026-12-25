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

## Tested and thrown away, 25 Dec

Steps 1–3 were built behind a switch and removed again. It works, but fails the first condition above: standing still the
difference is small, even with the stones twice as tall, and at 30 km/h the two pictures cannot be told apart. Driving with and
without it, the user saw no difference.

What the plan had wrong or left out:

- The speed blur (`speedBlur.ts`) streaks the road along 14 cm at 30 km/h, several stones long, just where the depth reaches.
- Only the loose gravel in the strips and along the edges has tall stones (4 cm). The wheel tracks' picture (8 mm) is left flat.
- The relief's light must be worked out anew: `bumped` goes by neighbouring pixels, which may now lie on different stones, and
  made them flatter than without depth. The slope is read from the height picture instead (four more reads).
- The ground lies at the stones' mean height, so pools, tyre marks and loose stones neither float nor sink.

| 1600 × 900 points, Tollesrud 200 m | Without | Control | With depth |
| --- | --- | --- | --- |
| Bonnet view, 1 pixel a point | 15.0 ms | +0.2 ms | -0.2 ms |
| Bonnet view, 2 pixels a point (Retina) | 47.6 ms | 0.0 ms | +0.3 ms |
| Gravel filling the picture, Retina (loaded computer) | 63.3 ms | +0.4 ms | +0.8 ms |
| Compiling the road's shader | 0.95 s | | 1.03 s |

Over moving frames (0.14 m each) it neither swims nor crawls: what changes on the road from frame to frame, 1.4–2.5 m off, is
7.3 with depth and 8.4 without, of 255 (control 8.4). Rain, night, asphalt and winter show no faults, and `?lite` gets the same shaders as before.
