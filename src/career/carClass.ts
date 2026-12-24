/**
 * The competition class of a car as it is built. The model's own class (tierOf) still sets the dealer, the catalogue
 * and what paint, service and repairs cost; this one is for what the car competes against. Pure, and nothing is
 * simulated: the points come from the finished parameters, calibrated on driven times by tools/classTable.ts.
 * The current limits are in docs/garage/tyre-calibration.md, and what is to call this in 04a.md. How competitions and the leaderboards use it is in docs/garage/05.md.
 */

import type { CareerState } from '../account/protocol';
import { interp } from '../physics/drivetrain';
import { CARS, type CarParams } from '../physics/params';
import { applyUpgrades, CAR_PRICES, fittedLevels, isWorks, tierOf, TIERS, UPGRADES, type Levels, type Tier } from './career';
import { championshipUnlocked, type ChampionshipDef } from './championship';
import type { RaceSpec } from './garage';

/** The version of the rules below, for RaceSpec.rules. Raise it when a car's class could change; 0 is the model's own class. */
export const CLASS_RULES = 3;

/** The points from which a build is in the class: exactly the limit is the higher class. */
export const CLASS_LIMITS: Record<Exclude<Tier, 1>, number> = { 2: 160, 3: 185, 4: 250 };
/** First whole metric horsepower in each higher class, using the garage's rounding. */
export const HP_LIMITS: Record<2 | 3 | 4, number> = { 2: 200, 3: 300, 4: 380 };
const OLD_LIMITS = { 2: 145, 3: 166, 4: 230 };

function thresholdTier(value: number, limits: typeof HP_LIMITS): Tier {
  return value >= limits[4] ? 4 : value >= limits[3] ? 3 : value >= limits[2] ? 2 : 1;
}

export function competitionTier(base: Tier, points: number, hp: number): Tier {
  return Math.max(base, thresholdTier(points, CLASS_LIMITS), thresholdTier(hp, HP_LIMITS)) as Tier;
}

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

/** Horsepower at the engine's peak within its rev limit. */
export function peakHp({ engine: e }: CarParams): number {
  let watts = 0;
  for (let rpm = e.idleRpm; rpm <= e.limiterRpm; rpm += 25) watts = Math.max(watts, (interp(e.curveRpm, e.curveNm, rpm) * rpm * Math.PI) / 30);
  return watts / 735.5;
}

/**
 * The car's points: the power per tonne it can use, times what it gains in the corners. Gearbox, turbo response and
 * chassis are left out: on the stages they were worth less than the error of the points.
 */
export const powerToWeight = (p: CarParams) => peakHp(p) / (p.mass / 1000);
export const classPoints = (p: CarParams) => Math.round(exactPoints(p));
/** Before rounding, to see what a part too small to move a whole point does. */
export function exactPoints(p: CarParams, power = powerToWeight(p)): number {
  const raw = usablePoints(p, p.gripScale, power);
  const stock = FACTORY.get(p.name);
  if (!stock || isWorks(p.name) || p.gripScale <= stock.gripScale) return raw;
  // Paired stage runs: +6% tyre grip saves about 2.2% even on high-power cars.
  // Limit only the gain over this same build on stock tyres (tools/tyreCalibration.ts).
  const bonus = 16 * (p.gripScale / stock.gripScale - 1) / 0.06;
  return Math.min(raw, usablePoints(p, stock.gripScale, power) + bonus);
}

function usablePoints(p: CarParams, gripScale: number, power = powerToWeight(p)): number {
  // A light car's tyres grip better for their load, as in tyreForce.
  const grip = gripScale * (p.mass / 1200) ** -0.12;
  const limit = traction(p) * grip;
  return (power / (1 + (power / limit) ** 6) ** (1 / 6)) * grip ** 2;
}

const FACTORY = new Map(CARS.map((m) => [m.make().name, m.make()]));
/** Only engine settings affect the score. Check combinations too (ECU and cam timing).
 * A softer setting must never let a stronger build enter a lower class. */
function maxima(car: string, levels: Levels, legacy: boolean) {
  const factory = FACTORY.get(car)!;
  let points = 0;
  let hp = 0;
  const visit = (start: number, selected: Levels) => {
    for (let i = start; i < UPGRADES.length; i++) {
      const u = UPGRADES[i]!;
      if (!levels[u.id] || u.group !== 'Motor' || !u.settings) continue;
      for (let k = 1; k <= u.settings.length; k++) visit(i + 1, { ...selected, [u.id]: k });
      return;
    }
    const p = applyUpgrades(factory, selected);
    const power = peakHp(p);
    hp = Math.max(hp, Math.round(power));
    const perTon = power / (p.mass / 1000);
    points = Math.max(points, Math.round(legacy ? usablePoints(p, p.gripScale, perTon) : exactPoints(p, perTon)));
  };
  visit(0, levels);
  return { points, hp };
}

export interface CarClass {
  rules: number;
  tier: Tier;
  points: number;
  hp: number;
}

/** The class of the car with these parts on (fittedLevels, or Offer.levels for a part not bought yet). Never below the model's own. */
export function carClass(car: string, levels: Levels): CarClass {
  const { points, hp } = maxima(car, levels, false);
  return { rules: CLASS_RULES, tier: competitionTier(tierOf(car), points, hp), points, hp };
}

/** Rule 2 had no absolute power limit. Keep its thresholds for frozen races and queued results. */
export function previousClass(car: string, levels: Levels): CarClass {
  const { points, hp } = maxima(car, levels, true);
  return { rules: 2, tier: Math.max(tierOf(car), thresholdTier(points, OLD_LIMITS)) as Tier, points, hp };
}

/** The car with these parts and settings on, as it enters a competition, in the class they give it. */
export function raceSpec(car: string, parts: Levels): RaceSpec {
  const { rules, tier } = carClass(car, parts);
  return { rules, car, tier, parts };
}

export interface ClassChange {
  from: CarClass;
  to: CarClass;
  /** Changes in points and peak output, sorted by the limiting metric. */
  causes: { on?: string; off?: string; hp: number; points: number }[];
}

/** What a change of parts does to the class, and which parts did it. From `{}` it explains the whole build. */
export function classChange(car: string, before: Levels, after: Levels): ClassChange {
  const from = carClass(car, before);
  const to = carClass(car, after);
  const causes = [...new Set(UPGRADES.map((u) => u.slot))].flatMap((slot) => {
    const at = (levels: Levels) => UPGRADES.find((u) => u.slot === slot && levels[u.id])?.id;
    const [off, on] = [at(before), at(after)];
    if (off === on) return [];
    const { [on ?? '']: _, ...undone } = after;
    const other = carClass(car, off ? { ...undone, [off]: before[off]! } : undone);
    const points = to.points - other.points;
    const hp = to.hp - other.hp;
    return points || hp ? [{ ...(on && { on }), ...(off && { off }), points, hp }] : [];
  });
  const high = from.tier > to.tier ? from : to;
  const metric = thresholdTier(high.hp, HP_LIMITS) > thresholdTier(high.points, CLASS_LIMITS) ? 'hp' : 'points';
  return { from, to, causes: causes.sort((a, b) => Math.abs(b[metric]) - Math.abs(a[metric])) };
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
