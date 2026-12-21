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
