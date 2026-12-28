# Drivability and frame time, 22 Dec 2026 (QA-04)

Before is `2b62052`, the last version before the second design round; after is the round with GFX-01 to GFX-05 and QA-03 in it.

## Frame time

Milliseconds per frame, lower is better, for three sweeps over the same 240 m from 20 m into the stage. The camera follows
the parked car, moved 0.6 m a frame, after one sweep that isn't counted.

| Graphics | Stage | Version | Median | 95th percentile |
| --- | --- | --- | --- | --- |
| Full | Test track | Before | 4.9, 4.9, 4.9 | 11.6, 10.6, 10.8 |
| Full | Test track | After | 5.3, 5.2, 4.9 | 11.6, 12.0, 13.7 |
| Full | Grinsbol | Before | 4.7, 4.7, 4.7 | 6.2, 6.5, 6.3 |
| Full | Grinsbol | After | 4.8, 4.8, 4.9 | 6.1, 6.1, 6.5 |
| Lite | Test track | Before | 3.5, 3.4, 3.4 | 5.1, 4.9, 4.7 |
| Lite | Test track | After | 3.6, 3.7, 3.6 | 4.9, 4.8, 4.8 |
| Lite | Grinsbol | Before | 3.9, 3.9, 3.9 | 4.6, 4.6, 4.6 |
| Lite | Grinsbol | After | 3.9, 3.9, 3.9 | 4.7, 4.6, 4.6 |

The medians are up by 0.3 ms at most. The one place that may have become worse is the full graphics' slowest frames on the test
track, up from about 11 to 12–14 ms; its sweeps differ by 2 ms among themselves, and all are within a 60 Hz frame (16.7 ms).

MacBook with an Apple M5 Pro and 64 GB, macOS 27.2.1, headless Chrome with WebGPU and no frame rate limit, 1280 × 720 at full
resolution, Kvarn 240 GL, day, dry. Not measured: a slower computer, a phone, rain, night, and the physics and HUD of real driving.

## In motion

The test track's first corner at 40–60 km/h with the full graphics, judged from pictures taken while driving:

- **Pace note:** as easy to read as before against the bright sky.
- **Road edge:** clearer. The far side of the bend and its posts stand out where they were veiled by the sun.
- **Instruments:** unchanged, and legible over the forest.
- **Wheel tracks:** fainter at speed than the flat bands were; the road's edges, not the tracks, now show the way.

These are pictures from one run each, not a player's judgement at the wheel.

## Stage construction with only the corridor ground cached

Run the dev server with `/?etapp=Grinsbol&at=0&vader=clear&byggtid&terrangcache=mark` and repeat with Botten.
Reload each stage after the first build. Check `cached: true` in the `byggtid` console entry.
The `parts` field reports elapsed milliseconds and raw bytes of geometry and instance buffers.
Shared buffers count once. Texture data, materials, metadata and IndexedDB overhead are excluded.

Medians of three warm loads in headless Chromium at 960 × 540 with full detail. Lakes were
isolated in a separate three-run measurement of the landmark builder. Times are work done
during construction, before any cost of reading or reconstructing a cached object.

| Part | Grinsbol ms | MiB | Botten ms | MiB |
| --- | ---: | ---: | ---: | ---: |
| Lakes including reflected tree line | 4170 | 0.56 | 480 | 0.015 |
| Forest outside the road corridor | 1085 | 2.59 | 4612 | 4.78 |
| Ground under that forest | 545 | 1.22 | 2181 | 2.42 |
| Crossing roads and streams | 831 | 8.14 | 612 | 4.62 |
| Corridor trees, meadows, underbrush and bushes | 813 | 10.97 | 793 | 12.83 |
| Detailed road and ditches | 660 | 19.41 | 852 | 24.45 |
| Distant land (generated hills on Botten) | 94 | 4.16 | 129 | 0.64 |

## Adding lakes, outer forest and the ground beneath it

The cache now stores lake geometry with its treeline attribute, the outer forest placements
used for both rendering and sky shading, and the grid used for crossing road heights.
The same storage budget covers all four parts. Changing the cache format invalidates old entries.

For a paired comparison, load each stage once to populate the cache, then alternate
`terrangcache=mark` (corridor only) with the default (all parts). In the console entry,
check `cached` for the corridor and `sceneryCached` for the other three parts.
`terrangcache=av` bypasses reads and writes. The ground timer includes the IndexedDB read
and the wait for the worker that builds these parts on a cold load; `worker` has the time each took there (ms).

Median seconds from starting road construction to the first rendered frame in headless
Chromium, 960 × 540, full detail and clear weather. Three loads per warm mode and stage,
with a new page for each load. Sizes count raw typed arrays before storage overhead.

| Stage | Corridor only (s) | All parts (s) | Reduction | Added MiB | Total MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Grinsbol | 7.63 | 3.18 | 58% | 4.18 | 42.30 |
| Botten | 9.08 | 3.59 | 60% | 7.26 | 55.18 |

Grinsbol varied from 7.56 to 13.54 s with only the corridor cached and from 3.17 to
3.24 s with all parts cached. Botten ranged from 9.00 to 9.46 s and 3.58 to 3.79 s.
The measurements exclude the initial build on a cold cache.
