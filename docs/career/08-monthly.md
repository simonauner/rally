# 8 · A monthly cup built on weekly results

Keep the existing challenge, shared conditions and best valid run. Give players a reason to check standings before the fourth round. Start in src/career/weekly.ts, src/weeklyMenu.ts, src/account/protocol.ts and the Weekly Durable Object in sync/src/index.ts.

## A · Score an example month

- [x] Use four weekly rounds and count the best three. Propose the first four UTC Mondays starting in each calendar month as round starts. A fifth Monday keeps its normal weekly prize only. Show dates, including a round ending next month. Compare with continuous four-week seasons before freezing calendar IDs.
- [x] Define a placement points table, tied times, equal totals, missing rounds and eligibility for prizes. Test a missed week against four starts with one poor result. Show one dropped score and provisional totals. Example: second, first, third, final round pending.
- [x] Render a fixture with each round's car, stage, finish, points, next start and overall rivals. Keep a past standings view and ordinary weekly entry one action away.

## B · Authoritative standings and awards

- [ ] Aggregate verified results by account on the server. Establish how to read full standings across weekly objects, close rounds once and retry partial work. Never accept client-supplied places. Keep existing weather exclusions, releases, weekly rewards and UTC boundaries.
- [ ] Publish public driver names only. Handle renamed drivers, delayed sync, stale caches and offline views. Add a versioned response and test old clients. Keep history bounded per request.
- [ ] Award permanent trophies, dated numbered plaques, winner decor or a distinctive number colour. Coordinate with 3. Use a durable claim identity and reconcile interrupted delivery so neither weekly nor monthly awards duplicate or disappear.

## Prove it

Run server tests for four and five Mondays, year rollover, simultaneous submissions, ties, late runs, missed rounds, renamed accounts, failed finalisation and claims from two devices. Cross-check totals by hand. Verify a player can miss a week and still win.

See the [dispatch board](README.md) for shared contracts, checks and handoff.

## Slice A handoff

Open `?manad` on the dev server and select **Weekly challenge**. Use **Simulate final** to cycle between pending, first through fourth, or missed. **Previous month** shows the finished November example. **Weekly challenge** goes to the ordinary challenge. The example uses fictional times and drivers, reads no player results and grants no rewards. Production keeps the original weekly flow.

- `src/career/monthly.ts` proposes twelve calendar cups per year, each starting on its first UTC Monday. Weeks end at the next Monday at 00:00 UTC, exclusively. The calendar shows the last playable day. November 29, 2027 gets only a weekly prize. December 27 ends on January 3, 2028 at midnight.
- Calendar cups use 48 of the year's 52 or 53 Monday starts and give trophies a familiar month. Continuous four-week seasons use every week and complete about 13 seasons per year, with start dates drifting between months and years. Playtest whether the occasional week without cup points feels like a break or a gap before freezing IDs.
- The top ten receive 25, 18, 15, 12, 10, 8, 6, 4, 2 and 1 point. An exact tie on the weekly board shares the place and points, with the following places skipped. Keep only the best valid time per account per week. Missing rounds and places beyond tenth score zero. Keep the three best places, dropping the latest equal worst finish. Count back through those places for equal totals. A finish beats a missing result. Remaining ties share the place. Only final places 1–3 with three valid finishes qualify for proposed prizes.
- `src/career/monthlyExample.ts` uses each week's existing draw. In December, 18 + 25 + 15 gives 58 points against Alva's 61. Winning drops the 15 and gives 68. Second ties Alva on 61. Fourth and missing the round both leave 58. In November three wins give 75 despite a missed week.
- `src/weeklyMenu.ts` gates `src/monthlyMenu.ts` and `src/monthlyMenu.css` to the dev preview. Typecheck and `tests/monthly.test.ts` passed, including 96 calendar months, tie breaks, rollover, eligibility and missed rounds. Chrome WebGPU checks in Swedish and English covered keyboard and a simulated gamepad at 1280×720 and reduced-motion touch at 390×844, scoring changes, past standings, the rules and weekly entry. The preview left the career unchanged.

Server verification, live standings, season identity and awards remain in B.
