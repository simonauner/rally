# A career worth coming back to

A driver should remember a close finish, recognise a rival, miss an old car and know what the next one feels like before saving for it. Keep the route through the classes free. A player can keep building a starter car, return to a lower class to finance a new build, or chase trophies after the final.

This is the dispatch board. A checked box means slice A is integrated. Slice B has its own checklist in each brief. Give an agent one linked brief and a slice letter. Each slice should leave a playable game. Mark the slice here when integrated and record the checks and any remaining work in its brief. Numbers identify the original ideas, not their order of delivery.

Wave 1 also has slice B integrated across all four briefs. See each handoff for factory specifications, final-stage estimates, direct garage history and rival styles. The remaining playtests are listed there.

Wave 2 slice B covers event rules and Special events, where invitations and factory tests appear above cups and prizes. The purchase stays at the dealer after review. The optional early long-stage preview from the calendar study remains a separate experiment.

Wave 3 slices A and B are integrated. The monthly cup uses verified weekly times. Elite is optional in regular championships. The first Masters victory plays a skippable ending before the results. To review on the dev server, use these isolated examples.

| Address query | Where to look |
|---|---|
| `?manad` | Weekly challenge opens a simulated monthly table. Omit the query for the server board under Weekly challenge → Monthly cup. |
| `?profil=elit` | The first Elite win, its trophy and the violet rim colour. |
| `?profil=15-segrar` | Special events → Masters Final shows the remaining requirements. |
| `?profil=allt` | Enter the Masters Final with a qualified driver. |
| `?profil=mastare` | Preview the ending immediately with example results and a still of the winning car. |

| Wave | Brief | First playable result | Integration dependency |
|---|---|---|---|
| 1 | [5A · Dealer test drives](05a-test-drives.md) | [x] Try an unaffordable car and return to it | Independent, start here |
| 1 | [4 · Championship drama](04-drama.md) | [x] Know what the final stage will take | Independent |
| 1 | [2 · Car history](02-memories.md) | [x] Open a car's history | Owns shared finish facts |
| 1 | [1 · Returning rivals](01-rivals.md) | [x] Meet a previous opponent again | Agree finish facts with 2 |
| 2 | [3 · Invitations](03-invitations.md) | [x] Earn a factory test | 5A for loan cars, 2 for settlement |
| 2 | [5B · Buying a car](05b-purchase.md) | [x] See the price and balance before buying | Integrate after 5A |
| 2 | [6 · Championship character](06-championships.md) | [x] Recognise a rally from its entry and rules | Owns event rules |
| 2 | [7 · Special cups](07-cups.md) | [x] Find a use for an overlooked car | 6 for rules, 3 for shared rewards |
| 3 | [8 · Monthly cup](08-monthly.md) | [x] Follow four weekly rounds together | Independent server track |
| 3 | [9 · Elite](09-elite.md) | [x] Measure the challenge on Hard | 1 and 4 before tuning |
| 3 | [10 · Masters final](10-final.md) | [x] Win the Masters Trophy | 2, 1, 6, 4 and 3's reward handling |

## Handoff between agents

- First assignments can run in separate worktrees. Give 5A the dealer and test-track route, 4 the pre-stage and results views, 2 the history reader and settlement hook, 1 the field generator and matchup model. Start 1 with test fixtures. Let one integrator land each change to shared menu dispatch, save validation and settlement in sequence. Rebase before connecting the next feature.
- Example assignment: “Implement 5A slice A from docs/career/05a-test-drives.md. Read docs/career/README.md and AGENTS.md first. Verify both dealer entry paths, record evidence in the brief, commit locally and leave publication to the integrator.” Use the same pattern for any slice.
- Keep feature logic in small modules beside the relevant code. Coordinate changes to `src/career/menus.ts`, `src/main.ts` and `src/account/protocol.ts`. Avoid parallel rewrites. The owners below define shared inputs before consumers integrate. Others can test with synthetic fixtures alone.
- Finish facts (2): derive once before progress is cleared from the frozen entry, stages, standings and settled finances. Include a stable attempt identity, event kind and ID, class, difficulty, model, build, distance, times, positions, signed margins, opponent IDs, costs and awards. Feed 1, 3, 4 and 10. Only persist bounded summaries each needs. A repeat entry gets a new identity. A reload of the same result cannot award twice.
- Event rules (6): define a default-compatible description of route, conditions, eligibility, service stops and scoring. Freeze at entry. Share with 3, 7 and 10. Separate regular wins from special results. Preserve current in-progress races across releases. Loan cars (5A) supply isolated factory specifications. A timed invitation (3) adds its own result handling.
- Rewards (3): key grants by source and occurrence. Settle cash, ownership and claim together. Use existing cosmetic and sponsor systems, with explicit handling for already-owned items and incompatible cars. Monthly results (8) need their own server authority. Offline career play must keep working.

## Shared acceptance checks

- Read the current rules in code. The baseline uses five distinct wins for the next dealer class, separate competition classes for builds and nine short wins to open the first long rallies with today's calendar. Preserve early entry by build. [Reward flow](../reward-flow.md) is historical context.
- Preserve old saves with missing fields. Validate and bound all new data against the career size limit. Test old and new clients, reload, duplicate settlement, offline play and reconnection. Account sync replaces the career as a whole. Active championships are browser-local. Never promise cross-device resume implicitly.
- Use fictional names and synthetic profiles. Keep UI in Swedish and English, stable IDs in storage and English in the repo. Follow AGENTS.md for checks, including sync checks on shared protocol changes. Inspect UI with WebGPU, keyboard, controller and touch at 1280×720 and narrow mobile widths. Verify Back, focus, interruption and reduced motion where applicable.
- No new currencies, loot boxes, daily chores, missed-day penalties, required collection purchases or fees for experimenting. Keep prompts contextual and dismissible. The permanent goal beside the balance was rejected in the [backlog](../backlog.md). Keep saving progress at the dealer.
- Amounts, cadence, thresholds, times and opponent traits below are playtest proposals. Measure against existing payouts and real runs before adopting them. Keep ordinary progression available throughout. Each slice's handoff should list changed files, tests, observed player experience and open balance decisions.

## End-to-end playtest

Start without a car, compare two starters on track, buy one, save two builds and win across classes. Lose to a familiar rival, return to the older build, finance changes and win the rematch. Unlock class 4 with too little cash, try a works car, earn a timed factory invitation and save for the car. Run a long rally and a one-make cup, miss one weekly round, finish the final, then return to the original car. Check which moments the driver recalls and what they want to do next without prompting.
