# Main camera materials

Follow-up to the [pass profile](07-passes.md). Reference at `7065c5f`. Same Sora, chase camera and steady driver on Grinsbol, Chrome 159 WebGPU on Metal. Fixed 1512 × 768 scene and 3024 × 1536 output, full effects.

## Repeating the profile

With the dev server on port 5173 and Playwright installed, run the following command.

```sh
node tools/perfDrives.mjs --materials --retina --pipelines day rain
```

The optional material trace includes the pass report. It groups the main camera's draws by car subtree, geometry with the card attribute (including ground cover), then material name or class. Timings cover CPU work inside Three's renderObject calls, excluding nested shadow passes. Sorting, culling and other setup remain outside the material rows. Use the ordinary drive without tracing for frame intervals.

## Isolation experiments

In separate diagnostic drives, advance the simulation by 1/30 s per rendered frame up to 1150 m and drain the queue after each frame. Alternate groups of four frames with and without one material family in the main view, reversing the order on alternate cycles. Compare mean times from the first submit to queue completion within each pair, dropping the first 24 frames and incomplete blocks. Omitting objects also changes occlusion and later passes. These are ranking signals and include submission gaps.

| Omitted group | Day median saving (ms) | Night rain median saving (ms) |
| --- | ---: | ---: |
| No change | 0.00 | −0.40 |
| Foliage and wood with card attribute | 3.70 | 3.13 |
| Other masked instances | 0.34 | 0.41 |
| FineEdgeMaterial | 1.03 | 1.45 |
| WetMaterial | 0.00 | 0.38 |
| Car | 1.75 | 1.90 |
| Remaining objects together | 2.19 | 3.53 |

Interleaving the foliage attributes saved around 70 vertex buffer bindings per frame. Its median timing gain was about 0.1 ms. Sorting foliage tiles by distance added 98 pipeline switches per frame by day. Grouping by material saved only two switches and slowed the rain test. Reducing the foliage atlas anisotropy from four to two gave no clear advantage over the unchanged control. Leave the layout, draw order, filtering and tree geometry alone.

## Reflection shader

The car's paint, glass and trim and the wet ground mixed three reflection sources. The two selectors are always zero or one and uniform across the draw. Branch on them so the showroom uses its light strips, the stage samples its cubemap, and the procedural forest and clouds run only when the cube is unavailable. The same reflection direction, parallax correction, roughness and texture filtering remain in use.

For a paired diagnostic, a temporary uniform switched between the original expression and the new branch inside a single shader. Repeat the four-frame protocol above with two comparison pairs and one unchanged control per cycle. The table shows mean elapsed ms from first submit to queue completion. Local windows group pairs by their mean distance.

| Drive | Original | Branch | Median paired saving | Faster pairs |
| --- | ---: | ---: | ---: | ---: |
| Clear day | 17.48 | 16.98 | 0.38 | 82 / 123 |
| Day 450–550 m | 18.28 | 17.67 | 0.38 | 7 / 12 |
| Day 950–1050 m | 18.80 | 18.22 | 0.88 | 7 / 10 |
| Night rain | 18.47 | 17.26 | 1.06 | 116 / 124 |
| Rain 450–550 m | 19.15 | 18.05 | 1.18 | 12 / 13 |
| Rain 950–1050 m | 18.64 | 17.61 | 0.81 | 10 / 10 |

Mean savings in the unchanged control were −0.01 ms by day and 0.17 ms in rain. The improvement was more consistent in rain, where the road also reflects the surroundings. Waiting for the queue changes frame pacing, so these numbers measure work in the diagnostic and cannot be converted into player FPS.

## Motion and material checks

Replay the drive at 1/30 s steps with a seeded random generator. Capture 30 consecutive frames per version from each of 500 and 995 m. Both versions reached the same positions, ending around 523 and 1020 m. Before encoding, compare each RGB pixel at 1512 × 768 and count it as changed if any channel differs. The two sequences per weather cover 69,672,960 pixels. Also check the first frame of each sequence at the full output size.

| Scenario | Changed pixels in motion | Pixels differing by more than 10 of 255 in any channel | Changed at 3024 × 1536, 500 / 995 m |
| --- | ---: | ---: | ---: |
| Clear day | 8,777 (0.0126%) | 19 | 0.0461% / 0.0009% |
| Night rain | 9,712 (0.0139%) | 46 | 0.0158% / 0.0001% |

No visible new jumps in reflections or lost road detail in the samples. The garage also rendered the ceiling strips on the car in WebGPU. The two-second sequences only test these views.

In the same drives up to 995 m the main view averaged 348 draws and 2.02 million triangles by day, 256 draws and 1.39 million in rain, unchanged with the new shader. Here are the three busiest groups by CPU time in the original version.

| Group | Clear day draws | Day CPU ms | Night rain draws | Rain CPU ms |
| --- | ---: | ---: | ---: | ---: |
| Foliage and wood | 130 | 1.02 | 52 | 0.65 |
| MeshToonNodeMaterial | 98 | 0.77 | 86 | 0.75 |
| Car | 67 | 0.50 | 67 | 0.64 |

These timings exclude nested passes. The broader MeshToonNodeMaterial class includes multiple kinds of scenery. Separate their costs before considering more changes.

## Frame pacing at 60 Hz

One normal drive per build and scenario to 1700 m, in the order shown. Use a fresh browser context with fixed Retina settings. Keep the pipeline request counter and normal performance log on, with no pass or material tracing, frame capture or forced waits.

| Drive | Frames | FPS | p99 / max ms | Frames ≥25 ms | Pipeline requests during drive |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rain, new | 4477 | 60 | 16.8 / 16.8 | 0 | 0 |
| Rain, original | 4476 | 60 | 16.8 / 16.8 | 0 | 0 |
| Day, original | 4462 | 60 | 16.8 / 16.8 | 0 | 0 |
| Day, new | 4461 | 60 | 16.8 / 16.8 | 0 | 0 |

Both versions reached the refresh limit. The paired test indicates additional rendering headroom, especially on wet roads. These drives establish no increase in presented FPS. Repeat on other devices and in longer runs before generalizing.
