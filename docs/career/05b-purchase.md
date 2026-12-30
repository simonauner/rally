# 5B · Make the purchase memorable

Build on 5A and the existing dealer turntable and AfterPurchase routes in src/career/menus.ts. Read docs/reward-flow.md for the first purchase and guide.

## A · A dream car

- [x] Mark one favourite, change it or clear it. At the dealer show the balance, price, gap to affordability, class requirement and included factory equipment. Keep comparison and garage-car drives out of the dealer. Link to the test drive. Keep the career overview clear.
- [x] Recompute the gap after a race, sale, parts purchase or sync. Refresh on return. Resolve a bought or withdrawn favourite. Preserve the existing confirmation and show the final balance.

## B · Delivery

- [ ] After a successful purchase show a brief camera sweep, headlights, the car's own engine starting and the car in the garage. Include model, class and price. Distinguish first car, first works car and later purchases. Respect muted sound and reduced motion. Provide immediate skip.
- [ ] Save the purchase before presentation. Offer an optional shakedown or short introduction, the garage and the intended next championship. Preserve the first race shortcut. The presentation must never block use of the car.

## Prove it

Try a starter, an expensive works car, buying through Classes and buying after a test. Cancel, skip, double-confirm, reload mid-sweep, lose audio or sell the last car. Check one debit, one car, correct focus, no duplicate start money or guide reset. Inspect reflections and camera clearance on differently sized cars.

See the [dispatch board](README.md) for shared contracts, checks and handoff.

## Slice A handoff

- `src/account/protocol.ts` bounds one optional model name. `src/career/career.ts` clears it on a successful purchase and drops unavailable or owned models on load. `src/career/purchase.ts` computes the live quote and changes the bookmark. No money or class thresholds changed.
- `src/career/menus.ts`, `src/career/store.ts` and `src/carSelect.ts` refresh the offer on return and on career writes. Direct dealer visits open on the favourite. A test-drive return or requested model from another page takes priority. Factory equipment stays in Specifications.
- `tests/purchase.test.ts` and `tests/newCareer.test.ts` passed. Chrome WebGPU checks in Swedish and English covered 1280×720 and 390×844, marking, changing, clearing, locked cars, a Classes visit and reopening the dealer. The Brenner showed SEK 450,000 short with SEK 300,000 cash. Cancelling and then buying the first Kvarn left SEK 10,000 and the first championship shortcut.
- A reduced-motion touch run with a simulated standard gamepad confirmed D-pad navigation, selection and Back. A second tab changed the test wallet to SEK 54,321 and the open Kvarn quote refreshed to SEK 24,321 remaining.
- Delivery, its skip and interruption checks and a full test-drive-to-delivery run remain for B.
