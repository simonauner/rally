# 2 · A garage with memories

An old car should tell its own story even after the player changes class. Start with CarStats, recordRun and recordChampionship in src/career/achievements.ts, levels.ts, garageMenu.ts, career.ts and the career validation in src/account/protocol.ts.

## A · A truthful logbook

- [x] Own the shared finish facts on the dispatch board. Extract pure facts from existing standings before settlement clears progress. Agree a sample with 1 and 4. Keep old aggregate counters authoritative and record new facts once.
- [x] Open history from the car. Show purchase date when known, first car, first event and win, first win by class and difficulty, medals, distance, level, starts, victories, current and longest streak, unbeaten record, closest and widest win and biggest comeback. Define how a retirement ends a streak. Separate known finishes from unrecorded attempts.
- [x] Show earned prizes, spending on parts and highest power reached. Separate purchase, repairs, service, cosmetics and sponsor savings. Use actual paid amounts. Historical transaction lists can be truncated. Label partial totals and unknown dates honestly. Never infer an unbeaten streak from missing entries.
- [x] Keep model totals consistent with existing stats across sale and repurchase. Distinguish an ownership period from lifetime facts. Keep records after a sale for the finale.

### Slice A handoff

- Open Performance in the workshop and choose Car history. Car, Results and Finances show the last purchase separately from model totals. Existing stats include outside runs as before. The ledger covers single stages and championships, excluding weekly payouts, achievements and resale. Earlier ambiguous upgrade receipts are grouped. An em dash marks missing evidence on old saves.
- `src/career/logbook.ts` produces transient finish facts from the entry and cumulative standings. Record them before clearing local progress. Retiring resets the model's current streak, with no extra classified finish or rival meeting. The last 32 attempt IDs guard replay across reloads. New races have an entry ID and old races fall back to their event and seed.
- `ledger.ts` and `src/account/logbook.ts` keep optional model summaries on format 5. The garage uses the actual configured power at commit. A sale keeps model history. Gaps, savings and streaks that predate recording cannot be reconstructed. Older clients may omit new details. Cross-device conflicts retain the existing whole-career sync semantics.
- `tests/logbook.test.ts` covers the ledger, power, two wins, retirement, loss, comeback, sale, repurchase, stale progress, legacy rows, size and validation. Checked all tabs and return in WebGPU with a synthetic older profile in Swedish and English, including 390 px layout. A WebGPU reload after a simulated interruption between the two finish writes preserved the prize, one win and seven meetings. Test long-term readability with a real driver before adding slice B.

## B · Personal touches

- [x] Support a bounded optional nickname independent of the model ID. Save a small number of milestone builds with paint, parts, wheels and decor. Preview past looks without fitting or purchasing anything. Handle renamed and retired parts.
- [x] Prototype window victory marks, a cockpit plaque, a jubilee emblem and a 25-win finish. Reuse levels and cosmetics. Respect works liveries, visibility, existing decals and player choice.

### Slice B handoff

- In the workshop open Car history, then Nickname or Memories. The optional name uses the existing 24-character text rules. Clear it to go back to the model name. The model key stays the same through sale and repurchase.
- `src/career/memories.ts` and `memoryMenu.ts` preview the first recorded win in each class. The four slots per model store parts frozen at entry and appearance at settlement, including sponsor names. Old results have no snapshots. The next win fills an empty slot. Model migrations carry the book along. Stable part IDs survive display name changes, discontinued parts still work while defined and the preview reports missing parts.
- `decor.ts` and `src/render/glassDecals.ts` share the existing window texture. The driver can opt into stars at one win, a brass plaque at five and a crest at ten. After five stars the glass shows one star and the total. At 25 wins road cars earn Victory blue metallic in the paint menu. Works and sponsor paint rules still apply. Existing wins count.
- `tests/logbook.test.ts` exercises names, unlocks, preview isolation, validation, migration and four populated slots per model. The isolated `?profil=minnen` profile has two winning builds and 25 titles on one car. Checked the menu, name edit, window marks with crew, plaque and preview in WebGPU in both languages and at phone width. Assess readability on more body shapes during playtesting.

## Prove it

Use synthetic first-car, two-class, unbeaten, loss and comeback profiles. Check duplicate results, missing legacy fields, a sale and return, nickname escaping and maximum-size saves. Compare every figure with a known ledger. Check both languages, long names and a car with existing sponsors. Follow model and decal checks for physical additions.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
