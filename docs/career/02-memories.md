# 2 · A garage with memories

An old car should tell its own story even after the player changes class. Start with CarStats, recordRun and recordChampionship in src/career/achievements.ts, levels.ts, garageMenu.ts, career.ts and the career validation in src/account/protocol.ts.

## A · A truthful logbook

- [x] Own the shared finish facts on the dispatch board. Extract pure facts from existing standings before settlement clears progress. Agree a sample with 1 and 4. Keep old aggregate counters authoritative and record new facts once.
- [x] Open history from the car. Show purchase date when known, first car, first event and win, first win by class and difficulty, medals, distance, level, starts, victories, current and longest streak, unbeaten record, closest and widest win and biggest comeback. Define how a retirement ends a streak. Separate known finishes from unrecorded attempts.
- [x] Show earned prizes, spending on parts and highest power reached. Separate purchase, repairs, service, cosmetics and sponsor savings. Use actual paid amounts. Historical transaction lists can be truncated. Label partial totals and unknown dates honestly. Never infer an unbeaten streak from missing entries.
- [x] Keep model totals consistent with existing stats across sale and repurchase. Distinguish an ownership period from lifetime facts. Keep records after a sale for the finale.

### Slice A handoff

- Select a car in the garage and choose Car history beside Specifications and Workshop. Car, Results and Finances show the last purchase separately from model totals. Existing stats include outside runs as before. The ledger covers single stages and championships, excluding weekly payouts, achievements and resale. Earlier ambiguous upgrade receipts are grouped. An em dash marks missing evidence on old saves.
- `src/career/logbook.ts` produces transient finish facts from the entry and cumulative standings. Record them before clearing local progress. Retiring resets the model's current streak, with no extra classified finish or rival meeting. The last 32 attempt IDs guard replay across reloads. New races have an entry ID and old races fall back to their event and seed.
- `ledger.ts` and `src/account/logbook.ts` keep optional model summaries on format 5. The garage uses the actual configured power at commit. A sale keeps model history. Gaps, savings and streaks that predate recording cannot be reconstructed. Older clients may omit new details. Cross-device conflicts retain the existing whole-career sync semantics.
- `tests/logbook.test.ts` covers the ledger, power, two wins, retirement, loss, comeback, sale, repurchase, stale progress, legacy rows, size and validation. Checked all tabs and return in WebGPU with a synthetic older profile in Swedish and English, including 390 px layout. A WebGPU reload after a simulated interruption between the two finish writes preserved the prize, one win and seven meetings.

## B · Review decision

Keep the three history tabs directly in the garage. The extra Memories page, nickname, victory snapshots, marks and paint reward were removed after review. The logbook already records the wins. Keep the existing saved builds and level rewards independent of the history.

## Prove it

Check the selected car, all three tabs and focus on return. Use synthetic first-car, two-class, unbeaten, loss and comeback profiles. Check duplicate results, missing legacy fields, a sale and return and maximum-size saves. Compare every figure with a known ledger. Check both languages and narrow screens.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
