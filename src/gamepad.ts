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
  9: 'Escape', // Start
  12: 'ArrowUp',
  13: 'ArrowDown',
  14: 'ArrowLeft',
  15: 'ArrowRight',
};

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
