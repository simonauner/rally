# 2 · A garage with memories

An old car should tell its own story even after the player changes class. Start with CarStats, recordRun and recordChampionship in src/career/achievements.ts, levels.ts, garageMenu.ts, career.ts and the career validation in src/account/protocol.ts.

## A · A truthful logbook

- [ ] Own the shared finish facts on the dispatch board. Extract pure facts from existing standings before settlement clears progress. Agree a sample with 1 and 4. Keep old aggregate counters authoritative and record new facts once.
- [ ] Open history from the car. Show purchase date when known, first car, first event and win, first win by class and difficulty, medals, distance, level, starts, victories, current and longest streak, unbeaten record, closest and widest win and biggest comeback. Define how a retirement ends a streak. Separate known finishes from unrecorded attempts.
- [ ] Show earned prizes, spending on parts and highest power reached. Separate purchase, repairs, service, cosmetics and sponsor savings. Use actual paid amounts. Historical transaction lists can be truncated. Label partial totals and unknown dates honestly. Never infer an unbeaten streak from missing entries.
- [ ] Keep model totals consistent with existing stats across sale and repurchase. Distinguish an ownership period from lifetime facts. Keep records after a sale for the finale.

## B · Personal touches

- [ ] Support a bounded optional nickname independent of the model ID. Save a small number of milestone builds with paint, parts, wheels and decor. Preview past looks without fitting or purchasing anything. Handle renamed and retired parts.
- [ ] Prototype window victory marks, a cockpit plaque, a jubilee emblem and a 25-win finish. Reuse levels and cosmetics. Respect works liveries, visibility, existing decals and player choice.

## Prove it

Use synthetic first-car, two-class, unbeaten, loss and comeback profiles. Check duplicate results, missing legacy fields, a sale and return, nickname escaping and maximum-size saves. Compare every figure with a known ledger. Check both languages, long names and a car with existing sponsors. Follow model and decal checks for physical additions.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
