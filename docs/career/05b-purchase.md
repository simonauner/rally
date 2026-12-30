# 5B · Make the purchase memorable

Build on 5A and the existing dealer turntable and AfterPurchase routes in src/career/menus.ts. Read docs/reward-flow.md for the first purchase and guide.

## A · A clear offer

- [x] Show the balance, price, gap to affordability, class requirement and factory equipment. Keep the free test drive. The bookmark was removed after review because it added a menu choice without changing progression.
- [x] Recompute the gap after a race, sale, parts purchase or sync. Refresh on return. Preserve the existing confirmation and show the final balance.

## B · Delivery

- [ ] After a successful purchase show a brief camera sweep, headlights, the car's own engine starting and the car in the garage. Include model, class and price. Distinguish first car, first works car and later purchases. Respect muted sound and reduced motion. Provide immediate skip.
- [ ] Save the purchase before presentation. Offer an optional shakedown or short introduction, the garage and the intended next championship. Preserve the first race shortcut. The presentation must never block use of the car.

## Prove it

Try a starter, an expensive works car, buying through Classes and buying after a test. Cancel, skip, double-confirm, reload mid-sweep, lose audio or sell the last car. Check one debit, one car, correct focus, no duplicate start money or guide reset. Inspect reflections and camera clearance on differently sized cars.

See the [dispatch board](README.md) for shared contracts, checks and handoff.

## Slice A handoff

- `src/career/purchase.ts` computes the live quote. The dealer refreshes it on career writes and returns to the selected model after a test drive. Direct visits open on the first unlocked car.
- `tests/purchase.test.ts` covers older saves, affordability, purchases and sales. Check the first purchase and returning from a test drive on desktop and phone layouts.

- Delivery, its skip and interruption checks and a full test-drive-to-delivery run remain for B.
