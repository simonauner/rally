/**
 * Gamepad buttons as key presses, so the menus and the one-shot actions work with a controller without each
 * listening to it. Steering, throttle, brake and handbrake are read as analogue values in input.ts instead.
 */

import { keysFor, type Action } from './keybinds';

/** Standard-mapping button index → a key code, or an action whose first bound key is pressed. */
const BUTTONS: Record<number, string | { action: Action }> = {
  0: 'Enter', // A
  1: 'Escape', // B
  2: { action: 'camera' }, // X
  3: { action: 'recover' }, // Y
  4: { action: 'shiftDown' }, // LB
  5: { action: 'shiftUp' }, // RB
  8: { action: 'help' }, // Back
  9: 'Escape', // Start
  12: 'ArrowUp',
  13: 'ArrowDown',
  14: 'ArrowLeft',
  15: 'ArrowRight',
};

const NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'D↑', 'D↓', 'D←', 'D→'];
/** The analogue controls, read in Controls.sample. */
const ANALOGUE: Partial<Record<Action, string[]>> = { throttle: ['RT'], brake: ['LT'], left: ['L ←'], right: ['L →'], handbrake: ['A'] };

/** The gamepad controls of an action, for the controls menu, the loading tips and the driving help. The D-pad is left out: it follows the arrow keys' bindings. */
export const padButtonsFor = (a: Action): string[] => [
  ...(ANALOGUE[a] ?? []),
  ...Object.entries(BUTTONS)
    .filter(([, target]) => (typeof target === 'string' ? a === 'menu' && target === 'Escape' : target.action === a))
    .map(([i]) => NAMES[Number(i)]!),
];

/** A kick in the connected gamepad, `strength` 0–1: a hit to the car. Nothing where the browser or the pad can't. */
export function rumble(strength: number) {
  const pad = navigator.getGamepads?.().find((g) => g && g.connected);
  // The browser refuses the effect in a page that is not in front; that is no error to report.
  pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 80 + 170 * strength, strongMagnitude: strength, weakMagnitude: strength * 0.6 })?.catch(() => {});
}

/** The key each button pressed down, so its release lets go of the same key even if the bindings changed. */
const held = new Map<number, string>();

function send(type: 'keydown' | 'keyup', code: string) {
  // From the focused element like a real key, so the menus' text-field checks still apply.
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
}

function poll() {
  const pad = navigator.getGamepads?.().find((g) => g && g.connected);
  for (const [i, target] of Object.entries(BUTTONS)) {
    const b = Number(i);
    const down = pad?.buttons[b]?.pressed ?? false;
    const code = held.get(b);
    if (down && !code) {
      const key = typeof target === 'string' ? target : keysFor(target.action)[0];
      if (!key) continue;
      held.set(b, key);
      send('keydown', key);
    } else if (!down && code) {
      held.delete(b);
      send('keyup', code);
    }
  }
  requestAnimationFrame(poll);
}

if (typeof requestAnimationFrame === 'function') requestAnimationFrame(poll);
