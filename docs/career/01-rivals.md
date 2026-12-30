# 1 · Rivals who remember you

Make the entry list worth reading. Today src/career/rivals.ts draws seven names per championship and makes repeatable times from a seed. Keep that reproducibility.

## A · A familiar face

- [x] Define stable opponent IDs separate from names, with a fallback for older active fields. Keep a small recurring group alongside newcomers. Let some move up with the player, miss events or change car. Avoid duplicate entrants. Freeze the field at entry.
- [x] Use 2's finish facts to keep bounded head-to-head wins, losses, ties, last event, gap and class. Count shared classified finishes once. Decide the treatment of retirements explicitly. Keep career history private.
- [x] Surface one meaningful previous encounter on the entry list and a rematch headline at the finish. Example: Majken won by 8.40 s last time, the player wins by 3.21 s today and now leads 4–3. Only mention results actually recorded.

### Slice A handoff

- `src/career/rivals.ts` draws two returning opponents from close previous contests when available, prioritises unfamiliar drivers for remaining places and rotates cars within the entered class. The seed retains its original pace sequence. Existing active drivers keep their data and match by name if an ID is absent.
- `championship.ts`, `menus.ts`, `rivalView.ts`, `src/tyreMenu.ts` and `index.html` expose the first-stage start list and follow its closest previous opponent through to the results. The list is optional. Before the first shared finish there is no rematch text.
- `src/account/rivalHistory.ts` validates summaries through the shared protocol. The shared logbook settlement counts each classified finish once. Retirements add no meeting. Gaps use unrounded totals, with ties tracked separately from wins and losses. No public leaderboard changes.
- Typecheck and `tests/rivalHistory.test.ts` passed, including 1,800 paired fields across all championships with identical first-leg times and pace. Verified entry, Back and a synthetic rematch result in Chrome with WebGPU in Swedish at 1280×720 and English at 390×844, using keyboard, pointer and emulated touch. A real gamepad and long-term human playtest remain open.
- In slice B evaluate whether two reserved places and the closest previous gap produce memorable rivalries over many events. Car assignments are descriptive in A. They do not change pace.

## B · Recognisable driving styles

- [ ] Prototype Majken Mittdiph on snow, Gunnar Grusvall's consistency, Tore Turbohm's speed and costly mistakes, Britta Brohms on technical roads and Heikki Hyppybakki in upper classes. Identify stage traits from data or curated tags.
- [ ] Separate style, class, difficulty and existing pace adaptation. Keep mistakes plausible and preserve the advantage of a better drive or build. Expose measured distributions to 9 before retuning.

## Prove it

Test seeding, reload between legs, legacy saves, promotions, absences, ties, first meeting and rematch. Simulate many fields to check variety and fairness by surface. Confirm no standings change in a resumed old championship. A player should recognise a rival and explain why the next meeting matters.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
