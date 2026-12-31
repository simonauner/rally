# Render passes while driving

Baseline `981da10`. Grinsbol, Sora, steady driver, chase camera, WebGPU on Metal, M5 Pro on AC. Fixed 1512 × 768 scene, 3024 × 1536 output, full effects. Compare a clear day with rain at night. Browser and system load varied considerably. Use the paired tests below for differences. These diagnostic drives do not establish player FPS.

See the [main camera material profile and reflection optimization](07-materials.md) for the next experiment.

## Repeat the profile

With the dev server running on port 5173 and Playwright available to Node, run the following command.

```sh
node tools/perfDrives.mjs --passes --retina day rain
```

`--retina` fixes the internal pixel ratio at 1 on a 2× canvas. Omit it for normal Auto. `--passes` injects the recorder into the test page only. It wraps Three's scene render calls, subtracts nested passes from their parent and reports means per driving frame, including frames that skipped a pass. CPU includes submission work and potential waits. Setup, texture copies and other work outside these calls are included in the enclosing frame timer. The sampled span from first submit to queue completion includes any backlog. It cannot be added to CPU time or attributed to individual passes. Use ordinary uninstrumented drives for frame pacing.

The recorder targets Three r187. Recheck the Vite anchors, RTT order and bloom chain length after renderer updates. Precipitation, dust and surface water are drawn inside the main camera pass. They have no independent pass timing.

## Baseline

About 20–1700 m, 4024 frames by day and 2539 in rain. Each row gives CPU ms, draws and submitted triangles per frame. Figures include all instances before clipping.

| Pass | Day ms | Draws | Triangles | Rain ms | Draws | Triangles |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Main camera | 8.24 | 332 | 2,001,161 | 8.77 | 253 | 1,409,281 |
| Car reflection | 1.88 | 46 | 454,079 | 2.94 | 57 | 582,543 |
| Near shadow | 1.42 | 83 | 307,081 | – | – | – |
| Middle shadow | 0.93 | 56 | 212,658 | – | – | – |
| Far shadow | 0.68 | 48 | 184,449 | – | – | – |
| Bloom, including lamps | 0.35 | 12 | 12 | 0.74 | 24 | 24 |
| Wet road reflections | – | – | – | 0.20 | 6 | 6 |
| Ambient occlusion | 0.05 | 1 | 1 | 0.04 | 1 | 1 |
| Volumetric sun shafts | 0.04 | 1 | 1 | – | – | – |
| Scene composite, speed blur, daytime sun mask and rays | 0.21 | 4 | 4 | 0.16 | 2 | 2 |
| Temporal upscaling | 0.04 | 1 | 1 | 0.05 | 1 | 1 |
| Final output | 0.18 | 1 | 1 | 0.21 | 1 | 1 |

## Isolating GPU work

On this Metal device the per-pass timestamps are unreliable. For a separate, temporary diagnostic, let the queue drain after every frame. Drive to 1150 m with a fixed simulation step of 1/30 s per rendered frame. In each eight-frame block alternate four normal frames and four with submissions for one group suppressed, reversing order on the next cycle. Rotate the test order. Measure elapsed time from the first submit attempt until queue completion. Discard the first 24 frames and incomplete blocks. A no-change group estimates noise. Suppression can leave stale inputs for subsequent effects, so these tests are for ranking only. They are excluded from visual and FPS comparisons.

| Group skipped | Day median saving (ms) | Night rain median saving (ms) |
| --- | ---: | ---: |
| No change | −0.31 | 0.03 |
| Main camera | 7.66 | 11.86 |
| All cascades | 1.03 | – |
| Car reflection | −0.64 | 0.23 |
| Scene bloom | 1.23 | 2.05 |
| Lamp bloom | – | 1.85 |
| Temporal upscaling | 0.90 | 1.80 |
| Speed blur | 0.58 | 1.00 |
| Ambient occlusion | 1.15 | 1.10 |
| Scene composite | 0.80 | 0.36 |
| God rays | 0.88 | – |
| Sun mask and rays | 0.48 | – |
| Wet road trace | – | 2.08 |
| Reflection copy and blur | – | 1.18 |

Omitting the main camera shortened the queue span in all 16 comparisons per scenario. Shadow savings were positive in just 9 of 17 blocks. Do not infer standalone GPU times or sum the deltas. Negative values illustrate noise, pipeline overlap and submission gaps.

## Changes and controls

1. Update scene transforms once before drawing the car reflection and main camera, restoring the scene flag even on an exception. The two cameras still use their own frusta. The camera, reflection cadence and shadow schedules are unchanged.
2. With zero roughness the wet road samples only level zero of the SSR blur texture. In Three r187 that level is a copy. Feed the original ray hits to the same texture node and empty the unused mip list. Keep the explicit zero roughness because the shader builder calls `float(roughnessNode)` even for mirrors. Check this assumption on Three upgrades.

In a temporary same-page A/B, alternate 12-frame blocks with four settling frames, testing each change independently and together. Include a second unchanged control. During the wet test the shader sampled the original hits throughout, toggling generation of the redundant mip chain. Compare those hits directly with mip zero while the chain runs. All 1,161,216 channel values matched in each of six WebGPU readbacks between 400 and 1609 m. Exclude readbacks and the next eight frames from timing.

| Mean CPU ms from culling through render | A | Unchanged control | Shared transforms | Skip SSR mips | Both |
| --- | ---: | ---: | ---: | ---: | ---: |
| Clear day | 14.61 | 14.48 | 14.31 | – | – |
| Night rain | 11.82 | 11.86 | 11.67 | 11.53 | 11.26 |

This saves about 2% in the day test and 5% in rain. Submission-to-completion times with the normal queue were highly variable. No reliable FPS gain or 20% overall saving has been established. The next experiment should break down the main camera by material and screen coverage, especially opaque terrain and overlapping foliage, keeping tree geometry and switching distances fixed.

## Verification

The final instrumented Chrome 159 run used both pass and pipeline tracing at fixed Retina settings. Both drives missed the 60 Hz target. Load varied between runs, so use the paired data above to assess the changes.

| Scenario | Frames | FPS | p99 ms | ≥25 ms | Mean passes | Pipeline requests before / during |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Clear day | 4165 | 56.02 | 33.4 | 295 (7.08%) | 23.5 | 186 / 0 |
| Night rain | 4033 | 54.05 | 33.4 | 441 (10.93%) | 32 | 187 / 0 |

Rain now has one SSR pass per frame, down from six, taking the total from 37 to 32. From 500 to 1100 m the main camera accounted for 4.23 of 7.74 ms on the CPU by day and 6.82 of 10.47 ms in rain. The long queue spans include substantial backlog.

Separate before/after drives with a fixed 1/60 s simulation step showed similar road edges, trees, car and lighting at 500 and 995 m. Rain particles varied between captures. The exact channel comparison above applies only to the reflection texture.
