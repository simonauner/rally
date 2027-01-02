import assert from 'node:assert/strict';
import { CAR_PRICES, newCareer, STAGE_TARGETS, TIERS, tierOf } from '../src/career/career';
import { afterLeg, enteredEvent, eventWeather, isProgress, raceRivals, type CarDamage, CHAMPIONSHIPS, championshipKm, championshipPrize, championshipUnlocked, legWeather, newProgress, TIER_WINS, withFinish, withWin } from '../src/career/championship';
import { calendarEntries, winPreview } from '../src/career/calendar';
import { championshipPreview, rallyMark } from '../src/career/championshipPreview';
import { eventStage, legBrief, nextService, rulesSummary, scoreEvent, eventRules, hasServiceBefore, rulesOf } from '../src/career/eventRules';
import { stageByName } from '../src/physics/stage';
import { entryList } from '../src/career/rivalView';
import { cupById } from '../src/career/cupDefs';
import { raceSpec } from '../src/career/carClass';
import { splitTargets } from '../src/career/splitCue';
import { weeklyChallenge } from '../src/career/weekly';
import { rivalId, standings } from '../src/career/rivals';

assert.equal(CHAMPIONSHIPS.length, 18);
// Calendar filters are per class, including older finishes whose placing has left the history.
{
  const first = CHAMPIONSHIPS[0]!;
  const fresh = newCareer();
  const open = calendarEntries(fresh, 1);
  assert.deepEqual(open.filter(row => row.goal === 'unplayed').map(row => row.def), CHAMPIONSHIPS.slice(0, 3));
  assert.deepEqual(winPreview(fresh, 1, open[0]!, open).rallies.map(row => row.def), [CHAMPIONSHIPS[3]]);
  assert.equal(calendarEntries(fresh, 1)[3]!.open, false);
  const finish = withFinish(fresh, first, 2, 600, 'Kvarn 240 GL', 1);
  assert.equal(calendarEntries(finish, 1)[0]!.goal, 'rematch');
  const medium = withWin(finish, first, 1, 'medium');
  const row = calendarEntries(medium, 1)[0]!;
  assert.equal(row.goal, 'higher');
  assert.equal(row.next, 'hard');
  const hard = withWin(medium, first, 1, 'hard');
  assert.equal(calendarEntries(hard, 1)[0]!.next, 'elite');
  assert.equal(calendarEntries(withWin(hard, first, 1, 'elite'), 1)[0]!.goal, undefined);
  const four = CHAMPIONSHIPS.slice(0, 4).reduce((c, ch) => withWin(c, ch, 1), fresh);
  const rows = calendarEntries(four, 1);
  assert(winPreview(four, 1, rows[4]!, rows).opensClass);
  assert.equal(calendarEntries(withWin(four, rows[4]!.def, 1), 2)[0]!.goal, 'unplayed');
}

const descriptions = new Set<string>();
for (const def of CHAMPIONSHIPS) {
  const snapshot = structuredClone(def);
  const preview = championshipPreview(def);
  assert(preview.intro && preview.surface && preview.light);
  descriptions.add(preview.intro);
  assert.deepEqual(preview.legs.map(l => l.name), def.legs);
  assert(Math.abs(preview.legs.reduce((s, l) => s + l.km, 0) - championshipKm(def)) < 1e-6);
  assert(!hasServiceBefore(def, 0));
  for (const [i, leg] of preview.legs.entries()) {
    assert(leg.km > 0);
    assert.equal(leg.service, i < def.legs.length - 1);
    const reverse = stageByName(leg.name)!.forestParts?.[0]?.reverseEnd !== undefined;
    assert.equal(reverse, !def.long && i === def.legs.length - 1);
    assert.equal(reverse, leg.name.endsWith(' baklänges'));
  }
  assert.deepEqual(def, snapshot);
  const explicit = { ...def, rules: eventRules('class') };
  assert.deepEqual(rulesOf(def), rulesOf(explicit));
  assert.deepEqual(preview, championshipPreview(explicit));
  for (const tier of TIERS) {
    for (const place of [1, 2, 3, 4]) {
      assert.deepEqual(championshipPrize(explicit, tier, place, 'medium'), championshipPrize(def, tier, place, 'medium'));
    }
    const car = Object.keys(CAR_PRICES).find(c => tierOf(c) === tier)!;
    const p = newProgress(def, car, 257 * tier);
    assert.equal(enteredEvent(p), def);
    const loaded = JSON.parse(JSON.stringify(p));
    delete loaded.rules; // A regular event already in progress before rule snapshots.
    def.legs.forEach((_, i) => assert.equal(legWeather(p, i), legWeather(loaded, i)));
  }
  const mark = rallyMark(def.id);
  if (mark) {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const p = newProgress(def, 'Ljung 1600 S', seed);
      assert.equal(entryList(p).html.includes('Hemmaförare'), p.rivals!.some(r => rivalId(r) === mark.local));
    }
  }
}
assert.equal(descriptions.size, 18);
assert.equal(CHAMPIONSHIPS.filter(d => rallyMark(d.id)).length, 2);

// Discovery fixture for 3B. A single optional stage at the next-class milestone
// would give a taste four wins earlier without making the rally itself available.
const firstLong = CHAMPIONSHIPS.find(d => d.long)!;
let career = newCareer();
for (let wins = 0; wins <= 9; wins++) {
  assert.equal(championshipUnlocked(career, firstLong, 1), wins === 9);
  if (wins === TIER_WINS) {
    assert.equal(wins, 5);
    const trial = championshipPreview(firstLong).legs[0]!;
    assert.equal(trial.name, 'Grönlund–Backarna');
    assert.equal(trial.km, 8.759);
    assert.equal(STAGE_TARGETS[trial.name]![0], 357);
    assert.equal(stageByName(trial.name)!.light ?? 'day', 'day');
    assert(!stageByName(trial.name)!.winter);
  }
  if (wins < 9) career = withWin(career, CHAMPIONSHIPS[wins]!, 1);
}
console.log('Championship previews: all 18 routes, default rules, local drivers and long-event discovery passed.');


const broken: CarDamage = {
  lamps: [1, 0.6], lightBar: 1, lost: ['headlight-left'],
  body: { front: 0.4, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0.2, 0, 0, 0], powerFactor: 0.93,
};
const car = 'Kvarn 240 GL';
const midnight = cupById('midnight-cup')!;
const alternate = cupById('rwd-cup')!;
const power = cupById('turbo-cup')!;
const vintage = cupById('vintage-cup')!;
const marathon = cupById('works-cup')!;
const start = (d: typeof midnight) => ({ ...newProgress(d, car, 333, 'easy', raceSpec(car, {})), attemptId: 'cup-333' });

assert.deepEqual(alternate.legs.map((_, i) => hasServiceBefore(alternate, i)), [false, false, true, false]);
assert.deepEqual(nextService(alternate, 0), { km: 6.889, end: 2, finish: false });
assert.deepEqual(nextService(alternate, 2), { km: 6.8, end: 4, finish: true });
assert.deepEqual(nextService(marathon, 0), { km: 22.357, end: 2, finish: true });
assert(legBrief(alternate, 2).includes('6,8 km'));
assert(rulesSummary(alternate).includes('varannan'));
assert.deepEqual(vintage.legs.map((_, i) => legWeather(start(vintage), i)), ['rain', 'wetOvercast', 'rain']);
const nightEntry = start(midnight);
assert.equal(nightEntry.rules!.version, 1);
assert.notEqual(midnight.rules, nightEntry.rules);
assert(isProgress(nightEntry));
assert(!isProgress({ ...nightEntry, rules: { ...nightEntry.rules, version: 99 } }));
assert(!isProgress({ ...nightEntry, rules: { ...nightEntry.rules, service: 'between' } }));
assert(!isProgress({ ...nightEntry, rules: undefined }));
assert(isProgress({ ...newProgress(CHAMPIONSHIPS[0]!, car, 1), rules: undefined }));
assert(isProgress({ ...start(cupById('stock-cup')!), rules: undefined }));
assert.equal(midnight.legs.length, 3);
for (const [i, name] of midnight.legs.entries()) {
  const ordinary = stageByName(name)!;
  const dark = eventStage(midnight, i);
  assert.equal(dark.light, 'night');
  assert.equal(ordinary.light ?? 'day', 'day');
  assert.equal(dark.points, ordinary.points);
  assert.equal(dark.credit, ordinary.credit);
  assert(!hasServiceBefore(midnight, i));
}
for (const d of [midnight, alternate]) {
  const p = start(d);
  const next = afterLeg(raceRivals(p, 230), 230, broken, true);
  assert.deepEqual(next.damage, broken);
  const reload = JSON.parse(JSON.stringify(next));
  assert(isProgress(reload));
  assert.deepEqual(reload, next);
  assert.equal(legWeather(reload), legWeather(next));
  if (d === midnight) {
    assert.equal(eventStage(enteredEvent(reload), 1).light, 'night');
    assert(legBrief(enteredEvent(reload), 1, reload.damage!).includes('Skadad belysning'));
  }
  const repaired = afterLeg(raceRivals(reload, 240), 240, broken, true);
  assert.deepEqual(repaired.damage, d === midnight ? broken : null);
}

const times = [90, 90, 90.004];
const field = standings([
  { name: 'A', pace: 1, times: [90, 90, 90] },
  { name: 'B', pace: 1, times: [87, 87, 91] },
  { name: 'C', pace: 1, times: [86, 90, 92] },
], times);
assert.equal(scoreEvent(power, 2, field), field);
assert.equal(scoreEvent(midnight, 3, field), field);
assert.equal(splitTargets({ ...start(power), leg: 2, times: [90, 90] }, 'clear', [], null, 2), undefined);
const ranked = scoreEvent(power, 3, field);
assert.deepEqual(ranked.map(s => [s.place, s.total, s.bonus]), [[1, 265, 5], [1, 265, 5], [3, 265, 0], [4, 268, 0]]);
assert.equal(field[0]!.name, 'B');
assert.equal(ranked.find(s => s.player)!.place, 1);
// 10 can preview a mixed final without registering a championship or changing the weekly draw.
const trialFinal = {
  id: 'test-final', name: 'Final', pace: 0.94,
  legs: ['Grinsbol', 'Tollesrud', 'Kråksten', 'Lindås', 'Näs', 'Rickleån', 'Åsjön', 'Altarliden', 'Trollberget', 'Trollberget baklänges'],
  rules: eventRules('class', { service: 'alternate', weather: 'demanding' }),
};
assert.deepEqual(eventWeather(trialFinal), ['rain', 'wetOvercast', 'rain', 'wetOvercast', 'snowfall', 'thaw', 'snowfall', 'thaw', 'snowfall', 'thaw']);
assert.deepEqual(trialFinal.legs.flatMap((_, i) => hasServiceBefore(trialFinal, i) ? [i] : []), [2, 4, 6, 8]);
assert.equal(eventStage(trialFinal, 9).light, 'night');
for (let week = 2973; week < 3073; week++) {
  const challenge = weeklyChallenge(week);
  assert.notEqual(challenge.stage.light, 'night');
  assert(!['fog', 'thaw'].includes(challenge.weather));
}
console.log('Special rules: service, damage, lighting, weather, reload and final-stage bonus ties passed.');
