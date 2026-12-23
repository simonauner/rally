# The reward flow (KAR-11)

What the career gives the player at each milestone, why, and what it offers next. Reviewed on `5d8a299`, 23 December 2026,
in Swedish at 1280 × 720. Input to KAR-12, KAR-13 and D2-21 in [designplan-2.md](designplan-2.md).

## Event by event

| Event | The player gets, and why | Next choice offered | Problems seen |
| --- | --- | --- | --- |
| First purchase | The car for its price (40,000 → 10,000 kr), after a Yes/No. Esc at the question costs nothing. Page: "Köpt", the new balance, "Kvarn 240 GL står nu i garaget." | **Starta första mästerskapet** (Skogsrallyt), highlighted, so Enter goes on; Till garaget; Tillbaka | The heading is the same "Köpt" as for any car. After Tillbaka the guide says "Nu: Välj tävling" but the highlight is on Bilhandlare, so Enter goes back to the dealer. |
| First stage, single | 250–1,200 kr in class 1 by medal time, a free repair, and achievements ("Första guldet" +1,000 kr) | Kör igen, Huvudmeny | No way back to the career or on to a championship. The guide is gone from now on, and nothing replaces it. |
| First stage, in a championship | A time, the place on the stage, then the standings. No money until the end | Fortsätt, then service or the start | None in the flow. The achievement's toast covers the heading "Ställning". |
| Personal best | "Nytt rekord", the difference in green, the previous record. The prize is the ordinary one | Kör igen, Huvudmeny | "Nytt rekord" also shows on the very first run, with nothing to beat. A slower run shows its gap in red, as it should. |
| Win | Confetti, "Du vann mästerskapet!", 13,500 kr (Skogsrallyt, class 1, Easy) and achievements (+10,500 kr in this run). Opens one more championship | Avsluta mästerskapet, then the career with a toast per unlock | **The prize money is below the fold** in the left panel. The achievements' money is only in a toast that goes after 8 s, over the heading. |
| Finished championship, not won | The place, the finish money (1,500 kr for 8th) and a free repair | The same | The prize is below the fold here too. The career then shows "0/18 vunna" and no goal. |
| New car class (5 wins in the class below) | The right to drive and buy in the class | Toasts: "Fyra nya mästerskap" (Visa), "Klass 2 är nu upplåst" (**no Visa**), "Tre nya bilar" (Visa), and two more waiting | The biggest step in the career looks like any other notice and is gone in seconds. Nothing says what a class 2 car costs or how far the money reaches. |
| Upgrade | The part, fitted at once, for its price (800 kr); its effect is on the row | The same list, with the next parts | None. "… monterad." is small but clear. |
| Sponsor deal, **dev or `?sponsorer` only** | A discount (−50% on light bars) for the name on the car. The first win always brings an offer | Skriv på, Tacka nej, Tillbaka; then the list of deals | None in the flow. The offer says what it saves. |

**Production.** A build (`vite build`, clean browser) has the same first purchase, guide and career page. It has no
Sponsorer tab, badge or sponsor toast unless `?sponsorer` has been used in that browser. Visa toast and Profiler are dev only.

**Selling the last car** brings back "Din första rallybil" and "Välj din första bil", even with three championships won:
the page asks whether the garage is empty, not whether the player is new.

## The two moments to improve

### 1. The page after the first purchase (KAR-12)

It is the only purchase every player makes, and it reads like a receipt.

**Already there:** the confirmation, one deduction and one car, the new balance, the button to the first open championship,
and going on with Enter. "Din första rallybil" exists, but only *before* the purchase, as the career page's heading.

**Built** (in `dealer()` and `careerMenu()`, `src/career/menus.ts`):

- Every purchase: the heading "Bil köpt!", the camera going down to the car's front corner, and over the car its maker's mark and
  the model in the maker's lettering (`nameplate` in `src/render/logos.ts`, `present` in `src/carSelect.ts`).
- Before it, the career page is "Kom igång med din karriär": the three steps as large as headings, and one button. No wallet
  there or in the main menu; the first visit to the dealer hands out the starting money (`takeStartMoney`, for show only:
  a new career has it from the start), and it counts up with the coins.
- After Tillbaka, Mästerskap is highlighted, so that the guide and Enter agree. "0/18 vunna" waits for the first win.
- "First" means `awaitsFirstCar(career)`: no car, and none ever bought or sold. This also fixes the sold last car.

The camera moves while the choices are already up, so Enter stays instant.

### 2. The career page once the guide is gone (KAR-13)

**Dropped (23 Dec 2026).** Tried as a plate beside the cash; it cluttered the career page, so it was removed. Do not build it again
from the proposal below.

The guide ends at the first finished stage. After that the page counts ("1/18 vunna") but never says what to aim for, and
the rule that opens a class is a page away (Klasser, or a locked car or class). It matters most right after class 2 opens: the first five wins on Easy
pay 91,500 kr in all, and the cheapest class 2 car costs 150,000 kr.

**Already there:** the three-step guide; a championship in progress on the Mästerskap tab ("Pågår: Skogsrallyt, etapp 2 av 4")
and in the main menu; class progress in `tierHint`, shown on locked classes and cars; the Sponsorer badge.

**Missing, and the proposal:** one goal in the guide's place, the first of these that applies. A pure function beside
`guideStep`, tested in `tests/career.test.ts`, never saved.

| When | Goal | Numbers from |
| --- | --- | --- |
| Nothing finished yet | The guide, as today | `guideStep` |
| A championship is in progress | "Fortsätt Skogsrallyt · etapp 2 av 4" | `ongoingLeg` |
| No car in the highest open class | "Bil i klass 2 · 62 000 av 150 000 kr" | `tierUnlocked`, `CAR_PRICES`, `career.money` |
| The next class is locked | "Nästa klass · 2 av 5 mästerskap vunna i klass 1" | `tierWins`, `TIER_WINS` |
| Every class open | "Klass 4 · 7 av 18 mästerskap vunna" | `tierWins`, `CHAMPIONSHIPS.length` |
| All of class 4 won, or an empty garage after a sale | None | |

- The plan's example "2 av 3" does not match the rules: a class takes **5** wins (`TIER_WINS`).
- Sponsor offers keep their badge and are not goals: in production there is no tab to lead to.
- A goal is text, not a new control. The tabs stay as they are.
- Give the toast "Klass 2 är nu upplåst" a Visa button to Klasser, as the other unlocks have one.
- Room is tight: with class 2 open the trophy cabinet already reaches the tabs at 720p. Keep the goal to one line and check
  the profiles `klass-2` and `allt`.

## The result page (D2-21)

Built from this review (`resultHtml` in `src/hud.ts`, `awardPrize` and `championshipLegDone` in `src/career/menus.ts`):

- The order is the time or place, the prize, what else was earned, then the standings, so the prize shows without scrolling.
- Achievements and car levels are lines on the page, not a toast over the heading. Runs outside the career (the weekly
  challenge, Party) keep the toast: what they earn is known only once the career is synced.
- "Första tiden" when there was no time to beat; "Nytt rekord" only for a record beaten. A championship remembers which of
  its stages were first times (`firsts`), for its final page.
- After a single stage in the career, "Till karriären" beside Kör igen and Huvudmeny.

## How it was reproduced

Fresh browser contexts on the dev server with `?profil=`, and all requests to other hosts blocked.

- **Menus only:** first purchase (`ny`), upgrade (`3-segrar-original`), sponsor deal (`1-seger`), sale of the last car.
- **Driven to the finish:** first stage, personal best, win, loss, class unlock. The autopilot's driver steered, in a copy of
  `main.ts` changed only in the test browser, so that the run counted as a player's and ran up to 8× faster. The game's own code
  worked out every result and prize.
- **Set up beforehand:** the win, the loss and the class unlock started at Skogsrallyt's last stage, with earlier times put in
  through the game's own championship functions. The class unlock used `klass-2` with its Skogsrallyt win and Kaze removed.
  For the personal best and the slower run, the saved record was moved 6 s.

**Not tested:** a person driving, sound, gamepad and touch, classes 3 and 4 opening, the main sponsor, retiring from a
championship, Medium and Hard, sync, the weekly challenge and Party. In English only the first purchase was checked. In the
production build no stage was driven.
