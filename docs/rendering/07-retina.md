# Auto resolution at 4608 × 2290

[Frame-time targets](07-frame-time.md) · [Earlier measurements](07-pipelines.md)

## Choice of starting scale

Large desktop buffers now start within a 3.6 million scene pixel budget, allowing 5% for rounding
and small resizes. This keeps 2560 × 1440 at full scale, starts 4K at 64% and starts the test
viewport at 56% (3.31 million scene pixels). A positive finite saved budget still takes priority.
A returning player who previously settled at 51.2% can reach 56% after six calm seconds.
The game chooses the scale ladder on page load. Lite and manual settings retain their previous behavior.

On large buffers, Auto has extra steps at 90%, 72% and 56%. Above 56% a cluster of at least
three gaps of 25 ms in a 1.2 s window can trigger a cut if the mean exceeds 17.1 ms and
GPU time exceeds 14 ms or is unavailable. At 56% Auto reduces distant shadow and reflection
updates, light shaft samples and AO resolution. The output stays full size through 51.2%.

An earlier trial with full effects at 58% and a more sensitive response at all scales
averaged only 49.15–51.96% scale across three drives at 59.80–59.87 fps. The old Auto
in the same series averaged 52.10–52.57% at 59.56–59.87 fps. We discarded that trial.
Under heavy background load a second 58% trial with reduced effects fell as low as 27% while CPU p95 reached
18.5 ms. We tried restoring 51.2% if a cut failed to improve frame delivery by 4% in
the next window with late submissions. Two runs repeatedly switched between 46% and
51.2% and delivered only 55.75 and 55.43 fps. The surrounding old Auto runs reached
59.28 and 59.33 fps at lower scales. Background CPU load varied. We removed that
experimental change and retained the original low-scale recovery logic. On a lighter
run the 58% trial still narrowly missed the late interval limit (0.52%), so we chose
56% for the final comparison.

## Method

Compare Auto at `485f499` (A) with the revised Auto (B) by substituting only
`src/resolution.ts` in the same game. Both include pipeline warm-up. Use
`node tools/perfDrives.mjs large` with a fresh browser context per drive. Follow
the [baseline](07-baseline.md) setup on the M5 Pro, here on battery power, with
2304 × 1145 CSS pixels at DPR 2 in headless Chrome 159 on WebGPU/Metal. Measure
60 Hz animation callbacks from GO to 1700 m on dry Grinsbol in daylight. Physical
display presentation, other GPUs and other weather remain unverified for this comparison.

## Results

Same scenario, in run order. Scale is the mean percentage per axis. Scene MP is the mean
of each frame's squared share times the full pixel count. Output MP uses the logged canvas
dimensions. The final column shows the start of the worst 100 m and its late intervals.

| Run | FPS | First 10 s | p99 ms | ≥25 ms | Max ms | CPU p95 ms | Scale | Scene MP | Output MP | Worst m |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| A1 | 59.06 | 55.41 | 33.3 | 67/4391 | 50.1 | 10.6 | 37.04 | 1.479 | 5.875 | 100 (43/318) |
| B1 | 59.64 | 59.20 | 16.8 | 27/4435 | 33.4 | 8.7 | 40.23 | 1.727 | 6.903 | 500 (12/206) |
| B2 | 59.83 | 60.00 | 16.8 | 13/4448 | 33.5 | 9.2 | 35.81 | 1.368 | 5.469 | 400 (9/339) |
| A2 | 59.21 | 60.00 | 33.3 | 59/4403 | 33.5 | 16.8 | 37.87 | 1.532 | 6.126 | 1000 (30/260) |
| A3 | 59.81 | 59.90 | 16.8 | 14/4447 | 33.4 | 8.1 | 49.13 | 2.554 | 9.906 | 1000 (7/284) |
| B3 | 59.76 | 60.00 | 16.8 | 18/4444 | 33.4 | 13.7 | 53.70 | 3.048 | 10.552 | 800 (12/193) |

A averaged 59.36 fps with 140/13241 late intervals (1.06%). B averaged 59.74 with
58/13327 (0.44%) and about 10% more scene pixels overall. A1 had nine consecutive-gap
pairs and three 50 ms stalls near 130–160 m. A3 had a pair at 1023 m. B had none.
B1 exceeded the 0.5% limit (0.61%). Background load varied substantially, so the
difference between these groups cannot be attributed entirely to Auto. B1 and B2
already started timed driving below 50%, while B3 retained full output throughout.

## Three more B runs

| Run | FPS | First 10 s | p99 ms | ≥25 ms | Max ms | CPU p95 ms | Scale | Scene MP | Output MP | Worst m |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| B4 | 59.01 | 59.80 | 33.3 | 70/4388 | 50.0 | 15.0 | 44.05 | 2.126 | 8.222 | 900 (12/207) |
| B5 | 59.91 | 60.00 | 16.8 | 7/4455 | 33.4 | 8.4 | 34.44 | 1.256 | 5.020 | 500 (6/212) |
| B6 | 59.72 | 57.91 | 16.8 | 20/4441 | 50.1 | 11.3 | 46.09 | 2.242 | 8.955 | 0 (20/217) |

B4 had 50 ms gaps at 791, 1011 and 1333 m and a pair at 1001 m. B6 had one
50 ms gap at 30 m. Across all six B runs, four passed the numeric thresholds.
Stable 60 fps remains unverified. Inspect frame cost around 500 m and 1000 m
before lowering the budget further. B5 shows the quality cost of sustained low scales.

## Detail check

Fixed camera at 820 m on Grinsbol with Sora, `cam=0,2.05,-4.7,0,0.6,2`.
Compare a central 1024 × 680 crop after 100 frames. Use fixed DPR values of 2,
1.12, 1.024 and 0.74, forcing reduced effects for the last three captures to match Auto.
The 56% step draws 20% more scene pixels than 51.2%. Road edges and posts remain
distinct in both. Gravel looks softer than native, especially at 37%.
Mean absolute luminance difference between adjacent pixels was 2.52 at 37%,
3.82 at 51.2%, 4.02 at 56% and 5.14 at native on a 0–255 scale. This measures local
contrast in one crop. It can include aliasing and does not establish temporal quality
of foliage or reflections in motion.
