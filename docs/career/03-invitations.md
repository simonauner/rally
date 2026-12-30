# 3 · Occasional invitations

Create a reason to do one more run after a result. Read src/career/deals.ts, sponsors.ts, weekly.ts, championship.ts and docs/sponsors.md. Keep ordinary sponsor negotiations intact.

## A · A factory calls

- [x] Prototype the first class 4 unlock. A driver without enough cash gets a Brenner works test on a Värmland stage. Beat the test driver to earn an exclusive invitation. Another template offers a Hoshi test on Grinsbol under 2:44.00 for 15,000 kr and an exclusive rim colour. Calibrate targets with the actual car and conditions.
- [x] Use 5A's factory loan specification. Freeze the car, stage version, weather and target. State the retry terms and rewards before entry. Return to the offer or dealer. Keep separate from ordinary records and class wins.
- [x] Store offer ID, trigger, eligibility, remaining opportunities, acceptance, outcome and claim. Make the same offer survive reload and time away. Show it after results without covering unlocks. Allow later review, refusal and return to normal play.
- [x] Own a reusable reward grant for special events. Apply it once with settlement. Handle existing rims or paints gracefully. Keep ordinary payouts and sponsor bonuses from multiplying special rewards.

### Slice A handoff

- `src/career/invitations.ts` offers the Brenner works test on Tollesrud when class 4 opens and the driver cannot afford that car. An older career is checked once on its first eligible visit. Spending money later never triggers another check. The invitation remains even if the balance or garage changes. Use `?profil=15-segrar` and choose Factory test. The next test is a Hoshi on Grinsbol, earned by beating the Brenner time. Drivers may also wait or permanently decline.
- Each versioned offer ID fixes a template with the factory car, clear weather, gravel tyres, target and prize. Store the road version and check it again on entry and settlement. A changed road blocks that offer. Free retries have no expiry. An interrupted drive returns to the offer. Re-entry increments the attempt number, so older finishes cannot claim the new attempt.
- `src/career/invitationMenu.ts`, `menus.ts` and `main.ts` keep tests separate from ordinary stage prizes, ghosts, leaderboards, achievements and championship progress. The career menu reuses the sponsor notification and badge. Dismissing the notification leaves the badge until the offer opens. Each test has its own browser-local read status. The invitation shows the car, target and reward. The finish panel compares the rounded time with the test driver and shows the reward only on success. `src/account/invitation.ts` and `protocol.ts` validate optional state. The sync server keeps its existing whole-career conflict behaviour.
- `grantReward` in `src/career/rewards.ts` takes a stable source and occurrence key, checks capacity and ownership and returns one career containing the reward and claim. Save that together with the event result. Existing cosmetics are kept. Hoshi blue is a rim colour available on every current and future car after the Hoshi claim. It never replaces a chosen colour. See `levels.ts`, `garageChoices.ts` and `career.ts`.
- `npx tsx tools/invitationPace.ts` measured six settings per factory car. Tollesrud had four finishes from 138.70 to 181.94 seconds, three below 150. Grinsbol had four from 158.04 to 163.55 seconds. None met the proposed 144 seconds. Start at 164 seconds and check with human drivers before tightening. The 15,000 kr reward is 2% of the Brenner price and is available once.
- `tests/invitations.test.ts` checks reload, retries, exact ties, mismatched versions, sales, sponsor isolation, stale and duplicate settlement, locked rewards and invalid saves. Checked the offer on desktop and phone layouts in Swedish and English and returned from a paused factory drive in WebGPU. Scripted WebGPU finishes of 149 and 161 seconds opened the second offer and awarded 15,000 kr once. The garage, stats and regular wins were unchanged on return. The two-cup tests also use the reward helper.

## B · Vary the surprise

- [ ] Try one meaningful offer every three to five completed championships. Use accomplishments, vehicle history and sponsor relationships. Avoid duplicates, competing prompts and impossible entries. Count eligible played events for expiry. No real-time deadline.
- [ ] Midnight chase: three dark stages, two-wheel drive, no service, 45,000 kr first prize. Use 6's event rules.
- [ ] NORDVOLT winter deal: podium in either winter rally within the next three championships for 25,000 kr. Explain which attempts count and what happens if the contract ends.
- [ ] A veteran Ljung returns for a one-make exhibition with a historic livery via 7. Make room for a surprise even if the driver already owns a works car.

## Prove it

Test acceptance, snooze, decline, win, loss, retirement, expiry, sale, reconnect and duplicate claim. Simulate a season for offer frequency, spending power and sponsor overlap. Confirm an absence of several weeks changes nothing.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
