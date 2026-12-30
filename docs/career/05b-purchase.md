# 5B · Make the purchase memorable

Build on 5A and the existing dealer turntable and AfterPurchase routes in src/career/menus.ts. Read docs/reward-flow.md for the first purchase and guide.

## A · A clear offer

- [x] Show the balance, price, gap to affordability, class requirement and factory equipment. Keep the free test drive. The bookmark was removed after review because it added a menu choice without changing progression.
- [x] Recompute the gap after a race, sale, parts purchase or sync. Refresh on return. Preserve the existing confirmation and show the final balance.

## B · Closed after review

Keep the camera at the dealership after purchase. Use the existing confirmation, colour choice, garage link and first championship shortcut. The separate garage delivery and introduction were removed after playtesting.

## Prove it

Try a starter, an expensive works car, buying through Classes and buying after a test. Check cancellation, one debit, one car, the final balance and the first race shortcut.

See the [dispatch board](README.md) for shared contracts, checks and handoff.

## Slice A handoff

- `src/career/purchase.ts` computes the live quote. The dealer refreshes it on career writes and returns to the selected model after a test drive. Direct visits open on the first unlocked car.
- `tests/purchase.test.ts` covers older saves, affordability, purchases and sales. Check the first purchase and returning from a test drive on desktop and phone layouts.
