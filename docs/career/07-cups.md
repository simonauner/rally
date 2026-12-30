# 7 · Reasons to own different cars

Add optional competitions for unusual builds while keeping the main career open to a driver who loves a single car. Use 6's rules, 3's reward grants and src/career/carClass.ts, garage.ts and classChoice.ts.

## A · Two pilot cups

- [x] Build a Ljung one-make cup and a stock-car competition. Show eligible owned cars, explain each exclusion, allow a saved build or reversible factory preview and link to the selected model at the regular dealer. Never strip parts automatically. Freeze the selected specification through the event.
- [x] Define stock against the model's real factory specification including built-in works parts. Decide what counts as cosmetic. Grant a historic livery for the veteran exhibition with 3. Avoid requiring the exhibition to unlock ordinary cups.

## B · Complete the catalogue

- [x] Add rear-wheel drive, turbocharged two-wheel drive, small cars limited by weight and power, older models and works cars. Derive drivetrain, induction, mass and power from the entered build. Use explicit model lists for age and works status. Check the Kvarn turbo conversion and class-crossing builds.
- [x] Offer distinctive paint, rims, auxiliary lights, rally plates or period decor. Keep performance upgrades out of exclusive rewards. Show earned and available items, compatible cars and replay terms. Give completed players a collection view.
- [x] Separate cup trophies and rewards from normal wins, invitation cadence and leaderboards. Do not require purchases to progress through regular classes.

## Prove it

Generate an eligibility matrix for every released model, stock and modified. Cover exact limits, a car with built-in parts, no eligible car, sale, reload, duplicate rewards and the return to a saved build. Check each event can be entered in production.

See the [dispatch board](README.md) for shared contracts, checks and handoff.

## Slice A handoff

- `cupDefs.ts`, `cups.ts` and `cupMenu.ts` use the rules from 6 and the normal seeded, two-stage progress in `championship.ts`. Ljungpokalen accepts any Ljung build and draws an all-Ljung field. Originalcupen compares every effective part and setting with that model's factory build, including works equipment. Appearance is unrestricted. A saved build or one-event factory setup leaves the garage unchanged. A missing model leads to the ordinary dealer and its free test drive.
- `menus.ts`, `main.ts`, `logbookMenu.ts`, `logbook.ts`, `party/menus.ts`, `account/cupResults.ts` and `account/protocol.ts` isolate starts, retirement, best time and best place from ordinary wins, invitations, room events and records. Optional repairs between stages still cost money. A repeat can improve either best independently. The car shown belongs to the fastest run.
- `heritage.ts`, `garageMenu.ts`, `menuParts.ts` and `i18n.ts` provide the cream, red and ochre historic Ljung livery. A main sponsor takes precedence. The first Ljung win grants it through 3's reward helper, and it survives selling the car. Reuse this event and entitlement for the veteran invitation in 3B. The first stock win pays 5,000 kr once, compared with 13,500 kr for the first easy class 1 championship win and 4,000 kr for its repeat.
- Typecheck and `tests/cups.test.ts` passed. The eligibility matrix passed for 18 development models and 15 released models with the same test bundled for production. It covers factory settings, modifications, saved and temporary builds, unavailable cars, reloads, replay, reward deduplication and repurchase.
- WebGPU checks at 1280×720 and 390×844 reached the first tyre choice with the Ljung profile. The class 2 profile showed the modified Kvarn's exclusion, the temporary stock choice and the direct dealer link to the missing Ljung. A WebGPU integration check with scripted finishes ran both cups through service and back to the career. It verified the historic livery on the Ljung in the workshop, 5,000 kr for the stock win, and unchanged garage equipment, driver stats and ordinary wins. Human driving and the cash prize versus actual repair bills still need playtesting.

## Slice B handoff

The seven public cups share a prize collection. Midnight Chase first appears through an active invitation from 3B. Its first win unlocks replays in the Cups row of Special events. A decline or expiry blocks entry and payout before that win. Opening a prize in the collection goes to the eligible garage builds.

| Cup | Entry and format | First win |
| --- | --- | --- |
| Ljung Cup | Ljung 1600 S, any build | Historic Ljung livery |
| Stock Cup | Any factory setup | 5,000 kr |
| Rear-drive Cup | Rear-wheel drive on snow, service after stage two of four | Drift orange road paint |
| Turbo Cup | Two driven wheels with turbo, fastest final stage earns five seconds | Turbo red rims |
| Lightweight Cup | No more than 1,000 kg and 130 hp, two-stage sprint | Mint green rims |
| Vintage Cup | Five selected older road models, rain and wet roads | Rally ochre road paint |
| Works Masters | Works rally cars, two long stages without service | Ice blue rims |
| Midnight Chase | Two driven wheels, three night stages without service | 45,000 kr |

- `cupDefs.ts` holds the routes and explicit vintage and works lists. Check those lists when releasing a new model. The competition class still uses the garage class calculation. Lightweight eligibility uses the entered settings and whole kg and hp shown at entry. The limits admit the factory Ljung, Corbeau and Nami. Recheck them after human playtests. The turbo kit on a Kvarn 240 GL qualifies even when the class changes.
- `cups.ts`, `cupMenu.ts`, `menus.ts`, `i18n.ts` and `account/cupResults.ts` use the shared service, weather, lighting and scoring rules from 6B. The Turbo Cup best time includes the final stage bonus. Competitors and dealer suggestions use eligible models. `cupPrizes.ts`, `career.ts` and `levels.ts` expose claimed colours on current and future compatible cars without changing performance or consuming a free dealer paint. All rim colours also fit works cars.
- `tests/cups.test.ts` prints the eligibility matrix for every model and both factory and modified builds. It passed for all 18 development models and 15 production models (esbuild with `import.meta.env.PROD` true), including boundaries, conversion, frozen reloads, blocked entry, duplicate payouts, post-sale cosmetic access and all eight event routes. Typecheck and the invitation tests passed. WebGPU checks at 1280×720 and 390×844 covered the public catalogue, prize collection and the modified Kvarn entering the Turbo Cup while a naturally aspirated Kaze was excluded. Driving balance and human feedback on the prize mix remain open.
