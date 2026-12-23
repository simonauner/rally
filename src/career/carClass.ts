/**
 * The competition class of a car as it is built. The model's own class (tierOf) still sets the dealer, the catalogue
 * and what paint, service and repairs cost; this one is for what the car competes against. Pure, and nothing is
 * simulated: the points come from the finished parameters, calibrated on driven times by tools/classTable.ts.
 * How the limits were set is in docs/garage/04b.md, and what is to call this in 04a.md. How competitions and the leaderboards use it is in docs/garage/05.md.
 */

import type { CareerState } from '../account/protocol';
import { interp } from '../physics/drivetrain';
import { CARS, type CarParams } from '../physics/params';
import { applyUpgrades, CAR_PRICES, fittedLevels, tierOf, TIERS, UPGRADES, type Levels, type Tier } from './career';
import { championshipUnlocked, type ChampionshipDef } from './championship';
import type { RaceSpec } from './garage';

/** The version of the rules below, for RaceSpec.rules. Raise it when a car's class could change; 0 is the model's own class. */
export const CLASS_RULES = 2;

/** The points from which a build is in the class: exactly the limit is the higher class. */
export const CLASS_LIMITS: Record<Exclude<Tier, 1>, number> = { 2: 145, 3: 166, 4: 230 };

/**
 * The most power (hp per tonne) the driven wheels can put down on loose ground: with four of them, and with two for each
 * share of the car's weight they carry. A rear axle carries `shift` more on the throttle than standing still.
 */
const TRACTION = { four: 220, two: 250, shift: 0.12 };

function traction(p: CarParams): number {
  if (p.centerDiff) return TRACTION.four;
  // Wheel positions are measured from the centre of mass.
  const [front, rear] = [true, false].map((f) => Math.abs(p.wheels.find((w) => w.front === f)!.mount[2])) as [number, number];
  return TRACTION.two * (p.frontShare ? rear / (front + rear) : front / (front + rear) + TRACTION.shift);
}

/** Horsepower per tonne at the engine's peak within its rev limit. */
export function powerToWeight({ engine: e, mass }: CarParams): number {
  let watts = 0;
  for (let rpm = e.idleRpm; rpm <= e.limiterRpm; rpm += 25) watts = Math.max(watts, (interp(e.curveRpm, e.curveNm, rpm) * rpm * Math.PI) / 30);
  return watts / 735.5 / (mass / 1000);
}

/**
 * The car's points: the power per tonne it can use, times what it gains in the corners. Gearbox, turbo response and
 * chassis are left out: on the stages they were worth less than the error of the points.
 */
export const classPoints = (p: CarParams) => Math.round(exactPoints(p));
/** Before rounding, to see what a part too small to move a whole point does. */
export function exactPoints(p: CarParams): number {
  // A light car's tyres grip better for their load, as in tyreForce.
  const grip = p.gripScale * (p.mass / 1200) ** -0.12;
  const limit = traction(p) * grip;
  const power = powerToWeight(p);
  return (power / (1 + (power / limit) ** 6) ** (1 / 6)) * grip ** 2;
}

const FACTORY = new Map(CARS.map((m) => [m.make().name, m.make()]));
const pointsOf = (car: string, levels: Levels) => classPoints(applyUpgrades(FACTORY.get(car)!, levels));

/**
 * The fitted parts, each on its fastest setting: a setting is free to change between two competitions, so the class counts
 * the best the car can be set to, and changing one never changes the class.
 */
function fastest(car: string, levels: Levels): Levels {
  let best = levels;
  for (const { id, settings = [] } of UPGRADES)
    if (levels[id]) for (let level = 1; level <= settings.length; level++) if (pointsOf(car, { ...best, [id]: level }) > pointsOf(car, best)) best = { ...best, [id]: level };
  return best;
}

export interface CarClass {
  rules: number;
  tier: Tier;
  points: number;
}

/** The class of the car with these parts on (fittedLevels, or Offer.levels for a part not bought yet). Never below the model's own. */
export function carClass(car: string, levels: Levels): CarClass {
  const points = pointsOf(car, fastest(car, levels));
  const built: Tier = points >= CLASS_LIMITS[4] ? 4 : points >= CLASS_LIMITS[3] ? 3 : points >= CLASS_LIMITS[2] ? 2 : 1;
  return { rules: CLASS_RULES, tier: Math.max(built, tierOf(car)) as Tier, points };
}

/** The car with these parts and settings on, as it enters a competition, in the class they give it. */
export function raceSpec(car: string, parts: Levels): RaceSpec {
  const { rules, tier } = carClass(car, parts);
  return { rules, car, tier, parts };
}

export interface ClassChange {
  from: CarClass;
  to: CarClass;
  /** The places on the car where a change moved the points, the most important first: the part now on, the one before, and what the points would lack without that change. */
  causes: { on?: string; off?: string; points: number }[];
}

/** What a change of parts does to the class, and which parts did it. From `{}` it explains the whole build. */
export function classChange(car: string, before: Levels, after: Levels): ClassChange {
  const to = carClass(car, after);
  const causes = [...new Set(UPGRADES.map((u) => u.slot))].flatMap((slot) => {
    const at = (levels: Levels) => UPGRADES.find((u) => u.slot === slot && levels[u.id])?.id;
    const [off, on] = [at(before), at(after)];
    if (off === on) return [];
    const { [on ?? '']: _, ...undone } = after;
    const points = to.points - carClass(car, off ? { ...undone, [off]: before[off]! } : undone).points;
    return points ? [{ ...(on && { on }), ...(off && { off }), points }] : [];
  });
  return { from: carClass(car, before), to, causes: causes.sort((a, b) => Math.abs(b.points) - Math.abs(a.points)) };
}

/**
 * Whether a car in `tier` may enter the championship. The class is open to a car built up to it, as it is to the owner
 * of one sold in it, but nothing else opens: the dealer keeps asking for the wins (carUnlocked).
 */
export function canEnter(career: CareerState, def: ChampionshipDef, tier: Tier): boolean {
  const sold = Object.keys(CAR_PRICES).find((car) => tierOf(car) === tier)!;
  return championshipUnlocked({ ...career, garage: { ...career.garage, [sold]: { owned: [], fitted: {} } } }, def, tier);
}

/** The classes the player has a car for as it is built now. Worked out once per career, since the menus ask for every championship. */
const BUILT = new WeakMap<CareerState, Set<Tier>>();
export function builtTiers(career: CareerState): Set<Tier> {
  let tiers = BUILT.get(career);
  if (!tiers) BUILT.set(career, (tiers = new Set(Object.keys(career.garage).filter((car) => Object.hasOwn(CAR_PRICES, car)).map((car) => carClass(car, fittedLevels(career, car)).tier))));
  return tiers;
}

/** The classes the championship can be entered in now: those the wins have opened, and those a car is built up to (canEnter). */
export const entryTiers = (career: CareerState, def: ChampionshipDef): Tier[] =>
  TIERS.filter((k) => championshipUnlocked(career, def, k) || (builtTiers(career).has(k) && canEnter(career, def, k)));
