# 5A · Drive before buying

Make a decision with the wheel in hand. A new driver can choose between starters. A class 4 newcomer with little money can feel the difference between works cars today.

## A · From the dealer to the track and back

- [ ] Trace dealer(), AfterPurchase and the Classes entry in src/career/menus.ts through the car picker to src/main.ts. Check today's general test-track car selection first. Reuse TEST_TRACK and its controls. Preserve direct test-track access and owned builds.
- [ ] Offer a free, repeatable drive on a released, unlocked, unowned car, even with insufficient funds. Keep the price, balance, class lock and purchase action clear. Explain the factory specification. Start without a second car picker. Leave locked-car access in the existing general picker unchanged.
- [ ] Pass a typed loan selection through every caller, including the first-car guide and dealer opened from a championship. Resolve from the released catalogue with standard parts and works equipment. Never temporarily add a car to the garage.
- [ ] Offer restart and return to dealer from pause. Restore the same model, comparison, scroll, focus and onward destination. Revalidate funds, ownership and unlocks on return. A stale selection falls back to the list. Only an explicit purchase confirmation can spend money.

## B · Compare and reuse

- [ ] Let the driver try the next candidate from the comparison, or drive their actual garage build as a reference under the same conditions. Label both configurations. Show factory parts and the amount still needed. Coordinate with 5B.
- [ ] Expose loan specification and return handling to 3. Keep the free drive untimed and unlimited. Only an earned invitation may supply its own stage, target and reward. Never mix loan results into regular races.

## Prove it

Compare state immediately before and after a drive, allowing normal dealer view flags. Verify no wallet, ownership, tuning, mileage, level, damage, service, achievement, ghost, leaderboard, sponsor or active championship changes. Exercise restart, crash, reload, offline, cancellation, controller focus, first purchase and selling the last car. Check start money is shown once. Test a locked and an unaffordable car separately. Confirm the same model drives like its freshly purchased factory version. No dev unlock in the release-path test.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
