# 9 · A sporting challenge beyond Hard

A strong driver should recognise progress and occasionally value third place. A high win rate in completed races alone cannot establish that Hard is too easy.

See [the paired style benchmark](01-rivals.md#measurements-for-elite) for the initial distribution by surface, and rerun it before comparing changes to difficulty.

## A · Measure before changing behaviour

- [ ] Start with five consecutive Hard championships in class 3. Record field seed, frozen build, stage conditions, pace and gaps per leg, mistakes, retirements, lead changes and final margins. Compare other drivers, classes, stock and improved builds. Use local playtest data with permission.
- [ ] Inspect DIFFICULTY_PACE and src/career/rivals.ts. Replay fixed inputs against identical seeded fields with and without adaptation. Quantify how much of a genuine gain is retained. Check 1's specialities separately. Document the evidence and decision to retain, tune or extend difficulty.
- [ ] Try realistic pre-race expectations, rival targets and podium sponsor goals with 3 and 4. A third place in a weak build can beat expectations even if the driver misses the win.

## B · Optional Elite prototype

- [ ] If the trials show room, add a selectable fast, consistent and predictable field with little margin for mistakes. Preserve the benefit of upgrades. Avoid a hidden last-leg catch-up. Keep existing modes available.
- [ ] Audit Difficulty, saved pace, result keys, trophies, repeat payouts, class unlocks, achievements, old clients and validation. Give the first Elite win a distinct trophy and exclusive cosmetic. Preserve existing completion awards. Keep Elite optional for the final.

## Prove it

Compare seeded distributions on several surfaces and human runs. Check overtakes remain possible and a faster time helps. Verify old races resume with their original difficulty, existing trophies survive and repeat awards settle once. Report observed margins and a recommendation before shipping balance changes.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
