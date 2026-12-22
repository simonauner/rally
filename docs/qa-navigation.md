# Navigation and screen sizes, 22 Dec 2026 (QA-03)

Every menu page opened and left again with each kind of input, in Chrome on a Mac against the dev server, with a career that owns
two cars. The ten pages: Settings, Controls, Career and, under Career, Championships, Single race, Garage, Car dealer, Classes,
Achievements and History.

A page passes when it opens, something on it is highlighted, that row is on the screen and (not for touch) has the focus, nothing
sticks out at the sides, and the way back leads to the page before with the row that was left highlighted.

| | 1280 × 720 | 1920 × 1080 | Text at 200 % (640 × 360) | 844 × 390 | 390 × 844 |
| --- | --- | --- | --- | --- | --- |
| Keyboard | Pass | Pass | Pass after fix 2, 3 | – | – |
| Mouse | Pass | Pass | Pass after fix 2, 3 | – | – |
| Gamepad, simulated | Pass | Not tested | Not tested | – | – |
| Gamepad, a real one | Not tested | Not tested | Not tested | – | – |
| Touch, simulated | – | – | – | Pass after fix 2 | Pass after fix 1 |
| Touch, a real phone | – | – | – | Not tested | Not tested |

The touch rows also turn the screen on every page and back: the page stays, and nothing sticks out in either direction.
Text at 200 % is the browser's zoom, which halves the window. The simulated gamepad is a standard one put in place of the
browser's; the simulated touch is Chrome's phone emulation.

Driving on the test track: throttle, pause and resume pass with the keyboard and the simulated gamepad at 1280 × 720 and with
touch at 844 × 390, where turning the phone upright also pauses.

## Found and fixed

1. **The way back cut off, upright.** 390 × 844, Career → Championships or Achievements: Tillbaka ran out over the right edge, and
   the achievements' rewards were cut by a card 60 % of the screen wide. The heading is now smaller there and the cards full width.
2. **The choices under the edge, lying down.** 844 × 390 or 640 × 360, Career → Championships: the highlighted championship was
   below the screen. The choices now stand to the right of the championship's card.
3. **Köp bil cut off at 200 % text.** 640 × 360, Career → Car dealer: the row lost its lower edge. The three rows are closer there.

## Found and left

- **The gear gauge under the steering slider.** 844 × 390 with touch, on any stage: the resting slider covers the lower half of the
  gear gauge. The gear can still be read.
- **The first drive's key help names keys with a gamepad connected.** Connect a gamepad, start a first drive: the help at the top left
  shows W, A, S and D. The controls page lists the gamepad's buttons.
