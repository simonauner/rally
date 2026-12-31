# 9 · A sporting challenge beyond Hard

A strong driver should recognise progress and occasionally value third place. A high win rate in completed races alone cannot establish that Hard is too easy.

See [the paired style benchmark](01-rivals.md#measurements-for-elite) for the initial distribution by surface, and rerun it before comparing changes to difficulty.

## A · Measure before changing behaviour

- [x] Start with five consecutive Hard championships in class 3. Record field seed, frozen build, stage conditions, pace and gaps per leg, mistakes, retirements, lead changes and final margins. Compare other drivers, classes, stock and improved builds. Use local playtest data with permission.
- [x] Inspect DIFFICULTY_PACE and src/career/rivals.ts. Replay fixed inputs against identical seeded fields with and without adaptation. Quantify how much of a genuine gain is retained. Check 1's specialities separately. Document the evidence and decision to retain, tune or extend difficulty.
- [x] Try realistic pre-race expectations, rival targets and podium sponsor goals with 3 and 4. A third place in a weak build can beat expectations even if the driver misses the win.

## B · Optional Elite prototype

- [x] If the trials show room, add a selectable fast, consistent and predictable field with little margin for mistakes. Preserve the benefit of upgrades. Avoid a hidden last-leg catch-up. Keep existing modes available.
- [x] Audit Difficulty, saved pace, result keys, trophies, repeat payouts, class unlocks, achievements, old clients and validation. Give the first Elite win a distinct trophy and exclusive cosmetic. Preserve existing completion awards. Keep Elite optional for the final.

## Prove it

Compare seeded distributions on several surfaces and human runs. Check overtakes remain possible and a faster time helps. Verify old races resume with their original difficulty, existing trophies survive and repeat awards settle once. Report observed margins and a recommendation before shipping balance changes.

See the [dispatch board](README.md) for shared contracts, checks and handoff.

## Slice A handoff

**Keep Hard unchanged. Trial a separate, fixed-pace Elite field in B.** The current pursuit can erase a real improvement, and sometimes changes the finishing order against the faster driver. A faster, consistent field set at entry would allow the player to keep every second gained. The evidence supports a trial. Setting its pace or changing existing modes needs consented human runs with retirements included.

### Five consecutive class 3 Hard starts

The stock Sora 2.0 Turbo won both rallies it completed. Counting retirements changes that from two wins in two finishes to two wins in five starts. The upgraded Sora won three of five. Neither field changed leader after the first classified stage in any attempt. A negative margin means seconds ahead of the fastest rival.

| Rally | Seed | Stock margin | Upgraded margin | Stock / upgraded excursions |
| --- | ---: | ---: | ---: | ---: |
| Skogsrallyt | 1364076727 | −39.35 | −59.21 | 4 / 4 |
| Tallmoklassikern | 821347078 | Retired SS1 | −87.98 | 2 / 4 |
| Myrkullarallyt | 2247144487 | Retired SS2 | Retired SS2 | 1 / 1 |
| Ljunghedsrallyt | 614249093 | Retired SS1 | Retired SS2 | 1 / 5 |
| Vinterrallyt | 3423425485 | −131.54 | −165.11 | 2 / 4 |

The upgrade combines stripped interior, intake, exhaust2, racecat2 and gravelslicks at level 1. Both builds stay in class 3. Across the two paired finishes the upgraded car saved 53.43 seconds and gained all 53.43 in margin. For those two events, both builds were already fast enough to reach the same pursuit floor. Removing adaptation increased the stock winning margins to 46.03 and 158.51 seconds.

The synthetic driver uses the Grinsbol speed profile at 240 Hz with a 0.88 multiplier adjusted for grip, mass and weather. Each stage starts repaired on its recommended tyre. An excursion starts over one metre beyond the road edge and ends on returning to the road. Five seconds stuck after launch or exceeding a time budget of one second per ten metres ends the attempt. Later stage samples are excluded. Only classified stock finishes update the next start list. Both builds face that list. These are isolated starts on the first five calendar routes with entry assumed. There is no unlock or repair-budget simulation. The driver knows the road geometry even in darkness, never resets and cannot choose to recover like a human.

### Paired Hard fields

The [style benchmark](01-rivals.md#measurements-for-elite) reproduced 68.6% wins without styles, 64.3% with styles and 99.6% after cutting player times by 3%. That test tracks each field's opening pace. The new comparison instead fixes each driver's pace independently of the opposition.

Each of the 18 routes uses 100 seeds, four classes and three synthetic driver profiles. A profile of 0.90 means 90% of the class and weather adjusted gold time, with triangular variation up to 3% and a 10% chance of losing 4–18 seconds on each stage. The class representatives are stock Ljung, Kaze, Sora and Hoshi Rally. The 21,600 tests reuse random draws across classes and profiles. They measure sensitivity, with no retirement model or human data. They cannot estimate the population's win rate.

| Sample | Starts | Wins | Wins without adaptation | Wins without styles | Wins after 3% time cut | Gain retained |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 21,600 | 14.4% | 16.9% | 15.5% | 33.0% | 87.8% |
| 0.90 | 7,200 | 42.1% | 49.6% | 45.3% | 86.6% | 63.2% |
| 0.95 | 7,200 | 1.2% | 1.2% | 1.3% | 12.1% | 98.5% |
| 0.99 | 7,200 | 0.0% | 0.0% | 0.0% | 0.2% | 100.0% |
| Snow majority | 6,000 | 9.5% | 12.0% | 11.0% | 28.7% | 87.4% |
| Gravel or mixed | 15,600 | 16.3% | 18.8% | 17.3% | 34.6% | 88.0% |

Win rates by class were 14.1%, 14.5%, 14.4% and 14.7%. Overall margin percentiles (5th, median, 95th) were −16.13, +58.81 and +278.36 seconds. At 0.90 they were −26.57, +3.55 and +49.94 seconds. The lead changed at least once in 33.2% of rallies and in 49.7% at 0.90.

Hard multiplies the route and tier pace by 0.94. When weather-normalised player pace beats the fastest raw rival pace, one or two of the fastest three may improve from the next stage. The pursuit floor is the opening base minus 0.015. Specialities still modify stage pace separately. The fixed comparison discards only those post-stage pace updates. The style comparison removes only styles. A last-stage gain always counts in full.

Gain retained is the sum of improvements in margin against the fastest rival divided by total seconds saved. Fixed fields retained 100%. With adaptation, 92 faster replays lost margin and 25 finished lower. These counts can overlap. In Vinterrallyt, class 3, seed 3790689556, profile 0.90, cutting 37.53 seconds moved the driver from second to third even as the gap shrank from 40.47 to 3.98 seconds. Early speed can wake up an additional challenger.

### A meaningful third

Before each run the trial ranked the driver's assumed pace against entry pace and stage specialities, adding expected mistake costs per stage (0.32 s steady, 3.20 s attack, 1.10 s otherwise). It targeted the next higher predicted rival, or the quickest one if favoured. Drivers beat their predicted position 14.4% of the time and their named target 26.5%. Among 11,605 forecasts outside the podium, 913 finished third. Try a position range and a named rival once there are comparable past runs in that build. The fixture knows the driver's profile in advance, so this is optimistic for newcomers.

On the two NORDVOLT winter routes, 43.2% of 2,400 runs met the podium condition and 163 were unexpected thirds. This checks sporting feasibility only. Contract, expiry and payout belong to 3. In Vinterrallyt, seed 4183680650, the stock class 3 Sora at 0.95 was forecast fourth behind Tova Turbihn. The existing final-stage cue from 4 identified Tova in third, 5.26 seconds ahead (0.96 s/km). The driver won that duel by 1.44 seconds and finished third.

### Reproduce

- Run `node --import tsx tools/rivalBalance.ts`, then `node --import tsx tools/elite.ts`. The latter prints the frozen builds, field IDs, traits, opening pace, stage versions, weather, light, tyres, excursions, times, pace relative to weather-adjusted class 1 gold, stage and cumulative gaps, leaders and distributions. `tools/eliteTrial.ts` holds the paired replay logic.
- `tools/eliteDrive.ts` generated `tools/eliteSeason.ndjson`. To resample the physics, run `node --import tsx tools/elite.ts --drive > tools/eliteSeason.ndjson`. This takes several minutes. Refresh after material physics changes. The report checks route, conditions and build identity.
- `npm run typecheck` and `node --import tsx tests/elite.test.ts` passed. The test compares production race results, fixed-field invariance and last-leg gains. No gameplay, save, trophy or payout changes.

## Slice B handoff

Elite is a selectable experiment on regular championships. Its starting multiplier is 0.90 against Hard's 0.94. Drivers keep their identities, specialities and seeded mistakes. Scatter is halved and mistakes cost 35% of their usual time. No stage responds to player pace. Forecasts, on-road times and classifications use the same fixed field. Existing modes are unchanged.

`node --import tsx tools/elite.ts` now also runs 21,600 paired Hard and Elite comparisons. These faster profiles use the same input model as A. Median gaps are against the best rival in seconds, with a negative sign for a player win.

| Profile | Majority | Starts | Hard wins | Elite wins | Elite median gap | Elite lead changes |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 0.90 | Gravel or mixed | 5,200 | 47.3% | 3.1% | +61.78 | 12.7% |
| 0.90 | Snow | 2,000 | 28.6% | 0.0% | +57.60 | 8.8% |
| 0.87 | Gravel or mixed | 5,200 | 89.3% | 33.9% | +12.94 | 31.9% |
| 0.87 | Snow | 2,000 | 86.7% | 5.8% | +20.34 | 25.6% |
| 0.85 | Gravel or mixed | 5,200 | 99.1% | 75.1% | −17.13 | 31.5% |
| 0.85 | Snow | 2,000 | 99.0% | 68.0% | −6.29 | 43.0% |

The original physics fixture's two paired finishes retained all 53.43 seconds gained with the upgrade. Stock winning margins fell from 39.35 to 16.06 seconds in Skogsrallyt and from 131.54 to 109.34 in Vinterrallyt. Keep Elite optional. The sharp drop at 0.87 on snow needs human trials on winter tyres before any further pace adjustment.

- `championship.ts`, `rivals.ts` and `settings.ts` freeze the mode at entry. The class picker explains the fixed pace. The cups and Masters final stay on the original three difficulties and default to Hard if the preference is Elite. Elite is never a qualification requirement.
- `protocol.ts` keeps `wonOn` and ordinary history difficulty values intact. Optional `eliteWins` stores distinct event and class keys, and an Elite history row has `elite: true`. The two logbook modules, ledger and logbook menu keep first Elite wins per class separate from legacy keys. Pre-Elite clients can validate the career but cannot display those trophies or resume a local Elite race.
- `deals.ts` and `achievements.ts` count a route once per class towards progression. A new difficulty can earn an offer. Hard-specific achievements still require Hard. Both modes pay the same purse, with the usual 30% repeat schedule applied independently. `menus.ts` adds a violet crown outside the standard trophy count. The first Elite victory unlocks violet rims for every car through `levels.ts` and `i18n.ts`. The entitlement follows the wins, so no additional grant or repeated payout is needed.
- `tests/elite.test.ts` covers old and new progress, forecasts, full retention of a five-second first-leg gain, passing opponents, sponsor and class counts, repeat rewards, logbooks, late-game achievements and qualification. Typecheck passed. WebGPU checks at 1280×720 and 390×844 covered the selector and crown. `?profil=elit` in `devProfiles.ts` gives a stock Kvarn with the first Elite win. Check Appearance → Rim colour in its workshop.
