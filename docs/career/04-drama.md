# 4 · Give the final stage stakes

The driver should know whether to protect a lead or chase a rival. Start from standings in src/career/rivals.ts and the stage and result views in src/career/menus.ts. Reuse the existing highlights.

## A · Before and after the decider

- [x] On the last stage preview show the nearest relevant opponents, time to gain or defend, remaining distance and required seconds per kilometre. Include the fight for a podium when the lead is far away. Round for display after comparing full times with the game's tie rule.
- [x] Example: trailing by 2.84 s over 5.2 km needs about 0.55 s/km. Compare a compatible class and stage-version personal best to a labelled estimate only if there is credible rival pace data. Never claim a guaranteed win or reveal a future result.
- [x] At the finish recognise a narrow victory, late lead change, biggest comeback, recovered seconds and personal closest finish. Reconstruct positions after each leg from cumulative times. Show one strong headline and leave detail on the existing results page. Pass facts to 2.

### Slice A handoff

- `src/career/drama.ts` builds the preview and reconstructs the finish from cumulative standings. `src/career/menus.ts` reads the frozen-class stage record, presents the two views and hands the finish to the logbook. `index.html` keeps the controls clear of the preview on narrow screens.
- The leader defends, second chases the win, third defends the podium and lower positions chase third. The target uses the opponent's current pace, the stage reference time and weather. It ignores the random final result. A win under one second earns a narrow-win headline. Closest wins are compared with previously tracked wins in the same model. Deficit erased counts time recovered up to the lead, excluding any surplus winning margin.
- `npm run typecheck` and `node --import tsx tests/drama.test.ts` passed. In Chrome with WebGPU, a synthetic Skogsrallyt save resumed 2.84 s down over 4.6 km (0.62 s/km). A scripted finish 0.38 s ahead showed a final-stage lead change, eighth to first and 7.00 s recovered. Checked Swedish and English, 1280×720 and 390×844 previews, keyboard, emulated touch and a simulated gamepad returning from tyre selection.
- Still to evaluate with drivers: the one-second threshold and how useful the estimate feels with changing conditions.

## B · During the stage

- [x] Investigate src/hud.ts and src/codriver.ts. Rival stage totals alone give no measured split. Prototype deterministic, clearly estimated split gaps or use real reference splits if available. Preserve final times and avoid changing the field to fit the messages.
- [x] Try a quiet optional indication of time gained, a lead change, a few tenths behind or holding pace. Add optional co-driver calls only with available matching audio and a clear gap between safety notes. Suppress stale calls.

### Slice B handoff

- `src/career/splitCue.ts`, `src/hud.ts`, `src/main.ts` and `src/settings.ts` show an estimated overall gap for five seconds at each intermediate split of a career decider. The driver can choose Off, HUD (default) or HUD and voice. The road board returns afterwards. The preview stays above the choices. Both the preview and timing projections use the stage-specific pace from 1B.
- The estimate adds previous stages to projected rival splits. Earlier starters use the road board's known stage totals. Later starters use expected pace and conditions, without sampling future mistakes. The time fraction follows a compatible record or falls back to equal distance. No rival result changes.
- `src/codriver.ts` uses the selected matching browser voice only when free. A separate note caller checks the next 2.5 seconds under acceleration. Active notes block the call, a new pace note preempts it and skipped updates are never queued. Voice may be rare on technical stages.
- `tests/drama.test.ts` checks profile fallback, weather, ties, projected lead and podium changes, expiry, reset, finish and safety gaps. Typecheck passed. A scripted split in a WebGPU run on Åsterud reverse showed an estimated 0.78 s lead, then restored the road board. A browser speech stub verified the default, opt-in, mute, busy queue and preemption. Human listening and driving feedback are still needed.

## Prove it

Cover leader, chaser, third place, exact tie, rounding near zero, missing record, incompatible record, first run, no distance, restart and older saves. Check cue timing on a busy stage. Ask a driver before the start what they need to do, then verify the headline against the actual result.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
