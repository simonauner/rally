import assert from 'node:assert/strict';
import { isCareerState } from '../src/account/protocol';
import { isRivalHistory } from '../src/account/rivalHistory';
import { newCareer, tierOf } from '../src/career/career';
import { afterLeg, CHAMPIONSHIPS, isProgress, newProgress, raceRivals, startOrder } from '../src/career/championship';
import { newRivals, recordRivalMeetings, RIVAL_COUNT, rivalId, standings } from '../src/career/rivals';
import { entryList, rematchHeadline } from '../src/career/rivalView';

const start = newCareer();
const def = CHAMPIONSHIPS[0]!;
const car = 'Kvarn 240 GL';
const first = newProgress(def, car, 42);
assert.equal(entryList(first).note, undefined);
assert.equal(rematchHeadline(first), '');
assert.equal(startOrder(first).length, RIVAL_COUNT + 1);
const old = { ...first, rivals: first.rivals!.map(({ name, times, pace }) => ({ name, times, pace })) };
assert(isProgress(old));
assert.deepEqual(old.rivals.map(rivalId), first.rivals!.map(v => v.id));
assert(!isProgress({ ...first, rivals: [{ ...first.rivals![0], id: '<svg>' }] }));
assert(!isProgress({ ...first, rivals: [{ ...first.rivals![0], car: '<svg>' }] }));
const damage = { body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1 };
const driven = afterLeg(raceRivals(first, 111), 111, damage, true);
const resumed = JSON.parse(JSON.stringify(driven));
assert(isProgress(resumed));
assert.deepEqual(raceRivals(driven, 126), raceRivals(resumed, 126));
const legacy = afterLeg(raceRivals(old, 111), 111, damage, true);
assert.deepEqual(standings(raceRivals(driven, 126).rivals!, [111, 126]), standings(raceRivals(legacy, 126).rivals!, [111, 126]));

const majken = { name: 'Majken Mittdiph', pace: 0.9, times: [91.60] };
const other = { ...majken, name: 'Tore Turbohm', times: [110] };
const race = { id: def.id, tier: 1, rivals: [majken, majken, other, { ...majken, name: 'Unknown' }], times: [100] };
const before = recordRivalMeetings(start, race);
assert.equal(start.rivalHistory, undefined);
assert(isCareerState(before));
assert.equal(Object.keys(before.rivalHistory!).length, 2);
const id = rivalId(majken)!;
const previous = before.rivalHistory![id]!;
assert.equal(previous.losses, 1);
assert.equal(previous.wins, 0);
assert.equal(previous.ties, 0);
assert.equal(previous.tier, 1);
assert.equal(previous.event, def.id);
assert.equal(previous.gap.toFixed(2), '8.40');
assert.equal(rivalId({ ...majken, id, name: 'New name' }), id);
const rematch = { ...first, rivals: [majken, other] };
assert.match(entryList(rematch, before.rivalHistory).note!, /Majken Mittdiph.*8,40 s före/);
const after = recordRivalMeetings(before, { ...race, tier: 2, times: [88.39] });
assert.equal(after.rivalHistory![id]!.tier, 2);
assert.match(rematchHeadline(rematch, before.rivalHistory, after.rivalHistory), /Revansch!.*Majken Mittdiph.*3,21 s efter.*1–1/);
const tied = recordRivalMeetings(after, { ...race, times: [91.6] });
assert.equal(tied.rivalHistory![id]!.ties, 1);
assert.equal(tied.rivalHistory![id]!.gap, 0);
assert(isCareerState(JSON.parse(JSON.stringify(tied))));
assert.equal(recordRivalMeetings(tied, { ...race, times: [] }), tied);
for (const bad of [null, [], { invalid: previous }, ...[{ event: '<svg>' }, { tier: 5 }, { gap: Infinity }, { losses: -1 }, { ties: 0.1 }].map(patch => ({ [id]: { ...previous, ...patch } }))]) {
  assert(!isRivalHistory(bad));
  assert(!isCareerState({ ...start, rivalHistory: bad }));
}

const opponents = first.rivals!.map((v, i) => ({ ...v, times: [90 + i] }));
const history = recordRivalMeetings(start, { ...race, rivals: opponents }).rivalHistory!;
const seen = new Set<string>();
const cars = new Set<string>();
let missed = false;
for (let seed = 0; seed < 100; seed++) {
  const field = newRivals(seed, 0.97, 2, history);
  assert.deepEqual(field, newRivals(seed, 0.97, 2, history));
  assert.equal(new Set(field.map(v => v.id)).size, RIVAL_COUNT);
  assert.equal(new Set(field.map(v => v.name)).size, RIVAL_COUNT);
  assert(field.every(v => tierOf(v.car!) === 2));
  assert.equal(field.filter(v => history[v.id!]).length, 2);
  field.forEach(v => seen.add(v.id!));
  const familiar = field.find(v => v.id === opponents.at(-1)!.id);
  if (familiar) cars.add(familiar.car!);
  else missed = true;
  for (const d of CHAMPIONSHIPS) {
    const run = (withHistory: boolean) => {
      const p = newProgress(d, car, seed, 'medium', undefined, withHistory ? history : undefined);
      return raceRivals(p, 94).rivals!.map(v => [v.pace, ...v.times]);
    };
    assert.deepEqual(run(true), run(false), d.name);
  }
}
assert(seen.size > RIVAL_COUNT * 2 && missed && cars.size >= 2);
console.log('Rivals: seeded returns, promotion, absences, legacy standings, history, ties and rematch. Pace unchanged in', 100 * CHAMPIONSHIPS.length, 'fields.');
