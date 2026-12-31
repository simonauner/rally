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
