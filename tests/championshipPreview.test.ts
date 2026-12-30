import assert from 'node:assert/strict';
import { CAR_PRICES, newCareer, STAGE_TARGETS, TIERS, tierOf } from '../src/career/career';
import { CHAMPIONSHIPS, championshipKm, championshipPrize, championshipUnlocked, legWeather, newProgress, TIER_WINS, withWin } from '../src/career/championship';
import { championshipPreview, rallyMark } from '../src/career/championshipPreview';
import { eventRules, hasServiceBefore, rulesOf } from '../src/career/eventRules';
import { stageByName } from '../src/physics/stage';
import { entryList } from '../src/career/rivalView';
import { rivalId } from '../src/career/rivals';

assert.equal(CHAMPIONSHIPS.length, 18);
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
    const loaded = JSON.parse(JSON.stringify(p));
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
