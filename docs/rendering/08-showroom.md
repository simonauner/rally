# Showroom loading on Retina

Compare the garage and dealer against `b36ab9c`. Both previously prepared the whole scene for each new car. Each car brought its own lights and the compile camera differed from the camera that drew the first frame. Three includes the identities of the lights in the material cache key.

## Changes

- Prepare the room once. Keep four rear spotlights in the display and copy the active car's positions, targets, beam settings and power. Compile the staged meshes with the actual camera, room lights and scene pass attachments. The exhaust never fires indoors.
- Skip road dirt and surface rain on showroom cars. Keep the paint, mirrors, decals, cracks, lamp optics and damage. Build panels in small batches, yielding to the browser after about 7 ms of work. Driving cars still finish synchronously.
- Keep the last desktop display and its existing bounded cache of 14 cars for up to 60 seconds after closing it. Drop it when entering a different room, when the garage roster changes or before loading a stage. Lite mode and the service tent release their display on close. A change of car specification produces a new key. Damaged cars never enter the cache.
- Serialize compiles across room changes. Ignore obsolete requests, even for the same model. Wait for in-flight compilation before freeing its targets. Release the scene scale subscription with the scene pass.

## Measurements

Chrome 159, WebGPU on Apple M5 Pro, Metal, 1512 × 768 CSS pixels at DPR 2, 3024 × 1536 output. Use the same four stock cars and the picker's posed camera in both rooms. Three runs per version, alternating order (new, old, old, new, new, old). Each run opens a fresh browser page per room. Local Vite server, normal driver caches. These times exclude game startup, career menus and internet delivery.

Medians in ms from requesting a car to completion of submitted GPU work for its first frame, including the 150 ms delay when browsing to an unbuilt car. This is a queue completion measurement, not a display presentation timestamp.

| Action | Samples per room and version | Garage before | Garage after | Dealer before | Dealer after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Open with Kvarn 240 GL | 3 | 757 | 516 | 2551 | 440 |
| Next three cars | 9 | 692 | 464 | 763 | 470 |
| Return to either of the first two | 6 | 30 | 20 | 27.5 | 13 |
| Close and reopen with the first car | 3 | 602 | 20 | 2392 | 20 |

The driver varied substantially between runs. Across the 18 new-car switches the previous range was 674–2051 ms and the new range was 448–1251 ms. The median time to submit the first frame fell from 704.5 to 443.5 ms. Median work from car ready to submission fell from 166.5 to 26.5 ms.

Chrome reported 69 long tasks before and zero after during 42 requests per version. The largest interval between callbacks of an 8 ms timer during new-car switches fell from 178 to 34 ms. The largest remaining gap was 71 ms during initial garage opening. This timer measures opportunities to process events. It does not guarantee every refresh or measure physical input latency.

Compare full-resolution RGB captures after temporal accumulation. Eight matched pairs covering both rooms, car changes and re-entry gave SSIM 0.99823–0.999997. Four additional rear views with high beams on gave 0.99829–0.99997. In the actual career menus with the 8-win profile the garage and dealer captures gave 0.99840 and 0.99948. Inspect the roof lights, tail lights, paint, shadows and windows in addition to the score.

## Repeat

Run `npm run dev` and use Chrome and Playwright. Run the same script against either local checkout, changing the port and capture directory.

```sh
PERF_PORT=5173 PERF_IMAGES=showroom-captures node tools/perfShowroom.mjs
```

Omit `PERF_IMAGES` to skip PNG export. Rows 0, 1–3, 4–5 and 6 correspond to the actions above. The tool also checks mesh identity, repainting, rapid browsing, damage isolation and closing during a switch. For a live check, open `/?profil=8-segrar`, enter Garage, browse rapidly, go back, then try the dealer.

## Preparing the next car

After 32 still frames the picker prepares the next neighbour in the direction of travel, then the opposite one. It uses the same bounded cache and shader queue as a foreground selection. Selecting a car already in progress joins that work. Lite mode and data saver skip speculative downloads. The card now runs its simulated tests in short batches so a key press can interrupt them. Run `node --import tsx tests/carSpecSteps.test.ts` to check resumed measurements.

Run two dev servers with A at e36bbe2 on port 5173 and B on 5174. Use `node tools/perfBrowse.mjs 5173 5174 5174 5173 5173 5174`. Chrome 159, WebGPU on Apple Metal, 1512 × 768 CSS pixels at DPR 2, three runs per version. Times are medians from the last arrow key to GPU queue completion for the first frame with the selected model. They exclude physical display latency.

| Selection | Samples per version | A (ms) | B (ms) |
| --- | ---: | ---: | ---: |
| Garage, new car forward after 1.8 s | 6 | 516.5 | 96.5 |
| Dealer, new car forward after 1.8 s | 6 | 453.5 | 88 |
| Dealer, new car backward after 0.6 s | 3 | 510 | 144 |
| Both rooms, return to previous car | 6 | 52 | 51 |
| Dealer, five keys 100 ms apart | 3 | 477 | 461 |

Including the dealer's first backward step after the burst, all 15 first visits after a 1.8 s pause hit the cache in B, up from zero. Median completion fell from 475 to 90 ms. Skipping five cars outran preparation in every dealer run.

Across 36 measurement windows per version, including the waiting periods between selections, Chrome reported 22 long tasks in A and zero in B. The largest interval on an 8 ms timer fell from 93 to 45 ms for the 15 first visits. During dealer bursts the worst gap increased from 29 to 65 ms. A responsive event loop can still miss a refresh.

A separate check compared the first car to the right in each room. Both the card and the full specifications matched as text. Full-window RGB SSIM was 0.99927 for the garage and 0.99950 for the dealer.

## Rapid browsing at the dealer

A zero-delay timer allowed an empty showroom to reach the render pipeline before a cached car appeared. Ready cars now mount in the same turn. During a run of cache misses the dealer waits 115 ms before starting a new build, enough to skip the intervening selections in the 100 ms key test. A stationary empty view stops drawing after three frames. The camera, quality changes and the arrival of the new car invalidate that view. The complete car still gets 32 frames to settle.

Shader compilation alone left work for the first draw. Try that draw on the room's existing off-screen target in a separate idle frame after preparing each neighbour. A new selection drops any pending draw. Reuse the existing model cache and leave the visible image and post-processing alone.

Repeat against `f5760b8` on port 5173 with the change on 5174 using `RAPID=1 node tools/perfBrowse.mjs 5173 5174 5174 5173 5173 5174`. Chrome 159 on Apple Metal, WebGPU, 3024 × 1536 at DPR 2. Each run starts with two steps forward and one back, followed by three five-key bursts forward, one backward and one changing direction. The script waits 100 ms between presses. It checks the number of selections, final rendered model and card scores.

| Median from last press to GPU queue completion | Samples per version | Before (ms) | After (ms) |
| --- | ---: | ---: | ---: |
| Five keys ending on a cached car | 9 | 35 | 24 |
| Five keys ending on an uncached car | 6 | 488 | 440.5 |
| Single step forward after 1.8 s | 6 | 87.5 | 57.5 |

The 15 bursts per version produced 380 empty draws before and 54 after. A cached selection submitted at least one empty frame 42 times before and zero times after. These are render submissions, not a count of physical display refreshes. From the first key through 20 ms after GPU completion the maximum animation frame interval fell from 34 to 26 ms. Two intervals exceeded 33.3 ms before and none after. Including pauses, the maximum was 34 versus 33 ms and the largest gap on an 8 ms timer was 41 versus 44 ms. Neither version recorded a browser long task during these bursts.

Earlier diagnostic runs showed occasional GPU queue delays above 500 ms while the JavaScript timer still ran. They did not recur in the final paired runs, including the baseline, so these results cannot establish that such stalls are gone.

Full-window RGB SSIM ranged from 0.99906 to 0.99949 across four pairs. Check a single step, a five-key burst, a rotated view with high beams on, and reopening the dealer after leaving mid-switch. The card text and title matched in all four cases.
