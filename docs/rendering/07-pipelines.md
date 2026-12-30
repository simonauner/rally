# Stage shaders before the start

[Driving baseline](07-baseline.md) · [Frame time plan](07-frame-time.md)

## Reproduction

The first drives stalled at particular places. Repeating them could hide every stall.
With the old renderer and a warm cache, tracing Three's render objects still found new
pipeline requests during driving, even in a run at a perfect 60 fps.

| Stage and weather | First request, approximately | Reason |
| --- | ---: | --- |
| Grinsbol, rain at night | 49–50 m | The other road surface variant in the main view and paint reflection |
| Grinsbol, fog at night | 89 m | The same road material at a different visibility distance |
| Grinsbol, clear or rainy | 1501 m | Meadow grass near the field starting at 1630 m |
| Åsjön, snowfall | 857–859 m | Dwarf pines in the paint reflection |
| Åsjön, snowfall | 993–1006 m | Crowd tape and spectators, including reflection and shadow passes |
| Stor-Jangen, clear | 1052 and 1271 m | Dwarf pines first in the main view, later in the reflection |

To exercise first use without clearing any system caches, a temporary test hook varied
selected fragment programs on each drive. It clamped the first colour channel from below
at a different large negative number, outside the range of the scene colours. This forced
fresh shader variants. The test did not simulate an entirely cold machine. No shader
changes or cache controls from this experiment ship in the game.

| Fresh variants, 1080p | Before, longest interval | After, longest interval | Gaps ≥50 ms before → after |
| --- | ---: | ---: | ---: |
| Grinsbol, rain at night | 466.6 ms | 16.8 ms | 3 → 0 |
| Åsjön, snowfall | 300 ms | 16.8 ms | 5 → 0 |

Rain reproduced the two road stalls at 51 and 53 m and the grass stall at 1504 m.
Snow reproduced the first tree and crowd stalls at 859 m and 996–1011 m. The fresh
variant runs after the change also held 60 fps in clear weather and night fog on
Grinsbol and in clear weather on Stor-Jangen. All five went to 1700 m. These tests
preceded the final change to keep the loading screen up until the GPU finished.

A further rain drive with fresh variants after adding the GPU wait also held 60 fps with a longest interval of 16.8 ms.

## Fix

Use one example per material from the tiled scenery and tree cards in the second
WebGPU frame. Force those examples through the actual render passes. Keep any tiles
hidden by distance at zero draw count, then restore their state before the next frame.
No extra stage traversal is needed during driving. Keep the loading screen and delay
party readiness while the submitted work finishes.

An earlier attempt on the very first frame moved a 433 ms hitch to 200 m in rain.
The reflection ran before the main scene and the shadow uniform layout in the generated
shader changed after that first pass. The second frame produced the driving variant.

## Verification with production shaders

Same machine, camera and route cutoffs as the baseline. Fresh Chrome contexts, Auto,
stock Sora, 60 Hz callbacks. One drive per scenario. The counter includes all render
pipeline requests on the page, including those satisfied from cache. It excludes
compute pipelines. The preparation interval spans the second and third animation
callbacks, including work already queued and the wait for GPU completion. It is not
an estimate of added loading time versus the old game.

| Drive | Pipelines before / during | Mean fps | Longest interval | Intervals ≥25 ms | Preparation interval |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rain at night | 193 / 0 | 60 | 16.8 ms | 0 | 3.82 s |
| Snowfall | 153 / 0 | 60 | 16.8 ms | 0 | 2.02 s |
| Clear day | 186 / 0 | 60 | 16.8 ms | 0 | 3.68 s |
| Fog at night | 191 / 0 | 60 | 16.8 ms | 0 | 8.27 s |
| Stor-Jangen | 181 / 0 | 60 | 16.8 ms | 0 | 6.00 s |
| Clear day, Large | 186 / 0 | 59.79 | 33.4 ms | 16 | 0.43 s |

All five 1080p drives stayed at 100% scale for 21,318 timed intervals in total.
Large still lost refreshes in the first 100 m and at 800–900 m. Auto dropped from
80% to 64% near 45 m and to 51.2% near 831 m. No pipeline request accompanied these
drops. Investigate sustained rendering cost separately. These results cover the measured
sections on one Mac. Other cars, stages, camera changes, crashes or weather can still
introduce untested variants.

Repeat with the [baseline setup](07-baseline.md#repeat) and
`node tools/perfDrives.mjs --pipelines rain snow day fog lake large`. This counts requests
without changing shaders. Check restoration of tile visibility and draw counts with
`node --import tsx tests/stagePipelines.test.ts`.
