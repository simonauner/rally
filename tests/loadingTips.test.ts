import assert from 'node:assert/strict';
import { CHAMPIONSHIPS, championshipById } from '../src/career/championship';
import { eventStage, isFirstDark } from '../src/career/eventRules';
import { loadingTips } from '../src/loadingTips';
import { isShortcut, keyTip, resetKeys, setKeys } from '../src/keybinds';

assert.match(keyTip('mute')!, />X</);
assert.match(keyTip('lookRight')!, />N</);
setKeys('mute', ['KeyJ']);
assert.match(keyTip('mute')!, />J</);
setKeys('camera', ['KeyJ']);
assert.equal(keyTip('mute'), null);
resetKeys();
const first = loadingTips('keyboard', true, true);
assert.equal(first.length, 1);
for (const key of 'WASD') assert.ok(first[0]!.includes('>' + key + '<'));
assert.ok(!first[0]!.includes('>G<'));
const regular = loadingTips('keyboard', false, false);
assert.ok(regular.length > 1);
assert.ok(!regular.join('').includes('>G<'));
for (const key of 'LB') assert.ok(regular.join('').includes('>' + key + '<'));
assert.ok(loadingTips('keyboard', false, true).join('').includes('>G<'));
assert.ok(!loadingTips('touch', false, true).join('').includes('<kbd'));
assert.match(loadingTips('pad', true, false)[0]!, /RT.*LT/);
assert.ok(!loadingTips('touch', true, false)[0]!.includes('<kbd'));
const dark = loadingTips('keyboard', false, true, true);
assert.equal(dark.length, 1);
assert.match(dark[0]!, />L</);
assert.ok(loadingTips('touch', false, true, true).length > 1);
for (const def of [...CHAMPIONSHIPS, championshipById('midnight-cup')!]) {
  const lights = def.legs.map((_, i) => eventStage(def, i).light ?? 'day');
  const first = lights.findIndex((l) => l !== 'day');
  assert.deepEqual(lights.flatMap((_, i) => (isFirstDark(def, i) ? [i] : [])), first < 0 ? [] : [first], def.id);
}
setKeys('throttle', ['KeyI']);
assert.match(loadingTips('keyboard', true, false)[0]!, />I</);
assert.doesNotMatch(loadingTips('keyboard', true, false)[0]!, />W</);
resetKeys();

// Cmd and Ctrl combinations are the browser's, unless the player drives with that key.
const press = (code: string, held: 'metaKey' | 'ctrlKey' | null) => ({ code, metaKey: held === 'metaKey', ctrlKey: held === 'ctrlKey' });
assert.ok(!isShortcut(press('KeyW', null)));
assert.ok(isShortcut(press('KeyW', 'metaKey')));
assert.ok(isShortcut(press('KeyT', 'ctrlKey')));
assert.ok(!isShortcut(press('ControlLeft', 'ctrlKey')));
setKeys('handbrake', ['ControlLeft']);
assert.ok(!isShortcut(press('KeyW', 'ctrlKey')));
assert.ok(isShortcut(press('KeyW', 'metaKey')));
resetKeys();
