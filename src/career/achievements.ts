/**
 * Experience per car and achievements: long-term goals for a career that has most things unlocked. A finished run
 * adds to its car's stats (recordRun), the car climbs in level by distance (levels.ts), and achievements unlock as
 * their goals are met (unlockAll). Rewards are a little money and cosmetics, never performance, and nothing here
 * touches records, gold times or leaderboards. Pure logic without DOM; the menus save and announce the result.
 */

import { devUnlock } from '../dev';
import type { CareerState, CarStats, HistoryEntry } from '../account/protocol';
import { t } from '../i18n';
import { CARS, type CarParams } from '../physics/params';
import { STAGE_LENGTHS } from '../physics/real/lengths';
import { currentCarName, isWorks, logged, prizeFor, TIER_PRIZE, tierOf, TIERS, type Tier } from './career';
import { CHAMPIONSHIPS, hasWon, partCosts, type CarDamage, type ChampionshipDef, type Difficulty } from './championship';
import type { RaceSpec } from './garage';
import { carLevel, NO_STATS, statsOf, WORKS_MAX_LEVEL } from './levels';

/** How a run was driven. Free driving has the tuning panel (repairs, teleport) and never counts. */
type RunMode = 'single' | 'championship' | 'weekly' | 'party';

/** A stage driven to the finish. */
export interface RunEvent {
  mode: RunMode;
  stage: string;
  car: string;
  /** The class it was driven in; missing = the model's own, as for a car as sold. */
  tier?: Tier;
  /** The stage time (s). */
  time: number;
  /** The damage at the start (null = intact, as on every stage but a championship's later ones) and at the finish. */
  before: CarDamage | null;
  after: CarDamage;
}

/** A championship finished, sent with the run on its last stage. */
export interface ChampionshipEvent {
  def: ChampionshipDef;
  car: string;
  /** The class it was entered in. */
  tier: Tier;
  place: number;
  difficulty: Difficulty;
  /** The player's stage times, in order. */
  times: number[];
  /** No stage added damage. */
  clean: boolean;
  /** Money was spent on repairs at service. */
  repaired: boolean;
  /** The car had parts bought for it (a works car's built-in ones don't count). */
  upgraded: boolean;
}

/** The lifetime counters in CareerState.counts. */
export type Count = 'weeks' | 'podiums' | 'parties';

/** Repairs cost money in steps of 50 kr per part (partCosts), so damage below that is a scratch, not damage. */
export function addedDamage(before: CarDamage | null, after: CarDamage): boolean {
  const a = partCosts(after);
  const b = before ? partCosts(before) : { body: 0, wheels: 0, engine: 0, lamps: 0, lightBar: 0 };
  const lost = (d: CarDamage | null) => d?.lost?.length ?? 0;
  return (Object.keys(a) as (keyof typeof a)[]).some((k) => a[k] > b[k]) || lost(after) > lost(before);
}

/** The medal a stage time earns in the class: 'guld', 'silver', 'brons' or null. */
const medalOf = (stage: string, time: number, tier: Tier) => prizeFor(stage, time, tier).medal;

const add = (s: CarStats, more: Partial<CarStats>): CarStats => {
  const out = { ...s };
  for (const [k, v] of Object.entries(more) as [keyof CarStats, number][]) out[k] += v;
  return out;
};

/** The career with the car's stats changed. A car renamed since is counted under its current name. */
const withStats = (career: CareerState, car: string, more: Partial<CarStats>): CareerState => {
  const name = currentCarName(car);
  const c = seeded(career);
  return { ...c, cars: { ...c.cars, [name]: add(statsOf(c, name), more) } };
};

/** The career with a lifetime counter raised. */
export const withCount = (career: CareerState, key: Count, n = 1): CareerState => {
  const c = seeded(career);
  return { ...c, counts: { ...c.counts, [key]: (c.counts?.[key] ?? 0) + n } };
};

/** The career with a finished run added to its car's stats: the stage's length, a finish, the medal and whether it was clean. */
export function recordRun(career: CareerState, run: RunEvent): CareerState {
  if (devUnlock) return career;
  const medal = medalOf(run.stage, run.time, run.tier ?? tierOf(run.car));
  return withStats(career, run.car, {
    m: Math.round(STAGE_LENGTHS[run.stage] ?? 0),
    stages: 1,
    gold: Number(medal === 'guld'),
    silver: Number(medal === 'silver'),
    bronze: Number(medal === 'brons'),
    clean: Number(!addedDamage(run.before, run.after)),
  });
}

/** The career with a finished championship added to its car's stats. */
export function recordChampionship(career: CareerState, e: ChampionshipEvent): CareerState {
  if (devUnlock) return career;
  return withStats(career, e.car, { champs: 1, wins: Number(e.place === 1) });
}

/**
 * What the history tells about the stats, for a career from before they were kept: the single stages and
 * championships finished, by car, and the weekly challenges taken part in. Medals on championship stages, clean
 * stages and Party are not in the history. The history only keeps its latest rows, so this is a lower bound.
 */
function statsFromHistory(history: HistoryEntry[]): { cars: Record<string, CarStats>; counts: Record<string, number> } {
  const cars: Record<string, CarStats> = {};
  const counts: Record<string, number> = {};
  const more = (car: string, m: Partial<CarStats>) => (cars[currentCarName(car)] = add(cars[currentCarName(car)] ?? NO_STATS, m));
  for (const e of history) {
    if (e.kind === 'stage' && e.name === 'Veckans utmaning') {
      counts.weeks = (counts.weeks ?? 0) + 1;
      if (/^[123]:a av/.test(e.medal ?? '')) counts.podiums = (counts.podiums ?? 0) + 1;
    } else if (e.kind === 'stage' && e.car && STAGE_LENGTHS[e.name] !== undefined) {
      more(e.car, { m: Math.round(STAGE_LENGTHS[e.name]!), stages: 1, gold: Number(e.medal === 'guld'), silver: Number(e.medal === 'silver'), bronze: Number(e.medal === 'brons') });
    } else if (e.kind === 'championship' && e.car) {
      const def = CHAMPIONSHIPS.find((c) => c.name === e.name);
      const m = def ? def.legs.reduce((sum, leg) => sum + (STAGE_LENGTHS[leg] ?? 0), 0) : 0;
      more(e.car, { m: Math.round(m), stages: def?.legs.length ?? 0, champs: 1, wins: Number(e.place === 1) });
    }
  }
  return { cars, counts };
}

/** The career with its stats taken from the history if it has none yet; the same career once it has them. */
export function seeded(career: CareerState): CareerState {
  if (career.cars && career.counts) return career;
  const old = statsFromHistory(career.history ?? []);
  return { ...career, cars: career.cars ?? old.cars, counts: career.counts ?? old.counts };
}

/**
 * Where a new driver is on the way to their first finished stage: 1 to buy a car, 2 to choose a competition, 3 to drive
 * its first stage (`ongoing`: a championship is in progress); null once a stage is finished. Worked out from the career
 * and never saved, so it can't disagree with it.
 */
export function guideStep(career: CareerState, ongoing: boolean): 1 | 2 | 3 | null {
  const driven = Object.values(seeded(career).cars ?? {}).some((s) => s.stages > 0);
  if (driven || career.eliteWins?.length || Object.keys(career.finished ?? {}).length || Object.keys(career.wonOn ?? {}).length) return null;
  if (!Object.keys(career.garage).length) return 1;
  return ongoing ? 3 : 2;
}

// ——— Achievements ———

/** The car's factory parameters, for its drivetrain. */
const PARAMS = new Map(CARS.map((m) => [m.make().name, m.make()]));
type Drivetrain = 'fwd' | 'rwd' | 'awd';
const drivetrain = (p: CarParams): Drivetrain => (p.centerDiff ? 'awd' : p.frontShare >= 1 ? 'fwd' : p.frontShare <= 0 ? 'rwd' : 'awd');
export const drivetrainOf = (car: string): Drivetrain | null => {
  const p = PARAMS.get(currentCarName(car));
  return p ? drivetrain(p) : null;
};

const allStats = (c: CareerState) => Object.values(c.cars ?? {});
const total = (c: CareerState, k: keyof CarStats) => allStats(c).reduce((sum, s) => sum + s[k], 0);
const km = (c: CareerState) => total(c, 'm') / 1000;
const count = (c: CareerState, k: Count) => c.counts?.[k] ?? 0;
/** The cars (current names) that have finished or won a championship. */
const carsWith = (c: CareerState, k: 'champs' | 'wins') => Object.entries(c.cars ?? {}).filter(([, s]) => s[k] > 0).map(([car]) => currentCarName(car));
const ownedCars = (c: CareerState) => CARS.filter((m) => c.garage[m.make().name]).length;
/** How many of the championships are won in the class, or in any class without one. */
const wonAll = (c: CareerState, defs: ChampionshipDef[], d?: Difficulty, tier?: Tier) =>
  defs.filter((def) => (tier ? [tier] : TIERS).some((k) => hasWon(c, def, k, d))).length;
const drivetrainsDriven = (c: CareerState) => new Set(carsWith(c, 'champs').map(drivetrainOf).filter(Boolean)).size;

/** Wins in class 2 with front-wheel drive, whatever class the car is sold in: from the history, the only place that has a win's class and car. */
const fwdTier2Wins = (c: CareerState) =>
  (c.history ?? []).filter((e) => e.kind === 'championship' && e.place === 1 && e.car && (e.tier ?? tierOf(currentCarName(e.car))) === 2 && drivetrainOf(e.car) === 'fwd').length;

interface Achievement {
  id: string;
  /** Swedish; an identifier saved in the history (Prestation: <name>), with English in EN_NAMES. At most 28 characters. */
  name: string;
  /** What to do, for the list (calls t(), so only when shown). */
  goal: () => string;
  /** Prize money, paid once when it unlocks: well below a championship's. */
  prize: number;
  /** Whether the career, after the event if any, meets the goal. */
  done: (c: CareerState, e?: ChampionshipEvent) => boolean;
  /** How far the career is, for goals that can be counted: [have, need], and the unit. */
  progress?: (c: CareerState) => [number, number, string?];
}

const SMALL = 1000;
const MEDIUM = 2500;
const BIG = 5000;

/** Counted from the career's state, so a goal met before achievements existed unlocks when the career is loaded. */
const reach = (id: string, name: string, goal: () => string, prize: number, have: (c: CareerState) => number, need: number, unit?: string): Achievement => ({
  id,
  name,
  goal,
  prize,
  done: (c) => have(c) >= need,
  progress: (c) => [Math.min(have(c), need), need, unit],
});

/** Only met by a championship as it finishes, so it can't unlock afterwards. */
const event = (id: string, name: string, goal: () => string, prize: number, done: (e: ChampionshipEvent, c: CareerState) => boolean): Achievement => ({
  id,
  name,
  goal,
  prize,
  done: (c, e) => !!e && done(e, c),
});

const LONG = CHAMPIONSHIPS.filter((def) => def.long);

export const ACHIEVEMENTS: Achievement[] = [
  // Distance.
  reach('km-100', 'Hundra kilometer', () => t('Kör 100 km totalt.', 'Drive 100 km in total.'), SMALL, km, 100, 'km'),
  reach('km-1000', 'Tusen kilometer', () => t('Kör 1 000 km totalt.', 'Drive 1,000 km in total.'), MEDIUM, km, 1000, 'km'),
  reach('km-5000', 'Femtusen kilometer', () => t('Kör 5 000 km totalt.', 'Drive 5,000 km in total.'), BIG, km, 5000, 'km'),
  reach('car-500', 'Trogen', () => t('Kör 500 km i en och samma bil.', 'Drive 500 km in one and the same car.'), MEDIUM, (c) => Math.max(0, ...allStats(c).map((s) => s.m)) / 1000, 500, 'km'),
  // Medals.
  reach('gold-1', 'Första guldet', () => t('Kör en etapp på guldtid.', 'Drive a stage in a gold time.'), SMALL, (c) => total(c, 'gold'), 1),
  reach('gold-25', 'Guldsamlare', () => t('Kör 25 etapper på guldtid.', 'Drive 25 stages in a gold time.'), MEDIUM, (c) => total(c, 'gold'), 25),
  reach('gold-100', 'Guldgruva', () => t('Kör 100 etapper på guldtid.', 'Drive 100 stages in a gold time.'), BIG, (c) => total(c, 'gold'), 100),
  event('champ-gold', 'Guld rakt igenom', () => t('Kör alla etapper i ett mästerskap på guldtid.', 'Drive every stage of a championship in a gold time.'), MEDIUM, (e) =>
    e.times.length === e.def.legs.length && e.def.legs.every((leg, i) => medalOf(leg, e.times[i]!, e.tier) === 'guld'),
  ),
  // Without damage.
  reach('clean-1', 'Felfri etapp', () => t('Kör i mål på en etapp utan en enda ny skada.', 'Finish a stage without a single new dent.'), SMALL, (c) => total(c, 'clean'), 1),
  reach('clean-25', 'Varsam', () => t('Kör 25 etapper felfritt.', 'Drive 25 stages without damage.'), MEDIUM, (c) => total(c, 'clean'), 25),
  event('champ-clean', 'Felfritt mästerskap', () => t('Kör ett helt mästerskap utan ny skada på någon etapp.', 'Drive a whole championship without new damage on any stage.'), MEDIUM, (e) => e.clean),
  event('win-unrepaired', 'Ingen service', () => t('Vinn ett mästerskap utan att laga bilen.', 'Win a championship without repairing the car.'), MEDIUM, (e) => e.place === 1 && !e.repaired),
  // Championships.
  reach('win-1', 'Första segern', () => t('Vinn ett mästerskap.', 'Win a championship.'), SMALL, (c) => wonAll(c, CHAMPIONSHIPS), 1),
  ...TIERS.map((k) =>
    reach(`tier${k}-all`, `Klass ${k} avklarad`, () => t(`Vinn alla mästerskap i klass ${k}, även de långa.`, `Win every championship in class ${k}, the long ones too.`), BIG, (c) => wonAll(c, CHAMPIONSHIPS, undefined, k), CHAMPIONSHIPS.length),
  ),
  reach('long-hard', 'Långdistans', () => t('Vinn ett långt mästerskap på svår.', 'Win a long championship on hard.'), MEDIUM, (c) => wonAll(c, LONG, 'hard'), 1),
  reach('hard-all', 'Guldpokaler', () => t('Vinn alla mästerskap på svår.', 'Win every championship on hard.'), BIG, (c) => wonAll(c, CHAMPIONSHIPS, 'hard'), CHAMPIONSHIPS.length),
  // Cars.
  reach('own-5', 'Samlare', () => t('Äg fem bilar.', 'Own five cars.'), SMALL, ownedCars, 5),
  reach('own-all', 'Fullt garage', () => t('Äg alla bilar.', 'Own every car.'), BIG, ownedCars, CARS.length),
  reach('drivetrains', 'Allround', () => t('Kör färdigt ett mästerskap med framhjulsdrift, bakhjulsdrift och fyrhjulsdrift.', 'Finish a championship with front-wheel, rear-wheel and four-wheel drive.'), MEDIUM, drivetrainsDriven, 3),
  reach('car-max', 'Veteran', () => t(`Nå nivå ${WORKS_MAX_LEVEL} med en bil.`, `Reach level ${WORKS_MAX_LEVEL} with a car.`), MEDIUM, (c) => Math.max(1, ...allStats(c).map((s) => carLevel(s, true))), WORKS_MAX_LEVEL),
  // With others.
  reach('weekly-5', 'Stamgäst', () => t('Delta i fem veckoutmaningar.', 'Take part in five weekly challenges.'), SMALL, (c) => count(c, 'weeks'), 5),
  reach('weekly-podium', 'Pallen', () => t('Ta en pallplats i en veckoutmaning.', 'Finish on the podium of a weekly challenge.'), MEDIUM, (c) => count(c, 'podiums'), 1),
  reach('party-1', 'Partyprisse', () => t('Kör färdigt ett mästerskap i Party.', 'Finish a championship in Party.'), SMALL, (c) => count(c, 'parties'), 1),
  // Challenges.
  reach('fwd-tier2', 'Underdog', () => t('Vinn ett mästerskap i klass 2 med en framhjulsdriven bil.', 'Win a class 2 championship with a front-wheel-drive car.'), BIG, fwdTier2Wins, 1),
  event('stock-hard', 'Original', () => t('Vinn ett mästerskap på svår med en klass 1-bil utan uppgraderingar.', 'Win a championship on hard with a class 1 car without upgrades.'), BIG, (e) =>
    e.place === 1 && e.difficulty === 'hard' && e.tier === 1 && !e.upgraded,
  ),
];

export const achievementById = (id: string) => ACHIEVEMENTS.find((a) => a.id === id) ?? null;

/** What a career earned: a car climbing from one level to another, or an achievement unlocking. */
export type Award = { kind: 'level'; car: string; from: number; level: number; prize: number } | { kind: 'achievement'; id: string; prize: number };

/** What reaching the level pays: a little more for each level, and more in the higher classes like everything else there (TIER_PRIZE). */
export const levelPrize = (car: string, level: number) => level * 500 * TIER_PRIZE[tierOf(car)];

/**
 * The career after `before` became `after` (a run, a championship, a purchase or just loading it): the levels the cars
 * climbed and the achievements met, paid out and written in the history. An event lets the championship's own
 * achievements unlock too. Several achievements at once (as when an old career is loaded) share one history row.
 */
export function unlockAll(before: CareerState, after: CareerState, e?: ChampionshipEvent, at = Date.now()): { career: CareerState; awards: Award[] } {
  if (devUnlock) return { career: after, awards: [] };
  let c = seeded(after);
  // A career from before the stats has earned its levels without being paid for them, so they are paid now.
  const was = before.cars ? before : { ...before, cars: {} };
  const awards: Award[] = [];
  for (const [car, s] of Object.entries(c.cars ?? {})) {
    const from = carLevel(was.cars?.[car], isWorks(car));
    const to = carLevel(s, isWorks(car));
    if (to <= from) continue;
    let prize = 0;
    for (let level = from + 1; level <= to; level++) prize += levelPrize(car, level);
    awards.push({ kind: 'level', car, from, level: to, prize });
    c = logged({ ...c, money: c.money + prize }, { kind: 'upgrade', name: `Nivå ${to}`, car, amount: prize }, at);
  }
  const met = ACHIEVEMENTS.filter((a) => !c.achievements?.[a.id] && a.done(c, e));
  if (met.length) {
    const prize = met.reduce((sum, a) => sum + a.prize, 0);
    awards.push(...met.map((a) => ({ kind: 'achievement' as const, id: a.id, prize: a.prize })));
    c = logged(
      { ...c, money: c.money + prize, achievements: { ...c.achievements, ...Object.fromEntries(met.map((a) => [a.id, at])) } },
      { kind: 'upgrade', name: met.length === 1 ? `Prestation: ${met[0]!.name}` : 'Prestationer', amount: prize },
      at,
    );
  }
  return { career: c, awards };
}

/**
 * The levels and achievements a career already meets, for when it is loaded: an old career earns what its history
 * shows. Gives no awards for a career up to date; save the result only if it has some.
 */
export const catchUp = (career: CareerState, at = Date.now()) => unlockAll(career, career, undefined, at);

/** Whether the car has parts fitted beyond the factory's. */
const upgraded = (career: CareerState, car: string) => Object.keys(career.garage[car]?.fitted ?? {}).length > 0;

/** The championship event for a career that just finished `def` with the car as entered (`spec`), or without one as it stands in the model's own class. */
export const championshipEvent = (career: CareerState, def: ChampionshipDef, car: string, place: number, difficulty: Difficulty, times: number[], clean: boolean, repairs: number, spec?: RaceSpec): ChampionshipEvent => ({
  def,
  car,
  tier: spec?.tier ?? tierOf(car),
  place,
  difficulty,
  times,
  clean,
  repaired: repairs > 0,
  upgraded: spec ? !isWorks(car) && Object.keys(spec.parts).length > 0 : upgraded(career, car),
});
