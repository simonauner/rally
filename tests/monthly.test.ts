import assert from 'node:assert/strict';
import { isMonthly, latestMonth, validMonth, type MonthlyResponse } from '../src/account/monthly';
import { weekEnd, weekOf } from '../src/account/protocol';
import { MONTH_POINTS, monthCalendar, monthStandings } from '../src/career/monthly';
import { exampleMonth } from '../src/career/monthlyExample';
import { weeklyChallenge } from '../src/career/weekly';

const november = monthCalendar(Date.UTC(2027, 10, 30, 23, 59));
assert.deepEqual(november.rounds.map(r => r.start), [1, 8, 15, 22].map(d => Date.UTC(2027, 10, d)));
assert.equal(november.weeklyOnly, Date.UTC(2027, 10, 29));
assert.equal(november.next, Date.UTC(2027, 11, 6));
const december = monthCalendar(Date.UTC(2027, 11, 1));
assert.equal(december.weeklyOnly, undefined);
assert.equal(december.rounds[0]!.start, november.next);
assert.equal(december.rounds[3]!.end, Date.UTC(2028, 0, 3));
assert.equal(december.next, monthCalendar(Date.UTC(2028, 0, 1)).rounds[0]!.start);
for (let i = 0; i < 12 * 8; i++) {
  const { rounds, next, weeklyOnly } = monthCalendar(Date.UTC(2025, i, 15));
  assert.equal(rounds.length, 4);
  assert(new Date(rounds[0]!.start).getUTCDate() <= 7);
  for (const { start, week, end } of rounds) {
    assert.equal(new Date(start).getUTCMonth(), i % 12);
    assert.equal(new Date(start).getUTCDay(), 1);
    assert.equal(start % 86400000, 0);
    assert.equal(weekOf(start), week);
    assert.equal(weekOf(end - 1), week);
    assert.equal(weekEnd(week), end);
  }
  assert.equal(next, monthCalendar(Date.UTC(2025, i + 1, 1)).rounds[0]!.start);
  assert.equal(weekOf(next) - rounds[0]!.week, weeklyOnly ? 5 : 4);
}

const times = (...seconds: number[]) => new Map(seconds.map((s, i) => [String(i), s]));
assert.deepEqual(monthStandings([]), []);
assert.throws(() => monthStandings(Array(5).fill(times())), RangeError);
assert.deepEqual(monthStandings([times(91, 91, 91.001)]).map(s => [s.place, s.points]), [[1, 25], [1, 25], [3, 15]]);
assert.deepEqual(monthStandings([times(...Array.from({ length: 11 }, (_, i) => 80 + i))]).map(s => s.points), [...MONTH_POINTS, 0]);
// Two wins and a tenth score 51. A win, a second and a sixth also score 51. The second win breaks the tie.
const countback = monthStandings([
  times(80, 81),
  times(80, 85, 81, 82, 83, 84),
  times(89, 80, 81, 82, 83, 84, 85, 86, 87, 88),
]);
assert.deepEqual(countback.slice(0, 2).map(s => [s.id, s.place, s.points]), [['0', 1, 51], ['1', 2, 51]]);
assert(!monthStandings([times(80), times(80), times(), times()])[0]!.eligible);
assert.equal(monthStandings([times(80), times(80), times(80), times(80)])[0]!.dropped, 3);

const pending = exampleMonth(false, 'pending');
assert.deepEqual(pending.you.rounds.map(r => r?.place), [2, 1, 3]);
assert.equal(pending.you.points, 58);
assert.equal(pending.you.place, 2);
assert.equal(pending.you.dropped, undefined);
assert(pending.pending && !pending.you.eligible);
const win = exampleMonth(false, 'win');
assert.equal(win.you.points, 68);
assert.equal(win.you.place, 1);
assert(win.you.eligible && !win.scores[3]!.eligible);
assert.equal(win.you.dropped, 2);
const second = exampleMonth(false, 'second');
assert.deepEqual(second.scores.map(s => s.place), [1, 2, 2, 4]);
const missed = exampleMonth(false, 'miss');
const fourth = exampleMonth(false, 'fourth');
assert.equal(fourth.you.dropped, 3);
assert.equal(missed.you.dropped, undefined);
assert.deepEqual(missed.scores.map(s => [s.place, s.points]), fourth.scores.map(s => [s.place, s.points]));
assert(missed.you.eligible && !missed.pending);
const previous = exampleMonth(true, 'pending');
assert.equal(previous.you.points, 75);
assert.equal(previous.you.place, 1);
assert.equal(previous.you.rounds[2], undefined);
assert(previous.you.eligible && !previous.pending);
for (const round of [...previous.rounds, ...pending.rounds]) {
  const challenge = weeklyChallenge(round.week);
  assert.equal(round.car, challenge.model.make().name);
  assert.equal(round.stage, challenge.stage.name);
}

// A cached view is never an award. Keep incompatible and corrupt data out of the visible table.
assert.equal(latestMonth(Date.UTC(2028, 0, 3) - 1), '2027-12');
assert.equal(latestMonth(Date.UTC(2028, 0, 3)), '2028-01');
assert.equal(latestMonth(Date.UTC(2027, 10, 30)), '2027-11');
assert(validMonth('2026-12'));
for (const id of [null, 202701, '2026-11', '2027-00', '2027-13', '2027-1', '2028-01-01']) assert(!validMonth(id));
const leader = { name: 'Frost', points: 75, place: 1, rounds: [null, ...Array(3).fill({ time: 160, place: 1, points: 25 })] };
const board: MonthlyResponse = {
  version: 1, month: '2027-12', at: Date.UTC(2028, 0, 3), final: true, count: 1, top: [leader],
  you: leader, index: 0, trophy: { id: 'monthly-v1-2027-12', place: 1 },
};
assert(isMonthly(JSON.parse(JSON.stringify(board))));
for (const change of [
  { version: 2 }, { month: '2027-13' }, { you: { ...leader, name: '<img>' } }, { top: Array(11).fill(leader) },
  { final: false }, { trophy: { id: 'monthly-v1-2027-11', place: 1 } }, { you: null }, { index: 1 },
  { top: [{ ...leader, rounds: Array(5).fill(null) }] },
]) assert(!isMonthly({ ...board, ...change }));
console.log('Monthly standings passed: 96 UTC months, ties, missed rounds, versioned responses and trophies.');
