import assert from 'node:assert/strict';
import { decider, finishHeadline, finishStory, gapSeconds } from '../src/career/drama';
import type { Rival } from '../src/career/rivals';
import { loadRecord } from '../src/records';
import { stageByName } from '../src/physics/stage';

const field = (...times: number[][]): Rival[] => times.map((t, i) => ({ name: String(i), times: t, pace: 0.95 }));
const rivals = field([100], [103], [110], [116], [117], [118], [120]);
const chase = decider(rivals, [102.84], 5.2, 200, 190)!;
assert.equal(chase.place, 2);
assert.equal(chase.target.perKm!.toFixed(2), '0.55');
assert.equal(chase.comparison!.estimate.toFixed(2), '187.16');
assert.equal(chase.nearby[0]!.place, 3);
assert.deepEqual(decider(JSON.parse(JSON.stringify(rivals)), [102.84], 5.2, 200, 190), chase);
assert.equal(decider(undefined, [100], 5), null);
assert.equal(decider(rivals, [], 5), null);
assert.equal(decider(rivals, [100], 0)!.target.perKm, undefined);
assert.equal(decider(rivals, [99], 5)!.target.gap, -1);
assert.equal(decider(rivals, [100], 5)!.place, 1);
assert.equal(decider(rivals, [100.001], 5)!.place, 2);
assert.equal(decider(rivals, [104], 5)!.target.place, 4);
assert.equal(decider(rivals, [111], 5)!.target.place, 3);
assert.deepEqual(decider(rivals, [119], 5)!.nearby.map((r) => r.place), [1, 6, 8]);
assert.equal(decider(rivals, [102], 5, undefined, 185)!.comparison, undefined);
assert.equal(decider(rivals, [102], 5, 200)!.comparison, undefined);

// Same version and class checks used by the preview.
const stage = stageByName('Åsterud baklänges')!;
let version = '0.0.0';
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => key.endsWith(':c1') ? JSON.stringify({ time: 160, splits: [], version }) : null,
} });
assert.equal(loadRecord(stage, 1), null);
version = stage.version;
assert.equal(loadRecord(stage, 2), null);
assert.equal(loadRecord(stage, 1)?.time, 160);
Reflect.deleteProperty(globalThis, 'localStorage');

const comeback = finishStory(field([95, 107, 110], [98, 100, 103], [99, 99, 120]), [100, 100, 100]);
assert.deepEqual(comeback, { positions: [4, 3, 1], margin: -1, comeback: 3, recovered: 5, lateLead: true });
assert.deepEqual(finishStory(field([101, 100]), [100, 101]).positions, [1, 1]);
assert.equal(finishStory(field([101, 100]), [100, 101.001]).lateLead, true);
assert.equal(finishStory(field([90, 100]), [100, 93]).recovered, 7);
assert.equal(finishStory(field([110, 110]), [100, 100]).recovered, 0);
assert.match(gapSeconds(0.001), /^&lt;/);
assert.notEqual(finishHeadline(comeback, 2), finishHeadline(comeback, 0.5));
assert.notEqual(finishHeadline(comeback), finishHeadline({ ...comeback, margin: -0.5 }));
assert.notEqual(finishHeadline(comeback), finishHeadline({ ...comeback, margin: 0 }));
console.log('OK  Final-stage preview, records and championship highlights');
