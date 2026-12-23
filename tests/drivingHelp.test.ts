import assert from 'node:assert/strict';
import { DrivingHelp } from '../src/drivingHelp';
import { setKeys } from '../src/keybinds';

const data = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => data.set(key, value),
}});
const el = { innerHTML: '' } as HTMLElement;
const count = () => (el.innerHTML.match(/class="bind"/g) ?? []).length;
const help = new DrivingHelp(el);
assert.equal(count(), 5);
help.update(['throttle'], 10);
assert.equal(count(), 5);
help.update(['left'], 1);
assert.equal(count(), 5);
help.update([], 1);
assert.equal(count(), 1);
const second = new DrivingHelp(el);
assert.equal(count(), 1);
setKeys('help', ['KeyJ']);
assert.match(el.innerHTML, />J</);
second.toggle();
second.update(['throttle', 'right'], 10);
assert.ok(count() > 5);
second.toggle();
assert.equal(count(), 0);
const hidden = new DrivingHelp(el);
assert.equal(count(), 0);
hidden.toggle();
assert.ok(count() > 5);
assert.ok(JSON.parse(data.get('rally.help.used')!).includes('left'));

// The help follows the controls in use: the gamepad's buttons, which also count as used, and not a drifting stick or a held trigger.
const on: Record<string, (e: unknown) => void> = {};
const pad = { connected: true, mapping: 'standard', axes: [0.1], buttons: Array.from({ length: 16 }, () => ({ value: 0, pressed: false })) };
let pads: unknown[] = [];
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => pads } });
Object.assign(globalThis, { addEventListener: (type: string, f: (e: unknown) => void) => (on[type] = f), HTMLInputElement: class {}, Element: class {} });
const { Controls } = await import('../src/input');
const key = (isTrusted: boolean) => on.keydown!({ code: 'KeyW', isTrusted, repeat: false, target: null, preventDefault() {} });
const controls = new Controls();
assert.equal(controls.device, 'keys');
pads = [pad];
controls.sample(0.01, 0);
assert.equal(controls.device, 'keys', 'a drifting stick is not a choice');
pad.buttons[7]!.value = 1;
controls.sample(0.01, 0);
assert.equal(controls.device, 'pad');
assert.deepEqual(controls.usedActions(), ['throttle']);
key(true);
controls.sample(0.01, 0);
assert.equal(controls.device, 'keys', 'a trigger still held does not take it back');
pad.buttons[7]!.value = 0;
controls.sample(0.01, 0);
pad.axes[0] = -1;
controls.sample(0.01, 0);
key(false);
assert.equal(controls.device, 'pad', "the gamepad's own key presses are not the keyboard");
hidden.follow('pad');
assert.match(el.innerHTML, />RT</);
assert.match(el.innerHTML, />Back</);
assert.doesNotMatch(el.innerHTML, />W</);
pads = [];
controls.sample(0.01, 0);
assert.equal(controls.device, 'keys');
