# 7 · Reasons to own different cars

Add optional competitions for unusual builds while keeping the main career open to a driver who loves a single car. Use 6's rules, 3's reward grants and src/career/carClass.ts, garage.ts and classChoice.ts.

## A · Two pilot cups

- [x] Build a Ljung one-make cup and a stock-car competition. Show eligible owned cars, explain each exclusion, allow a saved build or reversible factory preview and link to the selected model at the regular dealer. Never strip parts automatically. Freeze the selected specification through the event.
- [x] Define stock against the model's real factory specification including built-in works parts. Decide what counts as cosmetic. Grant a historic livery for the veteran exhibition with 3. Avoid requiring the exhibition to unlock ordinary cups.

## B · Complete the catalogue

- [ ] Add rear-wheel drive, turbocharged two-wheel drive, small cars limited by weight and power, older models and works cars. Derive drivetrain, induction, mass and power from the entered build. Use explicit model lists for age and works status. Check the Kvarn turbo conversion and class-crossing builds.
- [ ] Offer distinctive paint, rims, auxiliary lights, rally plates or period decor. Keep performance upgrades out of exclusive rewards. Show earned and available items, compatible cars and replay terms. Give completed players a collection view.
- [ ] Separate cup trophies and rewards from normal wins, invitation cadence and leaderboards. Do not require purchases to progress through regular classes.

## Prove it

Generate an eligibility matrix for every released model, stock and modified. Cover exact limits, a car with built-in parts, no eligible car, sale, reload, duplicate rewards and the return to a saved build. Check each event can be entered in production.

See the [dispatch board](README.md) for shared contracts, checks and handoff.

## Slice A handoff

- `cupDefs.ts`, `cups.ts` and `cupMenu.ts` use the rules from 6 and the normal seeded, two-stage progress in `championship.ts`. Ljungpokalen accepts any Ljung build and draws an all-Ljung field. Originalcupen compares every effective part and setting with that model's factory build, including works equipment. Appearance is unrestricted. A saved build or one-event factory setup leaves the garage unchanged. A missing model leads to the ordinary dealer and its free test drive.
- `menus.ts`, `main.ts`, `logbookMenu.ts`, `logbook.ts`, `party/menus.ts`, `account/cupResults.ts` and `account/protocol.ts` isolate starts, retirement, best time and best place from ordinary wins, invitations, room events and records. Optional repairs between stages still cost money. A repeat can improve either best independently. The car shown belongs to the fastest run.
- `heritage.ts`, `garageMenu.ts`, `menuParts.ts` and `i18n.ts` provide the cream, red and ochre historic Ljung livery. A main sponsor takes precedence. The first Ljung win grants it through 3's reward helper, and it survives selling the car. Reuse this event and entitlement for the veteran invitation in 3B. The first stock win pays 5,000 kr once, compared with 13,500 kr for the first easy class 1 championship win and 4,000 kr for its repeat.
- Typecheck and `tests/cups.test.ts` passed. The eligibility matrix passed for 18 development models and 15 released models with the same test bundled for production. It covers factory settings, modifications, saved and temporary builds, unavailable cars, reloads, replay, reward deduplication and repurchase.
- WebGPU checks at 1280×720 and 390×844 reached the first tyre choice with the Ljung profile. The class 2 profile showed the modified Kvarn's exclusion, the temporary stock choice and the direct dealer link to the missing Ljung. A WebGPU integration check with scripted finishes ran both cups through service and back to the career. It verified the historic livery on the Ljung in the workshop, 5,000 kr for the stock win, and unchanged garage equipment, driver stats and ordinary wins. Human driving and the cash prize versus actual repair bills still need playtesting.
