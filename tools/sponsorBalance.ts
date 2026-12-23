/**
 * `npm run balance`: plays the career with and without the sponsor deals of docs/sponsors.md and prints how many
 * championships it takes to afford the next cars. Prizes, service, parts and unlocks are the game's own; the player's
 * placings, repairs and shopping are assumptions (PLAYERS, REPAIRS, PARTS_EACH). Level money, achievements, the daily
 * bonus, single stages, paint and car sales are left out: they are the same with and without deals, or a matter of taste.
 */
import assert from 'node:assert';
import type { CareerState } from '../src/account/protocol';
import { buyCar, buyUpgrade, dressWorks, isWorks, mainBonus, newCareer, ownsPart, quote, serviceBill, settleService, tierOf, TIERS, upgradesFor, WORKSHOP_RATE } from '../src/career/career';
import {
  carUnlocked, championshipKm, championshipPrize, CHAMPIONSHIPS, championshipUnlocked, DIFFICULTIES, hasWon, withFinish, withWin,
  type Difficulty, type RepairPart,
} from '../src/career/championship';
import { declineOffer, mainOffers, signDeal, sponsorOffers, withOffers } from '../src/career/deals';
import { COMPANIES, partners } from '../src/career/sponsors';

const SPONSORS = COMPANIES.filter((c) => c.tier === 'sponsor').map((c) => c.sponsor.name);
/** Which deals a player takes. Every offer is signed as it comes, also one that replaces a better discount or extends a deal. */
interface Plan {
  /** The offers the game draws for the wins; 'first' leaves out those that extend a deal. */
  offers?: 'all' | 'first';
  /** Only this sponsor, from the start. */
  only?: string;
  main?: boolean;
}

/** The placings come round in this order; the field is the player's favourite difficulty until everything is won on it. */
const PLAYERS: Record<string, { places: number[]; difficulty: Difficulty }> = {
  'Easy, wins two in three': { places: [1, 1, 2], difficulty: 'easy' },
  'Easy, wins two in five': { places: [2, 1, 6, 1, 4], difficulty: 'easy' },
  'Medium, wins every other': { places: [1, 2, 1, 4], difficulty: 'medium' },
};
/** Repairs at each service between stages in class 1 (kr), about a dented corner and a bent wheel. */
const REPAIRS: Record<RepairPart, number> = { body: 600, wheels: 200, engine: 200, lamps: 100 };
/** Parts fitted before each championship, cheapest first, while the money lasts. */
const PARTS_EACH = 3;
/** The cars bought, in order, each as soon as it is unlocked and affordable. */
const CARS = ['Kvarn 240 GL', 'Kaze 1.8 R', 'Sora 2.0 Turbo', 'Hoshi 2.0 4WD Rally', 'Sora II 2.0 Rally'];

interface Run {
  /** Championships driven when each car was bought. */
  bought: number[];
  /** What each sponsor has saved or paid in each class, by sponsor and then class - 1. */
  gain: Record<string, number[]>;
}

/** `offset` is where in their placings the player starts, `repairScale` a factor on REPAIRS. */
function play(player: (typeof PLAYERS)[string], plan: Plan, offset: number, repairScale: number, seed: number): Run {
  let career = buyCar(newCareer(), CARS[0]!) as CareerState;
  if (plan.only) career = { ...career, sponsors: { deals: [{ name: plan.only, since: 0 }] } };
  const bought = [0];
  const gain: Run['gain'] = {};
  let tier = tierOf(CARS[0]!);
  let state = seed;
  // mulberry32: the same draws every time the script runs.
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const book = (sponsor: string, kr: number) => {
    if (kr) (gain[sponsor] ??= [0, 0, 0, 0])[tier - 1]! += kr;
  };

  for (let n = 0; bought.length < CARS.length; n++) {
    assert(n < 500, 'the next car is never affordable');
    const car = CARS[bought.length - 1]!;
    tier = tierOf(car);
    if (plan.offers) {
      career = withOffers(career, random);
      for (const o of sponsorOffers(career)) {
        if (plan.offers === 'first' && partners(career).includes(o)) career = declineOffer(career, o.sponsor.name);
        else career = signDeal(career, o.sponsor.name) ?? career;
      }
    }
    if (plan.main && mainOffers(career)[0]) career = signDeal(career, mainOffers(career)[0]!.sponsor.name)!;
    career = dressWorks(career, car, true) ?? career;

    // Parts.
    if (!isWorks(car)) {
      const missing = upgradesFor(car).filter((u) => !u.retired && !ownsPart(career, car, u.id)).sort((a, b) => a.price - b.price);
      for (const u of missing.slice(0, PARTS_EACH)) {
        const q = quote(career, car, { part: u }, u.price);
        const after = buyUpgrade(career, car, u.id);
        if (typeof after !== 'object') break;
        if (q.by) book(q.by.sponsor.name, q.list - q.price);
        career = after;
      }
    }

    // The first open championship not yet won, on the favourite difficulty and then the harder ones; else the last again.
    const levels = DIFFICULTIES.slice(DIFFICULTIES.indexOf(player.difficulty));
    const open = CHAMPIONSHIPS.filter((c) => championshipUnlocked(career, c, tier));
    const [def, difficulty] = levels.flatMap((d) => open.filter((c) => !hasWon(career, c, tier, d)).map((c) => [c, d] as const))[0] ?? [open.at(-1)!, levels.at(-1)!];
    const place = player.places[(n + offset) % player.places.length]!;
    const { prize } = championshipPrize(def, tier, place, difficulty, hasWon(career, def, tier, difficulty));

    let repairs = 0;
    for (const part of Object.keys(REPAIRS) as RepairPart[]) {
      const q = quote(career, car, { repair: part }, REPAIRS[part] * repairScale * WORKSHOP_RATE[tier] * (def.legs.length - 1));
      if (q.by) book(q.by.sponsor.name, q.list - q.price);
      repairs += q.price;
    }
    const bill = serviceBill(career, car, championshipKm(def) * 1000, prize);
    for (const x of bill.saved) book(x.name, x.amount);
    const paid = mainBonus(career, car, prize);
    book('Main', paid);
    career = settleService(withFinish(career, def, place, 600, car), car, bill);
    if (place === 1) career = withWin(career, def, tier, difficulty);
    // Someone who can't pay drives on damaged, so the money never goes below nothing.
    career = { ...career, money: Math.max(0, career.money + prize + paid - Math.round(repairs)) };

    const next = CARS[bought.length]!;
    if (carUnlocked(career, next)) {
      const after = buyCar(career, next);
      if (typeof after === 'object') {
        career = after;
        bought.push(n + 1);
      }
    }
  }
  return { bought, gain };
}

const plans: [string, Plan][] = [
  ['No deals', {}],
  ['Sponsors, none extended', { offers: 'first' }],
  ['Sponsors', { offers: 'all' }],
  ['Main only', { main: true }],
  ['Sponsors and main', { offers: 'all', main: true }],
];
/** Draws of which wins bring offers, to average over. */
const SEEDS = 10;

/** The averages over every start in the placings, which otherwise fall in or out of step with the dearest championships. */
function average(player: (typeof PLAYERS)[string], plan: Plan, repairScale = 1): Run {
  const runs = player.places.flatMap((_, offset) => Array.from({ length: plan.offers ? SEEDS : 1 }, (_, seed) => play(player, plan, offset, repairScale, seed)));
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const sponsors = [...new Set(runs.flatMap((r) => Object.keys(r.gain)))];
  return {
    bought: CARS.map((_, i) => mean(runs.map((r) => r.bought[i]!))),
    gain: Object.fromEntries(sponsors.map((s) => [s, TIERS.map((k) => mean(runs.map((r) => r.gain[s]?.[k - 1] ?? 0)))])),
  };
}

const row = (name: string, cells: string[]) => console.log(name.padEnd(28) + cells.map((c) => c.padEnd(27)).join(''));

for (const [who, player] of Object.entries(PLAYERS)) {
  const base = average(player, {});
  assert.deepEqual(base.gain, {}, 'no deals, no gain');
  console.log(`\n${who}: championships driven when each car is bought (against no deals)`);
  row('', CARS.slice(1));
  for (const [name, plan] of plans) {
    const { bought } = average(player, plan);
    row(name, bought.slice(1).map((n, i) => `${n.toFixed(1)}${plan === plans[0]![1] ? '' : ` (${Math.round((n / base.bought[i + 1]! - 1) * 100)}%)`}`));
  }
}

// When the offers come over the first wins, each signed: all in a car with every part left to buy.
{
  const runs = 2000;
  const at = [4, 8, 15, 30, 45, 60];
  const count = at.map(() => 0);
  const met: number[] = [];
  const last: number[] = [];
  for (let r = 0; r < runs; r++) {
    let career = buyCar(newCareer(), CARS[0]!) as CareerState;
    let offers = 0;
    let final = 0;
    let extended = 0;
    const keys = TIERS.flatMap((k) => DIFFICULTIES.flatMap((d) => CHAMPIONSHIPS.map((c) => [c, k, d] as const)));
    for (let w = 1; w <= keys.length; w++) {
      career = withOffers(withWin(career, ...keys[w - 1]!));
      for (const o of sponsorOffers(career)) {
        if (partners(career).includes(o)) extended ||= w;
        career = signDeal(career, o.sponsor.name) ?? career;
        offers++;
        final = w;
      }
      if (at.includes(w)) count[at.indexOf(w)]! += offers;
    }
    met.push(extended);
    last.push(final);
  }
  const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
  console.log(`\nOffers after ${at.join('/')} wins: ${count.map((n) => (n / runs).toFixed(1)).join('/')}; the first extension at win ${median(met)}, the last offer at win ${median(last)} (medians)`);
}

for (const scale of [1, 0.4]) {
  console.log(`\nWhat each sponsor alone saves in class 1, 2 and 3 (kr), repairs × ${scale}`);
  row('', Object.keys(PLAYERS));
  for (const s of SPONSORS) row(s, Object.values(PLAYERS).map((p) => (average(p, { only: s }, scale).gain[s] ?? []).slice(0, 3).map((kr) => Math.round(kr / 100) / 10 + 'k').join(' / ')));
}
