# Adaptive postprocessing

After the [material profile](07-materials.md), test whether Auto can keep the road at its current resolution during mild GPU pressure. Reference `0bf406a`. Chrome 159 on Apple M5 Pro, WebGPU on Metal. Grinsbol, Sora, chase view, steady driver.

## Policy

At the CSS pixel cap, one slow 1.2 s window averaging under 20 ms with timely CPU submissions can trigger a trial of cheaper postprocessing. Keep the scene size, output size and shadow cadence. If the next window is still slow, the existing resolution ladder takes over. Large misses can go straight down the ladder. A known fast GPU still vetoes a cut. Missing timings allow a trial based on frame intervals.

| Setting | Full | Balanced | Reduced |
| --- | ---: | ---: | ---: |
| Ambient occlusion, fraction of scene side | 0.50 | 0.42 | 0.42 |
| Volumetric shafts, nominal steps | 36 | 24 | 24 |
| Scene and lamp bloom, fraction of output side | 0.50 | 0.375 | 0.375 |
| Far shadow refresh interval, frames in sunlight | 4 | 4 | 6 |

The reduced tier follows the existing low-resolution rule. Recover scene detail first, then try full effects after five calm windows. A failed trial in the next window imposes a 30-window cooldown. An effects-only change leaves the saved pixel budget alone. Manual quality and fixed DPR use full effects. No changes to tree detail, wet reflection sampling or near shadows.

## Repeat the stress tests

With Chrome, Playwright and a local dev server, run the following separately. Set `PERF_PORT` when the dev server is on another port.

```sh
node tools/perfDrives.mjs --retina-auto --pipelines day rain
node tools/perfDrives.mjs --retina-auto --cpu=2 day
node tools/perfDrives.mjs --retina-auto --gpu-copies=48 rain
node tools/perfDrives.mjs --retina-auto --pipelines --gpu-ramp rain
```

The Chrome throttle slows the page's main thread. The WebGPU load submits a specified number of alternating 16 MiB buffer copies per driving frame on the same queue. This stresses memory bandwidth and varies with the host. Neither is an emulation of a particular device. Synthetic runs are analysed in memory to keep them out of the normal player logs. The original `--retina` option still locks the scene at CSS resolution with full quality.

## Motion comparison

Run the same input sequence at 1/30 s steps with a seeded random generator. Lock the scene to 1512 × 768 and output to 3024 × 1536. Compare full and balanced at fixed size, including full-rate shadows and reflections. Take 30 consecutive frames per version at 500 m and 30 more at 995 m, in daylight and in rain at night. Compare RGB before video compression after downsampling to CSS size. Exclude the cut between locations from the temporal comparison.

| Scenario | Mean absolute channel difference (0–255) | Mean absolute difference between frame-to-frame changes | Pixels differing by >10 in any channel | Mean SSIM |
| --- | ---: | ---: | ---: | ---: |
| Clear day | 0.929 | 0.823 | 0.0944% | 0.9941 |
| Night rain | 0.128 | 0.201 | 0.0018% | 0.9981 |

Small differences are visible in the spread of light. Road edges, posts and foliage remain distinct in the samples. These clips isolate sustained quality. Frame intervals around switches are measured separately.

## Timing

An early experiment used blocks of eight frames with a drained queue. Differences were noisy, including a slower combined result in daylight. Repeating under normal queued rendering, use WebGPU timestamps around the submissions for each frame. Times include submission gaps. Advance by 1/60 s per rendered frame up to 1110 m. Switch order on alternate cycles, with four full/balanced pairs and one unchanged control per cycle. Keep only complete pairs with all timestamps. Check switching frames separately.

At 3024 × 1536, use 16-frame blocks, exclude the first four frames per block and the first 160 frames overall. Mean spans in the full and balanced arms were 12.70 and 12.54 ms by day (43 of 68 pairs faster) and 13.63 and 13.45 ms in rain (51 of 69 faster). The corresponding unchanged controls differed by +0.09 and −0.04 ms. The daylight difference is small relative to noise.

At 4608 × 2290, use 40-frame blocks, excluding the first eight frames per block and the first 80 frames overall. The day spans were 15.077 and 14.882 ms (17 of 28 pairs faster), night rain 15.755 and 15.570 ms (19 of 28 faster). Unchanged controls favored the second arm by 0.011 and 0.125 ms respectively. The raw savings were about 1.2–1.3%, with considerable variation. The first frame of balanced blocks averaged 15.42 ms by day and 15.41 ms in rain, including target resizing when switching from full quality.

## Auto under synthetic pressure

On the smaller Retina viewport, compare the previous policy and bloom settings against the new ones. A short night rain run through 520 m at 36 copies per frame stayed at 60 fps with p99 16.8 ms and full effects in both versions.

For a harder run, increase the copy count from 36 to 48, 60, 72 and 90 at 180, 385, 580 and 800 m respectively. Remove the load at 980 m. Compare the first 1500 m.

| Night rain | fps | p99 | Intervals ≥25 ms | Mean scene scale | Minimum scale |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous | 59.65 | 16.8 ms | 24/4059 (0.59%) | 47.01% | 41% |
| Adaptive | 59.84 | 16.8 ms | 11/4071 (0.27%) | 48.48% | 46% |

All long intervals occurred during the highest load. Between 800 and 980 m the two runs averaged 56.18 and 58.25 fps. The new policy first entered balanced at 904 m after a 33.3 ms interval, dropped resolution at 972 m and returned to the CSS cap near 1500 m. Neither run requested new pipelines during timed driving. This is one pair of runs. The first long interval occurred at a different point even before the policy changed. Do not assign the whole difference to postprocessing or treat this as three-run acceptance on slower hardware.

With Chrome CPU throttling at 2× after loading, a short daylight Auto run through 480 m averaged 59.96 fps, p99 16.8 ms, with one interval ≥25 ms in 1498 frames. CPU p95 was 12.3 ms. Auto kept full effects and 50% scene scale throughout.

A final 1700 m repeat with the committed ramp command averaged 59.92 fps with p99 16.8 ms and 0.13% of intervals ≥25 ms. Of 4471 frames, 599 used balanced and 602 used reduced. There were 186 render pipeline requests before timing and none during driving.
