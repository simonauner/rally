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

- [x] Prototype Majken Mittdiph on snow, Gunnar Grusvall's consistency, Tore Turbohm's speed and costly mistakes, Britta Brohms on technical roads and Heikki Hyppybakki in upper classes. Identify stage traits from data or curated tags.
- [x] Separate style, class, difficulty and existing pace adaptation. Keep mistakes plausible and preserve the advantage of a better drive or build. Expose measured distributions to 9 before retuning.

### Slice B handoff

The start list describes five specialities. New entries freeze each driver's style. Previously saved fields keep their original pace, error sequence and standings, including saves with opponent IDs but no styles. The stage forecast in `src/career/rivals.ts` is shared with the decider and split cues. It excludes random errors and weather. Neither the class multiplier, difficulty nor catch-up calculation was retuned.

- Majken's clean pace takes 1.5% less time on roads at least half snow by length. Britta gets the same advantage on roads with at least 5 radians of absolute heading change per kilometre of mapped centreline. That includes Grinsbol and both directions of Stor-Jangen. Heikki's 1% advantage applies only in classes 3 and 4.
- Gunnar has 0.5% natural variation instead of 1.2% and a 4% chance per stage of losing 4–12 seconds. Tore saves 1.2% on a clean run but has a 20% chance of losing 8–24 seconds. Other drivers retain the existing 10% chance of losing 4–18 seconds.
- `tests/rivalHistory.test.ts` checks the legacy times, stage traits, speciality conditions, spread, seeding and independence of other drivers and pace adaptation. Checked the entry list in a fresh Chrome session with WebGPU at 1280×720 and 390×844.

### Measurements for [Elite](09-elite.md)

Run `node --import tsx tools/rivalBalance.ts`. On Grinsbol, with identical base pace and dry conditions, 10,000 simulated times per style gave the following distribution in seconds.

| Style | 5th percentile | Median | 95th percentile |
| --- | ---: | ---: | ---: |
| Ordinary | 196.22 | 200.32 | 211.15 |
| Gunnar | 198.38 | 200.05 | 202.32 |
| Tore | 193.94 | 198.35 | 217.68 |
| Britta | 193.27 | 197.31 | 208.16 |

On snowy Åsjön the median moved from 228.36 to 224.94 seconds for Majken. Britta had no bonus there.

The paired test uses 18 rallies × 4 classes × 3 difficulties × 100 mixed seeds. For each race the synthetic player's time equals the weather-adjusted gold time multiplied by the field's base pace plus 0.006 inside that multiplier. The third run shortens every player time by 3%. Each row compares the same weather, drivers and seeds.

| Group | Fields | Wins without styles | Wins with styles | Wins with 3% faster player |
| --- | ---: | ---: | ---: | ---: |
| All | 21,600 | 68.6% | 64.3% | 99.6% |
| Snow majority | 6,000 | 68.5% | 61.8% | 99.9% |
| Gravel or mixed | 15,600 | 68.6% | 65.2% | 99.5% |
| Technical majority | 3,600 | 70.9% | 66.5% | 99.9% |

Majority means more than half the stages in a rally. The technical group overlaps the surface groups. No rally had an asphalt majority. These figures measure sensitivity near the front of a fresh field. They do not predict human win rates. Check the larger shift on snow and the frequency of close opponents in a longer career with real drivers before changing difficulty.

## Follow-up proposal · Rival cars before release

- [ ] Let one recurring driver introduce a fictional Swedish front-wheel-drive car. Try the naturally aspirated Vinge 20 S in class 1 and the longer, sloping-back Vinge 20 Turbo in class 2. Names and classes are provisional. A familiar driver returning with a turbo gives promotion a story.
- [ ] Keep guest entries separate from the playable catalogue. Identify them as private entries on the start list, without a price or unlock promise. Retain the entry through reload and avoid changing rivals' pace or random draws. Test that the car never appears in purchases, loans, collections or completion requirements.
- [ ] Once a playable car exists, reuse its identity and consider an invitation to test it before it reaches the dealer. Verify that old start lists still display correctly.

## Prove it

Test seeding, reload between legs, legacy saves, promotions, absences, ties, first meeting and rematch. Simulate many fields to check variety and fairness by surface. Confirm no standings change in a resumed old championship. A player should recognise a rival and explain why the next meeting matters.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
