import assert from 'node:assert/strict';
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
