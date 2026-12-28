# The game on phones

One game, with a profile of its own for phones: the same physics, times and records, a simpler picture. Most of what a phone
needs was there already (touch and tilt steering, the `lite` graphics, menus that fit 844 × 390); this is the plan for the rest.

**Reference:** Pixel 8 Pro (Tensor G3, Mali-G715, Android, Chrome). The goal is a steady 60 frames a second on it, also when it
has grown warm, which leaves room for 30 on weaker phones. Under 20 the game runs in slow motion, so 30 is a real floor.
iPhones and weaker Android phones come last.

| Per frame on the reference | Budget | Measured 28 Dec 2026 |
| --- | ---: | ---: |
| Render work on the main thread | 9 ms | 27–32 ms |
| Physics on the main thread | 3 ms | 3.7–5.9 ms |
| Render passes | 8 | 19–25 |
| Triangles | 0.7 M | 1.1–1.8 M |
| Draw calls | 400 | 551–1,226 |

## What the reference says

Grinsbol with `?perf` on the published game, in this order, screen 898 × 362 with the browser's bars:

| | As it is | Without shadows | `dpr=0.75` |
| --- | ---: | ---: | ---: |
| Frame | 35.2 ms | 40.3 ms | 44.2 ms |
| Render work on the main thread | 27.3 ms | 31.7 ms | 32.3 ms |
| Physics | 3.7 ms | 3.9 ms | 5.9 ms |
| GPU, span of the frame | 39.3 ms | 42.0 ms | 43.1 ms |
| Draw calls | 1,226 | 1,037 | 551 |
| Triangles | 1.76 M | 1.07 M | 1.27 M |
| Passes | 25 | 23 | 19 |
| Resolution | 404 × 163 | 445 × 180 | 674 × 273 |

They are single readings at different places on the stage, and the phone may have grown warmer, so differences of a few ms mean nothing. But:

- **None of the usual suspects sets the pace.** Half the draw calls, 0.7 M fewer triangles, no shadows, or nearly three times the
  pixels: the render work stays about 30 ms. Something costs about the same every frame.
- **What it is isn't known.** It may be work on the main thread (three.js going through the scene and its uniforms, buffers sent
  anew), or the main thread waiting for a GPU that is behind; the GPU's span is as long as the frame each time, which fits both.
  The measuring run (step 1) separates them.
- The automatic resolution had gone down to about 30 % for nothing.

`lite` helps less than its name says. On Grinsbol in headless Chromium (WebGL, 844 × 390): 1,081 draw calls against 995 in full,
2.14 M triangles against 2.27 M, and 21 passes against 19. It halves the textures (77 MB against 189 MB), but ambient occlusion,
light shafts, temporal anti-aliasing, glare and mirrors all run as in full.

## Steps

### 1. Measuring, and an automatic resolution that isn't fooled (done)

- `?matning` drives the same kilometre at full and half resolution and gives the figures to copy (`src/benchmark.ts`).
  It works on the published game and saves nothing.
- Where the GPU's time says nothing, a cut to a quarter of the pixels that gains nothing is taken back (`stepAuto` in `src/resolution.ts`).
- On phones and tablets auto stops at half, and lightens the shadows, shafts and occlusion at the first cut.

### 2. Full screen (done)

- Full screen in landscape at the last tap before a stage, with a setting to switch it off (`src/fullscreen.ts`).
- A manifest and an icon, so the installed game has no browser bars.

### 3. Rendering

**First find the fixed cost:** run `?matning` on the reference, and a Chrome performance trace over USB if its lines don't settle
it. Which of these comes first depends on the answer. `src/quality.ts` gets three levels: `full`, `lite` (tablets) and `mobile`.

- If it is waiting for the GPU: fewer passes. No occlusion, shafts, mirrors, glare or temporal anti-aliasing, but one pass with
  multisampling and the tone mapping in the materials. Needles and leaves may flicker, so compare pictures before deciding.
- If it is buffers sent anew: send only what changed (dust, leaves, stones, marks).
- If it is three.js: fewer objects to go through each frame, with bigger tiles and one batch for the small things along the road, and the
  surroundings cube, which goes through the scene once more, drawn seldom and only with the trees and the sky.

After that, for what is left and for weaker phones: one shadow cascade near the car, simple trees from about 40 m instead of
85–105 m, and thinner undergrowth. What can be driven into stays as it is.

Memory and loading: a coarser road edge (21 of 47 MB of geometry on Grinsbol), smaller decals, simpler lakes, and the
landscape built in a worker.

### 4. Controls and HUD

- Everything inside the screen's safe area (`viewport-fit=cover`), steering at the bottom left and pedals at the bottom right.
- The gauge ends where the steering slider begins at 998 × 448, and lies under it on smaller screens; at 667 × 375 the slider
  also runs out over the edge.
- Only speed and gear, the clock, the next note and a small damage picture. A handbrake button instead of the whole middle.
- Settings for sensitivity, size and left-handed play, and a way to zero the tilt.

### 5. Menus

- The garage at 998 px wide gets half of the desktop's layout: the light buttons lie over the info card and the last one is cut
  off, the card is cut off at the bottom, and at 370 px high the buttons are 30 px.
- At 844 px and below, the info card covers the car. A sheet to pull up instead.
- Ask about touch controls before the stage loads, not after.

### 6. iPhones and weaker Android phones

- iPhones have no full screen for pages ([WebKit 206854](https://bugs.webkit.org/show_bug.cgi?id=206854)): a tip about the home screen, and room at
  the top for a status bar that may stay ([WebKit 301994](https://bugs.webkit.org/show_bug.cgi?id=301994)).
- iOS can end a page that uses much memory and load it again in a loop ([WebKit 300782](https://bugs.webkit.org/show_bug.cgi?id=300782)): remember
  which stage was loading, and go to the menu with lighter graphics instead.

## Trying a change on the phone

WebGPU needs https or localhost, so the dev server's address on the network won't do. Connect the phone by USB, open
`chrome://inspect/#devices` on the computer, forward port 5173, and open `http://localhost:5173/?matning` on the phone.
