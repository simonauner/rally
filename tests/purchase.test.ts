import assert from 'node:assert/strict';
import { careerOf, isCareerState, type CareerState } from '../src/account/protocol';
import { buyCar, buyUpgrade, CAR_PRICES, migrateCareer, newCareer, salePrice, sellCar } from '../src/career/career';
import { carUnlocked } from '../src/career/championship';
import { dealerQuote, toggleDreamCar } from '../src/career/purchase';

const starter = 'Kvarn 240 GL';
const works = 'Brenner 5T Coupé Rally';
const initial = newCareer();
assert(isCareerState(initial));
const marked = toggleDreamCar(initial, starter);
const changed = toggleDreamCar(marked, works);
assert.equal(marked.dreamCar, starter);
assert.deepEqual(changed, { ...initial, dreamCar: works });
assert.deepEqual(toggleDreamCar(changed, works), initial);
assert.equal(toggleDreamCar(changed, 'withdrawn'), changed);
assert.equal(carUnlocked(changed, works), false);
assert.equal(buyCar(changed, works), 'poor');
assert.equal(changed.dreamCar, works);
assert.deepEqual(careerOf([JSON.stringify(changed), 1]), changed);
for (const dreamCar of ['', '<x>', 'x'.repeat(41), [], null, 0]) assert(!isCareerState({ ...initial, dreamCar }));
assert.equal(migrateCareer({ ...initial, dreamCar: 'withdrawn' }).dreamCar, undefined);

function bought(result: CareerState | string) {
  assert(typeof result === 'object');
  return result;
}
const current = bought(buyCar({ ...changed, money: 100000 }, starter));
assert.equal(current.dreamCar, works);
assert.equal(toggleDreamCar(current, starter), current);
assert.equal(migrateCareer({ ...current, dreamCar: starter }).dreamCar, undefined);
const upgraded = bought(buyUpgrade(current, starter, 'rallytyres'));
const sold = sellCar(upgraded, starter)!;
const gap = (state: CareerState) => dealerQuote(state, works).balance;
assert(gap(current) < 0);
assert(gap(upgraded) < gap(current));
assert.equal(gap(sold), gap(upgraded) + salePrice(upgraded, starter));
const reward = { ...sold, money: sold.money + 5000 };
assert.equal(gap(reward), gap(sold) + 5000);
const synced = careerOf([JSON.stringify({ ...reward, money: CAR_PRICES[works] }), 2])!;
assert.equal(gap(synced), 0);
assert.equal(synced.dreamCar, works);

const first = bought(buyCar(marked, starter));
assert.equal(first.money, dealerQuote(marked, starter).balance);
assert.equal(first.dreamCar, undefined);
assert.equal(buyCar(first, starter), 'unknown');
assert.equal(sellCar({ ...first, money: 50000 }, starter)!.dreamCar, undefined);
console.log('Dealer favourite, wallet and purchase checks passed.');
