# 5A · Drive before buying

Make a decision with the wheel in hand. A new driver can choose between starters. A class 4 newcomer with little money can feel the difference between works cars today.

## A · From the dealer to the track and back

- [x] Trace dealer(), AfterPurchase and the Classes entry in src/career/menus.ts through the car picker to src/main.ts. Check today's general test-track car selection first. Reuse TEST_TRACK and its controls. Preserve direct test-track access and owned builds.
- [x] Offer a free, repeatable drive on a released, unlocked, unowned car, even with insufficient funds. Keep the price, balance, class lock and purchase action clear. Explain the factory specification. Start without a second car picker. Leave locked-car access in the existing general picker unchanged.
- [x] Pass a typed loan selection through every caller, including the first-car guide and dealer opened from a championship. Resolve from the released catalogue with standard parts and works equipment. Never temporarily add a car to the garage.
- [x] Offer restart and return to dealer from pause. Restore the same model, comparison, scroll, focus and onward destination. Revalidate funds, ownership and unlocks on return. A stale selection falls back to the list. Only an explicit purchase confirmation can spend money.

### Slice A handoff

The dealer passes a typed return view from `src/carSelect.ts` through `src/career/menus.ts` to `src/main.ts`. The current browser history entry remembers the model, comparison, scroll, expanded details and origin. Leaving the track reloads the game as other driving modes do. Reload during a drive returns to the dealer too. The dealer refreshes price, eligibility and ownership. The general test track keeps its existing car selection. The loan uses `src/career/testDrive.ts` and the normal factory equipment rules, with the tuning panel disabled. Short desktop displays use tighter specification rows in `index.html`.

- Typecheck and `tests/newCareer.test.ts` passed. Tests compare fresh purchases with all catalogue loans and check the locked, unowned, owned, unaffordable and missing cases.
- Chrome WebGPU with synthetic careers and no unlock override: first-car guide, locked refusal, restart, pause return, Classes to an unaffordable works car with a comparison, and championship class selection through a dealer visit and reload. Saved career and records matched before and after the trips. Swedish and English layouts inspected at 1280×720 and 390×844, including restored expanded details and scroll.
- Also drove a loan during a simulated disconnect with a separate saved championship. After reconnection and returning to the dealer, the career, championship and records were unchanged.
- Remaining manual coverage includes physical controllers, a touch device, network loss during reload and a crash with a separate championship in progress. No prices or class thresholds changed.

## B · Compare and reuse

- [x] Let the driver try the next candidate from the comparison, or drive their actual garage build as a reference under the same conditions. Label both configurations. Show factory parts and the amount still needed. Coordinate with 5B.
- [x] Expose loan specification and return handling to 3. Keep the free drive untimed and unlimited. Only an earned invitation may supply its own stage, target and reward. Never mix loan results into regular races.

### Slice B handoff

The dealer's Compare row goes through garage builds, other unlocked factory cars and back to no comparison. Try the outlined reference using its own button. The primary action still drives the displayed factory car. Specifications lists both configurations, fitted equipment and the price difference to the current balance. Works cars use their as-delivered parts in the comparison and on track. The ordinary garage picker keeps its existing comparison behaviour.

- For 3, resolve the released model in `CARS` after checking the earned offer, then take `factoryLoan(model)` from `src/career/testDrive.ts`. It supplies the car, parts and model. Keep the invitation's timing, conditions and awards in its own mode. Use `rememberDealer` for a return to the dealer. `takeDealerReturn` consumes the view once. No race data is accepted from that view.
- For 5B, reuse the dealer offer balance and `equipment(career, car)`. Map the equipment names through `tn` when rendering. No separate favourite or shakedown state was introduced here.
- Checked Swedish and English layouts on Chrome WebGPU, including 1280×720 and 390×844. Tested a new driver trying the second starter and a works car shopper driving their modified reference. Both returns restored the original comparison and reference focus with identical saved career and records. Keyboard cycling and the expanded specifications were also checked. `tests/newCareer.test.ts` covers both choices, factory equipment and stale ownership.

## Prove it

Compare state immediately before and after a drive, allowing normal dealer view flags. Verify no wallet, ownership, tuning, mileage, level, damage, service, achievement, ghost, leaderboard, sponsor or active championship changes. Exercise restart, crash, reload, offline, cancellation, controller focus, first purchase and selling the last car. Check start money is shown once. Test a locked and an unaffordable car separately. Confirm the same model drives like its freshly purchased factory version. No dev unlock in the release-path test.

See the [dispatch board](README.md) for shared contracts, checks and handoff.
