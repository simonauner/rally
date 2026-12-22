/**
 * `npm run balance`: plays the career with and without the sponsor deals of docs/sponsors.md and prints how many
 * championships it takes to afford the next cars. Prizes, service, parts and unlocks are the game's own; the player's
 * placings, repairs and shopping are assumptions (PLAYERS, REPAIRS, PARTS_EACH). Level money, achievements, the daily
 * bonus, single stages, paint and car sales are left out: they are the same with and without deals, or a matter of taste.
 */
import assert from 'node:assert';
import type { CareerState } from '../src/account/protocol';
import { buyCar, isWorks, levelOf, newCareer, SERVICE, serviceBill, settleService, tierOf, TIERS, upgradesFor, WORKSHOP_RATE, type Upgrade } from '../src/career/career';
import {
  carUnlocked, championshipKm, championshipPrize, CHAMPIONSHIPS, championshipUnlocked, DIFFICULTIES, hasWon, tierWins, withFinish, withWin,
  type Difficulty, type RepairPart,
} from '../src/career/championship';

type Group = Upgrade['group'];

// The deals, as in docs/sponsors.md. shortcut: they live here until the game has them; import them from there then.
const SUPPLIERS: Record<string, { groups: Group[]; service?: number; repair?: RepairPart; rate: number }> = {
  STOPPA: { groups: ['Bromsar', 'Fjädring'], service: 1, rate: 0.6 },
  Kolvex: { groups: ['Motor'], service: 3, rate: 0.4 },
  NORDGREPP: { groups: ['Däck'], service: 0, rate: 0.25 },
  VäxelVerket: { groups: ['Drivlina'], service: 2, rate: 0.5 },
  Plåtslagarn: { groups: ['Kaross'], repair: 'body', rate: 0.2 },
};
/** In the order they make their offers. Kulörverket is missing, as nobody here buys paint. */
const SMALL: Record<string, { parts: string[]; repair?: RepairPart; rate: number; coveredBy?: string }> = {
  'Andas Filter': { parts: ['airfilter', 'intake'], rate: 1, coveredBy: 'Kolvex' },
  BRUMM: { parts: ['exhaust', 'exhaust2'], rate: 0.5, coveredBy: 'Kolvex' },
  Skivgården: { parts: ['drilled', 'bigdiscs', 'calipers'], rate: 0.5, coveredBy: 'STOPPA' },
  Nattljus: { parts: ['lightbar', 'lightbar2'], rate: 0.5, coveredBy: 'Plåtslagarn' },
  Lyktglas: { parts: [], repair: 'lamps', rate: 0.5 },
};
const MAIN = { colour: 0.1, livery: 0.15 };
const WINS = { small: 1, supplier: 3, main: 8, livery: 15 };
const OFFER_EVERY = 3;

/** Which deals a player takes as they open. */
interface Plan {
  small?: boolean;
  /** The first at 3 wins, the second at 8. */
  suppliers?: string[];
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
function play(player: (typeof PLAYERS)[string], plan: Plan, offset: number, repairScale: number): Run {
  let career = buyCar(newCareer(), CARS[0]!) as CareerState;
  const bought = [0];
  const gain: Run['gain'] = {};
  let tier = tierOf(CARS[0]!);
  let small: string[] = [];
  let suppliers: string[] = [];
  let nextOffer = 0;

  const book = (sponsor: string, kr: number) => {
    if (kr) (gain[sponsor] ??= [0, 0, 0, 0])[tier - 1]! += kr;
  };
  const supplierFor = (fits: (s: (typeof SUPPLIERS)[string]) => boolean) => suppliers.find((n) => fits(SUPPLIERS[n]!));
  const smallFor = (fits: (s: (typeof SMALL)[string]) => boolean) => small.find((n) => fits(SMALL[n]!));
  /** What the deals take off `price`: a supplier's discount, or else a small sponsor's. */
  const off = (price: number, big?: string, little?: string): [sponsor: string, kr: number] =>
    big ? [big, price * SUPPLIERS[big]!.rate] : little ? [little, price * SMALL[little]!.rate] : ['', 0];
  const priced = (price: number, big?: string, little?: string) => {
    const [sponsor, kr] = off(price, big, little);
    book(sponsor, kr);
    return price - kr;
  };

  for (let n = 0; bought.length < CARS.length; n++) {
    assert(n < 500, 'the next car is never affordable');
    const car = CARS[bought.length - 1]!;
    tier = tierOf(car);
    const wins = TIERS.reduce((sum, k) => sum + tierWins(career, k), 0);

    // Deals that have opened. A works car's livery hides them all until the main sponsor's can replace it.
    if (wins >= WINS.supplier && plan.suppliers) suppliers = plan.suppliers.slice(0, wins >= WINS.main ? 2 : 1);
    // A small deal is kept while it has something left to give this car, then ended to free its place.
    const useful = (s: string) =>
      !suppliers.includes(SMALL[s]!.coveredBy ?? '') && (!!SMALL[s]!.repair || upgradesFor(car).some((u) => SMALL[s]!.parts.includes(u.id) && !levelOf(career, car, u.id)));
    small = small.filter(useful);
    if (plan.small && wins >= WINS.small && small.length < 3 && n >= nextOffer) {
      const offer = Object.keys(SMALL).find((s) => !small.includes(s) && useful(s));
      if (offer) {
        small.push(offer);
        nextOffer = n + OFFER_EVERY;
      }
    }
    const share = !plan.main || wins < WINS.main ? 0 : wins < WINS.livery ? MAIN.colour : MAIN.livery;
    const shown = !isWorks(car) || (!!plan.main && wins >= WINS.livery);

    // Parts.
    if (!isWorks(car)) {
      const missing = upgradesFor(car).filter((u) => !levelOf(career, car, u.id)).sort((a, b) => a.price - b.price);
      for (const u of missing.slice(0, PARTS_EACH)) {
        const [sponsor, kr] = off(u.price, supplierFor((s) => s.groups.includes(u.group)), smallFor((s) => s.parts.includes(u.id)));
        const price = Math.round(u.price - kr);
        if (career.money < price) break;
        book(sponsor, kr);
        const owned = career.garage[car]!;
        career = { ...career, money: career.money - price, garage: { ...career.garage, [car]: { ...owned, upgrades: { ...owned.upgrades, [u.id]: 1 } } } };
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
      const cost = REPAIRS[part] * repairScale * WORKSHOP_RATE[tier] * (def.legs.length - 1);
      repairs += shown ? priced(cost, supplierFor((s) => s.repair === part), smallFor((s) => s.repair === part)) : cost;
    }

    // Each item's share of the capped bill is discounted.
    const bill = serviceBill(career, car, championshipKm(def) * 1000, prize);
    const full = bill.items.reduce((sum, i) => sum + i.cost, 0);
    let service = 0;
    for (const item of bill.items) {
      const cost = (item.cost / full) * bill.cost;
      const index = SERVICE.findIndex((s) => s.name === item.name);
      service += shown ? priced(cost, supplierFor((s) => s.service === index)) : cost;
    }

    const paid = shown ? Math.round(prize * share) : 0;
    book('Main', paid);
    career = settleService(withFinish(career, def, place, 600, car), car, { ...bill, cost: Math.round(service) });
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

const names = Object.keys(SUPPLIERS);
const plans: [string, Plan][] = [
  ['No deals', {}],
  ['Small only', { small: true }],
  ...names.map((s): [string, Plan] => [`${s} only`, { suppliers: [s] }]),
  ['Main only', { main: true }],
  ['All, STOPPA + VäxelVerket', { small: true, suppliers: ['STOPPA', 'VäxelVerket'], main: true }],
  ['All, NORDGREPP + Kolvex', { small: true, suppliers: ['NORDGREPP', 'Kolvex'], main: true }],
];

/** The averages over every start in the placings, which otherwise fall in or out of step with the dearest championships. */
function average(player: (typeof PLAYERS)[string], plan: Plan, repairScale = 1): Run {
  const runs = player.places.map((_, offset) => play(player, plan, offset, repairScale));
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

for (const scale of [1, 0.4]) {
  console.log(`\nWhat each supplier alone saves in class 1, 2 and 3 (kr), repairs × ${scale}`);
  row('', Object.keys(PLAYERS));
  for (const s of names) row(s, Object.values(PLAYERS).map((p) => (average(p, { suppliers: [s] }, scale).gain[s] ?? []).slice(0, 3).map((kr) => Math.round(kr / 100) / 10 + 'k').join(' / ')));
}
