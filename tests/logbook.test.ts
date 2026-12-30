import assert from 'node:assert/strict';
import { CAREER_KEY, isCareerState, MAX_CAREER_LENGTH, MAX_HISTORY, sanitize, type CareerState } from '../src/account/protocol';
import { buyCar, buyUpgrade, CAR_PRICES, logged, migrateCareer, newCareer, offerPart, restoreStock, sellCar, serviceBill, settleService } from '../src/career/career';
import { CHAMPIONSHIPS, newProgress } from '../src/career/championship';
import { finishStory } from '../src/career/drama';
import { accountFor, bookOf } from '../src/career/ledger';
import { finishFacts, horsepower, recordFinish, rememberBuilds, retireEntry, settledAttempt } from '../src/career/logbook';
import { loadChampionship, saveCareer, saveChampionship } from '../src/career/store';
import { buyCosmetic } from '../src/career/garage';

const car = 'Ljung 1600 S';
const def = CHAMPIONSHIPS[0]!;
const stock = rememberBuilds(buyCar({ ...newCareer(), money: 500000 }, car) as CareerState);
assert.ok(bookOf(stock, car).firstCar);
assert.equal(bookOf(stock, car).costs.purchase, CAR_PRICES[car]);
const offer = offerPart(stock, car, 'exhaust')!;
const tuned = rememberBuilds(buyUpgrade(stock, car, 'exhaust') as CareerState);
assert.equal(bookOf(tuned, car).costs.parts, offer.price);
assert.ok(horsepower(tuned, car) > horsepower(stock, car));
const restored = rememberBuilds(restoreStock(tuned, car) as CareerState);
assert.equal(bookOf(restored, car).hp, horsepower(tuned, car));
const dressed = buyCosmetic(restored, car, { name: 'Dekor', slot: 'trim', id: 'trim', price: 600 }) as CareerState;
const serviced = settleService(dressed, car, serviceBill(dressed, car, 40000, 20000));
const paid = accountFor(serviced, car, 'repairs', 1250, 250);
assert.deepEqual(bookOf(paid, car).costs, { purchase: 35000, parts: offer.price, service: 1800, repairs: 1250, saved: 250, cosmetics: 600, prizes: 0 });

function event(seed: number, gap: number) {
  const p = newProgress(def, car, seed, 'hard');
  const times = [110, 100, 100, 90 + gap];
  const rivals = p.rivals!.map((v, i) => ({ ...v, times: [100, 100, 100, 100 + i] }));
  return finishFacts(def, { ...p, rivals }, times, finishStory(rivals, times), 10000, 1500, serviceBill(stock, car, 0, 10000), []);
}
const first = event(1, -2);
const finished = recordFinish(logged(paid, { kind: 'championship', name: def.name, car, place: 1, amount: 11500 }), first);
assert.ok(isCareerState(finished));
assert.equal(bookOf(finished, car).costs.prizes, 11500);
assert.equal(bookOf(finished, car).firstWins['1-hard'], def.name);
assert.equal(bookOf(finished, car).comeback?.value, 7);
assert.equal(Object.keys(finished.rivalHistory!).length, 7);
assert.ok(settledAttempt(finished, newProgress(def, car, 1)));
assert.equal(recordFinish(finished, first), finished);
const second = recordFinish(finished, event(2, -0.5));
assert.equal(bookOf(second, car).closest?.value, 0.5);
assert.equal(bookOf(second, car).widest?.value, 2);
const retired = retireEntry(second, newProgress(def, car, 3));
assert.equal(retireEntry(retired, newProgress(def, car, 3)), retired);
assert.equal(bookOf(retired, car).streak, 0);
assert.equal(bookOf(retired, car).longest, 2);
assert.equal(bookOf(retired, car).retired, 1);
assert.deepEqual(retired.rivalHistory, second.rivalHistory);
const lost = recordFinish(recordFinish(retired, event(4, -1)), event(5, 1));
assert.equal(bookOf(lost, car).streak, 0);
const sold = sellCar(lost, car)!;
const bought = buyCar(sold, car) as CareerState;
assert.equal(bookOf(bought, car).costs.purchase, 70000);
assert.equal(bookOf(bought, car).closest?.value, 0.5);
assert.equal(bookOf(bought, car).firstCar, true);

const migrated = migrateCareer({ ...finished, logbooks: { 'Ljung 2000 16V': bookOf(finished, car) } });
assert.deepEqual(bookOf(migrated, 'Kaze 1.8 R'), bookOf(finished, car));

const legacy = { ...newCareer(), history: Array.from({ length: MAX_HISTORY }, (_, at) =>
  ({ kind: 'championship' as const, car, name: def.name, amount: 1000, place: 1, at })) };
const old = bookOf(legacy, car);
assert.ok(old.partial && !old.firstCar && !old.bought && !old.closest && !old.longest);
assert.equal(old.costs.prizes, MAX_HISTORY * 1000);
assert.equal(old.firstWin, def.name);
for (const bad of [{ streak: -1 }, { closest: { event: '<bad>', value: 1 } }, { firstWins: { unknown: 'X' } }, { costs: {} }]) {
  assert.ok(!isCareerState({ ...stock, logbooks: { [car]: { ...old, ...bad } } }));
}
let many = bought;
for (let seed = 6; seed < 80; seed++) many = recordFinish(many, event(seed, -1));
assert.equal(many.settledAttempts?.length, 32);
const full = { ...many, history: legacy.history, logbooks: Object.fromEntries(Object.keys(CAR_PRICES).map(k => [k, bookOf(many, car)])) };
const encoded = JSON.stringify(full);
assert.ok(encoded.length < MAX_CAREER_LENGTH / 2);
assert.ok(sanitize({ [CAREER_KEY]: [encoded, 123] })[CAREER_KEY]);
// The career write succeeded but the browser closed before the championship key was removed.
const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
} });
saveChampionship(newProgress(def, car, 1));
saveCareer(finished, 1);
assert.equal(loadChampionship(), null);
saveChampionship({ ...newProgress(def, car, 1), attemptId: 'new-1' });
assert.equal(loadChampionship()?.attemptId, 'new-1');
Reflect.deleteProperty(globalThis, 'localStorage');
console.log('Car history, ownership, standings, finances and save checks passed');
