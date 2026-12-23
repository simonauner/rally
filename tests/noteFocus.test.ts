import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { NoteFocus } from '../src/noteFocus';

mock.timers.enable({ apis: ['setTimeout'] });
const changes: boolean[] = [];
const focus = new NoteFocus(active => changes.push(active));
function call() {
  const u = { text: 'Vänster tre' } as SpeechSynthesisUtterance;
  focus.track(u);
  return u;
}
const a = call(), b = call();
const event = {} as SpeechSynthesisEvent;
assert.deepEqual(changes, []);
a.onstart!(event);
a.onend!(event);
mock.timers.tick(100);
b.onstart!(event);
mock.timers.tick(200);
assert.deepEqual(changes, [true]);
b.onerror!({} as SpeechSynthesisErrorEvent);
mock.timers.tick(150);
assert.deepEqual(changes, [true, false]);
const c = call(), queued = call();
c.onstart!(event);
focus.stop();
queued.onstart!(event);
c.onend!(event);
assert.deepEqual(changes, [true, false, true, false]);
call().onstart!(event);
mock.timers.tick(5000);
assert.deepEqual(changes, [true, false, true, false, true, false]);
mock.timers.reset();
