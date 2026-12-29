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

## Built behind `?taau`, 27 Dec: waiting for a drive and a time

The game is unchanged without the switch. With it, `splitShare` (`src/resolution.ts`) keeps the canvas at the screen's size
down to 50 % and draws only the scene smaller. Below that the canvas shrinks too, with the scene at half its side, or what
runs at the canvas's size would eat the gain. `?dpr`, the menu's choice and `auto` mean the same share of the screen as before.

What the plan had wrong or left out:

- **three's `taau` is not good enough.** It spreads each sample over the scene's pixels and weighs every frame alike. At 50 %
  it was little sharper than today standing still, and worse in motion. `src/render/gathered.ts` keeps its targets and shift
  but weighs a sample by how near it falls to the picture's pixel, and reads the gathered picture with a Catmull-Rom curve.
- The occlusion, light shafts and reflections measure themselves against the canvas, not the scene, so their sizes are
  multiplied by the scene's share. So is the picture the gathering reads, which otherwise is made at full size.
- A narrow weight in motion left a pattern of dots round the trees that no error figure showed. It is wider in motion.
- Textures get a mipmap bias (`src/render/detailTexture.ts`), except the Sora's body decals, which pick their own mipmap.
- `auto` changes the scene's size without starting the gathering over, down to 50 %.
- A paused picture is drawn 40 frames to settle, not 12.

Measured on a small scene of trees, grass, posts and a wire at 640 × 360, against the same frames drawn at twice the size.
The error is the root mean square of the brightness (of 255); sharpness is the mean contrast between neighbours, 1 as the reference.

| | Still: error | sharpness | 20 m/s: error | sharpness |
| --- | --- | --- | --- | --- |
| 100 %, today | 5.7 | 0.77 | 7.1 | 0.73 |
| 100 %, `?taau` | 6.3 | 0.78 | 6.6 | 0.77 |
| 75 %, today | 9.0 | 0.57 | 9.6 | 0.53 |
| 75 %, FSR 1 | 8.7 | 0.76 | 9.5 | 0.75 |
| 75 %, `?taau` | 7.1 | 0.73 | 8.0 | 0.71 |
| 50 %, today | 13.2 | 0.44 | 13.6 | 0.39 |
| 50 %, FSR 1 | 13.1 | 0.58 | 13.4 | 0.53 |
| 50 %, three's `taau` | 12.2 | 0.51 | 15.5 | 0.38 |
| 50 %, `?taau` | 9.2 | 0.66 | 10.6 | 0.61 |

FSR 1 only sharpens what is there: the picture looks crisper, but is hardly nearer the reference.

Left before it is kept:

- The time on a slower computer or a phone, at the same *frame time*, not the same share. On an M5 Pro it gains (below).
- `auto`'s steps while driving. Driven at 50 % on 29 Dec: no shimmer, trails or jagged outline, and no difference seen from 75 %
  today, so it is chosen for its time.
- A phone, and rain, night, fog, winter and `?lite` on a real graphics card.
- Then `?taau` goes: either it is always on, or it and `gathered.ts` are thrown away.

### Timed on an Apple M5 Pro, 29 Dec: no gain until the speed blur was halved

Grinsbol with the autopilot, Hoshi, sun, a 4608 × 2290 window:

| | Scene | Canvas | GPU | fps |
| --- | --- | --- | --- | --- |
| 50 %, today | 2304 × 1145 | same | 17 ms at most (the screen's 60 Hz) | 60 |
| 75 %, today | 3456 × 1717 | same | 27–31 ms | 33–36 |
| 50 %, `?taau` | 2304 × 1145 | 4608 × 2290 | 27–28 ms | 36–37 |
| 50 %, `?taau`, the car standing still | 2304 × 1145 | 4608 × 2290 | 16 ms at most | 61 |

At 50 % it cost as much as 75 % today and was no nearer the reference. The last row points at the speed blur, which is
skipped while the car stands still: ten samples, each with the picture and its depth, for every pixel of the canvas.

So the streaks are now worked out at half the canvas's size and laid over the sharp picture where they are longer than a pixel
or two (`src/render/speedBlur.ts`). What stays sharp, the car and the rain, is decided at full size. In a still from the small
scene at 25 m/s the road and the car's outline look as before. `?halvblur` gives today's scaling the same blur, so the two can be
compared alike.

Timed again the same day, the runs in this order (a run in between with the whole computer slowed down, its CPU times more than
doubled, is left out):

| | GPU | fps |
| --- | --- | --- |
| 75 %, today | 26.4 ms | 37 |
| 75 %, `?halvblur` | 29.2 ms | 34 |
| 50 %, `?taau` | 22.5 ms | 44 |
| 75 %, today, again | 30.6 ms | 32 |

The same setting differs by 4 ms between runs, so `?halvblur` shows no gain on today's scaling. `?taau` at 50 % is now under both
runs at 75 %, by 15–26 %, where it cost the same before the blur was halved. One run each: the drive decides now, and a slower
computer or a phone should confirm the time.

### What else runs at the canvas's size

- **The sun's rays** (`src/render/sunRays.ts`) read 32 samples for each pixel of the canvas, also with the sun behind the camera,
  where they add nothing. With `?taau` they are worked out at half the size and skipped while the sun is out of sight. In a still
  they look the same: the light they spread is still added at full size, and only the spreading is small.
- **The glare** (three's bloom) already works at half the size. Its first step takes the speed blur's whole expression as its input,
  so today's scaling works the blur out twice. With `?taau` it reads the small one.
- The gathering itself and the last pass must run at the canvas's size.

`?etapp=Grinsbol&at=1500&taau&effekter` (dev server only, `src/effectTimes.ts`) times each effect on one still view, drawn as at
90 km/h: it shrinks one at a time, with ordinary frames before each, and shows what every one of them saved beside a row that
changes nothing. Shrink the blur or the glare further only if that shows it is worth it.

Timed on the M5 Pro at 4608 × 2290, 50 %, an ordinary frame 22.0 ms:

| | Saved | Range |
| --- | --- | --- |
| no change (noise) | 5.0 ms | -3.3 … 11.2 |
| the scene, half the side | 6.5 ms | 4.6 … 11.0 |
| glare, half the side | 0.4 ms | -2.2 … 2.0 |
| glare off | 1.2 ms | 0.5 … 1.5 |
| speed blur, half the side | 0.4 ms | -0.9 … 0.6 |
| speed blur off | 0.8 ms | -0.1 … 1.3 |
| sun rays off | 0.2 ms | -0.2 … 0.5 |
| occlusion off | 1.8 ms | 1.0 … 3.4 |
| shafts off | 0.5 ms | 0.1 … 0.6 |

The row that changes nothing came first in each round and swung more than the others, so single figures are rough. But none of the
effects is large any more, and all of them off together would save about 4.5 of 22 ms: the blur and the glare stay as they are.
The timing now throws its first round away, compares with ordinary frames on both sides, shuffles the order, and also leaves out
the shadow maps, the reflection, the trees and the grass.

With that timing, an ordinary frame 21.8 ms:

| | Saved | Range |
| --- | --- | --- |
| no change (noise) | 0.0 ms | -0.2 … 0.3 |
| the scene, half the side | 3.5 ms | 1.3 … 4.6 |
| trees and bushes off | 2.9 ms | -1.5 … 3.1 |
| occlusion off | 1.2 ms | 0.5 … 1.8 |
| shadow maps not redrawn | 1.2 ms | 0.2 … 3.2 |
| reflection not redrawn | 0.7 ms | 0.3 … 1.5 |
| glare off | 0.6 ms | 0.1 … 1.8 |
| speed blur off | 0.5 ms | 0.5 … 1.9 |
| shafts off | 0.4 ms | 0.4 … 1.1 |
| grass and ground plants off | 0.3 ms | 0.0 … 0.7 |
| sun rays off | 0.1 ms | 0.0 … 0.2 |

About half the frame is in none of the rows. Left are the gathering, the last pass and the processor's own time between the first
submit and the last. The last pass draws one full-screen quad to a canvas with four samples a pixel and a depth buffer
(`antialias` in `src/main.ts`), which no longer smooths anything: the scene itself is drawn unsampled.

| An ordinary frame | |
| --- | --- |
| as it was | 21.8 ms |
| without the canvas's samples | 20.0 ms |
| a canvas of half the side, the scene with it | 20.4 ms |

The samples are gone from the whole game, with or without `?taau`; the picture is the same to the pixel.

A quarter of the pixels hardly made the frame shorter, so this timing has a floor near 20 ms that no effect can get under. It is not
the GPU's own work: driving, today's 50 % kept 60 fps. The timing waits for each frame before the next, so the processor's
sending counts in full, and a GPU given little to do may lower its clock. Rows that save something here do so while driving
too, but by how much, and whether a frame fits in 16.7 ms, only a drive with `?perf` shows. The table now says how long the
processor was sending.

Driven again with the sun's rays halved and the canvas's samples gone, `?perf`, the autopilot on Grinsbol:

| | GPU | fps |
| --- | --- | --- |
| 50 %, `?taau` | 16.4 ms | 60 |
| 75 %, today | 26.9 ms | 36 |

One reading each, not at quite the same place (1154 and 1509 draw calls). 60 is the screen's limit, and 16.4 ms leaves little to spare.
