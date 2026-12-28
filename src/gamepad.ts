/**
 * Gamepad buttons as key presses, so the menus and the one-shot actions work with a controller without each
 * listening to it. Steering, throttle, brake and handbrake are read as analogue values in input.ts instead. Also
 * tells which of the keyboard and the gamepad is in use, and what the gamepad's buttons are called, for the help on screen.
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

const SHARED_NAMES = ['L3', 'R3', 'D↑', 'D↓', 'D←', 'D→'];
const PLAYSTATION = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2'];
/** What is printed on each make's buttons, by standard-mapping index. */
const NAMES = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', ...SHARED_NAMES],
  dualshock: [...PLAYSTATION, 'Share', 'Options', ...SHARED_NAMES],
  dualsense: [...PLAYSTATION, 'Create', 'Options', ...SHARED_NAMES],
};
type Make = keyof typeof NAMES;

/**
 * The make by the browser's name for the gamepad, which has Sony's vendor number (054c) in Chrome and Firefox and only a
 * name in Safari. One that is unknown, or that Steam or a driver passes off as an Xbox one, gets the Xbox names.
 */
export function makeOf(id: string): Make {
  const sony = /(^|vendor: )054c/i.test(id);
  // The DualShock 4's two versions and its USB adaptor.
  if (/dualshock/i.test(id) || (sony && /05c4|09cc|0ba0/i.test(id))) return 'dualshock';
  return sony || /dualsense|playstation/i.test(id) ? 'dualsense' : 'xbox';
}

/** Remembered over the reload between the menus and a stage, as DEVICE_KEY below. */
const MAKE_KEY = 'rally.pad';
let make: Make = 'xbox';
try {
  const saved = sessionStorage.getItem(MAKE_KEY);
  if (saved && Object.hasOwn(NAMES, saved)) make = saved as Make;
} catch {
  // Without storage the names are right once the gamepad is touched.
}
/** A button by its index, or a stick by its name, which is the same on every make. */
type Control = number | string;
const nameOf = (c: Control) => (typeof c === 'number' ? NAMES[make][c]! : c);

/** The analogue controls, read in Controls.sample. */
const ANALOGUE: Partial<Record<Action, Control[]>> = { throttle: [7], brake: [6], left: ['L ←'], right: ['L →'], handbrake: [0] };

/** The gamepad controls of an action, for the controls menu, the loading tips and the driving help. The D-pad is left out: it follows the arrow keys' bindings. */
export const padButtonsFor = (a: Action): string[] => [
  ...(ANALOGUE[a] ?? []).map(nameOf),
  ...Object.entries(BUTTONS)
    .filter(([, target]) => (typeof target === 'string' ? a === 'menu' && target === 'Escape' : target.action === a))
    .map(([i]) => nameOf(Number(i))),
];

/** The gamepad's buttons for the menus' keys, as BUTTONS presses them, and the showroom's stick and triggers (carSelect.ts). */
const MENU_CONTROLS: Record<string, Control> = { Enter: 0, Escape: 1, ArrowUp: 12, ArrowDown: 13, ArrowLeft: 14, ArrowRight: 15, KeyC: 2, KeyQ: 'R ←', KeyE: 'R →', KeyR: 7, KeyF: 6 };
/** What to show for keys in a menu: themselves, or the buttons that do the same when the gamepad is in use. */
export const menuKeys = (codes: string[]) => (device === 'pad' ? codes.map((c) => nameOf(MENU_CONTROLS[c] ?? c)) : codes);

export type Device = 'keys' | 'pad';
/** How far a stick or trigger goes before it counts as used on purpose rather than resting or drifting. */
export const MEANT = 0.5;
/** Remembers the device over the reload between the menus and a stage: a page doesn't see a gamepad until it is touched. */
const DEVICE_KEY = 'rally.device';
let device: Device = 'keys';
try {
  if (sessionStorage.getItem(DEVICE_KEY) === 'pad') device = 'pad';
} catch {
  // Without storage it starts at the keyboard.
}
let busy = false;
/** The name of the gamepad last seen, so its make is worked out once. */
let seen: string | null = null;
const listeners = new Set<() => void>();

/** What the player last took up: a key pressed, or a control on the gamepad moved from rest. */
export const deviceInUse = () => device;
/** Calls `f` when the player changes device, or to a gamepad with other names on its buttons; returns what stops it. */
export function onDeviceChanged(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

function take(d: Device) {
  if (d === device) return;
  device = d;
  try {
    sessionStorage.setItem(DEVICE_KEY, d);
  } catch {
    // Only until the page is loaded again.
  }
  listeners.forEach((f) => f());
}

function name(m: Make) {
  if (m === make) return;
  make = m;
  try {
    sessionStorage.setItem(MAKE_KEY, m);
  } catch {
    // Only until the page is loaded again.
  }
  listeners.forEach((f) => f());
}

/** The gamepad is taken up when a control leaves its rest, not while it is held. Only a standard one: the others' buttons have unknown names. */
export function watchPad(pad: Gamepad | null | undefined) {
  if (pad?.mapping === 'standard' && pad.id !== seen) name(makeOf((seen = pad.id)));
  const now = pad?.mapping === 'standard' && (pad.buttons.some((b) => b.value > MEANT) || pad.axes.some((v) => Math.abs(v) > MEANT));
  if (now && !busy) take('pad');
  busy = now;
}

if (typeof addEventListener === 'function') {
  // Before any menu takes the key. The gamepad's own presses below are not trusted events, and shortcuts are not play.
  addEventListener('keydown', (e) => e.isTrusted && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && take('keys'), true);
  addEventListener('gamepaddisconnected', () => take('keys'));
}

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
  watchPad(pad);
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
