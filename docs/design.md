# The look of the menus and the HUD

The values every menu page, the car dealer and the HUD share. They are CSS custom properties at the top of the `<style>` in
`index.html`; use them instead of a value of your own, and add one there (and here) only for a role none of them has.

## Colour

| Property | Value | Role | Example |
| --- | --- | --- | --- |
| `--pick` | `#f2c230` | Current choice or highlighted action | The selected row, the dealer's Köp bil, the player's dot on the stage line |
| `--on-pick` | `#111` | Text on `--pick` | The selected row's label |
| `--card` | `#000000d9` | Black panel behind text and actions | Back, key help |
| `--menu-surface` | `#17222df5` | Dark blue control surface | Class selector, championship rows |
| `--menu-focus` | `#294056` | Focused selector option | Browsing another class |
| `--pick-focus` | `#ffda63` | Focused current choice | Returning to the active class |
| `--menu-focus-wash` | White gradient | Filter focus behind the label | Hovering over Rematch |
| `--text` | `#fff` | Primary text | Labels, values |
| `--text-secondary` | `#ffffffb3` | Labels over values, notes, locked rows | MOTOREFFEKT on the dealer's card |
| `--text-disabled` | `#ffffff80` | Placeholders, keys not bound | An empty text field |
| `--good`, `--warn`, `--caution`, `--bad` | green, yellow, orange, red | State on the HUD, from ahead and whole to behind and broken | Split times, damage, pace notes |

A state is never shown by colour alone: a time has its sign, a damaged part its label, a pace note its number and the bend of its arrow.

## Keep the selection in view

Give each screen one decision. While browsing, put the list on the left and preview the focused event
on the right. Show what matters for the next choice immediately, including progress for the selected
class. Selecting an event moves that same preview to the left and replaces the list with setup controls
on the right. Keep the event name large and italic, the same size throughout, with a context chip above
and a horizontal row of fact tiles below. Let long names wrap. Stack the two areas on narrow screens.

Separate event choices from car setup. In Single stage and Free drive, choose the car, weather and ghost together.
Car setup opens the same stage map as in Championships. Keep Start visible while settings scroll.
Use `pickTyre` for tyres, auxiliary lights and adjustable parts in every mode. Show the effect under each choice, including grip
and the tyre recommendation. Change values with Left and Right or a press. Show locked settings
on the entered car. Focus Start on the map. Give a separate page to a task that needs its own space, such as comparing
leaderboard times or fitting parts. Return to the same
event, class, filter and scroll position. Reuse the calendar transition and controls for Championships
and Single stage as well as Free drive. Respect reduced motion and provide equivalent keyboard, gamepad and pointer paths.

On desktop, keep the main menu on the left so the car stays visible. Use list rows for driving
modes and compact actions for utilities. Right moves to unread news and Left returns to the menu.
In Career, pair a playable recommendation with the trophy cabinet. The shortcut opens the selected
event and class directly. Keep the calendar available for browsing other options.

In the showroom, keep the model name and class above the car, with the budget and price together.
Keep comparison bars and actions on the right. Use one Workshop action in the garage. Keep Performance, Appearance and Saved builds as tabs inside the workshop.
At the finish, keep the stage or championship name prominent. Show times and awards immediately
and let the player choose whether to review detailed statistics before the financial summary.

## Menu controls

Choose the control by what a press does. In `showMenu`, `.selected` follows the pointer, keyboard or gamepad.
Set the item's `chosen` flag for a persistent choice. A button can have both classes at once.

| Control | Where to use it | Rest | Hover or focus | Persistent choice |
| --- | --- | --- | --- | --- |
| Action button | Run a command such as Back | Black `--card` | Gold with dark text | None |
| Selector | Choose a class or another setting | Dark blue | Lighter blue, white lower edge and 2 px lift | Gold fill, lighter gold when focused |
| Filter tabs | Narrow the current list | Transparent | Gradient and white underline | Gold label and underline, keeping the gradient on focus |
| List row | Preview an event and open it | Dark blue | Gold with dark text | None |

Use the default menu button for actions. For actions inside the calendar preview, use
`<button data-keys="action"><span>…</span></button>` with the page's click handler. From a championship row,
Right moves through the available actions and Left returns to the row. Up and Down browse championships.
Tab cycles through the row and its actions. Enter or Space activates the focused button.
When choosing difficulty, the list, filters and class row slide out. The same `.rally-preview`
moves left at full title size. The difficulty row uses `.menu-selector` in the right column,
above the car cards, start action and results. Reuse the Garage tab's `.garage-fleet` and
`.fleet-card` with the player's photos. Show the current class points on each eligible car.
Gold and a check mark identify the chosen car while a white outline follows focus.
With one eligible car, show it selected and focus the next action. Narrow screens stack the controls below the preview.
Skip the slide when the player prefers reduced motion.
In Championships, Escape returns through difficulty to the event list. In Single stage, Escape from the map restores the car and conditions, then Escape returns to the list.

In a hero menu, put `.menu-selector` or `.menu-filters` on the corresponding
`.shelf-row` and `.menu-list` on the list container. See the championship calendar in `src/menu.ts` and the shared
styles in `index.html`. Keep grid placement and responsive sizing on the page. A list label groups an image,
a bold name and a `small` status in the regular UI face at weight 500. Keep a lock icon on unavailable choices.

Use `--skew` on the control and `--unskew` once on its text. Pair `--pick` with `--on-pick` for gold fills.
Use `--menu-motion` (140 ms) for the selector lift, shadow and filter transitions. Apply these transitions only
under `prefers-reduced-motion: no-preference`. Keep the focus edge and colour change visible with motion reduced.

## Text

| Property | Size | Role |
| --- | --- | --- |
| `--fs-xs` | 13 px | Capital labels and small print |
| `--fs-s` | 14 px | Notes, values, body text on a card |
| `--fs-m` | 17 px | Rows and buttons |
| `--fs-l` | 22 px | Subheadings, amounts |
| `--fs-xl` | 30 px | Headings within a page, the notes that follow |
| `--fs-xxl` | 40 px | The page's heading, the clock |
| `--fs-display` | 56 px | What is read at a glance while driving: the note being called |

The sizes are for a window up to 1440 × 900 and grow with a larger one (`--ui-scale`, `--hud-scale`). `--display` is the narrow
face for labels and figures; everything else is in the page's own.

## Shape and space

| Property or rule | Value | Role |
| --- | --- | --- |
| `--skew` | `skewX(-10deg)` | Buttons, chips and amounts lean this much. Photo cards stay upright |
| `--unskew` | `skewX(10deg)` | On what is inside, so text stands upright |
| `--outline` | 0.11 em, at least 2 px | Black round white text that lies on the scene |
| Between rows | 6 px | One group of choices |
| Between groups | 18 px | Heading to rows, one group of rows to the next |
| Inside a row | 10 px 14 px | |
| Inside a card | 12 px 16 px | |

Body text, cards with text and tables do not lean.

## Wordmark

Two sketches, both drawn as strokes on a 100-unit cap height with cut corners, leaning as much as the menus (10°), white
with the black outline that carries text on the scene. The letters are our own, not a font's.

- [Sketch A](wordmark/sketch-a-stripe.svg): the word over a straight yellow stripe. Calm, but the stripe says no more than the
  yellow line on top of a card.
- [Sketch B](wordmark/sketch-b-road.svg), chosen: the R's leg runs on as a yellow road under the word. It is the only part
  that could not belong to another game, it uses the pick colour for a reason, and the word still reads at 120 px wide.

The start screen and the main menu draw it from the one symbol `#wordmark` in `index.html`; the accessible name is
"Rallysim". Change the sketch and the symbol together.

## Car windows

No car model has an interior, so its windows are never see-through: behind them is a hollow shell. A car with a `cabin` in
its shape (`src/render/bodies/`) gets one drawn in the glass instead (`cabinSeen` in `src/render/carMesh.ts`): seats, posts
and the light through the windows on the other side, with a lighter tint and softer reflections.

| Cars | Windows |
| --- | --- |
| Kvarn 240 GL, Kvarn 240 Turbo | Clear, with a cabin |
| All the others | Dark and mirroring, as before |

To give another car one, measure half the cabin's width at the windows' middle, the middle post and the seat backs on its
model. The cabin is a box with two front seats and a bench. The two-seated roadster (Nami) and the works cars, with their
roll cages, would need shapes of their own first.
