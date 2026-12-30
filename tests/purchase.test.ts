import assert from 'node:assert/strict';
import { careerOf, isCareerState, type CareerState } from '../src/account/protocol';
import { buyCar, buyUpgrade, CAR_PRICES, migrateCareer, newCareer, salePrice, sellCar } from '../src/career/career';
import { carUnlocked } from '../src/career/championship';
import { dealerQuote } from '../src/career/purchase';

const starter = 'Kvarn 240 GL';
const works = 'Brenner 5T Coupé Rally';
const initial = newCareer();
assert(isCareerState(initial));
assert.equal(carUnlocked(initial, works), false);
assert.equal(buyCar(initial, works), 'poor');
const legacy = careerOf([JSON.stringify({ ...initial, dreamCar: works }), 1])!;
assert.deepEqual(migrateCareer(legacy), initial);

function bought(result: CareerState | string) {
  assert(typeof result === 'object');
  return result;
}
const current = bought(buyCar({ ...initial, money: 100000 }, starter));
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

const first = bought(buyCar(initial, starter));
assert.equal(first.money, dealerQuote(initial, starter).balance);
assert.equal(buyCar(first, starter), 'unknown');
console.log('Dealer wallet and purchase checks passed.');
