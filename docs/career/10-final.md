# 10 · A finish line for the career

Give the driver a final rally to aim for. The career stays playable after victory.

## A · Earn a place

- [x] Prototype qualification with a class 4 win and two distinct long championship wins. Compare other thresholds against playtime and available builds. Count existing saves retroactively. Show exact requirements on the event card and celebrate qualification once. Respect built-up cars and skip any collection, weekly, cup or Elite requirement.
- [x] Use 6's event rules for 10–12 hand-picked stages spanning gravel, snow, asphalt, daylight, rain and darkness. Check actual stage and weather compatibility, tyre changes, lighting and limited service. Publish distance and stops before entry. Invite the strongest familiar rivals from 1, with seeded alternatives for short histories.
- [x] Define podium, victory, retirement, retry and repeat reward terms. Give the winner a unique trophy via 3. Keep the final outside normal championship counts. Use 4's decider and preserve local resume between legs.

## B · First victory

- [x] After the trophy claim is saved, play an automatic montage over the finish camera and hold the final trophy and credits until Continue. The existing trophy claim is the only trigger. Another victory, a podium or an interrupted reload cannot award or trigger it again.
- [x] Reuse local garage portraits matching the current build for the starter, distance leader and closest win. Fall back to catalogue images for missing, stale or sold cars. Never wait for the cache or build a car during the montage. Show recorded figures and the most frequent rival where available. Finish with the trophy and credits. No additional 3D models, save snapshots or replay menu are needed.
- [x] Skip by touch, keyboard or gamepad and continue to the ordinary results. Reduced motion uses cuts. On the dev server `?profil=mastare` opens the same sequence with a winner photograph in place of the live finish camera and then opens the isolated career.

## Prove it

Test qualification from an older profile, a class-crossing build, missing history, failure on the last leg, reload after settlement, replay, later sale and repeat victory. Confirm one trophy, unchanged ordinary unlocks and a working return to the first car. Time the entire event including service.

See the [dispatch board](README.md) for shared contracts, checks and handoff.

## Qualification comparison for A

Use one class 4 win and two different long rally wins in any class. One win can satisfy both conditions. This gives a driver who has already raced the long rallies credit for that work. Requiring both in class 4 would force that driver back through nine short class 4 wins first.

The following routes take the first N short championships in calendar order per class, then the first N long ones in the indicated class. Each entry passed `canEnter` with previous wins applied through `withWin`. Times sum the class silver targets from `stageTargets` and round to minutes. They measure route length at a common reference pace. Wins are assumed. These estimates exclude loading, service, mistakes, retries and the cost of earning a build.

| Gate | Short wins by class 1–4 | Long wins | Wins | Legs | Driving |
|---|---|---|---:|---:|---:|
| Class 4 win alone | 5 / 5 / 5 / 1 | 0 | 16 | 79 | 4 h 50 |
| Plus one long | 5 / 5 / 9 / 1 | 1 in class 3 | 21 | 105 | 6 h 31 |
| Plus two different longs | 5 / 5 / 9 / 1 | 2 in class 3 | 22 | 110 | 7 h 16 |
| Plus three different longs | 5 / 5 / 9 / 1 | 3 in class 3 | 23 | 118 | 8 h 09 |
| Two longs restricted to class 4 | 5 / 5 / 5 / 9 | 2 in class 4 | 26 | 131 | 8 h 22 |
| Two different longs via a build | 9 / 0 / 5 / 1 | 2 in class 1 | 17 | 85 | 5 h 57 |

The second long adds 45 minutes on this route and demonstrates a second course. A third would add 53 more. The build route can run the long events in class 1, fit the Kvarn 240 GL for class 3, then unlock a class 4 car with five wins. With all current non-retired upgrades passed to `carWith`, `carClass` also puts the Sora 2.0 Turbo and Arashi III 2.0 Turbo in class 4 (265 and 262 points), alongside seven factory class 4 choices. Class 4 ownership is unnecessary.

## Slice A handoff

The Masters Final appears in Career → Special events between invitations and cups. The preview shows both qualification counts. A class 4 win can also be one of the two distinct long wins. Results from older saves count through difficulty wins, classified finishes or retained race history. A one-time qualification notice links to the event. Qualification stays with the driver if the winning car is sold. Enter any owned model and the field matches the actual build's class.

The ten stages total 56.627 km. The three roads with the most tarmac are included, led by Bockhammar–Rönningen at about 21%. No existing rally stage is wholly tarmac. The first six stages span wet and dry gravel with tarmac stretches, then four snow stages end with Trollberget in both directions at night. Service follows stages 2, 4, 6 and 8. Tyres can change before every start. The race stores the build, weather schedule and field locally. Familiar opponents are ranked by how often they beat the player, then by their last margin, then by driver ID. The seed fills empty places.

The first podium pays 25,000 kr. The first victory grants the Masters Trophy through the shared reward helper. Replay improves best place, then time at that place. Retirement clears the entry without a result or prize and allows a fresh attempt. The final has no effect on regular wins, race records, invitations or cup collection. The optional career field `masters` stores place, time, model and class. For B capture the first victory inside `finishMasters` before clearing progress, independently of this mutable personal best.

`tests/masters.test.ts` covers legacy saves, duplicate wins, class-crossing builds, missing and full rival histories, service, lights, the decider, losing the final stage, retry, duplicate settlement, sale and repurchase. WebGPU checks at 1280×720 and 390×844 covered qualified Swedish and unqualified English menus.

### Integration timing and save checks

A WebGPU browser run loaded all ten stages with the fully upgraded Kvarn 240 GL in class 3. Scripted finishes took the car through all four service opportunities, tyre selections, final standings and back to Career in 414 seconds of wall time including loading. Each finish injected 99 seconds and no damage. The first win added 25,000 kr and one trophy, with ordinary wins unchanged. This measures the test environment and menu flow. The silver targets add up to 41 min 46 s of driving in class 3, or 39 min 58 s in class 4. A human run with damage and repair decisions is still needed for a playtime measurement.

The previous and current account parsers round-tripped all ten development profiles, including a simulated Masters record on the qualified profile. The largest of these examples used about 34,200 of the 400,000 characters allowed. The production build, account, career, garage and local sync checks passed.
