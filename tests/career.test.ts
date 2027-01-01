import { CAREER_KEY, isCareerState, isOldCareerState, MAX_CAREER_LENGTH, MAX_HISTORY, replaces, sanitize, type Stamped } from '../src/account/protocol';
import { awaitsFirstCar, carriesDeals, dressWorks, mainBonus, mainOn, salePrice, sellCar, dealDecals, quote, serviceBill, settleService, applyUpgrades, carWith, fittedLevels, buyCar, buyPaint, FACTORY_PAINT_PRICE, TIER_PACE, TIER_PRIZE, TIERS, type Tier, fitRims, isWorks, levelOf, PAINTS, logged, migrateCareer, buyUpgrade, claimDailyBonus, DAILY_BONUS, FINISH_PRIZE, MEDALS, newCareer, prizeFor, adjustUpgrade, START_MONEY, tierOf, upgradesFor, UPGRADES } from '../src/career/career';
import { EN_NAMES } from '../src/i18n';
import { afterLeg, finishedCount, withFinish, bestPlace, hasWon, newUnlocks, wonDifficulties, carUnlocked, closestTier, CHAMPIONSHIPS, championshipPrize, championshipUnlocked, difficultyOf, openTiers, tierHint, tierUnlocked, tierWins, unlockHint, withWin, isProgress, startOrder, aheadOnRoad, legWeather, newProgress, raceRivals, repairCost, repairQuotes, bodyBill, partCosts, repairPart, type CarDamage } from '../src/career/championship';
import { raceLeg, RIVAL_COUNT, standings } from '../src/career/rivals';
import { STAGE_TARGETS } from '../src/career/career';
import { CARS, kvarn240, henryTurbo4x4, kaze18r } from '../src/physics/params';
import { stageByName, STAGES } from '../src/physics/stage';
import { rollWeather, type Weather, WEATHER_NAMES, WEATHER_SLOWDOWN, weatherName } from '../src/physics/weather';
import { carSpecs } from '../src/physics/specs';
import { checkRun, JOINED, settleWeek, traceOf, TRACE_HZ, weeklyChallenge, weeklyPrize } from '../src/career/weekly';
import { boardKey, boardStage, checkBoardRun } from '../src/career/board';
import { recordKey } from '../src/account/protocol';
import { FULL_STAGES } from '../src/physics/stage';
import { Stage, START_S } from '../src/physics/stage';
import { stageTargets } from '../src/career/career';
import { mainOffers, partsGain, declineOffer, DEAL_FINISHES, endDeal, finishCount, finishesLeft, signDeal, sponsorOffers, winCount, withOffers } from '../src/career/deals';
import { COMPANIES, mainSponsor, partners, MAX_EXTENDED } from '../src/career/sponsors';
import { buildProfile, PROFILES } from '../src/devProfiles';
import { isDriverName, weekEnd, weekOf, type CareerState, type OwnedCar, type HistoryEntry } from '../src/account/protocol';
import { ACHIEVEMENTS, addedDamage, catchUp, championshipEvent, drivetrainOf, guideStep, levelPrize, recordChampionship, recordRun, seeded, unlockAll, withCount } from '../src/career/achievements';
import { CAR_PAINTS } from '../src/career/paints';
import { carLevel, LEVEL_KM, LEVEL_PAINTS, LEVEL_RIMS, levelProgress, MAX_LEVEL, NO_STATS } from '../src/career/levels';
import { STAGE_LENGTHS } from '../src/physics/real/lengths';
import { hasLogo } from '../src/render/logos';
import { worn } from '../src/render/variants';
import { resolutionPressure, stepAuto } from '../src/resolution';
import * as THREE from 'three/webgpu';
import { TILE, tiled, tileCuller } from '../src/render/tiles';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}

const CAR = 'Kvarn 240 GL';
/** A car just bought. */
const STOCK: OwnedCar = { owned: [], fitted: {} };
/** One in format 4, and the start of a career in it. */
const OLD_STOCK = { upgrades: {} };
const OLD = { money: START_MONEY };

// 1. New career without a car, first car, purchases and daily bonus.
{
  const fresh = newCareer();
  check('new career without a car', fresh.money === START_MONEY && Object.keys(fresh.garage).length === 0 && isCareerState(fresh), `${fresh.money} kr`);
  const affordable = ['Kvarn 240 GL', 'Ljung 1600 S'].every((car) => typeof buyCar(fresh, car) === 'object') && buyCar(fresh, 'Kvarn 240 Turbo') === 'poor';
  const fiveWins = CHAMPIONSHIPS.slice(0, 5).reduce((c, ch) => withWin(c, ch, 1), fresh);
  check('start: only class 1 cars are sold', ['Kvarn 240 GL', 'Ljung 1600 S', 'Corbeau 5 1.6 GTi', 'Nami 1.6 Roadster'].every((car) => carUnlocked(fresh, car)) && !carUnlocked(fresh, 'Kvarn 240 Turbo') && carUnlocked(fiveWins, 'Kvarn 240 Turbo') && !carUnlocked(fiveWins, 'Hoshi 2.0 4WD'), tierHint(fresh, 2));
  check('starting money buys a cheap car', affordable, 'GL and Ljung allowed, Turbo rejected');
  let c = buyCar(fresh, CAR) as typeof fresh;
  const START = c.money;
  check('first car', !!c.garage[CAR] && START === START_MONEY - 30000, `${START} kr left`);
  check('legacy cars remain playable', tierUnlocked({ ...fresh, garage: { 'Kaze 1.8 R': STOCK } }, 2), 'class 2');
  check('legacy starter balance', migrateCareer({ money: 10000, garage: {} }).money === 40000, 'can still buy a car');
  check('protect last car', !sellCar(c, CAR), 'cannot strand the player');
  const bill = serviceBill(c, CAR, 80000, 20000);
  const serviced = settleService(c, CAR, bill);
  check('service intervals and cost', bill.cost === 4800 && serviced.money === START - 4800 && isCareerState(serviced) &&
    serviceBill(serviced, CAR, 39999, 5000).cost === 0 && serviceBill(serviced, CAR, 40000, 5000).cost === 2500, 'two tyre sets and brakes, engine due at 120 km');
  check('service cap', serviceBill(c, CAR, 40000, 250).cost === 125, 'finish pays');
  const exhaust = buyUpgrade(c, CAR, 'exhaust');
  check('buy upgrade', typeof exhaust === 'object' && exhaust.money === START - 2000 && exhaust.garage[CAR]!.fitted.exhaust === 'exhaust' && c.money === START, typeof exhaust === 'object' ? `${exhaust.money} kr left` : exhaust);
  check('too little money', buyUpgrade({ ...c, money: 1000 }, CAR, 'gearbox') === 'poor' && buyCar(c, 'Kvarn 240 Turbo') === 'poor', 'rejected');
  check('unknown', buyUpgrade(c, 'Ingen bil', 'exhaust') === 'unknown' && buyUpgrade(c, CAR, 'engine') === 'unknown' && buyCar(c, CAR) === 'unknown', 'rejected');
  c = { ...c, money: 200_000 };
  c = buyUpgrade(c, CAR, 'rallytyres') as typeof c;
  check('already fitted', buyUpgrade(c, CAR, 'rallytyres') === 'maxed', 'rejected');
  const turbo = buyCar(c, 'Kvarn 240 Turbo');
  check('buy car', typeof turbo === 'object' && !!turbo.garage['Kvarn 240 Turbo'] && turbo.money === c.money - 150000, typeof turbo === 'object' ? Object.keys(turbo.garage).join(', ') : turbo);
  const seller = typeof exhaust === 'object' ? { ...exhaust, money: 50000 } : c;
  const sold = sellCar(seller, CAR);
  check('sale includes parts once and protects ongoing races', salePrice(seller, CAR) === 20000 && !sellCar(seller, CAR, CAR) &&
    !!sold && sold.money === 70000 && !sold.garage[CAR] && !sellCar(sold, CAR) && isCareerState(sold), '65% plus 25%');
  const a = claimDailyBonus(c, '2026-11-26');
  const b = claimDailyBonus(a.career, '2026-11-26');
  const d = claimDailyBonus(b.career, '2026-11-27');
  check('daily bonus once per day', a.bonus === DAILY_BONUS && b.bonus === 0 && d.bonus === DAILY_BONUS && d.career.money === c.money + 2 * DAILY_BONUS, `${a.bonus}, ${b.bonus}, ${d.bonus}`);
}

// 2. Prize money.
{
  const [g, sv, b] = STAGE_TARGETS.Grinsbol!;
  const p = [g - 1, sv - 1, b - 1, b + 10].map((t) => prizeFor('Grinsbol', t));
  check('prize money by time', p.map((x) => x.medal).join() === 'guld,silver,brons,' && p[3]!.prize === FINISH_PRIZE && p[0]!.prize > p[1]!.prize, p.map((x) => `${x.medal ?? 'finish'} ${x.prize}`).join(', '));
  check('unknown stage', prizeFor('Ingenstans', 50).prize === FINISH_PRIZE, 'finish prize');
}

// 3. Upgrades change the car, but not the base car.
{
  const base = kvarn240();
  const engine = { airfilter: 1, exhaust: 1, racecat: 1, cams: 1, pistons: 1 };
  const tuned = applyUpgrades(base, { ...engine, pads: 1, rallytyres: 1 });
  check('upgrades', tuned.engine.curveNm[3]! > base.engine.curveNm[3]! * 1.1 && tuned.engine.limiterRpm > base.engine.limiterRpm && tuned.brake.fadeTemp > base.brake.fadeTemp && tuned.gripScale > base.gripScale && kvarn240().engine.curveNm[3] === base.engine.curveNm[3], `${base.engine.curveNm[3]} → ${tuned.engine.curveNm[3]!.toFixed(0)} Nm`);
  const s0 = carSpecs(base);
  const s3 = carSpecs(applyUpgrades(base, engine));
  check('engine makes the car faster', s3.zeroTo100 < s0.zeroTo100 - 0.3, `0–100 ${s0.zeroTo100.toFixed(1)} → ${s3.zeroTo100.toFixed(1)} s`);
}

// 3b. Old levelled upgrades are refunded.
{
  const old = { ...OLD, garage: { [CAR]: { upgrades: { engine: 2, tyres: 1, pads: 1 } } } };
  const m = migrateCareer(old);
  check('old upgrades refunded', m.money === START_MONEY + 2000 + 4500 + 1500 && JSON.stringify(m.garage[CAR]) === '{"owned":["pads"],"fitted":{"pads":"pads"},"factoryPaints":true}' && migrateCareer(m) === m, `${m.money} kr`);
}

// 3c. Renamed cars move to their new names in the garage and the history.
{
  const old = {
    ...OLD,
    garage: { 'Strand 2.0 Turbo 4x4': OLD_STOCK, 'Strand 2.0 GT': OLD_STOCK, 'Corbeau 1.6 GT': OLD_STOCK },
    history: [
      { kind: 'car' as const, at: 1, name: 'Kvarn Turbo 4x4', amount: -50000 },
      { kind: 'stage' as const, at: 2, name: 'Myrkulla', car: 'Strand 1800', amount: 900 },
    ],
  };
  const m = migrateCareer(old);
  const ok =
    JSON.stringify(Object.keys(m.garage)) === '["Henry Mesa 2.0 Turbo 4x4","Bayern 3 Sport","Corbeau 5 1.6 GTi"]' &&
    m.history![0]!.name === 'Henry Mesa 2.0 Turbo 4x4' && m.history![1]!.car === 'Bayern 3 Sport' && m.history![1]!.name === 'Myrkulla' &&
    m.money === old.money && migrateCareer(m) === m;
  check('renamed cars move over', ok, Object.keys(m.garage).join(', '));
  const henrys = migrateCareer({ ...OLD, garage: { 'Henry 2.0 Turbo 4x4': OLD_STOCK, 'Henry 2.0 4x4 Rally': OLD_STOCK } });
  check('renamed cars: the two Henry Mesas', Object.keys(henrys.garage).join() === 'Henry Mesa 2.0 Turbo 4x4,Henry Mesa 2.0 4x4 Rally', Object.keys(henrys.garage).join(', '));
  // Drawn as the Henry 2.0 Turbo 4x4: a rename must not change a week's car.
  const drawn = weeklyChallenge(2971).model.make().name;
  check('renamed cars: a week keeps its car', drawn === 'Henry Mesa 2.0 Turbo 4x4', drawn);
}

// 4. Sync: the career is validated and the latest change wins.
{
  const old: Stamped = [JSON.stringify(newCareer()), 100];
  const fresh: Stamped = [JSON.stringify({ ...newCareer(), money: 9000 }), 200];
  check('latest career wins', replaces(CAREER_KEY, fresh, old) && !replaces(CAREER_KEY, old, fresh), 'ok');
  const clean = sanitize({ [CAREER_KEY]: old, careerx: old });
  const bad = sanitize({ [CAREER_KEY]: [JSON.stringify({ money: -5, garage: {} }), 1] });
  check('career sanitized', Object.keys(clean).join() === CAREER_KEY && Object.keys(bad).length === 0 && !isCareerState({ money: 1.5, garage: {} }), Object.keys(clean).join());
}

// 5. Championships: thresholds, prizes, repairs and progress.
{
  const def = CHAMPIONSHIPS[0]!;
  const legsExist = CHAMPIONSHIPS.every((c) => c.legs.every((name) => !!stageByName(name) && !!STAGE_TARGETS[name]));
  check('championship: stages and thresholds', legsExist && def.legs.length === 4 && STAGES.every((s) => CHAMPIONSHIPS.some((c) => c.legs.includes(s.name))), `${CHAMPIONSHIPS.length} championships, ${def.legs.join(' + ')}`);
  const prizes = [1, 2, 3, 4].map((place) => championshipPrize(def, 1, place, 'medium'));
  check('championship: prize money', prizes.map((p) => p.medal).join() === 'guld,silver,brons,' && prizes[0]!.prize > prizes[1]!.prize && prizes[2]!.prize > prizes[3]!.prize && prizes[0]!.prize % 500 === 0, prizes.map((p) => `${p.medal ?? 'finish'} ${p.prize}`).join(', '));
  const byDifficulty = (['easy', 'medium', 'hard'] as const).map((d) => championshipPrize(def, 1, 1, d).prize);
  check('championship: prize money per difficulty', byDifficulty.join() === '13500,18000,23000' && difficultyOf(newProgress(def, 'Kvarn 240 GL', 1, 'hard')) === 'hard' && difficultyOf({ id: def.id, car: 'Kvarn 240 GL', leg: 0, times: [], damage: null }) === 'easy', byDifficulty.join(' / '));
  const rewon = [1, 4].map((place) => championshipPrize(def, 1, place, 'easy', true).prize);
  check('championship: repeat wins pay less', rewon[0] === 4000 && rewon[1] === championshipPrize(def, 1, 4, 'easy').prize, `win again ${rewon[0]} kr, finish ${rewon[1]} kr`);
  const none: CarDamage = { body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1 };
  const crashed: CarDamage = { body: { front: 0.6, rear: 0, left: 0.2, right: 0, roof: 0 }, wheels: [0.3, 0, 0, 0], powerFactor: 0.76 };
  const noLamp: CarDamage = { ...crashed, lamps: [0.6, 0] };
  check('repairs scale with class', TIERS.map(k => repairCost(crashed, k)).join() === '2400,4800,7200,12000', '1/2/3/5');
  check('championship: repair cost', repairCost(none) === 0 && repairCost(crashed) === 2400 && repairCost(noLamp) === 2750, `${repairCost(crashed)} kr, with broken lamp ${repairCost(noLamp)} kr`);
  const lampsFixed = repairPart(noLamp, 'lamps');
  check('championship: repair one part', repairCost(lampsFixed) === 2400 && lampsFixed.powerFactor === 0.76 && repairCost(repairPart(repairPart(repairPart(lampsFixed, 'body'), 'wheels'), 'engine')) === 0, `lamps for ${repairCost(noLamp) - repairCost(lampsFixed)} kr`);
  const lost: CarDamage = { ...noLamp, lost: ['headlight_L', 'taillight_R'] };
  const kept = (d: CarDamage) => d.lost?.join();
  check('championship: lost parts stay off until repaired', kept(repairPart(lost, 'wheels')) === 'headlight_L,taillight_R' && kept(repairPart(lost, 'lamps')) === 'taillight_R' && kept(repairPart(lost, 'body')) === 'headlight_L' && kept(repairPart(repairPart(lost, 'body'), 'lamps')) === '' && repairPart(noLamp, 'lamps').lost === undefined, kept(lost)!);
  const start = { id: def.id, car: 'Kvarn 240 GL', leg: 0, times: [], damage: null };
  const bumpers: CarDamage = { ...none, body: { ...none.body, front: 0.5 }, lost: ['body_bumper_front'], bumperClips: [0, 2] };
  const bill = bodyBill(bumpers, 1);
  check('service: itemized bumper bill', bill.panels === 750 && bill.bumpers[0].cost === 1500 && bill.bumpers[1].cost === 200
    && bill.total === 2450 && repairCost(bumpers, 4) === 12250, 'bodywork, front cover and two rear clips');
  check('service: covers include clips', repairCost({ ...bumpers, bumperClips: [4, 2] }) === 2450
    && repairCost({ ...none, lost: ['body_bumper_front', 'body_bumper_rear'] }) === 3000
    && repairCost({ ...none, bumperClips: [1, 3] }) === 400, 'no double charge');
  check('service: bumper repairs and saves', repairCost(repairPart(bumpers, 'body')) === 0
    && repairCost(repairPart(bumpers, 'lamps')) === 2450 && isProgress(afterLeg(start, 91, bumpers, false))
    && !isProgress(afterLeg(start, 91, { ...bumpers, bumperClips: [-1, 2] }, false))
    && !isProgress(afterLeg(start, 91, { ...bumpers, bumperClips: [6, 2] }, false)), 'only attached covers have broken clips');
  const cracked = { ...noLamp, glass: [[0, 0.4, 1, 0.4], [0, 0, 0, 0], [0.7, 0.5, 0, 1], [0, 0, 0, 0]] };
  check('championship: glass follows body repairs', isProgress(afterLeg(start, 91.2, cracked, false))
    && !isProgress(afterLeg(start, 91.2, { ...cracked, glass: [[1, 0]] }, false))
    && repairPart(cracked, 'lamps').glass?.[2]?.[3] === 1 && repairPart(cracked, 'body').glass === undefined
    && repairCost(cracked) === repairCost(noLamp), 'saved and repaired with the body');
  const next = afterLeg(start, 91.2, crashed, false);
  const fixed = afterLeg(start, 91.2, crashed, true);
  check('championship: progress', isProgress(start) && isProgress(next) && next.leg === 1 && next.damage === crashed && fixed.damage === null && !isProgress({ ...next, leg: 4, times: [1, 2, 3, 4] }) && isProgress(afterLeg(start, 91.2, noLamp, false)) && !isProgress(afterLeg(start, 91.2, { ...noLamp, lamps: [2, 0] }, false)) && isProgress(afterLeg(start, 91.2, lost, false)) && !isProgress(afterLeg(start, 91.2, { ...lost, lost: [1] as unknown as string[] }, false)) && !isProgress({ ...start, id: 'okänt' }), `stage ${next.leg + 1}, times ${next.times.join()}`);
  const hit: CarDamage = { ...noLamp, hits: [[0.1, -0.2, -1.9, 0, 0, 1, 1200, 0]] };
  check('championship: the hits that dented the car are kept until the body is repaired', repairPart(hit, 'wheels').hits?.length === 1 && repairPart(hit, 'body').hits?.length === 0 && isProgress(afterLeg(start, 91.2, hit, false)) && !isProgress(afterLeg(start, 91.2, { ...hit, hits: [[0, 0, 1]] }, false)), 'hits');
  check('championship: first times', isProgress({ ...start, firsts: [0] }) && afterLeg({ ...start, firsts: [0] }, 91.2, crashed, true).firsts?.length === 1 && !isProgress({ ...start, firsts: [0.5] }) && !isProgress({ ...start, firsts: 1 as unknown as number[] }), 'kept over a stage');
  check('championship: repairs spent', isProgress({ ...start, repairs: 4500 }) && afterLeg({ ...start, repairs: 4500 }, 91.2, crashed, true).repairs === 4500 && !isProgress({ ...start, repairs: -1 }) && !isProgress({ ...start, repairs: 1.5 }), 'kept over a stage, only whole kronor');
}

// 6. Rivals: driving at gold pace fights for the podium, driving much faster than gold
// usually but not always wins, and driving at bronze pace almost never wins.
{
  const def = CHAMPIONSHIPS[0]!;
  const fresh = newProgress(def, 'Kvarn 240 GL', 42);
  const names = new Set(fresh.rivals!.map((v) => v.name));
  check('rivals: a field', fresh.rivals!.length === RIVAL_COUNT && names.size === RIVAL_COUNT && Math.min(...fresh.rivals!.map((v) => v.pace)) <= 1 && isProgress(fresh), [...names].slice(0, 3).join(', ') + ' …');
  const run = (pace: number, seed: number, d = def) => {
    let p = newProgress(d, 'Kvarn 240 GL', seed);
    for (const leg of d.legs) {
      // The player is slowed by the weather as much as the field.
      const time = STAGE_TARGETS[leg]![0] * pace * WEATHER_SLOWDOWN[legWeather(p)];
      p = afterLeg(raceRivals(p, time), time, { body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1 }, true);
    }
    return { place: standings(p.rivals!, p.times).findIndex((s) => s.player) + 1, valid: isProgress({ ...p, leg: p.leg - 1, times: p.times.slice(0, -1), rivals: p.rivals!.map((v) => ({ ...v, times: v.times.slice(0, -1) })) }) };
  };
  const winRate = (pace: number, d = def) => {
    const results = Array.from({ length: 300 }, (_, seed) => run(pace, seed, d));
    return { wins: results.filter((r) => r.place === 1).length / results.length, podium: results.filter((r) => r.place <= 3).length / results.length, valid: results.every((r) => r.valid) };
  };
  const gold = winRate(1);
  // The field does not follow the player below the floor, so a faster car pays off: in Vinterrallyt
  // gold pace is not enough, but 5 % under gold wins more often than not.
  const fast = winRate(0.9);
  const slow = winRate(1.25);
  const winter = CHAMPIONSHIPS[2]!;
  const winterGold = winRate(1, winter);
  const winterFast = winRate(0.95, winter);
  const ok = gold.valid && gold.wins > 0.05 && gold.wins < 0.5 && gold.podium > 0.4 && fast.wins > 0.8 && slow.wins < 0.02 && winterGold.wins < 0.2 && winterFast.wins > 0.5;
  check('rivals: challenging but winnable', ok, `wins at gold pace ${(gold.wins * 100).toFixed(0)} % (podium ${(gold.podium * 100).toFixed(0)} %), 10 % faster ${(fast.wins * 100).toFixed(0)} %, bronze pace ${(slow.wins * 100).toFixed(0)} %; winter at gold pace ${(winterGold.wins * 100).toFixed(0)} %, 5 % faster ${(winterFast.wins * 100).toFixed(0)} %`);
  // Weather: the same seed gives the same weather, and the rivals drive slower in rain.
  const same = def.legs.every((_, i) => legWeather(fresh, i) === legWeather({ ...fresh }, i));
  const dryLeg = raceLeg(fresh.rivals!, def.legs, 0, [90], 7)[0]!.times[0]!;
  const wetLeg = raceLeg(fresh.rivals!, def.legs, 0, [90], 7, [1.05])[0]!.times[0]!;
  check('rivals: weather', same && wetLeg > dryLeg * 1.03, `dry ${dryLeg.toFixed(1)} s, rain ${wetLeg.toFixed(1)} s`);
  // The field closes in on the player's pace over all stages driven, not on one fast stage among slow ones.
  const [g0, g1] = def.legs.map((leg) => STAGE_TARGETS[leg]![0]);
  const paces = (times: number[]) => raceLeg(fresh.rivals!, def.legs, 1, times, 7).map((v) => v.pace);
  const fieldPaces = fresh.rivals!.map((v) => v.pace);
  const oneFast = paces([g0! * 0.5, g1! * 1.6]);
  const allFast = paces([g0! * 0.9, g1! * 0.9]);
  check('rivals: chase the average pace', oneFast.every((p, i) => p === fieldPaces[i]) && allFast.some((p, i) => p < fieldPaces[i]!), `one fast stage: ${oneFast.map((p) => p.toFixed(3)).join(' ')}; both fast: ${allFast.map((p) => p.toFixed(3)).join(' ')}`);
  // Weather between stages: wet weather sometimes stays on to the next stage and sometimes clears, never out of season.
  {
    // No rain, snow or fog, whether or not the road is still wet.
    const dry = (w: Weather) => w === 'clear' || w === 'overcast' || w === 'wetClear' || w === 'wetOvercast';
    const seen: Partial<Record<Weather, number>> = {};
    let broken = 0, rainLegs = 0;
    let wet = 0, stays = 0, clears = 0, outOfSeason = 0, legs = 0, wetLegs = 0, expected = 0;
    for (const c of CHAMPIONSHIPS)
      for (let seed = 0; seed < 400; seed++) {
        const p = newProgress(c, 'Kvarn 240 GL', seed);
        const w = c.legs.map((_, i) => legWeather(p, i));
        w.forEach((x, i) => {
          if (stageByName(c.legs[i]!)?.winter) return;
          seen[x] = (seen[x] ?? 0) + 1;
          const [before, next] = [w[i - 1], w[i + 1]];
          const wetRoads = x === 'wetClear' || x === 'wetOvercast';
          if (x === 'rain') {
            rainLegs++;
            if (before === 'rain' && w[i - 2] === 'rain') broken++;
          } else if (wetRoads !== (before === 'rain') || (next === 'rain' && x !== 'overcast' && x !== 'wetOvercast')) broken++;
        });
        c.legs.forEach((name, i) => {
          const winter = stageByName(name)?.winter;
          if (winter ? w[i] === 'rain' : w[i] === 'snowfall' || w[i] === 'thaw') outOfSeason++;
          const stage = stageByName(name)!;
          legs++;
          if (!dry(w[i]!)) wetLegs++;
          expected += Array.from({ length: 100 }, (_, k) => rollWeather(stage, k / 100)).filter((x) => !dry(x)).length / 100;
          if (i === 0 || dry(w[i - 1]!)) return;
          wet++;
          if (w[i] === w[i - 1]) stays++;
          if (dry(w[i]!)) clears++;
        });
      }
    const parts = Object.entries(seen).map(([x, n]) => `${x} ${((n / Object.values(seen).reduce((a, b) => a + b)) * 100).toFixed(0)} %`);
    check('weather: overcast before rain, wet roads after it, rain on two stages in a row at most', broken === 0 && rainLegs > 0 && !!seen.clear && !!seen.overcast && !!seen.wetClear && !!seen.wetOvercast, `${broken} broken; outside winter ${parts.join(', ')}`);
    const names = (['day', 'night'] as const).flatMap((l) => (Object.keys(WEATHER_NAMES) as Weather[]).map((x) => weatherName(x, l)));
    check('weather: named in both languages', names.every((n) => n in EN_NAMES) && weatherName('wetClear', 'night') === 'klart, våta vägar', names.join(' · '));
    check('weather: carries over between stages, but not always', outOfSeason === 0 && Math.abs(wetLegs - expected) / legs < 0.05 && stays / wet > 0.4 && stays / wet < 0.7 && clears / wet > 0.25, `wet ${((wetLegs / legs) * 100).toFixed(0)} % of stages (single stages ${((expected / legs) * 100).toFixed(0)} %); after a wet stage: same ${((stays / wet) * 100).toFixed(0)} %, dry ${((clears / wet) * 100).toFixed(0)} %`);
  }
  // Old progress without rivals gets a field afterwards.
  const old = { id: def.id, car: 'Kvarn 240 GL', leg: 1, times: [91], damage: null };
  const caught = raceRivals(old, 94);
  check('rivals: old progress', caught.rivals!.length === RIVAL_COUNT && caught.rivals!.every((v) => v.times.length === 2), `${caught.rivals![0]!.times.join(', ')}`);
  // Start order: the newcomer last on the first stage, then reverse standings; the times ahead of you match the finish.
  const leg0 = aheadOnRoad(fresh);
  const lead = afterLeg(raceRivals(fresh, 60), 60, { body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1 }, true);
  const trail = afterLeg(raceRivals(fresh, 999), 999, { body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1 }, true);
  const ahead = aheadOnRoad(lead);
  const after = raceRivals(lead, 60).rivals!;
  const same0 = leg0.every((a) => raceRivals(fresh, 60).rivals!.find((v) => v.name === a.name)!.times[0] === a.time);
  const same1 = ahead.every((a) => after.find((v) => v.name === a.name)!.times[1] === a.time);
  check('start order', leg0.length === RIVAL_COUNT && same0 && startOrder(lead).at(-1) === 'Du' && ahead.length === RIVAL_COUNT && same1 && startOrder(trail)[0] === 'Du' && aheadOnRoad(trail).length === 0, startOrder(lead).join(', '));
  const fastest = (d: 'easy' | 'medium' | 'hard') => Math.min(...newProgress(def, kvarn240.name, 7, d).rivals!.map((v) => v.pace));
  const hard = newProgress(def, kvarn240.name, 7, 'hard');
  check('rivals: difficulty', fastest('hard') < fastest('medium') && fastest('medium') < fastest('easy') && isProgress(hard) && raceRivals(hard, 90).rivals![0]!.times.length === 1 && !isProgress({ ...hard, difficulty: 0.5 }), `${fastest('easy').toFixed(3)} / ${fastest('medium').toFixed(3)} / ${fastest('hard').toFixed(3)}`);
}

// History: purchases are logged, the list is capped and broken rows are rejected.
{
  const c = buyUpgrade(buyCar(newCareer(), CAR) as ReturnType<typeof newCareer>, CAR, 'pads') as ReturnType<typeof newCareer>;
  const kinds = c.history!.map((e) => `${e.kind}:${e.amount}`).join(', ');
  check('history: purchases logged', kinds === 'car:-30000, upgrade:-1000' && isCareerState(c), kinds);
  let full = c;
  for (let i = 0; i < MAX_HISTORY + 5; i++) full = logged(full, { kind: 'stage', name: 'Skogsberg', car: CAR, time: 90 + i, medal: null, amount: 250 });
  check('history: capped', full.history!.length === MAX_HISTORY && full.history!.at(-1)!.time === 90 + MAX_HISTORY + 4 && isCareerState(full), `${full.history!.length} rows`);
  const bad = { ...c, history: [{ kind: 'stage', at: 1, name: '', amount: 0 }] };
  check('history: sanitized', !isCareerState(bad) && !isCareerState({ ...c, history: [{ ...c.history![0]!, amount: 1.5 }] }), 'rejected');
  const markup = '<svg onload=alert(1)>';
  const withMarkup = [
    ...(['name', 'car', 'medal'] as const).map((field) => ({ ...c, history: [{ ...c.history![0]!, [field]: markup }] })),
    { ...c, wonOn: { [markup]: ['easy' as const] } },
  ];
  check('no markup in the career', withMarkup.every((x) => !isCareerState(x)), 'rejected');
  const row = { kind: 'championship' as const, at: 1, name: 'Skogsrallyt', place: 1, amount: 0 };
  check('history: difficulty', isCareerState({ ...c, history: [{ ...row, difficulty: 'hard' }] }) && !isCareerState({ ...c, history: [{ ...row, difficulty: 'insane' as 'hard' }] }), 'checked');
}

// Paint: cosmetic, bought per car, kept through upgrades and migration, validated.
{
  const [, first, second] = CAR_PAINTS[CAR]!.own;
  const gold = { ...second!, price: FACTORY_PAINT_PRICE };
  // One of the factory's comes with the car.
  const unpainted = { ...(buyCar(newCareer(), CAR) as ReturnType<typeof newCareer>), money: 100_000 };
  const c = buyPaint(unpainted, CAR, first!.color) as typeof unpainted;
  check('paint: the first of the factory\'s is free', c.money === 100_000 && c.garage[CAR]!.paint === first!.color && c.history!.length === unpainted.history!.length && isCareerState(c), first!.name);
  const painted = buyPaint(c, CAR, gold.color) as typeof c;
  check('paint: bought', painted.garage[CAR]!.paint === gold.color && painted.money === c.money - gold.price && painted.history!.at(-1)!.amount === -gold.price && isCareerState(painted), `${painted.money} kr`);
  check('paint: same colour and unknown rejected', buyPaint(painted, CAR, gold.color) === 'maxed' && buyPaint(c, CAR, 0x123456) === 'unknown' && buyPaint(c, 'Ingen bil', gold.color) === 'unknown' && buyPaint({ ...c, money: 0 }, CAR, gold.color) === 'poor', 'rejected');
  const kept = buyUpgrade(painted, CAR, 'pads') as typeof c;
  check('paint: kept through upgrades and migration', kept.garage[CAR]!.paint === gold.color && migrateCareer({ ...kept, garage: { 'Strand 2.0 GT': kept.garage[CAR]! } }).garage['Bayern 3 Sport']!.paint === gold.color, 'kept');
  const factory = buyPaint(painted, CAR, null) as typeof c;
  check('paint: factory paint is free', !('paint' in factory.garage[CAR]!) && factory.money === painted.money, `${factory.money} kr`);
  const SORA = 'Sora 2.0 Turbo';
  const [, white, yellow] = CAR_PAINTS[SORA]!.own;
  const t2 = buyPaint({ ...c, garage: { ...c.garage, [SORA]: STOCK } }, SORA, white!.color) as typeof c;
  check('paint: class 3 costs double', (buyPaint(t2, SORA, yellow!.color) as typeof c).money === c.money - 2 * gold.price, 'doubled');
  // Works cars: sold in their livery, with no paint, and their competition parts fitted for free; no engine parts.
  const works = CARS.filter((m) => m.livery).map((m) => m.make().name);
  const V = 'Volpe 2.0 Turbo 16V Rally';
  const withV = { ...c, garage: { ...c.garage, [V]: STOCK } };
  const vStock = CARS.find((m) => m.make().name === V)!.make();
  check('works: the rally-built cars wear their livery', works.join() === 'Henry Mesa 2.0 4x4 Rally,Hoshi 2.0 4WD Rally,Volpe 2.0 Turbo 16V Rally,Brenner 5T Coupé Rally,Sora II 2.0 Rally,Henry Lens 2.0 Rally,Corbeau 6 2.0 Rally' && works.every(isWorks) && !isWorks(CAR) && CARS.every((m) => !m.livery || m.paint === m.livery().paint), works.join(', '));
  const vBuilt = applyUpgrades(vStock, { ecu: 1, lightweight: 1 });
  const vIds = upgradesFor(V).map((u) => u.id);
  check(
    'works: no paint, and the competition parts come fitted',
    buyPaint(withV, V, gold.color) === 'unknown' && buyUpgrade(withV, V, 'ecu') === 'unknown' && buyUpgrade(withV, V, 'dogbox') === 'maxed' &&
      vIds.join() === 'dogbox,calipers,coilovers,gravelslicks,launch,centerdiff,arb2,lightbar2,sumpguard2,strongrims2' &&
      UPGRADES.filter((u) => vIds.includes(u.id)).every((u) => u.group !== 'Motor') && vIds.every((id) => levelOf(withV, V, id) > 0) &&
      JSON.stringify(vBuilt.engine) === JSON.stringify({ ...vStock.engine, launchRpm: vStock.engine.launchRpm + 800, clutchLockRpm: vStock.engine.clutchLockRpm + 400 }) &&
      vBuilt.fitted?.includes('calipers') === true && vBuilt.brake.capacity > vStock.brake.capacity &&
      vBuilt.mass === vStock.mass + 10 && vBuilt.gripScale > vStock.gripScale && vBuilt.gearbox.shiftTime < vStock.gearbox.shiftTime && !!vBuilt.lightBar && vBuilt.protection?.wheels === 0.5 &&
      // The centre diff starts on the car's own split; the other settings are free to pick.
      vBuilt.frontShare === vStock.frontShare && (adjustUpgrade(withV, V, 'centerdiff', 0) as typeof c).garage[V]!.settings!.centerdiff === 0,
    vIds.join(', '),
  );
  // A model's part for a career part ('<part>+<id>') takes the plain part's place on a car that has it fitted.
  const discs = ['tyre', 'disc', 'disc+drilled', 'disc+bigdiscs+drilled', 'caliper', 'caliper+calipers'];
  const wears = (fitted: string[]) => [...worn(discs, fitted)].join();
  check(
    'parts: a model wears the part made for its fitted career parts',
    wears([]) === 'tyre,disc,caliper' && wears(['drilled']) === 'tyre,disc+drilled,caliper' && wears(['bigdiscs']) === 'tyre,disc,caliper' &&
      wears(['drilled', 'bigdiscs', 'calipers']) === 'tyre,disc+bigdiscs+drilled,caliper+calipers' &&
      applyUpgrades(CARS.find((m) => m.make().name === 'Sora 2.0 Turbo')!.make(), { calipers: 1 }).fitted?.join() === 'calipers' &&
      applyUpgrades(CARS.find((m) => m.make().name === 'Sora 2.0 Turbo')!.make(), {}).fitted === undefined,
    wears(['drilled', 'bigdiscs', 'calipers']),
  );
  // Liveries were once sold for any car, painted over or not; parts and paint once fitted a works car.
  const oldGold = PAINTS.at(-1)!;
  const sold = migrateCareer({ money: c.money, garage: { [CAR]: { upgrades: {}, livery: true, paint: oldGold.color }, 'Sora 2.0 Turbo': { upgrades: {}, livery: false }, [V]: { upgrades: { ecu: 2, bigturbo: 1, lightrear: 1 }, paint: oldGold.color, livery: true } } });
  const back = c.money + [CAR, 'Sora 2.0 Turbo', V].reduce((sum, car) => sum + 40_000 * TIER_PRIZE[tierOf(car)], 0) + TIER_PRIZE[tierOf(V)] * oldGold.price + 6000 + 18_000 + 6000;
  check('works: sold liveries, and paint and parts on a works car, are refunded', sold.money === back && JSON.stringify(sold.garage) === JSON.stringify({ [CAR]: { paint: oldGold.color, ...STOCK, cosmetics: ['paint-c9a227'], factoryPaints: true }, 'Sora 2.0 Turbo': { ...STOCK, factoryPaints: true }, [V]: STOCK }) && migrateCareer(sold) === sold && isCareerState(sold), `${c.money} → ${sold.money} kr`);
  check('livery: sanitized', isOldCareerState({ ...OLD, garage: { [CAR]: { upgrades: {}, livery: true } } }) && !isOldCareerState({ ...OLD, garage: { [CAR]: { upgrades: {}, livery: 1 } } }), 'rejected');
  check('paint: sanitized', [-1, 0x1000000, 1.5, '#fff'].every((paint) => !isCareerState({ ...c, garage: { [CAR]: { ...STOCK, paint } } })), 'rejected');
}

// Championships unlock per class: in each list the first three are open, then one more for every win before it.
{
  const short = CHAMPIONSHIPS.filter((c) => !c.long);
  const long = CHAMPIONSHIPS.filter((c) => c.long);
  const [skog] = short;
  const open = (c: CareerState, k: Tier = 1, list = short) => list.map((ch) => (championshipUnlocked(c, ch, k) ? 1 : 0)).join('');
  const wins = (n: number, k: Tier = 1, base = newCareer()) => short.slice(0, n).reduce((c, ch) => withWin(c, ch, k), base);
  const fresh = newCareer();
  const third = withWin(fresh, short[2]!, 1);
  check(
    'championship: unlocking per class',
    open(fresh) === '111000000000' &&
      open(third) === '111100000000' &&
      open(wins(1)) === '111100000000' &&
      open(wins(2)) === '111110000000' &&
      open(withWin(third, short[3]!, 1)) === '111110000000' &&
      open(wins(9)) === '111111111111' &&
      open(fresh, 2) === '000000000000' &&
      [wins(1)].every((one) => withWin(one, skog!, 1) === one),
    `${open(fresh)} ${open(wins(1))} ${open(wins(2))}`,
  );
  check(
    'classes: five wins in a class open the next',
    tierUnlocked(fresh, 1) && !tierUnlocked(wins(4), 2) && tierUnlocked(wins(5), 2) && open(wins(5), 2) === '111000000000' && !tierUnlocked(wins(5), 3) && tierUnlocked(wins(5, 2, wins(5)), 3) && tierWins(wins(5), 1) === 5 && tierHint(wins(4), 2).endsWith('(4/5)'),
    tierHint(wins(4), 2),
  );
  check(
    'long championships: open once every short one is open in the class, then by the same rule',
    open(wins(8), 1, long) === '000000' && open(wins(9), 1, long) === '111000' && open(withWin(wins(9), long[0]!, 1), 1, long) === '111100' && open(wins(9), 2, long) === '000000',
    `${open(wins(9), 1, long)}, then ${open(withWin(wins(9), long[0]!, 1), 1, long)}`,
  );
  check(
    'unlock hints',
    unlockHint(fresh, short[3]!, 1) === 'Vinn ett mästerskap till av dem före i klass 1' &&
      unlockHint(fresh, short[4]!, 1) === 'Vinn 2 mästerskap till av dem före i klass 1' &&
      unlockHint(fresh, skog!, 2) === tierHint(fresh, 2) &&
      unlockHint(wins(8), long[0]!, 1) === 'Lås upp alla korta mästerskap i klass 1 (1 kvar)' &&
      closestTier(wins(3), short[5]!) === 1 &&
      closestTier(wins(6, 2, wins(5)), short[8]!) === 2,
    unlockHint(fresh, short[4]!, 1),
  );
  const opened = (before: CareerState, after: CareerState) => {
    const u = newUnlocks(before, after);
    return `${u.championships.join(',')} | ${u.tiers.join(',')} | ${u.cars.join(',')}`;
  };
  check(
    'new unlocks: the next championship, a class with its cars, nothing on a repeat win',
    opened(fresh, wins(1)) === `${short[3]!.id} |  | ` &&
      opened(wins(4), wins(5)) === `${[0, 1, 2, 7].map((i) => short[i]!.id).join(',')} | 2 | Kvarn 240 Turbo,Kaze 1.8 R,Bayern 3 Sport`,
    opened(wins(4), wins(5)),
  );
  const openedIn = (before: CareerState, after: CareerState) => newUnlocks(before, after).openedIn.join();
  check(
    'new unlocks: the classes the championships opened in',
    openedIn(fresh, wins(1)) === '1' && openedIn(wins(5), wins(1, 2, wins(5))) === '2' && openedIn(wins(1), wins(1)) === '',
    openedIn(wins(5), wins(1, 2, wins(5))),
  );
  check('new unlocks: a repeat win opens nothing', opened(wins(1), withWin(wins(1), skog!, 1, 'hard')) === ' |  | ', opened(wins(1), withWin(wins(1), skog!, 1, 'hard')));
  check('open classes', openTiers(wins(5), short[3]!).join() === '1' && openTiers(wins(5), skog!).join() === '1,2', openTiers(wins(5), skog!).join());
  const hard = withWin(withWin(fresh, skog!, 1, 'hard'), skog!, 1, 'easy');
  check(
    'trophies: wins per difficulty and class',
    wonDifficulties(hard, skog!, 1).join() === 'easy,hard' &&
      wonDifficulties(hard, skog!, 2).join() === '' &&
      withWin(hard, skog!, 1, 'easy') === hard &&
      hasWon(withWin(fresh, skog!, 1, 'hard'), skog!, 1) && !hasWon(withWin(fresh, skog!, 1, 'hard'), skog!, 1, 'easy') && !hasWon(hard, skog!, 2) &&
      isCareerState(hard) && !isCareerState({ ...fresh, wonOn: { [`${skog!.id}:1`]: ['brutal'] } } as never),
    JSON.stringify(hard.wonOn),
  );
  const counted = withFinish(withFinish(fresh, skog!, 2, 590, 'Ljung 1600 S'), skog!, 1, 610, 'Kvarn 240 GL');
  const turbo = withFinish(counted, skog!, 1, 500, 'Kvarn 240 Turbo');
  check(
    'finished: counts and best time per class',
    finishedCount(fresh, skog!, 1).driven === 0 &&
      finishedCount(counted, skog!, 1).driven === 2 &&
      finishedCount(counted, skog!, 1).won === 1 &&
      finishedCount(counted, skog!, 1).best === 590 &&
      finishedCount(counted, skog!, 1).car === 'Ljung 1600 S' &&
      finishedCount(turbo, skog!, 1).best === 590 &&
      finishedCount(turbo, skog!, 2).best === 500 &&
      isCareerState(turbo) &&
      !isCareerState({ ...fresh, finished: { [`${skog!.id}:1`]: { driven: 1, won: 0, best: -5 } } }) &&
      !isCareerState({ ...fresh, finished: { [`${skog!.id}:1`]: { driven: 1, won: 2 } } }),
    JSON.stringify(turbo.finished),
  );
  // The repeat prize is per difficulty and class: an easy win does not cut the first hard win's prize, nor a win in another class.
  const easy = withWin(fresh, skog!, 1, 'easy');
  const repeat = (c: CareerState, k: Tier, d: 'easy' | 'hard') => championshipPrize(skog!, k, 1, d, hasWon(c, skog!, k, d)).prize;
  check(
    'trophies: first win on a harder difficulty or in another class pays in full',
    repeat(easy, 1, 'hard') === championshipPrize(skog!, 1, 1, 'hard').prize && repeat(hard, 1, 'hard') < repeat(easy, 1, 'hard') && repeat(easy, 1, 'easy') === 4000 && repeat(easy, 2, 'easy') === championshipPrize(skog!, 2, 1, 'easy').prize,
    `${repeat(easy, 1, 'hard')} → ${repeat(hard, 1, 'hard')}`,
  );
  // Paid per stage with a bonus, not per km: Västerbottensrallyt's seven stages (128 km) pay less than Midsommarrallyt's nine (75 km).
  const win = (id: string, k: Tier = 1) => championshipPrize(long.find((c) => c.id === id)!, k, 1, 'medium').prize;
  check('long championships: paid per stage', win('varmlandsrallyt') === 37500 && win('vasterbottensrallyt') === 52500 && win('midsommarrallyt') === 67500 && win('dalarnarallyt') === 37500, long.map((c) => `${c.id} ${win(c.id)}`).join(', '));
  check('prizes grow with the class', TIERS.every((k) => win('varmlandsrallyt', k) === 37500 * TIER_PRIZE[k]) && TIERS.every((k, i) => !i || TIER_PRIZE[k] > TIER_PRIZE[TIERS[i - 1]!]), TIERS.map((k) => win('varmlandsrallyt', k)).join(' / '));
}

// The classes: by drive and power, with their own parts, thresholds and prizes.
{
  const names = CARS.map((m) => m.make().name);
  const of = (k: Tier) => names.filter((n) => tierOf(n) === k);
  check(
    'classes: two-wheel drive in 1 and 2, four-wheel drive in 3 and 4, the rally-kitted works cars in 4',
    TIERS.every((k) => of(k).length >= 3) &&
      [...of(1), ...of(2)].every((n) => drivetrainOf(n) !== 'awd') &&
      [...of(3), ...of(4)].every((n) => drivetrainOf(n) === 'awd') &&
      of(4).every(isWorks) &&
      ![...of(1), ...of(2), ...of(3)].some(isWorks),
    TIERS.map((k) => `${k}: ${of(k).join(', ')}`).join(' · '),
  );
  const T2 = 'Henry Mesa 2.0 Turbo 4x4';
  const rich = buyCar(buyCar({ ...newCareer(), money: 500_000 }, T2) as ReturnType<typeof newCareer>, CAR) as ReturnType<typeof newCareer>;
  const own = upgradesFor(T2).map((u) => u.id);
  const ids = new Set([...upgradesFor(CAR), ...upgradesFor(T2)].map((u) => u.id));
  const ok = own.length >= 8 && upgradesFor(CAR).filter((u) => own.includes(u.id)).every((u) => u.set === 'both') && ids.size > 60 && buyUpgrade(rich, T2, 'exhaust') === 'unknown' && buyUpgrade(rich, CAR, 'dogbox') === 'unknown' && typeof buyUpgrade(rich, T2, 'dogbox') === 'object';
  check('sport and four-wheel-drive cars: own parts', ok, own.join(', '));
  // Every part fitted: the light body, the interior, the sump guard and the cooling pack change the weight.
  const base = henryTurbo4x4();
  const built = applyUpgrades(base, Object.fromEntries(own.map((id) => [id, 1])));
  check('sport and four-wheel-drive parts take effect', Math.abs(built.mass - (base.mass - 50 - 50 + 10 + 8 - 8 - 4)) < 1e-9 && built.gearbox.shiftTime < base.gearbox.shiftTime && built.brake.handbrake > base.brake.handbrake && built.engine.inertia < base.engine.inertia && built.gripScale > base.gripScale, `${base.mass} → ${built.mass} kg`);
  // Parts by drivetrain, engine and car.
  const has = (car: string, id: string) => upgradesFor(car).some((u) => u.id === id);
  const B = 'Hoshi 2.0 4WD';
  const fit =
    !has(B, 'platelsd') && has('Bayern 3 Sport', 'platelsd') && has(B, 'centerdiff') && !has('Bayern 3 Sport', 'centerdiff') &&
    has('Hoshi 2.0 4WD', 'antilag') && !has('Kaze 1.8 R', 'antilag') && has('Kaze 1.8 R', 'throttles') && !has(B, 'throttles') &&
    !has('Brenner 5T Coupé Rally', 'antilag') && has('Brenner 5T Coupé Rally', 'centerdiff');
  const single = (id: string, car: string) => CARS.map((m) => m.make().name).filter((n) => has(n, id)).join() === car;
  const fitMore =
    has('Kvarn 240 Turbo', 'wastegate') && !has(CAR, 'wastegate') && !has('Henry Mesa 2.0 Turbo 4x4', 'wastegate') &&
    single('headers', 'Sora 2.0 Turbo') && single('shortfinal', 'Hoshi 2.0 4WD') && single('sequential', 'Kaze 1.8 R') &&
    single('valvesprings', 'Kaze 1.8 R') && !has('Kaze 1.8 R', 'dogbox') && has(B, 'dogbox');
  const kz0 = kaze18r();
  const kz1 = applyUpgrades(kz0, { valvesprings: 1 });
  check('Kaze: valve springs raise the limit, shift point and red line together', kz1.engine.limiterRpm === kz0.engine.limiterRpm + 400 && kz1.gearbox.upshiftRpm === kz0.gearbox.upshiftRpm + 400 && kz1.gauges.rpmRed === kz0.gauges.rpmRed + 400 && kz1.engine.limiterRpm <= kz0.engine.curveRpm.at(-1)!, `${kz1.engine.limiterRpm} rpm`);
  check('single-car and turbo parts in class 1', fitMore, upgradesFor('Kvarn 240 Turbo').map((u) => u.id).join(', '));
  check('sport and four-wheel-drive parts by car', fit, upgradesFor(B).map((u) => u.id).join(', '));
  // Parts by drivetrain and the single-car parts added for the rest of the cars.
  const newFit =
    has(CAR, 'welded') && has('Kvarn 240 Turbo', 'welded') && !has('Ljung 1600 S', 'welded') &&
    !has('Ljung 1600 S', 'reararb') && !has('Kaze 1.8 R', 'reararb2') && has('Kaze 1.8 R', 'arb2') && has(B, 'arb2') && !has(CAR, 'arb2') &&
    has('Bayern 3 Sport', 'biasvalve') && !has(B, 'biasvalve') && !has('Kaze 1.8 R', 'biasvalve') &&
    single('bigblock', CAR) && single('intercooler1', 'Kvarn 240 Turbo') && has('Ljung 1600 S', 'twincarbs') && has(CAR, 'twincarbs') && !has('Kvarn 240 Turbo', 'twincarbs') &&
    single('stroker', 'Corbeau 5 1.6 GTi') && has('Corbeau 5 1.6 GTi', 'portedhead') && has(CAR, 'portedhead') && !has('Ljung 1600 S', 'portedhead') &&
    single('racecams', 'Bayern 3 Sport') && !has('Bayern 3 Sport', 'throttles') && single('lightturbo', 'Henry Mesa 2.0 Turbo 4x4') && has('Hoshi 2.0 4WD', 'bov');
  // Adjustable parts: bought once, then switched between their settings for free.
  const withB = buyCar({ ...newCareer(), money: 500_000 }, B) as ReturnType<typeof newCareer>;
  const fitted = buyUpgrade(withB, B, 'centerdiff') as typeof withB;
  const calm = adjustUpgrade(fitted, B, 'centerdiff', 1) as typeof withB;
  const bStock = CARS.find((m) => m.make().name === B)!.make();
  const tailCar = applyUpgrades(bStock, fittedLevels(fitted, B));
  const calmCar = applyUpgrades(bStock, fittedLevels(calm, B));
  check(
    'settings: switched for free after buying',
    calm.money === fitted.money && calm.garage[B]!.settings!.centerdiff === 1 && calm.history === fitted.history &&
      tailCar.frontShare < bStock.frontShare && calmCar.frontShare > bStock.frontShare && calmCar.centerDiff!.lock > tailCar.centerDiff!.lock &&
      adjustUpgrade(withB, B, 'centerdiff', 1) === 'unknown' && adjustUpgrade(fitted, B, 'centerdiff', 3) === 'unknown' && adjustUpgrade(fitted, B, 'lightweight', 0) === 'unknown' &&
      buyUpgrade(calm, B, 'centerdiff') === 'maxed' && applyUpgrades(bStock, { centerdiff: 9 }).frontShare === tailCar.frontShare,
    `front share ${tailCar.frontShare.toFixed(2)} / ${calmCar.frontShare.toFixed(2)}`,
  );
  const kStock = kvarn240();
  const kSoft = applyUpgrades(kStock, { dampers: 2 });
  const kHard = applyUpgrades(kStock, { dampers: 3 });
  const hStock = henryTurbo4x4();
  const hSoft = applyUpgrades(hStock, { coilovers: 2 });
  const hHard = applyUpgrades(hStock, { coilovers: 3 });
  check(
    'settings: dampers and coilovers adjust the damping, not the springs',
    upgradesFor(CAR).some((u) => u.id === 'dampers' && u.settings) && kSoft.susp.bump < kHard.susp.bump && kSoft.susp.kFront === kStock.susp.kFront && kHard.susp.kFront === kStock.susp.kFront &&
      hSoft.susp.rebound < hHard.susp.rebound && hSoft.susp.kFront === hHard.susp.kFront && hSoft.susp.kFront > hStock.susp.kFront,
    `damping ${kSoft.susp.bump.toFixed(0)}–${kHard.susp.bump.toFixed(0)}`,
  );
  const kTurbo = CARS.find((m) => m.make().name === 'Kvarn 240 Turbo')!.make();
  const [gLow, gMid, gHigh] = [2, 1, 3].map((wastegate) => applyUpgrades(kTurbo, { wastegate }));
  const [ecuStd, ecuSoft, ecuHard] = [1, 2, 3].map((ecu) => applyUpgrades(hStock, { ecu }));
  const [arbBoth, arbFront, arbRear] = [1, 2, 3].map((arb) => applyUpgrades(kStock, { arb }));
  const hRs = CARS.find((m) => m.make().name === 'Bayern 3 Sport')!.make();
  const [lsdHard, lsdSoft] = [1, 2].map((platelsd) => applyUpgrades(hRs, { platelsd }));
  check(
    'settings: wastegate, engine map, anti-roll bars and plate diff',
    gLow.engine.turbo!.bar < gMid.engine.turbo!.bar && gMid.engine.turbo!.bar < gHigh.engine.turbo!.bar && gLow.engine.turbo!.spool < gHigh.engine.turbo!.spool &&
      ecuSoft.engine.curveNm[2]! < ecuStd.engine.curveNm[2]! && ecuHard.engine.curveNm.at(-1)! > ecuStd.engine.curveNm.at(-1)! &&
      arbFront.susp.arbFront > arbBoth.susp.arbFront && arbFront.susp.arbRear === kStock.susp.arbRear && arbRear.susp.arbRear > arbBoth.susp.arbRear &&
      lsdSoft.diff.lock < lsdHard.diff.lock,
    `boost ${gLow.engine.turbo!.bar.toFixed(2)}–${gHigh.engine.turbo!.bar.toFixed(2)} bar`,
  );
  const briefStable = migrateCareer({ ...OLD, garage: { [B]: { upgrades: { stablecentre: 1 } } } });
  const rearBar = migrateCareer({ ...OLD, garage: { 'Ljung 1600 S': { upgrades: { reararb: 1, arb: 3 } } } });
  check('the class 1 rear anti-roll bar is refunded', rearBar.money === START_MONEY + 1500 && JSON.stringify(fittedLevels(rearBar, 'Ljung 1600 S')) === '{"arb":3}', `${rearBar.money} kr`);
  const rearBar2 = migrateCareer({ ...OLD, garage: { 'Ljung 2000 16V': { upgrades: { reararb2: 1 } } } });
  check('the class 2 rear anti-roll bar is refunded, and the Ljung 2000 is replaced by the Kaze', rearBar2.money === START_MONEY + 3000 && JSON.stringify(rearBar2.garage['Kaze 1.8 R']) === JSON.stringify({ ...STOCK, factoryPaints: true }), `${rearBar2.money} kr`);
  check('settings: the brief stable centre diff part is refunded', briefStable.money === START_MONEY + 8000 && JSON.stringify(briefStable.garage[B]) === JSON.stringify({ ...STOCK, factoryPaints: true }), `${briefStable.money} kr`);
  check('parts by drivetrain and the remaining cars', newFit, upgradesFor(CAR).map((u) => u.id).join(', '));
  const k = kvarn240();
  const k1 = applyUpgrades(k, { welded: 1, quickrack: 1, stripped: 1, lightrims: 1, flywheel1: 1, handbrake1: 1 });
  const h = CARS.find((m) => m.make().name === 'Bayern 3 Sport')!.make();
  const h2 = applyUpgrades(h, { closeratio: 1, launch: 1, biasvalve: 1 });
  const spread = (p: typeof h) => p.gearbox.ratios[0]! / p.gearbox.ratios.at(-1)!;
  check(
    'new parts take effect',
    k1.diff.lock === 1 && k1.steer.rate > k.steer.rate && k1.mass === k.mass - 25 && k1.wheelInertia < k.wheelInertia && k1.engine.inertia < k.engine.inertia && k1.brake.handbrake > k.brake.handbrake &&
      h2.gearbox.ratios.at(-1) === h.gearbox.ratios.at(-1) && spread(h2) < spread(h) && h2.engine.launchRpm > h.engine.launchRpm && h2.brake.bias < h.brake.bias,
    `gear spread ${spread(h).toFixed(2)} → ${spread(h2).toFixed(2)}`,
  );
  // Fully built, the Bayern's engine is its original's Group A engine: 270 Nm at 7,000 rpm, 300 hp at 8,000, limiter at 8,500.
  // The parts it had before the garage was rebuilt; its own newer ones go past the original.
  const later = ['tunedintake', 'highrevheaders'];
  const hFull = applyUpgrades(h, Object.fromEntries(upgradesFor(h.name).filter((u) => !later.includes(u.id)).map((u) => [u.id, 1])));
  const hs = carSpecs(hFull);
  check(
    'Bayern: fully built engine like the Group A original',
    Math.abs(hs.torqueNm - 270) < 10 && Math.abs(hs.torqueRpm - 7000) < 200 && Math.abs(hs.powerKw - 220) < 8 && Math.abs(hs.powerRpm - 8000) < 200 &&
      hFull.engine.limiterRpm === 8500 && hFull.engine.curveRpm.at(-1)! > 8500 && hFull.gauges.rpmMax > 8500,
    `${hs.torqueNm.toFixed(0)} Nm at ${hs.torqueRpm.toFixed(0)}, ${hs.powerKw.toFixed(0)} kW at ${hs.powerRpm}`,
  );
  const sump = migrateCareer({ ...OLD, garage: { [h.name]: { upgrades: { drysump: 1, throttles: 1, intake: 1 } } } });
  check('Bayern: the dry sump and the throttle bodies are refunded', sump.money === START_MONEY + 12500 && sump.garage[h.name]!.owned.join() === 'intake', `${sump.money} kr`);
  // The class 1 parts that add no power.
  const c0 = CARS.find((m) => m.make().name === 'Corbeau 5 1.6 GTi')!.make();
  const c1 = applyUpgrades(c0, { biasvalve1: 2, hydrohandbrake1: 1, lightpanels: 1, sumpguard: 1, strongrims: 1 });
  check(
    'class 1 parts without power take effect',
    c1.brake.bias > c0.brake.bias && Math.abs(c1.brake.handbrake - 1.4 * c0.brake.handbrake) < 1e-9 && c1.mass === c0.mass - 20 && c1.cgHeight < c0.cgHeight &&
      c1.protection?.ground === 0.5 && c1.protection?.wheels === 0.5 && carSpecs(c1).powerKw === carSpecs(c0).powerKw && c0.protection === undefined &&
      !has('Kvarn 240 Turbo', 'lightpanels') && has('Kvarn 240 GL', 'lightpanels') && has('Kvarn 240 Turbo', 'sumpguard') && !has(B, 'sumpguard') && !has(B, 'biasvalve1') &&
      has(B, 'sumpguard2') && has(B, 'strongrims2') && !has('Corbeau 5 1.6 GTi', 'sumpguard2') &&
      applyUpgrades(h, { sumpguard2: 1, strongrims2: 1 }).protection?.ground === 0.5 && applyUpgrades(h, { sumpguard2: 1 }).mass === h.mass + 10,
    `${c0.mass} → ${c1.mass} kg, ${(carSpecs(c1).powerKw * 1.36).toFixed(0)} hp`,
  );
  const stale = migrateCareer({ ...OLD, garage: { [B]: { upgrades: { platelsd: 1, dogbox: 1 } } } });
  check('parts that no longer fit are refunded', stale.money === START_MONEY + 7000 && stale.garage[B]!.owned.join() === 'dogbox' && migrateCareer(stale) === stale, `${stale.money} kr`);
  // The same time just under class 1 gold earns silver in class 2; gold there needs the class's pace.
  const g1 = STAGE_TARGETS.Grinsbol![0];
  const gold1 = prizeFor('Grinsbol', g1 - 2, 1);
  const slow2 = prizeFor('Grinsbol', g1 - 2, 2);
  const golds = TIERS.map((k) => prizeFor('Grinsbol', Math.round(g1 * TIER_PACE[k]) - 1, k));
  check(
    'classes: thresholds and prizes',
    gold1.medal === 'guld' && slow2.medal === 'silver' && golds.every((g, i) => g.medal === 'guld' && g.prize === MEDALS[0].prize * TIER_PRIZE[TIERS[i]!]) && TIERS.every((k, i) => !i || TIER_PACE[k] < TIER_PACE[TIERS[i - 1]!]),
    `${g1 - 2} s: class 1 ${gold1.medal}, class 2 ${slow2.medal}; gold ${TIERS.map((k) => Math.round(g1 * TIER_PACE[k])).join(' / ')} s`,
  );
  const fastest = Math.min(...newProgress(CHAMPIONSHIPS[0]!, T2, 1).rivals!.map((v) => v.pace));
  const slowest1 = Math.min(...newProgress(CHAMPIONSHIPS[0]!, CAR, 1).rivals!.map((v) => v.pace));
  check('classes: faster field', fastest < 0.95 && fastest < slowest1, `fastest rival's pace ${fastest.toFixed(3)} in class 3, ${slowest1.toFixed(3)} in class 1`);
}

{
  const ch = CHAMPIONSHIPS[0]!;
  const entry = (place: number, car = CAR) => ({ kind: 'championship' as const, at: 0, name: ch.name, car, place, of: RIVAL_COUNT + 1, amount: 0 });
  const raced = { ...newCareer(), history: [entry(4), entry(2), entry(5), entry(1, 'Kvarn 240 Turbo')] };
  const won = withWin(newCareer(), ch, 1);
  check('best position per class', bestPlace(newCareer(), ch, 1) === null && bestPlace(raced, ch, 1) === 2 && bestPlace(raced, ch, 2) === 1 && bestPlace(won, ch, 1) === 1 && bestPlace(won, ch, 2) === null, `${bestPlace(raced, ch, 1)}, ${bestPlace(won, ch, 1)}`);
}

// Weekly challenge: the same for everyone, varies between weeks, paid out once.
{
  const week = weekOf(Date.UTC(2026, 10, 30, 12));
  const a = weeklyChallenge(week);
  const b = weeklyChallenge(week);
  const weeks = Array.from({ length: 20 }, (_, i) => weeklyChallenge(week + i));
  check('weekly: same challenge for the same week', a.stage === b.stage && a.model === b.model && a.weather === b.weather, `${a.stage.name}, ${a.model.make().name}, ${a.weather}`);
  check('weekly: varies between weeks', new Set(weeks.map((w) => w.stage.name)).size >= 8 && new Set(weeks.map((w) => w.model)).size >= 5, `${new Set(weeks.map((w) => w.stage.name)).size} stages, ${new Set(weeks.map((w) => w.model)).size} cars in 20 weeks`);
  // Changing how weeks are drawn must not change a week already driven. The weeks drawn by place moved when Träfors's
  // parts left the list; they were all over by then, and only the current and the last week are read.
  const drawn = (w: number) => {
    const c = weeklyChallenge(w);
    return `${c.stage.name} / ${c.model.make().name}`;
  };
  check('weekly: the weeks already under way stay', drawn(week - 1) === 'Holmbäck baklänges / Hoshi 2.0 4WD' && drawn(week) === 'Tollesrud / Brenner 5T Coupé Rally' && a.weather === 'clear', `${drawn(week - 1)} · ${drawn(week)}`);
  const summerWeather = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => weeklyChallenge(from + i)).filter((c) => !c.stage.winter).map((c) => c.weather);
  const kept = (w: Weather) => w === 'clear' || w === 'rain' || w === 'fog';
  check('weekly: overcast and wet roads only from the week of 2026-12-28', summerWeather(2900, 2973).every(kept) && !summerWeather(2973, 3073).every(kept) && weekOf(Date.UTC(2026, 11, 28, 12)) === 2973, `week ${weekOf(Date.UTC(2026, 11, 28, 12))}`);
  // Nor may a release that adds a stage and a car, wherever in the lists they go.
  const picks = () =>
    Array.from({ length: 1000 }, (_, i) => {
      const c = weeklyChallenge(week - 3 + i);
      return { week: c.week, stage: c.stage.name, car: c.model.make().name, light: c.stage.light, weather: c.weather };
    });
  const before = picks();
  const restricted = before.filter((c) => c.week >= 2973);
  check('weekly: no night, fog or slush from 2026-12-28', restricted.every((c) => c.light !== 'night' && c.weather !== 'fog' && c.weather !== 'thaw'), `${restricted.length} weeks`);
  const from = week + 20;
  const [newStage, newCar] = ['Ny etapp', 'Ny bil'];
  STAGES.splice(5, 0, { ...STAGES[0]!, name: newStage });
  CARS.splice(3, 0, { ...CARS[0]!, make: () => ({ ...kvarn240(), name: newCar }) });
  JOINED[newStage] = JOINED[newCar] = from;
  const after = picks();
  STAGES.splice(5, 1);
  CARS.splice(3, 1);
  delete JOINED[newStage];
  delete JOINED[newCar];
  const changed = after.filter((x, i) => x.stage !== before[i]!.stage || x.car !== before[i]!.car);
  const onlyToNew = after.every((x, i) => (x.stage === before[i]!.stage || x.stage === newStage) && (x.car === before[i]!.car || x.car === newCar));
  check('weekly: a release changes no week before the newcomers join', changed.length > 0 && changed.every((x) => x.week >= from), `first change ${changed[0]?.week}, joining ${from}`);
  check('weekly: after that, only to the newcomers', onlyToNew, `${changed.length} of ${after.length} weeks drew one of them`);
  const original = [STAGES.filter((s) => !(s.name in JOINED)).length, CARS.filter((m) => !(m.make().name in JOINED)).length];
  check(
    'weekly: every new stage and car says when it joins',
    original.join() === '54,8' && Object.values(JOINED).every((w) => w > week),
    original.join() === '54,8' ? `${Object.keys(JOINED).length} joined since` : `${original[0]} stages and ${original[1]} cars without a week: add each new one to JOINED in src/career/weekly.ts, with the week after it is released`,
  );
  const times = (names: string[], pickOf: (x: (typeof before)[number]) => string) => names.map((n) => before.filter((x) => pickOf(x) === n).length);
  const stageTimes = times(STAGES.filter((s) => s.light !== 'night').map((s) => s.name), (x) => x.stage);
  const carTimes = times(CARS.map((m) => m.make().name).filter((n) => JOINED[n] !== Infinity), (x) => x.car); // an unreleased car is never drawn
  check('weekly: all are drawn about as often', Math.min(...stageTimes) >= 5 && Math.max(...stageTimes) <= 40 && Math.min(...carTimes) >= 50 && Math.max(...carTimes) <= 135, `stages ${Math.min(...stageTimes)}–${Math.max(...stageTimes)} of 1000 weeks, cars ${Math.min(...carTimes)}–${Math.max(...carTimes)}`);
  check('weekly: weeks run Monday to Monday UTC', weekOf(Date.UTC(2026, 10, 30)) === weekOf(Date.UTC(2026, 11, 6, 23, 59)) && weekOf(Date.UTC(2026, 11, 7)) === week + 1 && weekEnd(week) === Date.UTC(2026, 11, 7), `week ${week}`);
  const career = { ...newCareer(), money: 1000 };
  const won = settleWeek(career, week, { place: 1, time: 200 }, 12, 0);
  const away = settleWeek(career, week, null, 12, 0);
  check('weekly: placing pays out once', won.money === 1000 + weeklyPrize(1) && won.weeklyPaid === week && won.history?.length === 1 && away.money === 1000 && away.weeklyPaid === week && weeklyPrize(4) === 3000 && weeklyPrize(11) === 1500 && isCareerState(won), `win +${won.money - 1000} kr, away +0`);
  // A run along the road at a steady pace, recorded as the game does (20 Hz ghost frames).
  const road = new Stage(a.stage);
  const runAt = (pace: number, shift = 0) => {
    const time = (road.finish - START_S) / pace;
    const frames: number[] = [];
    for (let t = 0; t <= time; t += 1 / 20) {
      const i = Math.min(road.xs.length - 1, Math.round(START_S + pace * t));
      frames.push(road.xs[i]! + shift, 0, road.zs[i]!, 0, 0, 0, 1);
    }
    return { time, trace: traceOf({ hz: 20, frames }) };
  };
  const gold = stageTargets(a.stage.name, tierOf(a.model.make().name))![0];
  const fair = runAt((road.finish - START_S) / (gold * 1.05));
  const fast = runAt((road.finish - START_S) / (gold * 0.45));
  const offRoad = runAt((road.finish - START_S) / (gold * 1.05), 80);
  const cut = { ...fair, trace: fair.trace.map((v, i) => (i === 2 * 100 ? v + 3000 : i === 2 * 101 ? v - 3000 : v)) };
  const short = { ...fair, trace: fair.trace.slice(0, fair.trace.length / 2) };
  const k = tierOf(a.model.make().name);
  check('weekly: run check', checkRun(a.stage, k, fair.time, fair.trace) === 'ok' && checkRun(a.stage, k, fast.time, fast.trace) === 'too-fast' && checkRun(a.stage, k, offRoad.time, offRoad.trace) === 'bad-trace' && checkRun(a.stage, k, short.time, short.trace) === 'bad-trace' && checkRun(a.stage, k, fair.time + 30, fair.trace) === 'bad-trace' && checkRun(a.stage, k, fair.time, [1.5, 2]) === 'bad-trace' && checkRun(a.stage, k, cut.time, cut.trace) === 'bad-trace', `${(JSON.stringify(fair.trace).length / 1024).toFixed(1)} kB for ${fair.time.toFixed(0)} s at ${TRACE_HZ} Hz`);
  check('weekly: driver names never contain HTML', isDriverName('Simon') && isDriverName('Åsa 2') && !isDriverName('<b>x</b>') && !isDriverName(' x') && !isDriverName('a') && !isDriverName('a'.repeat(17)) && !isCareerState({ ...career, driver: '<i>' }), 'checked');
}

// Experience per car: a finished run adds the stage's length, the medal and whether it was clean.
{
  const WHOLE: CarDamage = { body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1, lamps: [0, 0] };
  const dented: CarDamage = { ...WHOLE, body: { ...WHOLE.body, front: 0.3 } };
  const scratched: CarDamage = { ...WHOLE, body: { ...WHOLE.body, left: 0.005 } };
  const stage = 'Grinsbol';
  const [gold] = stageTargets(stage)!;
  const start = buyCar({ ...newCareer(), history: [] }, CAR) as CareerState;
  let c = recordRun(start, { mode: 'single', stage, car: CAR, time: gold - 1, before: null, after: WHOLE });
  c = recordRun(c, { mode: 'single', stage, car: CAR, time: gold + 1000, before: null, after: dented });
  c = recordRun(c, { mode: 'championship', stage, car: CAR, time: gold + 1000, before: dented, after: dented });
  c = recordRun(c, { mode: 'weekly', stage, car: CAR, time: gold + 1000, before: null, after: scratched });
  const s = c.cars![CAR]!;
  check('experience: distance, stages and medals', s.m === Math.round(STAGE_LENGTHS[stage]!) * 4 && s.stages === 4 && s.gold === 1 && s.silver + s.bronze === 0, `${s.m} m in ${s.stages} stages, ${s.gold} gold`);
  check('experience: clean means no new damage, scratches aside', s.clean === 3 && addedDamage(null, dented) && !addedDamage(dented, dented) && !addedDamage(null, scratched) && addedDamage(null, { ...WHOLE, lost: ['mirrorL'] }), `${s.clean} of 4 clean`);
  check('experience: the career with stats is valid', isCareerState(c), 'accepted');
  // Unowned cars (the weekly challenge, Party) gain experience too, under the car's current name.
  const weekly = recordRun(start, { mode: 'weekly', stage, car: 'Ljung 2000 16V', time: 500, before: null, after: WHOLE });
  check('experience: an unowned or renamed car counts under its current name', !!weekly.cars!['Kaze 1.8 R'] && !weekly.cars!['Ljung 2000 16V'], Object.keys(weekly.cars!).join(', '));
  const renamed = migrateCareer({ ...c, cars: { ...c.cars, 'Ljung 2000 16V': { ...NO_STATS, m: 1000, stages: 1 }, 'Kaze 1.8 R': { ...NO_STATS, m: 500, stages: 2 } } });
  check('experience: migration moves a renamed car\'s stats', renamed.cars!['Kaze 1.8 R']!.m === 1500 && renamed.cars!['Kaze 1.8 R']!.stages === 3 && !renamed.cars!['Ljung 2000 16V'] && migrateCareer(renamed) === renamed, `${renamed.cars!['Kaze 1.8 R']!.m} m`);

  // Levels by distance, paid once each, never saved.
  check('levels: by distance', carLevel(undefined) === 1 && carLevel({ ...NO_STATS, m: LEVEL_KM[1]! * 1000 - 1 }) === 1 && carLevel({ ...NO_STATS, m: LEVEL_KM[1]! * 1000 }) === 2 && carLevel({ ...NO_STATS, m: 1e9 }) === MAX_LEVEL && levelProgress({ ...NO_STATS, m: 1e9 }) === null, LEVEL_KM.join(', ') + ' km');
  const near = { ...start, cars: { [CAR]: { ...NO_STATS, m: LEVEL_KM[2]! * 1000 - 100 } }, counts: {} };
  const up = unlockAll(near, recordRun(near, { mode: 'single', stage, car: CAR, time: gold + 1000, before: null, after: dented }), undefined, 5);
  const row = up.career.history!.find((e) => e.name === 'Nivå 3');
  check('levels: reaching one pays its prize and is logged', up.awards.some((a) => a.kind === 'level' && a.level === 3) && row?.car === CAR && row.amount === levelPrize(CAR, 3) && up.career.money >= near.money + levelPrize(CAR, 3), `${row?.amount} kr`);
  check('levels: class 2 pays more', levelPrize('Kaze 1.8 R', 3) === TIER_PRIZE[2] * levelPrize(CAR, 3), `${levelPrize('Kaze 1.8 R', 3)} kr`);

  // Level paints: free once the level is reached, never on a works car.
  const paint = LEVEL_PAINTS[0]!;
  const low = { ...start, cars: { [CAR]: { ...NO_STATS } } };
  const high = { ...start, cars: { [CAR]: { ...NO_STATS, m: LEVEL_KM[paint.level - 1]! * 1000 } } };
  const painted = buyPaint(high, CAR, paint.color);
  const works = { ...high, garage: { ...high.garage, 'Henry Mesa 2.0 4x4 Rally': STOCK }, cars: { 'Henry Mesa 2.0 4x4 Rally': { ...NO_STATS, m: 1e9 } } };
  check('levels: a level paint is free once reached', buyPaint(low, CAR, paint.color) === 'unknown' && typeof painted === 'object' && painted.money === high.money && painted.garage[CAR]!.paint === paint.color && buyPaint(works, 'Henry Mesa 2.0 4x4 Rally', paint.color) === 'unknown', paint.name);

  // Level rims: free once the level is reached, on works cars too; null goes back to the factory rims.
  const black = LEVEL_RIMS.at(-1)!;
  const veteran = { ...high, cars: { [CAR]: { ...NO_STATS, m: LEVEL_KM[black.level - 1]! * 1000 } } };
  const fitted = fitRims(veteran, CAR, black.color) as typeof c;
  const worksRims = fitRims(works, 'Henry Mesa 2.0 4x4 Rally', black.color);
  const factoryRims = fitRims(fitted, CAR, null) as typeof c;
  check(
    'levels: level rims are free once reached, works cars too',
    fitRims(low, CAR, black.color) === 'unknown' && fitRims(veteran, CAR, 0x123456) === 'unknown' && fitted.money === veteran.money && fitted.garage[CAR]!.rims === black.color && isCareerState(fitted) &&
      fitRims(fitted, CAR, black.color) === 'maxed' && typeof worksRims === 'object' && worksRims.garage['Henry Mesa 2.0 4x4 Rally']!.rims === black.color && !('rims' in factoryRims.garage[CAR]!),
    black.name,
  );
  check('levels: rims sanitized', [-1, 0x1000000, 1.5, '#000'].every((rims) => !isCareerState({ ...c, garage: { [CAR]: { ...STOCK, rims } } })), 'rejected');
}

// Achievements: from the career's state, from a championship as it ends, and retroactively from an old career.
{
  const ids = ACHIEVEMENTS.map((a) => a.id);
  const tooLong = ACHIEVEMENTS.filter((a) => `Prestation: ${a.name}`.length > 40 || a.name.includes('<'));
  check('achievements: unique ids that fit the career', new Set(ids).size === ids.length && ids.every((id) => /^[a-z0-9-]{1,30}$/.test(id)) && tooLong.length === 0, `${ids.length} achievements${tooLong.length ? `, too long: ${tooLong.map((a) => a.name).join(', ')}` : ''}`);
  const smallestWin = Math.min(...CHAMPIONSHIPS.map((def) => championshipPrize(def, 1, 1, 'easy').prize));
  const biggest = Math.max(...ACHIEVEMENTS.map((a) => a.prize));
  check('achievements: prizes well below a championship win', biggest * 2 <= smallestWin, `at most ${biggest} kr, the smallest first win pays ${smallestWin} kr`);

  // An old career: no stats, but a history, wins and a garage that already meet some goals.
  const def = CHAMPIONSHIPS[0]!;
  const history: HistoryEntry[] = [
    { kind: 'car', name: CAR, at: 1, amount: -6000 },
    ...Array.from({ length: 30 }, (_, i): HistoryEntry => ({ kind: 'stage', name: 'Grinsbol', car: CAR, at: 2 + i, medal: 'guld', time: 100, amount: 1200 })),
    { kind: 'championship', name: def.name, car: 'Ljung 1600 S', at: 40, place: 1, of: 8, time: 900, difficulty: 'easy', amount: 20000 },
    { kind: 'championship', name: def.name, car: 'Henry 1800 RS', at: 41, place: 4, of: 8, time: 950, difficulty: 'easy', amount: 1000 },
    ...Array.from({ length: 5 }, (_, i): HistoryEntry => ({ kind: 'stage', name: 'Veckans utmaning', car: CAR, at: 50 + i, medal: `${i + 1}:a av 40`, time: 120, amount: 1500 })),
  ];
  const garage = Object.fromEntries(['Kvarn 240 GL', 'Ljung 1600 S', 'Kvarn 240 Turbo', 'Corbeau 5 1.6 GTi', 'Kaze 1.8 R'].map((car) => [car, STOCK]));
  const old: CareerState = { ...newCareer(), money: 1000, garage, history, wonOn: { [`${def.id}:1`]: ['easy'] } };
  const seededOld = seeded(old);
  check('achievements: stats from an old history', seededOld.cars![CAR]!.stages === 30 && seededOld.cars![CAR]!.gold === 30 && seededOld.cars!['Ljung 1600 S']!.wins === 1 && seededOld.cars!['Bayern 3 Sport']!.champs === 1 && seededOld.counts!.weeks === 5 && seededOld.counts!.podiums === 3, `${seededOld.cars![CAR]!.stages} stages, ${seededOld.counts!.weeks} weeks`);
  const caught = catchUp(old, 99);
  const unlocked = Object.keys(caught.career.achievements ?? {});
  const expected = ['gold-1', 'gold-25', 'win-1', 'own-5', 'weekly-5', 'weekly-podium'];
  const rows = caught.career.history!.filter((e) => e.name.startsWith('Prestation'));
  const paid = caught.awards.reduce((sum, a) => sum + a.prize, 0);
  check('achievements: an old career unlocks what it already meets', expected.every((id) => unlocked.includes(id)) && !unlocked.includes('gold-100') && !unlocked.includes('clean-1'), unlocked.join(', '));
  check('achievements: unlocked together in one history row, paid once', rows.length === 1 && rows[0]!.name === 'Prestationer' && caught.career.money === old.money + paid && Object.values(caught.career.achievements!).every((at) => at === 99), `${rows.length} row, +${paid} kr`);
  check('achievements: loading again changes nothing', catchUp(caught.career).awards.length === 0 && catchUp(caught.career).career === caught.career && isCareerState(caught.career), 'idempotent');
  check('achievements: a new career has none, and is not saved for it', catchUp(newCareer()).awards.length === 0, 'none');

  // Championship events: clean, unrepaired, all gold, and a stock class 1 car on hard.
  const legs = def.legs.map((leg) => stageTargets(leg)![0] - 1);
  const stock = championshipEvent(caught.career, def, CAR, 1, 'hard', legs, true, 0);
  const won = unlockAll(caught.career, recordChampionship(caught.career, stock), stock, 7);
  const got = Object.keys(won.career.achievements!).filter((id) => !unlocked.includes(id));
  check('achievements: a championship\'s own goals unlock as it ends', ['champ-clean', 'win-unrepaired', 'champ-gold', 'stock-hard'].every((id) => got.includes(id)) && won.career.history!.at(-1)!.name === 'Prestationer', got.join(', '));
  const tuned = { ...caught.career, garage: { ...caught.career.garage, [CAR]: carWith(CAR, ['exhaust']) } };
  const scuffed = championshipEvent(tuned, def, CAR, 2, 'hard', legs.map((x) => x + 100), false, 3000);
  const lost = unlockAll(caught.career, recordChampionship(caught.career, scuffed), scuffed);
  check('achievements: a championship with damage, repairs, upgrades or no win earns none of them', lost.awards.every((a) => a.kind !== 'achievement' || !['champ-clean', 'win-unrepaired', 'champ-gold', 'stock-hard'].includes(a.id)) && scuffed.upgraded && !stock.upgraded, lost.awards.map((a) => (a.kind === 'achievement' ? a.id : `level ${a.level}`)).join(', ') || 'none');
  check('achievements: event goals never unlock afterwards', catchUp({ ...caught.career, achievements: {} }).awards.every((a) => a.kind !== 'achievement' || !['champ-clean', 'stock-hard'].includes(a.id)), 'only from the event');

  // A class 2 win with front-wheel drive, and championships with all three drivetrains.
  const fwd = championshipEvent(caught.career, CHAMPIONSHIPS[0]!, 'Kaze 1.8 R', 1, 'easy', [], false, 0);
  // The win's class is in its history row, logged before the achievements are looked at.
  const row = (tier?: Tier): CareerState => ({ ...caught.career, history: [...caught.career.history!, { at: 1, kind: 'championship', name: CHAMPIONSHIPS[0]!.name, car: 'Kaze 1.8 R', ...(tier && { tier }), place: 1, amount: 0 }] });
  const kaze = unlockAll(caught.career, recordChampionship(row(2), fwd), fwd);
  const lifted = unlockAll(caught.career, recordChampionship(row(3), fwd), fwd);
  check('achievements: an older row counts in the car\'s own class, one in class 3 does not', !!catchUp(row()).career.achievements!['fwd-tier2'] && !lifted.career.achievements!['fwd-tier2'], 'by the class driven in');
  check('achievements: class 2 won with front-wheel drive', !!kaze.career.achievements!['fwd-tier2'] && drivetrainOf('Kaze 1.8 R') === 'fwd' && drivetrainOf(CAR) === 'rwd' && drivetrainOf('Henry Mesa 2.0 Turbo 4x4') === 'awd', 'Kaze 1.8 R');
  const all3 = unlockAll(kaze.career, recordChampionship(kaze.career, { ...fwd, car: 'Henry Mesa 2.0 Turbo 4x4' }));
  check('achievements: a championship with each drivetrain', !kaze.career.achievements!.drivetrains && !!all3.career.achievements!.drivetrains, 'after the four-wheel drive');

  // Counters for the weekly challenge and Party.
  const party = unlockAll(caught.career, withCount(caught.career, 'parties'));
  check('achievements: counters', party.career.counts!.parties === 1 && party.career.counts!.weeks === 5 && !!party.career.achievements!['party-1'], 'party championship counted');
  // As the weekly menu settles a week: counted once, though the settlement logs a history row the counters seed from.
  const twoWeeks: CareerState = { ...newCareer(), money: 0, history: history.filter((e) => e.name === 'Veckans utmaning').slice(0, 2) };
  const settledWeek = withCount(settleWeek(seeded(twoWeeks), 3000, { place: 9, time: 100 }, 20), 'weeks');
  check('achievements: a settled week counts once', settledWeek.counts!.weeks === 3, `${settledWeek.counts!.weeks} weeks`);
  const progress = ACHIEVEMENTS.find((a) => a.id === 'km-100')!.progress!(caught.career);
  check('achievements: progress towards a goal', progress[1] === 100 && progress[2] === 'km' && progress[0] > 0 && progress[0] <= 100, `${progress[0].toFixed(1)} / ${progress[1]} km`);
}

{
  // The stage leaderboards: a run along the road at a steady pace, recorded at `hz` as the game records it.
  const runOn = (def: (typeof STAGES)[number], time: number, hz = 20) => {
    const road = new Stage(def);
    const pace = (road.finish - START_S) / time;
    const frames: number[] = [];
    for (let t = 0; t <= time; t += 1 / hz) {
      const i = Math.min(road.xs.length - 1, Math.round(START_S + pace * t));
      frames.push(road.xs[i]!, 0, road.zs[i]!, 0, 0, 0, 1);
    }
    return { name: 'Testare', time, splits: [time / 3, (2 * time) / 3], car: 'Kvarn 240 GL', ghost: { hz, frames } };
  };
  const stage = stageByName('Grinsbol')!;
  const gold = stageTargets(stage.name, 1)![0];
  const fair = runOn(stage, gold * 1.1);
  const found = boardStage(recordKey(stage, 2));
  check(
    'board: keys name a game stage and class',
    found?.stage === stage && found.tier === 2 && boardStage(recordKey(stage, 1))?.tier === 1 && boardStage('best:Grinsbol:99:1.0.0') === null && boardKey({ ...stage, id: 'abc' }, 1) === null,
    `${recordKey(stage, 2)} → ${found?.stage.name}, class ${found?.tier}`,
  );
  check(
    'board: run check',
    checkBoardRun(stage, 1, fair) === 'ok' &&
      checkBoardRun(stage, 2, fair) === 'bad-run' &&
      checkBoardRun(stage, 1, { ...fair, car: 'Kvarn 9000' }) === 'bad-run' &&
      checkBoardRun(stage, 1, { ...fair, name: '<b>x</b>' }) === 'bad-run' &&
      checkBoardRun(stage, 1, { ...fair, splits: [fair.time / 2, fair.time / 3] }) === 'bad-run' &&
      checkBoardRun(stage, 1, { ...fair, ghost: { hz: 20, frames: [1, 2, 3] } }) === 'bad-run' &&
      checkBoardRun(stage, 1, { ...fair, time: fair.time + 30 }) === 'bad-trace' &&
      checkBoardRun(stage, 1, runOn(stage, gold * 0.4)) === 'too-fast' &&
      checkBoardRun(stage, 2, { ...fair, car: 'Kaze 1.8 R' }) === 'ok' &&
      checkBoardRun(stage, 2, { ...fair, car: 'Ljung 2000 16V' }) === 'ok' && // its old name, from a game opened before
      checkBoardRun(stage, 1, null) === 'bad-run',
    `${fair.time.toFixed(0)} s in a class 1 car`,
  );
  // A car built up runs in the class its parts give it, and in no other. What it says its class is counts for nothing.
  const quick = { ...fair, car: 'Ljung 1600 S', parts: { airfilter: 1, rallytyres: 1, cams: 1, exhaust: 1, racecat: 1, stripped: 1 } };
  check(
    'board: a built car in the class its parts give',
    checkBoardRun(stage, 2, quick) === 'ok' &&
      checkBoardRun(stage, 1, quick) === 'bad-run' &&
      checkBoardRun(stage, 1, { ...quick, parts: { airfilter: 1, rallytyres: 1 } }) === 'ok' &&
      checkBoardRun(stage, 1, { ...quick, tier: 1, rules: 0 }) === 'bad-run' &&
      checkBoardRun(stage, 2, { ...quick, parts: undefined }) === 'bad-run' &&
      checkBoardRun(stage, 2, { ...quick, parts: { ...quick.parts, nonsense: 1 } }) === 'bad-run' &&
      checkBoardRun(stage, 2, { ...quick, parts: { ...quick.parts, stripped: 9 } }) === 'bad-run' &&
      checkBoardRun(stage, 2, { ...quick, parts: 'all' }) === 'bad-run',
    '160 points in class 2, 141 in class 1',
  );
  // A whole special stage is recorded at 10 Hz; the trace still has TRACE_HZ samples a second.
  const whole = FULL_STAGES[0]!;
  const wholeRun = runOn(whole, stageTargets(whole.name, 1)![0] * 1.1, 10);
  const at20 = traceOf(fair.ghost).length / 2;
  check(
    'board: a whole special stage at 10 Hz passes',
    checkBoardRun(whole, 1, wholeRun) === 'ok' && Math.abs(at20 - (Math.floor(fair.time * TRACE_HZ) + 1)) <= 1,
    `${whole.name}, ${wholeRun.time.toFixed(0)} s, ${traceOf(wholeRun.ghost).length / 2} samples`,
  );
}

{
  // Names that stay Swedish in the data (saved in the history) need English in EN_NAMES, or tn() shows them in Swedish.
  const saved = [...UPGRADES.flatMap((u) => [u.name, u.group]), ...PAINTS.map((p) => p.name), ...Object.values(CAR_PAINTS).flatMap((p) => [...p.own, ...Object.values(p.earned)]).map((p) => p.name), ...LEVEL_PAINTS.map((p) => p.name), ...ACHIEVEMENTS.map((a) => a.name), 'Prestationer', ...CHAMPIONSHIPS.map((c) => c.name), ...MEDALS.map((m) => m.name), 'Veckans utmaning', 'Du'];
  const missing = saved.filter((n) => !(n in EN_NAMES));
  check('language: every saved name has an English one', missing.length === 0, missing.join(', ') || `${saved.length} names`);
}

// Every part's sponsor and works livery's title sponsor has a logo of its own, not just its name in plain lettering.
{
  const names = [...UPGRADES.map((u) => u.sponsor.name), ...COMPANIES.map((c) => c.sponsor.name), ...CARS.flatMap((m) => m.livery?.().sponsor.name ?? [])];
  const missing = [...new Set(names)].filter((n) => !hasLogo(n));
  check('sponsor logos', !missing.length, missing.length ? `no logo: ${missing.join(', ')}` : 'every part and title sponsor has one');
}

// The automatic resolution: down on a slow window, back up after a run of calm ones, with a cooldown after a failed step up.
{
  const a = { scale: 1, ceiling: 1, calm: 0, tried: false };
  const run = (windows: [slow: boolean, calm: boolean][]) => windows.forEach(([slow, calm]) => stepAuto(a, slow, calm));
  run([[true, false]]);
  check('auto resolution: a slow window steps down', Math.abs(a.scale - 0.8) < 1e-9, `${a.scale}`);
  run([[false, true], [false, true], [false, true], [false, true]]);
  check('auto resolution: four calm windows are not enough', a.scale === 0.8, `${a.scale}`);
  run([[false, false], [false, true], [false, true], [false, true], [false, true]]);
  check('auto resolution: a window that is fine but not calm starts the count over', a.scale === 0.8, `${a.scale}`);
  run([[false, true]]);
  check('auto resolution: five calm windows in a row step up, not past full', Math.abs(a.scale - 1) < 1e-9, `${a.scale}`);
  // The step up held for a window, so a later slow one is only a step down.
  run([[false, false], [true, false]]);
  run([[false, true], [false, true], [false, true], [false, true], [false, true]]);
  check('auto resolution: a step up that held can be taken again after a slower stretch', Math.abs(a.scale - 1) < 1e-9 && a.ceiling === 1, `${a.scale}, ceiling ${a.ceiling}`);
  run([[true, false]]);
  check('auto resolution: a step up that falls straight back sets a temporary ceiling', Math.abs(a.scale - 0.8) < 1e-9 && Math.abs(a.ceiling - 0.8) < 1e-9, `${a.scale}, ceiling ${a.ceiling}`);
  run(Array.from({ length: 20 }, () => [false, true] as [boolean, boolean]));
  check('auto resolution: it stays at the ceiling', Math.abs(a.scale - 0.8) < 1e-9, `${a.scale}`);
  run(Array.from({ length: 10 }, () => [false, true] as [boolean, boolean]));
  check('auto resolution: a failed step can be retried after 36 seconds', a.scale === 1 && a.ceiling === 1, `${a.scale}`);
  const low = { scale: 0.37, ceiling: 1, calm: 0, tried: false };
  stepAuto(low, true, false, 29);
  stepAuto(low, true, false, 28);
  stepAuto(low, true, false, 29);
  check('auto resolution: restore and hold detail after a fruitless cut', low.scale === 0.37, `${low.scale}`);
  const bound = { scale: 0.512, ceiling: 1, calm: 0, tried: false };
  stepAuto(bound, true, false, 29);
  stepAuto(bound, true, false, 23);
  check('auto resolution: keep cutting if fewer pixels help', bound.scale === 0.41, `${bound.scale}`);
  check('auto resolution: a fast GPU on a slow CPU keeps its scale', !resolutionPressure(35, 10).slow, '');
  check('auto resolution: never lower at 60 fps even with high timestamps', !resolutionPressure(16.7, 140).slow, '');
  check('auto resolution: fall back to frame time without timestamps', resolutionPressure(26, null).slow && resolutionPressure(16.7, null).calm, '');
  const floor = { scale: 1, ceiling: 1, calm: 0, tried: false };
  for (let i = 0; i < 20; i++) stepAuto(floor, true, false);
  check('auto resolution: never under a quarter', floor.scale === 0.25, `${floor.scale}`);
}

// The stage's instanced trees are split into tiles that are hidden beyond the fog: nothing may be lost or moved in the split.
{
  const at: [number, number][] = [[10, 10], [TILE - 10, 10], [TILE + 10, 10], [-10, -10], [-TILE - 30, 3 * TILE - 5], [10.5, 12], [TILE * 2 + 1, -TILE * 2 - 1], [410, 10]];
  const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), at.length);
  const matrix = new THREE.Matrix4();
  at.forEach(([x, z], i) => {
    inst.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, i, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 0.3), new THREE.Vector3(1 + i, 1 + i, 1 + i)));
    inst.setColorAt(i, new THREE.Color(i / 10, 1 - i / 10, 0.5));
  });
  const meshes = tiled(inst);
  const sources = meshes.flatMap((m) => m.userData.source as number[]).sort((a, b) => a - b);
  check('tiles: every instance lands in exactly one tile', sources.join() === at.map((_, i) => i).join() && meshes.reduce((n, m) => n + m.count, 0) === at.length, `${meshes.length} tiles, ids ${sources.join()}`);
  check('tiles: the tiles are the squares the instances stand in', meshes.length === new Set(at.map(([x, z]) => `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`)).size, `${meshes.length} tiles`);
  const narrow = tiled(inst, 128);
  const narrowIds = narrow.flatMap((m) => m.userData.source as number[]).sort((a, b) => a - b);
  check('tiles: smaller tree tiles preserve every source index exactly once', narrowIds.join() === sources.join(), narrowIds.join());
  const other = new THREE.Matrix4();
  const want = new THREE.Color();
  const got = new THREE.Color();
  let wrong = '';
  for (const m of meshes) {
    const ids = m.userData.source as number[];
    const square = (i: number) => `${Math.floor(at[i]![0] / TILE)},${Math.floor(at[i]![1] / TILE)}`;
    ids.forEach((id, n) => {
      m.getMatrixAt(n, matrix);
      inst.getMatrixAt(id, other);
      inst.getColorAt(id, want);
      m.getColorAt(n, got);
      if (!matrix.equals(other)) wrong ||= `instance ${id} moved`;
      if (!got.equals(want)) wrong ||= `instance ${id} changed colour`;
      if (square(id) !== square(ids[0]!)) wrong ||= `instance ${id} in another tile's square`;
      const centre = new THREE.Vector3().setFromMatrixPosition(other);
      if (m.boundingSphere!.center.distanceTo(centre) > m.boundingSphere!.radius) wrong ||= `instance ${id} outside its tile's sphere`;
    });
    if (m.name !== 'tile') wrong ||= 'a tile is not named tile';
  }
  check('tiles: matrices and colours kept, each instance inside its tile', !wrong, wrong || 'all kept');

  // The culler hides a tile that lies wholly beyond the fog and shows it again when the eye comes near.
  const group = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  ground.position.set(5000, 0, 5000);
  group.add(ground, ...meshes);
  const cull = tileCuller(group);
  const visibleAt = (x: number, z: number, far: number) => (cull(new THREE.Vector3(x, 0, z), far), meshes.filter((m) => m.visible).length);
  const near = (x: number, z: number, far: number) => meshes.filter((m) => m.boundingSphere!.center.distanceTo(new THREE.Vector3(x, 0, z)) - m.boundingSphere!.radius < far).length;
  check('tiles: nothing is hidden with the fog reaching everywhere', visibleAt(0, 0, 1e6) === meshes.length, `${meshes.length} of ${meshes.length}`);
  check('tiles: a far tile is hidden and an unnamed mesh never is', visibleAt(0, 0, 100) < meshes.length && visibleAt(0, 0, 100) === near(0, 0, 100) && ground.visible, `${visibleAt(0, 0, 100)} of ${meshes.length} in view`);
  const back = meshes.find((m) => (m.userData.source as number[]).includes(7))!;
  cull(new THREE.Vector3(0, 0, 0), 100);
  const hidden = !back.visible;
  cull(new THREE.Vector3(400, 0, 0), 100);
  check('tiles: a hidden tile comes back when the eye nears it', hidden && back.visible, `hidden ${hidden}, back ${back.visible}`);
  back.userData.groundDetail = true;
  const detail = tileCuller(group);
  detail(new THREE.Vector3(), 1000);
  const outOfReach = !back.visible;
  detail(new THREE.Vector3(400, 0, 0), 1000);
  check('tiles: distant low plants return when approached', outOfReach && back.visible, '');
  // A tile whose middle is beyond the fog but whose edge is not stays: the sphere's radius counts.
  const wide = meshes.find((m) => (m.userData.source as number[]).includes(0))!;
  const eye = new THREE.Vector3(-300, 0, 0);
  const middle = wide.boundingSphere!.center.distanceTo(eye);
  cull(eye, middle - 10);
  check('tiles: a tile reaching into the fog stays drawn', wide.visible && middle - wide.boundingSphere!.radius < middle - 10, `middle ${middle.toFixed(0)} m, radius ${wide.boundingSphere!.radius.toFixed(0)} m`);
}

// The new driver's guide follows the career, and careers that have driven never see it.
{
  const fresh = newCareer();
  const bought = buyCar(fresh, CAR) as CareerState;
  const whole: CarDamage = { body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1 };
  const run = { mode: 'single', stage: STAGES[0]!.name, time: 999, car: CAR, before: null, after: whole } as const;
  const steps = [guideStep(fresh, false), guideStep(bought, false), guideStep(bought, true), guideStep(bought, false), guideStep(recordRun(bought, run), true)];
  check('guide: buy, choose, drive, back to choosing after retiring, gone after a stage', JSON.stringify(steps) === '[1,2,3,2,null]', JSON.stringify(steps));
  // The weekly challenge needs no car of one's own, so having driven it doesn't make the next car the second.
  const weekly: CareerState = { ...fresh, history: [{ kind: 'stage', name: 'Veckans utmaning', car: CAR, amount: 0, at: 1 }] };
  const sold = sellCar({ ...bought, money: 100_000 }, CAR)!;
  check('first car: until one is bought, not again once it is sold', JSON.stringify([fresh, weekly, bought, sold].map(awaitsFirstCar)) === '[true,true,false,false]' && !Object.keys(sold.garage).length, 'new, weekly only, bought, sold');
  const old: CareerState = { ...newCareer(), money: 0, garage: bought.garage, history: [{ kind: 'stage', name: STAGES[0]!.name, car: CAR, at: 1 } as unknown as HistoryEntry] };
  const won = withWin({ ...newCareer(), money: 0, garage: bought.garage }, CHAMPIONSHIPS[0]!, 1);
  check('guide: not for a career from before the stats', guideStep(old, false) === null && guideStep(won, false) === null, 'history, wins');
}

// Sponsor deals: what the wins open, the offers' order, and what the discounts take off.
{
  const names = (list: { sponsor: { name: string } }[]) => list.map((c) => c.sponsor.name).join(', ');
  /** The car with the first `n` championships won, `more` finished besides. */
  const winner = (n: number, more = 0, car = CAR): CareerState => {
    let c: CareerState = { ...newCareer(), money: 100_000, garage: { [car]: STOCK } };
    for (const def of CHAMPIONSHIPS.slice(0, n)) c = withWin(withFinish(c, def, 1, 900, car), def, tierOf(car));
    for (let i = 0; i < more; i++) c = withFinish(c, CHAMPIONSHIPS[0]!, 4, 900, car);
    return c;
  };
  const drive = (c: CareerState, n = DEAL_FINISHES) => Array.from({ length: n }).reduce<CareerState>((x) => withFinish(x, CHAMPIONSHIPS[0]!, 4, 900, CAR), c);

  const none = winner(0, 5);
  const always = () => 0;
  const never = () => 0.99;
  const waiting = (c: CareerState) => names(sponsorOffers(c));
  check('deals: none before the first win', withOffers(none, always) === none && !sponsorOffers(none).length, `${finishCount(none)} finishes`);
  check('deals: a win on two difficulties counts once', winCount(withWin(winner(1), CHAMPIONSHIPS[0]!, 1, 'hard')) === 1, 'one win');
  /** Draws from a list and then again from its start. */
  const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]!; };
  const first = withOffers(winner(1), always);
  check('deals: the first win always brings an offer', waiting(first) === 'Andas Filter' && sponsorOffers(withOffers(winner(1), never)).length === 1 && withOffers(first, always) === first && isCareerState(first), waiting(first));
  check('deals: a later win brings one by chance', sponsorOffers(withOffers(winner(3), always)).length === 3 && sponsorOffers(withOffers(winner(3), never)).length === 1, '3 or 1 after three wins');
  check('deals: two wins without one, then a sure one', sponsorOffers(withOffers(winner(4), never)).length === 2 && sponsorOffers(withOffers(winner(6), never)).length === 2 && sponsorOffers(withOffers(winner(7), never)).length === 3, 'wins 1, 4 and 7');
  const unlucky = withOffers(winner(3), never);
  check('deals: each win is drawn for once', withOffers(unlucky, always) === unlucky && sponsorOffers(withOffers({ ...winner(4), sponsors: unlucky.sponsors }, always)).length === 2, 'loading again changes nothing');
  const harder = withWin(winner(1), CHAMPIONSHIPS[0]!, 1, 'hard');
  check('deals: a new difficulty is drawn for too', sponsorOffers(withOffers({ ...harder, sponsors: first.sponsors }, always)).length === 2, 'but is no new win towards the main sponsor');
  check('deals: only an offer can be signed', !signDeal(winner(1), 'STOPPA') && !signDeal(first, 'BRUMM') && !signDeal(first, 'Ingen'), 'refused');

  const filter = signDeal(first, 'Andas Filter')!;
  check('deals: signing takes the offer away', names(partners(filter)) === 'Andas Filter' && !sponsorOffers(filter).length && withOffers(filter, always) === filter, 'none waits');
  const small = COMPANIES.filter((c) => c.tier === 'sponsor' && !c.groups);
  const orders = [0, 0.5, 0.74].map((x) => sponsorOffers(withOffers(winner(11), seq(x))));
  check('deals: the small ones call first, in any order', orders.every((o) => o.length === 11 && o.slice(0, small.length).every((c) => small.includes(c))) && names(orders[0]!) !== names(orders[1]!), names(orders[1]!));
  const declined = declineOffer(first, 'Andas Filter');
  const next = withOffers({ ...winner(11), sponsors: declined.sponsors }, always);
  check('deals: one turned down waits until all have called', withOffers(declined, always) === declined && sponsorOffers(next).length === 10 && !waiting(next).includes('Andas Filter'), waiting(next));
  const again = withOffers({ ...winner(12), sponsors: next.sponsors }, always);
  check('deals: and may then call again', waiting(again).endsWith('Andas Filter') && isCareerState(again), waiting(again));

  // Every sponsor has called, and there is a deal with STOPPA alone.
  const order = COMPANIES.filter((c) => c.tier === 'sponsor').map((c) => c.sponsor.name);
  const settled = (n: number, level?: number, dry = 0): CareerState => ({ ...winner(n), sponsors: { deals: [{ name: 'STOPPA', since: 0, ...(level && { level }) }], called: order, wins: 11, dry } });
  const at = (name: string) => (order.indexOf(name) + 0.5) / order.length;
  const more = withOffers(settled(12), seq(0.4, at('STOPPA')));
  const bigger = signDeal(more, 'STOPPA')!;
  const discs = UPGRADES.find((u) => u.group === 'Bromsar')!;
  check('deals: one there is a deal with offers to extend it', waiting(more) === 'STOPPA' && partners(bigger).length === 1 && bigger.sponsors!.deals[0]!.level === 1 && !sponsorOffers(bigger).length && isCareerState(bigger), 'level 1');
  check('deals: an extension raises the discount', quote(more, CAR, { part: discs }, 1000).price === 600 && quote(bigger, CAR, { part: discs }, 1000).price === 500, '600, then 500 kr of 1 000');
  check('deals: an extension can be turned down', !sponsorOffers(declineOffer(more, 'STOPPA')).length && names(partners(declineOffer(more, 'STOPPA'))) === 'STOPPA', 'the deal stays');
  check('deals: even chances once all have called', !sponsorOffers(withOffers(settled(12), seq(0.6, at('STOPPA')))).length, '50 %');
  const full = withOffers(settled(12, 2), seq(0.4, at('STOPPA')));
  const copies = [more, bigger, full].map((c) => dealDecals(c, CAR).filter((s) => s.name === 'STOPPA').length);
  check('deals: each extension adds a logo', copies.join() === '1,2,3', copies.join());
  check('deals: a full deal drawn is a win without an offer', !sponsorOffers(full).length && full.sponsors!.dry === 1, 'one in a row');
  check('deals: what a signed one covers drawn is one too', !sponsorOffers(withOffers(settled(12), seq(0.4, at('Skivgården')))).length, 'Skivgården under STOPPA');
  check('deals: the sure offer is from one with something to give', [0, 0.3, 0.6, 0.99].every((x) => sponsorOffers(withOffers(settled(12, 2, 2), seq(x))).length === 1), 'after two in a row');

  const free = buyUpgrade({ ...filter, money: 0 }, CAR, 'airfilter');
  check('deals: a free part', typeof free === 'object' && free.money === 0 && levelOf(free, CAR, 'airfilter') === 1 && buyUpgrade({ ...filter, money: 1999 }, CAR, 'exhaust') === 'poor', 'air filter for nothing, the exhaust in full');
  const three = signDeal(withOffers(winner(18), always), 'Andas Filter')!;
  const kolvex = signDeal(three, 'Kolvex')!;
  check('deals: a bigger one replaces the small one in its area', names(partners(kolvex)) === 'Kolvex' && quote(kolvex, CAR, { part: UPGRADES.find((u) => u.id === 'airfilter')! }, 800).price === 560, names(partners(kolvex)));
  const [af] = COMPANIES.filter((c) => c.sponsor.name === 'Andas Filter');
  const intakes = upgradesFor(CAR).filter((u) => af!.parts!.includes(u.id)).reduce((sum, u) => sum + u.price, 0);
  check('deals: what a replaced deal gave is a loss', partsGain(three, kolvex, CAR, af!).saved === -Math.round(0.7 * intakes) && partsGain(three, kolvex, CAR, partners(kolvex)[0]!).saved === partsGain(winner(18), kolvex, CAR, partners(kolvex)[0]!).saved - intakes, `free intakes for ${intakes} kr now cost 70 %`);
  check('deals: and what it covers makes no offer', !/Andas Filter|BRUMM/.test(waiting(kolvex)) && waiting(kolvex).includes('Skivgården'), waiting(kolvex));
  const ended = endDeal(drive(bigger), 'STOPPA')!;
  check('deals: a deal ended loses its extensions', !partners(ended).length && withOffers(ended, always) === ended, 'and no offer before the next win');
  const both = signDeal(signDeal(kolvex, 'STOPPA')!, 'VäxelVerket')!;
  check('deals: any number that do not overlap', names(partners(both)) === 'STOPPA, VäxelVerket, Kolvex', names(partners(both)));
  check('deals: ended after three finishes', !endDeal(drive(kolvex, 2), 'Kolvex') && finishesLeft(drive(kolvex, 2), 'Kolvex') === 1 && !partners(endDeal(drive(kolvex), 'Kolvex')!).length, 'after three');

  const stoppa: CareerState = { ...winner(3), sponsors: { deals: [{ name: 'STOPPA', since: 0 }] } };
  const pads = buyUpgrade(stoppa, CAR, 'pads');
  check('deals: a part at a discount', typeof pads === 'object' && pads.money === stoppa.money - 600 && pads.history?.at(-1)?.amount === -600, '600 kr of 1 000');
  // 80 km: two tyre sets (3 600) and brakes (1 200).
  const bill = serviceBill(stoppa, CAR, 80_000, 20_000);
  check('deals: service', bill.cost === 4800 - 480 && bill.saved[0]?.name === 'STOPPA' && bill.saved[0].amount === 480, `${bill.cost} kr`);
  const capped = serviceBill(stoppa, CAR, 80_000, 2400);
  check('deals: the discount is felt under the service cap too', capped.cost === 1200 - 120, `${capped.cost} kr of 1 200`);
  const dented: CarDamage = { body: { front: 1, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1, lamps: [1, 0] };
  const lamps: CareerState = { ...winner(8), sponsors: { deals: [{ name: 'Lyktglas', since: 0 }, { name: 'Plåtslagarn', since: 0 }] } };
  const cover = repairQuotes(lamps, { ...dented, lost: ['body_bumper_rear'], bumperClips: [2, 0] }, CAR).body;
  check('deals: bumper work receives the body discount', cover.list === 3200 && cover.price === 2720, '15% off the entire body bill');
  const q = repairQuotes(lamps, dented, CAR);
  check('deals: repairs, without touching the damage', q.lamps.price === 420 && q.body.price === 1275 && q.engine.price === 0 && partCosts(dented).lamps === 600, `${q.lamps.price} + ${q.body.price} kr`);
  const [, included, bought] = CAR_PAINTS[CAR]!.own;
  const painted = buyPaint(buyPaint({ ...lamps, sponsors: { deals: [{ name: 'Kulörverket', since: 0 }] } }, CAR, included!.color) as CareerState, CAR, bought!.color);
  check('deals: paint', typeof painted === 'object' && lamps.money - painted.money === FACTORY_PAINT_PRICE / 2, 'half price');

  const works = 'Hoshi 2.0 4WD Rally';
  check('deals: none in a works car', serviceBill({ ...stoppa, garage: { [works]: STOCK } }, works, 80_000, 1e6).saved.length === 0 && !dealDecals(stoppa, works).length && names(dealDecals(stoppa, CAR).map((sponsor) => ({ sponsor }))) === 'STOPPA', 'full price, no decals');
  const worksOnly: CareerState = { ...winner(1), garage: { [works]: STOCK } };
  check('deals: no car of its own, no offer, and the win is kept for one', withOffers(worksOnly, always) === worksOnly, 'works car only');

  // The main sponsor: its livery on every car, a works car only when chosen, and a share of the prize money.
  const fifteen: CareerState = { ...winner(18), garage: { [CAR]: { ...STOCK, paint: PAINTS[0]!.color }, [works]: STOCK }, sponsors: { deals: [{ name: 'STOPPA', since: 0 }, { name: 'Kulörverket', since: 0 }] } };
  check('main sponsor: opens at 15 wins', !mainOffers(winner(14)).length && !signDeal(winner(14), 'Nordolja') && names(mainOffers(winner(15))) === 'Nordolja, NORDVOLT, TURBOLAGET', names(mainOffers(winner(15))));
  const oil = signDeal(fifteen, 'Nordolja')!;
  check('main sponsor: one at a time, and it ends the paint deal', names(partners(oil)) === 'STOPPA, Nordolja' && !mainOffers(oil).length && !signDeal(oil, 'NORDVOLT') && mainSponsor(oil)?.sponsor.name === 'Nordolja' && isCareerState(oil), names(partners(oil)));
  check('main sponsor: no paint deal is offered meanwhile', waiting(withOffers(oil, always)).includes('Kolvex') && !waiting(withOffers(oil, always)).includes('Kulörverket'), waiting(withOffers(oil, always)));
  check('main sponsor: 15 % on the prize money, and none without a deal', mainBonus(oil, CAR, 10_000) === 1500 && mainBonus(fifteen, CAR, 10_000) === 0 && mainBonus(oil, works, 10_000) === 0, '1 500 kr of 10 000');
  check('main sponsor: no discount and no small decal of its own', quote(oil, CAR, { repair: 'engine' }, 1000).price === 1000 && names(dealDecals(oil, CAR).map((sponsor) => ({ sponsor }))) === 'STOPPA', 'STOPPA only');
  const dressed = dressWorks(oil, works, true)!;
  check('main sponsor: a works car in its livery carries every deal', !carriesDeals(oil, works) && !mainOn(oil, works) && mainOn(dressed, works)?.sponsor.name === 'Nordolja' && mainBonus(dressed, works, 10_000) === 1500 && serviceBill(dressed, works, 80_000, 1e6).saved[0]?.name === 'STOPPA' && isCareerState(dressed), 'money and discounts');
  check('main sponsor: only works cars change livery, back for free', JSON.stringify(dressWorks(dressed, works, false)) === JSON.stringify(oil) && !dressWorks(oil, CAR, true) && !dressWorks(fifteen, works, true), 'as before');
  const over = endDeal(drive(dressed), 'Nordolja')!;
  check('main sponsor: ended, every car is as before it', !mainOn(over, works) && !carriesDeals(over, works) && !mainOn(over, CAR) && over.garage[CAR]!.paint === PAINTS[0]!.color, 'own paint kept');
  check('main sponsor: a broken livery choice is refused', !isCareerState({ ...oil, garage: { [works]: { ...STOCK, sponsorLivery: 1 } } }), 'not a boolean');

  // A discount above 75 % would pay more for the part with the car than it cost.
  check('deals: no profit in buying parts to sell', COMPANIES.every((c) => c.rate + MAX_EXTENDED * (c.step ?? 0) <= 0.75 || c.sponsor.name === 'Andas Filter'), 'at most 75 % when fully extended');
  const bad = (sponsors: unknown) => !isCareerState({ ...winner(1), sponsors });
  check('deals: broken saves are refused', bad({ deals: 1 }) && bad({ deals: [{ name: '<b>', since: 0 }] }) && bad({ deals: [], wins: -1 }) && bad({ deals: [], dry: -1 }) && bad({ deals: [{ name: 'STOPPA', since: 0, level: 3 }] }) && bad({ deals: [], called: ['<b>'] }) && bad({ deals: [], offers: 5 }) && bad({ deals: [], offers: ['<b>'] }) && bad(null) && !bad({ deals: [{ name: 'From a newer client', since: 2 }], wins: 4 }), 'names, counts');
  check('deals: a save from the first test version counts its wins again', sponsorOffers(withOffers({ ...winner(4), sponsors: { deals: [], offer: 'Skivgården', next: 3 } as CareerState['sponsors'] }, always)).length === 4, 'four offers');
}

// The dev server's ready-made careers are valid and are what they say.
{
  for (const p of PROFILES) {
    const c = buildProfile(p);
    const wins = (p.wins ?? []).reduce((sum, w) => sum + w.count, 0);
    const open = (p.wins ?? []).every((w) => tierUnlocked(c, tierOf(w.car)));
    const signed = partners(c).length === (p.deals?.length ?? 0);
    check(`profile ${p.id}`, isCareerState(JSON.parse(JSON.stringify(c))) && winCount(c) === wins && c.money === p.money && open && signed && !catchUp(c).awards.length && JSON.stringify(c).length < MAX_CAREER_LENGTH, `${wins} wins, ${Object.keys(c.garage).length} cars, ${partners(c).length} deals`);
  }
}

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nAll career tests passed');
