import assert from 'node:assert/strict';
import { SHOWN_FOR, SLOW_AFTER, slowLoading } from '../src/slowLoading';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const drawn: [boolean, number][] = [];
const slow = slowLoading((shown) => drawn.push([shown, performance.now()]));

// Quick: never seen.
slow(true);
await wait(SLOW_AFTER - 100);
slow(false);
await wait(SLOW_AFTER);
assert.equal(drawn.length, 0);

// Done just after it came up: stays its time out, also through a new load that is quick.
slow(true);
await wait(SLOW_AFTER + 30);
assert.equal(slow(false), true);
slow(true);
slow(false);
await wait(SHOWN_FOR + 50);
assert.deepEqual(drawn.map(([shown]) => shown), [true, false]);
assert.ok(drawn[1]![1] - drawn[0]![1] >= SHOWN_FOR - 2);

// One load after another is one wait, not a new one each time.
slow(true);
await wait(SLOW_AFTER / 2);
slow(true);
await wait(SLOW_AFTER / 2 + 50);
assert.equal(slow(true), true);
slow(false);
