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
