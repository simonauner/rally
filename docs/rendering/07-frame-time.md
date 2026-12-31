# Stable 60 fps while driving

Step 1 measured on one device. See the [baseline and priorities](07-baseline.md), [first-use stall fix](07-pipelines.md) [Retina Auto comparison](07-retina.md) and [WebGPU pass profile](07-passes.md).

Proposed implementation order. The first deliverable is a repeatable drive and a list of the worst 100 m sections. Use those results to choose the first rendering change. Stop adding complexity when the target holds. Leave loading, workers, other games, physics and graphics menus out of scope.

## What counts as stable

Use WebGPU in a foreground browser with normal presentation at 60 Hz. A refresh takes 16.67 ms. The animation clock measures delivery to the game, only a proxy for presentation. Check suspicious gaps against a browser trace. Do not apply these thresholds unchanged to variable refresh or uncapped runs.

Proposed acceptance criteria for Auto, per device and scenario, in each of three runs:

- From GO, at least 59 fps on average and p99 frame interval at most 18 ms. At most 0.5% of intervals may reach 25 ms. At 60 Hz a missed refresh usually takes about 33 ms.
- Flag every interval of 50 ms or more and every pair of consecutive intervals of 25 ms or more. A repeatable hitch at the same place or quality transition blocks sign-off even if the average passes.
- Report the first 10 seconds separately as well as in the total. Show the worst 100 m by missed refresh rate with its sample count. Keep long frames in the report even if Auto ignores them.
- Aim for about 13 ms GPU time in ordinary driving where measurable, leaving room for spray and heavier views. This is diagnostic. CPU and GPU overlap and the timestamp span includes submission gaps. Never add their times or treat missing samples as zero.
- Preserve road edges, obstacles, sight lines, HUD, car detail and near shadows. Reject visible tree popping, flickering foliage, jumping reflections or repeated sharpness changes. Compare the actual scene and output sizes alongside frame times.

## 1. Establish the baseline

Start with the existing M5 Pro reference at 1920 × 1080 and the previous 4608 × 2290 output where available. Prioritize a laptop with integrated graphics at 1080p for the second device. Record actual hardware, power mode, OS, browser, refresh rate, viewport, DPR, commit and selected GPU. Mark untested devices explicitly.

1. Run `npm run dev` and open `/?autopilot=steady&perflogs&etapp=Grinsbol&car=Sora&ljus=day&vader=clear`. Keep the chase camera, physics, HUD and normal effects active. Verify the selected car, weather and stage. Keep F1 closed. Pause to flush, then run `node tools/perfLogs.mjs`.
2. Repeat with rain at night, then fog at night. Add a winter stage in snowfall and a stretch with open water or long sight lines. Record the exact routes and parameters with the first results. Use the same distance per scenario, at least 60 seconds of driving. Reject diverging runs such as a crash in only one variant. Include a complete stage in final validation.
3. Extend `tools/perfLogs.mjs` to report the criteria above, CPU phases, draw calls, triangles, passes, scale distribution and transitions. Use existing columns in `src/perfLog.ts`. Add internal scene dimensions and effect tier if needed. Test with synthetic 60 Hz logs containing missed frames, pauses and missing GPU samples. Exclude menus, pauses, background tabs and countdown. Reject logs without timed driving.
4. Alternate baseline and candidate three times each on the same device. For renderer changes lock the same resolution and effects first, then verify Auto with identical saved pixel budgets. Test first-use Auto separately with an isolated browser profile. Never clear a player's saves. Compare the same 100 m sections. Confirm improvements exceed run-to-run variation or reduce repeatable hitches. If capped at 60 in both, compare retained detail and use a separate instrumented drive for GPU headroom.

Record one row per run with scenario, device, version, settings, scene/output pixels, average fps, p95/p99 ms, count and share ≥25 ms, longest gap, worst section, CPU p95, GPU sample count and sampled times. Link visual observations to metres.

## 2. Choose the first change from the slow sections

| Observation | Experiment | Decision |
| --- | --- | --- |
| Slow first seconds on large displays, steady later | Compare current Auto with initial scene budgets of 2.1 and 3 million pixels | Keep the sharpest start that reduces misses without slowing recovery |
| Lower scene resolution helps throughout | Isolate full-screen passes and secondary effects, then test earlier effect reductions | Prefer the variant retaining more road detail at equal delivery |
| Lower resolution barely helps, render CPU or triangles spike in forests | Test distant tree detail and submission counts at fixed resolution | Keep only if frame pacing improves without visible transitions |
| Spikes recur on shadow, reflection or quality updates | Log update flags and buffer resizes, stagger coincident work | Verify long frames disappear in turns and side views |
| GPU has room and callback delay, physics or HUD dominates | Trace a slow section and isolate main-thread work | Avoid further resolution cuts. Report non-rendering causes separately |

Use `?effekter` with a parked car only to isolate costs. [Earlier timing](03-upscaling.md) showed why those savings cannot predict driving fps. Check the [rejected experiments](README.md#tried-and-thrown-away) before trying a new rendering path.

## 3. Implement independent changes

### Auto and secondary effects

- In `src/resolution.ts`, reuse the scale ladder and remembered pixels. Apply a first-use budget only to Auto without a valid saved value. Allow recovery up to one scene pixel per CSS pixel. Check actual scene pixels after rounding on the ladder. A 50% scene can still leave a full-size canvas.
- Test one intermediate tier before the current 51.2% threshold. Use the existing occlusion scale and shaft sample controls in `src/render/realLook.ts` first. Change one control per experiment. Profile full-size passes in `gathered.ts` and the final composite if output resolution dominates.
- Let a single controller choose the next change. Give each change a full settled window, retain cooldown and undo ineffective cuts. Under sustained misses with little GPU pressure, investigate CPU work. Avoid rebuilding pipelines or reallocating targets repeatedly at a threshold.
- Preserve manual resolutions, fixed DPR, Lite defaults and menu isolation. Extend the Auto cases in `tests/resolution.test.ts` for first use, remembered profiles, absent timestamps, isolated stalls, oscillation and recovery. Run `node --import tsx tests/resolution.test.ts` for these changes.

### Forest and visibility

The previous forest reduction caused visible popping and was reverted. Keep the current switching distances and geometry while profiling material cost and overdraw. Defer the following experiments until that work justifies them.

- Start in `src/render/tiles.ts` and `src/render/trees.ts`. Measure the current 105 m switch to reduced indices and 85 m return. Test a nearer pair with the same dead band, then a cheaper distant index buffer independently. Keep conservative bounds and consistent geometry across passes.
- Compare dense forest, long bends, crests and a reverse run. Check skyline, wind, shadows, headlights and reflection views. Track submissions as well as triangles. Previous smaller tiles increased draw calls substantially.
- Only if trees still dominate, prototype one distant stand with impostors or conservative terrain occlusion behind a development flag. Require a measured gain before expanding it. Defer GPU-driven culling until submission or visibility costs justify it.

### Frame spikes

- In `src/main.ts` and `src/render/lighting.ts`, correlate slow frames with cascade refreshes, reflection faces, fog shadows and effect changes. Inspect the preceding frame too. Reuse existing deferral rules and retain motion limits. Avoid a blanket reduction in reflection rate.
- Compare before and after at the same bend under braking, quick steering and a side camera. Check that deferred work does not bunch up on the next frame. Validate sustained rain and night driving separately.

## 4. Ship criteria

Run `npm run typecheck` and inspect each visual change in motion with WebGPU. For significant rendering changes add the standard Sora comparison to [iterations](../iterations.md). Repeat the matrix on the combined build. Report passing and failing devices separately, with remaining hotspots and quality tradeoffs. If targets already hold on one device, do not reduce its quality to improve another device's result.
