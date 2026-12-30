# 8 · A monthly cup built on weekly results

Keep the existing challenge, shared conditions and best valid run. Give players a reason to check standings before the fourth round. Start in src/career/weekly.ts, src/weeklyMenu.ts, src/account/protocol.ts and the Weekly Durable Object in sync/src/index.ts.

## A · Score an example month

- [ ] Use four weekly rounds and count the best three. Propose the first four UTC Mondays starting in each calendar month as round starts. A fifth Monday keeps its normal weekly prize only. Show dates, including a round ending next month. Compare with continuous four-week seasons before freezing calendar IDs.
- [ ] Define a placement points table, tied times, equal totals, missing rounds and eligibility for prizes. Test a missed week against four starts with one poor result. Show one dropped score and provisional totals. Example: second, first, third, final round pending.
- [ ] Render a fixture with each round's car, stage, finish, points, next start and overall rivals. Keep a past standings view and ordinary weekly entry one action away.

## B · Authoritative standings and awards

- [ ] Aggregate verified results by account on the server. Establish how to read full standings across weekly objects, close rounds once and retry partial work. Never accept client-supplied places. Keep existing weather exclusions, releases, weekly rewards and UTC boundaries.
- [ ] Publish public driver names only. Handle renamed drivers, delayed sync, stale caches and offline views. Add a versioned response and test old clients. Keep history bounded per request.
- [ ] Award permanent trophies, dated numbered plaques, winner decor or a distinctive number colour. Coordinate with 3. Use a durable claim identity and reconcile interrupted delivery so neither weekly nor monthly awards duplicate or disappear.

## Prove it

Run server tests for four and five Mondays, year rollover, simultaneous submissions, ties, late runs, missed rounds, renamed accounts, failed finalisation and claims from two devices. Cross-check totals by hand. Verify a player can miss a week and still win.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
