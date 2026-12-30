# Driving baseline, 30 December 2026

[Plan](07-frame-time.md) · [All runs and counters](07-baseline.csv)

## Method

Base revision `fd7b792` with the steady test driver and measurement tools. No renderer changes.
Apple M5 Pro (20 GPU cores), macOS 27.2.1, AC power, Chrome 159.0.8154.113 in headless mode,
WebGPU on Metal. The visible page received animation callbacks at 60 Hz. These are intervals
between callbacks, not hardware presentation timestamps. A second device, mobile, live input
and a complete stage remain untested.

Three rounds of six sequential drives. Each used a fresh browser context with no saved Auto
pixel budget, a stock Sora 2.0 Turbo, recommended tyres, chase camera, normal HUD and no F1.
The initial Hoshi pilot stopped near 1099 m and was discarded. The steady driver keeps the
same steering profile but brakes earlier and takes corners more slowly than the default Sora
driver. It does not change tyre grip or game physics.

Keep every timed interval from the start line (about 20 m) to just before 1700 m, including
the first ten seconds. Exclude menus, countdown and pauses. The window stays at 1920 × 1080,
DPR 1, except for Large (2304 × 1145, DPR 2, output 4608 × 2290). Auto chooses the internal
scene scale. Large is the only scenario where it changed during timed driving.

The first round used a separate Chrome launch and a pilot version of the runner with the
same inputs and log cutoff. Rounds two and three shared another Chrome launch. Two separate
diagnostic traces between rounds one and two are excluded. Browser contexts isolate game
storage but do not reset OS or GPU caches. The order was fixed. No controlled cold-cache
comparison was made.

## Findings

| Drive | Mean fps by round | Intervals ≥25 ms by round | Worst interval in round 1 |
| --- | --- | --- | ---: |
| Grinsbol, clear day | 59.84 / 60 / 60 | 1 / 0 / 0 | 216.7 ms |
| Grinsbol, clear day, Large | 59.73 / 59.94 / 59.79 | 20 / 5 / 15 | 33.4 ms |
| Grinsbol, rain at night | 59.04 / 60 / 60 | 2 / 0 / 0 | 983.2 ms |
| Grinsbol, fog at night | 59.07 / 60 / 60 | 3 / 0 / 0 | 500.1 ms |
| Åsjön, snowfall | 59.22 / 60 / 60 | 6 / 0 / 0 | 233.4 ms |
| Stor-Jangen, clear day | 59.77 / 60 / 60 | 2 / 0 / 0 | 150 ms |

All 18 drives (77,269 intervals) reached p99 of 16.8 ms. CPU p95 ranged from 4.6 to 7.3 ms and physics p95 from 0.4 to 0.6 ms. All ten repeat drives at 1080p had zero intervals ≥25 ms.

Check both the tail and individual stalls. A single second-long interruption in a drive of
over 4000 frames barely moves p99. CPU figures cover callback work. The GPU timestamp span
includes submission gaps and Auto samples selectively, so missing values are left blank.

### Repeated losses on the large display

All three drives began timed driving at 80% per axis (6.75 million scene pixels) and dropped
to 64% (4.32 million) after 8.65, 8.60 and 24.33 seconds. All three missed refreshes around
165–175 m. Of 40 intervals ≥25 ms, 36 were logged at 80%, one immediately after switching
and three at 64% around 900–950 m in the first round. Scale is recorded at the end of the
interval. The two scales cover different parts of the road, so this is not a fixed-scale A/B test.
The output canvas retained its full 10.55 million pixels.

### Isolated long gaps at 1080p

The first round lost 216.7 ms near 1503 m in daylight and 266.6 ms near 1504 m in rain.
Rain also lost 983.2 ms near 51 m. Fog had two consecutive long gaps around 91 m and
another at 1529 m. Snow had five gaps ≥50 ms around 996–1012 m and one near 859 m.
Stor-Jangen had two near 1055 and 1273 m. No matching main-thread long task was recorded
for the daylight or rain stalls.

Two diagnostic Chrome traces marked WebGPU pipeline creation and matched the marks to the
driving log. A Lambert pipeline was requested near 1501 m by day and two Toon pipelines
around 49–50 m in rain. Both traces ran smoothly there. This is a lead for investigating
first use. It does not establish that compilation blocked the GPU on the earlier drives.

## Next experiments in order

1. **Target first-use stalls.** Trace pipeline requests and GPU work together on a fresh
   graphics cache and a repeat drive. Include night rain at 50 m, snow at 1 km and daylight
   at 1.5 km. If confirmed, prepare only the affected material variants before they come
   into view, using the actual render targets and pass configuration. Verify that this removes
   the stall without moving it into another timed frame. Avoid a full-scene compile.
2. **Test a smaller initial Auto budget on large displays.** Compare current Auto against
   a 4.3 million pixel starting budget, which maps to the 64% step with the existing 5%
   tolerance. Preserve the saved budget, manual scale and later recovery. Test through 500 m
   and check that recovery does not trigger another drop. Compare the same stretch locked
   at 80% and 64% before changing thresholds. No evidence here requires a universal 2 MP cap.
3. **Keep the current forest and effects for now.** Even the 700–800 m section with about
   3.75 million triangles per frame held 60 fps in all three Large drives. Repeat on a
   slower laptop before spending visual quality on distant trees or lowering shadows.
   Capture independent GPU samples on that device before deciding whether geometry,
   full-screen shading or submission time limits sustained performance.

## Repeat

Run `npm run dev` on port 5173. With Chrome and the optional Playwright package available
to Node, run `node tools/perfDrives.mjs` for one round, or pass scenario names in order
(`day large rain fog snow lake`). Each drive uses a separate context. To drive manually
with the same setup, open `/?autopilot=steady&perflogs&etapp=Grinsbol&car=Sora&ljus=day&vader=clear`
and accept the recommended tyres. Pause past 1700 m. Summarize the newest run with
`node tools/perfLogs.mjs --until=1700`. Add `--json` for per-phase and event detail.
