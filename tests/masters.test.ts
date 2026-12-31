import assert from 'node:assert/strict';
import { isCareerState, type CareerState } from '../src/account/protocol';
import { buyCar, carWith, newCareer, sellCar, TIERS } from '../src/career/career';
import {
  afterLeg, CHAMPIONSHIPS, championshipById, championshipKm, championshipUnlocked, enteredEvent, eventWeather,
  isProgress, legWeather, raceRivals, regularChampionshipById, tierWins, withFinish, withWin,
} from '../src/career/championship';
import { decider } from '../src/career/drama';
import { eventStage, hasServiceBefore, legBrief, nextService } from '../src/career/eventRules';
import { celebrateQualification, finishMasters, mastersEntry, MASTERS_PODIUM, MASTERS_QUALIFIED, MASTERS_TROPHY, qualification } from '../src/career/masters';
import { MASTERS } from '../src/career/mastersDef';
import { loadChampionship, saveCareer, saveChampionship } from '../src/career/store';
import { surfaceShares } from '../src/physics/stage';

const car = 'Kvarn 240 GL';
const fresh: CareerState = { ...newCareer(), garage: { [car]: carWith(car, ['turbokit']) } };
const longs = CHAMPIONSHIPS.filter(d => d.long);
const one = withWin(fresh, longs[0]!, 4);
const twice = withWin(one, longs[0]!, 3, 'hard');
assert.deepEqual(qualification(twice), { class4: true, long: 1, qualified: false });
assert(!qualification(withWin(withWin(fresh, longs[0]!, 2), longs[1]!, 3)).qualified);
assert.equal(celebrateQualification(twice), twice);
assert.equal(mastersEntry(twice, car, 'easy', 1, 1), null);
const qualified = withWin(twice, longs[1]!, 1);
assert.deepEqual(qualification(qualified), { class4: true, long: 2, qualified: true });
assert(!qualified.history && !qualified.rivalHistory);
assert(qualification(withFinish(withFinish(fresh, longs[0]!, 1, 999, car, 1), longs[1]!, 1, 887, car, 4)).qualified);
const old = { ...fresh, history: longs.slice(0, 2).map((d, at) =>
  ({ kind: 'championship' as const, name: d.name, car: 'Hoshi 2.0 4WD Rally', at, place: 1, amount: 0 })) };
assert(qualification(old).qualified);
const celebrated = celebrateQualification(qualified);
assert.deepEqual(celebrated.specialClaims, [MASTERS_QUALIFIED]);
assert.equal(celebrateQualification(celebrated), celebrated);
assert.equal(championshipById(MASTERS.id), MASTERS);
assert.equal(regularChampionshipById(MASTERS.id), null);
assert(!TIERS.some(k => championshipUnlocked(celebrated, MASTERS, k)));

const launch = (c: CareerState, seed = 12) => mastersEntry(c, car, 'easy', seed, 2000)!;
const p = launch(celebrated);
assert(isProgress(p));
assert.equal(mastersEntry(celebrated, car, 'elite', 2, 1), null);
assert(p.spec!.tier > 1 && p.spec!.parts.turbokit);
assert(!isProgress({ ...p, rules: { ...p.rules, weather: ['clear'] } }));
assert(!isProgress({ ...p, spec: undefined }));
assert.equal(new Set(p.rivals!.map(r => r.id)).size, 7);
assert.deepEqual(launch(celebrated).rivals, p.rivals);
assert.notDeepEqual(launch(celebrated, 11).rivals, p.rivals);
const known = { ...celebrated, rivalHistory: Object.fromEntries(Array.from({ length: 10 }, (_, i) =>
  ['r' + String(i + 1).padStart(2, '0'), { wins: 0, losses: i + 1, ties: 0, tier: 4, gap: i + 1, event: 'skogsrallyt' }])) };
assert.deepEqual(launch(known).rivals!.map(r => r.id), ['r10', 'r09', 'r08', 'r07', 'r06', 'r05', 'r04']);
assert.equal(launch({ ...known, rivalHistory: { r05: known.rivalHistory.r05! } }).rivals![0]!.id, 'r05');

const weather = eventWeather(MASTERS);
assert.equal(weather.length, 10);
assert.equal(championshipKm(MASTERS), 56.627);
assert.deepEqual(MASTERS.legs.flatMap((_, i) => hasServiceBefore(MASTERS, i) ? [i] : []), [2, 4, 6, 8]);
assert.deepEqual(nextService(MASTERS, 8), { km: 10.987, end: 10, finish: true });
assert(legBrief(MASTERS, 8).includes('lyktorna'));
assert((surfaceShares(eventStage(MASTERS, 3)).asphalt ?? 0) > 0.2);
let next = p;
for (let i = 0; i < 10; i++) {
  const stage = eventStage(enteredEvent(next), i);
  assert(stage.credit);
  assert.equal(legWeather(next), weather[i]);
  assert.equal(!!stage.winter, i >= 6);
  assert.equal(stage.light === 'night', i >= 8);
  if (stage.winter) assert(!['rain', 'wetClear', 'wetOvercast'].includes(weather[i]!));
  else assert(!['thaw', 'snowfall'].includes(weather[i]!));
  if (i === 9) break;
  const damage = { body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1, lamps: [1, 0] };
  next = JSON.parse(JSON.stringify(afterLeg(raceRivals(next, 100), 100, damage, true)));
  assert(isProgress(next));
  assert.equal(next.damage === null, (i + 1) % 2 === 0);
  assert.deepEqual(next.spec, p.spec);
}
assert(decider(next.rivals, next.times, 5.494));
assert.equal(finishMasters(celebrated, next, 1), celebrated);
const last = raceRivals(next, 99);
const fail = finishMasters(celebrated, last, 9999);
assert.equal(fail.masters?.place, 8);
assert.equal(fail.money, celebrated.money);
assert(!fail.specialClaims?.includes(MASTERS_TROPHY));
const retry = { ...last, attemptId: 'masters-retry' };
const podiumTime = retry.rivals!.map(r => r.times.reduce((a, b) => a + b, 0)).sort((a, b) => a - b)[0]! - 900 + 0.001;
const podium = finishMasters(fail, retry, podiumTime);
assert.equal(podium.masters?.place, 2);
assert.equal(podium.money, fail.money + MASTERS_PODIUM);
assert(!podium.specialClaims?.includes(MASTERS_TROPHY));
const winner = { ...last, attemptId: 'masters-win' };
const won = finishMasters(podium, winner, 99);
assert.equal(won.masters?.place, 1);
assert.equal(won.money, podium.money);
assert.equal(finishMasters(won, winner, 99), won);
const replay = finishMasters(won, { ...last, attemptId: 'masters-repeat' }, 98);
assert.equal(replay.money, won.money);
assert.equal(replay.masters?.time, 998);
assert.equal(replay.specialClaims!.filter(id => id === MASTERS_TROPHY).length, 1);
assert.deepEqual(replay.wonOn, celebrated.wonOn);
assert.deepEqual(replay.finished, celebrated.finished);
assert.deepEqual(TIERS.map(k => tierWins(replay, k)), TIERS.map(k => tierWins(celebrated, k)));
assert(isCareerState(replay));
assert(!isCareerState({ ...won, masters: { ...won.masters, car: '<invalid>' } }));
assert(!isCareerState({ ...won, masters: { ...won.masters, place: 0 } }));
const sold = sellCar(replay, car)!;
assert.deepEqual(sold.masters, replay.masters);
assert(sold.specialClaims?.includes(MASTERS_TROPHY));
assert.equal(mastersEntry(sold, car, 'easy', 2, 3), null);
const again = buyCar(sold, car);
assert(typeof again !== 'string');
assert.equal(launch(again).spec?.tier, 1);
assert.deepEqual(again.masters, replay.masters);
assert(qualification({ ...celebrateQualification(old), history: [] }).qualified);

// Interruption between writing the result and clearing progress must never restart the last leg.
const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
} });
saveCareer(celebrated, 1);
saveChampionship(next);
assert.deepEqual(loadChampionship(), next);
saveChampionship(null);
assert.equal(loadChampionship(), null);
saveChampionship(next);
saveCareer(fail, 2);
assert.equal(loadChampionship(), null);
Reflect.deleteProperty(globalThis, 'localStorage');
console.log('Masters qualification, route, service, rivals, frozen entry, podium, victory, retry and reload passed.');
