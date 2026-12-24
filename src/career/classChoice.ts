/**
 * What the player can do about a car's competition class: how much room there is in it, a class to stay in, and ways
 * back when the car has ended up higher than wanted. Pure logic without DOM; classMenu.ts shows it. The class itself is
 * carClass.ts's alone. docs/garage/05.md tells the whole.
 */

import { isCareerState, type Build, type CareerState, type OwnedCar } from '../account/protocol';
import { CARS } from '../physics/params';
import { carClass, CLASS_LIMITS, HP_LIMITS, exactPoints } from './carClass';
import { applyUpgrades, clash, fittedLevels, isWorks, levelsOf, ownsPart, tierOf, upgradesFor, type Tier, type Upgrade } from './career';

type Fitted = Build['fitted'];

/** The most points a car can have in the class; null in the highest, which has no limit above it. */
export const maxPoints = (tier: Tier): number | null => (tier === 4 ? null : CLASS_LIMITS[(tier + 1) as 2 | 3 | 4] - 1);

export const maxHp = (tier: Tier): number | null => tier === 4 ? null : HP_LIMITS[(tier + 1) as 2 | 3 | 4] - 1;

export const classOf = (career: CareerState, car: string) => carClass(car, fittedLevels(career, car));

/** The class the car's parts are measured against: the one the player wants it to stay in, or the one it is in. */
export const goalOf = (career: CareerState, car: string): Tier => career.garage[car]?.stayIn ?? classOf(career, car).tier;

/** The classes the player can choose to stay in: from the one the car is in to the last with a limit. The model's own is the lowest there is. */
export const goalsFor = (career: CareerState, car: string): Tier[] => ([1, 2, 3] as const).filter((k) => k >= classOf(career, car).tier);

const changed = (career: CareerState, car: string, owned: OwnedCar): CareerState => ({ ...career, garage: { ...career.garage, [car]: owned } });

/** The career with the wish to keep the car in the class, or with none. */
export function setGoal(career: CareerState, car: string, goal: Tier | null): CareerState {
  const { stayIn: _, ...owned } = career.garage[car]!;
  return changed(career, car, goal === null ? owned : { ...owned, stayIn: goal });
}

/** The class the car would leave the player's chosen one for, or null if it stays within it. */
export function leavesGoal(career: CareerState, car: string, after: CareerState): Tier | null {
  const goal = career.garage[car]?.stayIn;
  const { tier } = classOf(after, car);
  return goal && tier > goal ? tier : null;
}

/**
 * The career after the player changed the car themselves, having seen the class: it is known, and a chosen class it is
 * no longer in was left on purpose.
 */
export function settled(career: CareerState, car: string): CareerState {
  const { classSeen: _, ...owned } = career.garage[car]!;
  const { tier } = classOf(career, car);
  const next = changed(career, car, tier === tierOf(car) ? owned : { ...owned, classSeen: tier });
  return owned.stayIn && tier > owned.stayIn ? setGoal(next, car, null) : next;
}

/** The class a car is in without the player having been told, and the one they know it from; null when there is nothing to tell. */
export function classMove(career: CareerState, car: string): { from: Tier; to: Tier } | null {
  const from = career.garage[car]?.classSeen ?? tierOf(car);
  const to = classOf(career, car).tier;
  return to !== from ? { from, to } : null;
}

const FACTORY = new Map(CARS.map((m) => [m.make().name, m.make()]));
/** The groups that make a car easy to place and to stop, which a suggestion touches last. */
const HANDLING = new Set<string>(['Drivlina', 'Bromsar', 'Fjädring', 'Däck']);

/**
 * The fewest changes that take the car to the class: parts off, or swapped for others the player owns, so that nothing
 * is bought. Of equally few it keeps the most grip, then touches the fewest parts for handling, then the fewest in the
 * engine, then leaves the most points; it never adds a part to fill the room. The places in `keep` are left as they are.
 * Null when the car is there already, or can't be (below its own class, or with what is kept).
 */
export function suggestFitted(career: CareerState, car: string, goal: Tier, keep: string[] = []): Fitted | null {
  const owned = career.garage[car];
  if (!owned || isWorks(car) || goal < tierOf(car) || goal === 4 || classOf(career, car).tier <= goal) return null;
  const parts = upgradesFor(car);
  const partOf = (id?: string) => parts.find((u) => u.id === id);
  const levels = (fitted: Fitted) => levelsOf(car, { ...owned, fitted });
  const exact = (fitted: Fitted) => exactPoints(applyUpgrades(FACTORY.get(car)!, levels(fitted)));
  const with_ = (fitted: Fitted, slot: string, id: string | null): Fitted => {
    const { [slot]: _, ...rest } = fitted;
    return id ? { ...rest, [slot]: id } : rest;
  };
  const now = owned.fitted;
  const powerLimit = maxHp(goal)!;
  const power = (fitted: Fitted) => carClass(car, levels(fitted)).hp;
  const currentHp = power(now);
  const currentPoints = exact(now);
  // A conversion that already exceeds the goal on its own cannot be kept.
  // Both GL kits have a boost setting above 199 hp even on the stock engine.
  if (goal === 1 && keep.includes('turbokit') && now.turbokit && power({ turbokit: now.turbokit }) > powerLimit) return null;
  // Per place: what else can be there, and at most how many points it takes off. Tried on the car as it is and on one
  // otherwise original: an engine part may do nothing while there is power to spare, but a lot once others are off.
  const slots = Object.keys(now).filter((slot) => !keep.includes(slot)).flatMap((slot) => {
    const options = [null, ...parts.filter((u) => u.slot === slot && u.id !== now[slot] && ownsPart(career, car, u.id)).map((u) => u.id)].flatMap((id) => {
      const candidate = with_(now, slot, id);
      const worth = Math.max(currentHp > powerLimit ? currentHp - power(candidate) : 0, currentPoints - exact(candidate), exact(with_({}, slot, now[slot]!)) - exact(with_({}, slot, id)));
      return worth > 1e-9 ? [{ id, worth }] : [];
    });
    return options.length ? [{ slot, options, worth: Math.max(...options.map((o) => o.worth)) }] : [];
  }).sort((a, b) => b.worth - a.worth);
  const limit = maxPoints(goal)! + 0.5;
  type Found = { fitted: Fitted; rank: number[] };
  let best: Found | undefined;
  const touched = (fitted: Fitted, of: (group: string) => boolean) => Object.keys(now).filter((slot) => fitted[slot] !== now[slot] && of(partOf(now[slot])?.group ?? '')).length;
  const rankOf = (fitted: Fitted): number[] => [
    applyUpgrades(FACTORY.get(car)!, levels(fitted)).gripScale,
    -touched(fitted, (group) => HANDLING.has(group)),
    -touched(fitted, (group) => group === 'Motor'),
    exact(fitted),
  ];
  const better = (a: number[], b: number[]) => {
    const i = a.findIndex((x, j) => Math.abs(x - b[j]!) > 1e-9);
    return i >= 0 && a[i]! > b[i]!;
  };
  /** Tries every way to change `left` more places from the `from`th on. SLACK: together, changes can do somewhat more than each alone. */
  const SLACK = 1.25;
  const search = (fitted: Fitted, from: number, left: number) => {
    const points = exact(fitted);
    if (!left) {
      if (points >= limit) return;
      const on = Object.values(fitted).map((id) => partOf(id)!).filter(Boolean);
      if (on.some((a, i) => on.slice(i + 1).some((b) => clash(a, b)))) return;
      if (carClass(car, levels(fitted)).tier > goal) return;
      const rank = rankOf(fitted);
      if (!best || better(rank, best.rank)) best = { fitted, rank };
      return;
    }
    for (let i = from; i + left <= slots.length; i++) {
      // The places come with the most points first, so when these can't reach it, none after them can.
      const most = slots.slice(i, i + left).reduce((sum, s) => sum + s.worth, 0);
      if (points - most * SLACK >= limit) return;
      for (const o of slots[i]!.options) search(with_(fitted, slots[i]!.slot, o.id), i + 1, left - 1);
    }
  };
  for (let n = 1; n <= slots.length && !best; n++) search(now, 0, n);
  return best?.fitted ?? (keep.length ? null : {});
}

/**
 * Easy to drive: the engine, gearbox and weight as the car was sold, with the brakes and suspension that are on it, or
 * else the best the player owns, and the tyres and protection it has. Leaves out what would take it over `goal`: the class
 * chosen, or else its own, since the original engine is no match for the class its other parts had lifted it to. Null when it is like that already.
 */
export function easyFitted(career: CareerState, car: string, goal: Tier = career.garage[car]?.stayIn ?? tierOf(car)): Fitted | null {
  const owned = career.garage[car];
  if (!owned || isWorks(car)) return null;
  const parts = upgradesFor(car);
  const mine = parts.filter((u) => ownsPart(career, car, u.id));
  const isOn = (u: Upgrade) => owned.fitted[u.slot] === u.id;
  const step = (u: Upgrade) => (isOn(u) ? Infinity : (u.step ?? 1));
  const chassis = mine.filter((u) => u.group === 'Fjädring' || u.group === 'Bromsar').sort((a, b) => step(b) - step(a));
  const kept = mine.filter((u) => isOn(u) && (u.group === 'Däck' || u.slot === 'sumpguard' || u.slot === 'lightbar'));
  let fitted: Fitted = {};
  for (const u of [...chassis, ...kept]) {
    const on = Object.values(fitted).map((id) => parts.find((x) => x.id === id)!);
    if (on.some((x) => clash(x, u))) continue;
    const next = { ...fitted, [u.slot]: u.id };
    if (carClass(car, levelsOf(car, { ...owned, fitted: next })).tier <= Math.max(goal, tierOf(car))) fitted = next;
  }
  return sameFitted(fitted, owned.fitted) ? null : fitted;
}

const sameFitted = (a: Fitted, b: Fitted) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([slot, id]) => b[slot] === id);

/** What is on the car now with every setting written out, so that it comes back the same whatever is chosen later. */
const copyOf = (career: CareerState, car: string): Build => ({
  fitted: career.garage[car]!.fitted,
  settings: Object.fromEntries(Object.entries(fittedLevels(career, car)).map(([id, level]) => [id, level - 1])),
});

/**
 * Puts a suggestion on the car, for free, with what was on it kept as `previous` to go back to. The saved builds are
 * left alone. A second suggestion straight after the first keeps the copy from before the first.
 */
export function takeFitted(career: CareerState, car: string, fitted: Fitted): CareerState | 'unknown' {
  const owned = career.garage[car];
  if (!owned || isWorks(car)) return 'unknown';
  const before = owned.previous?.gave && sameFitted(owned.previous.gave, owned.fitted) ? owned.previous : copyOf(career, car);
  const next = changed(career, car, { ...owned, fitted, previous: { ...before, gave: fitted } });
  return isCareerState(next) ? settled(next, car) : 'unknown';
}

/** Goes back to the build from before the last suggestion; what is on the car now takes its place, so nothing is lost either way. */
export function takePrevious(career: CareerState, car: string): CareerState | 'unknown' {
  const owned = career.garage[car];
  if (!owned?.previous) return 'unknown';
  const { fitted, settings } = owned.previous;
  const next = changed(career, car, { ...owned, fitted, settings: { ...owned.settings, ...settings }, previous: copyOf(career, car) });
  return isCareerState(next) ? settled(next, car) : 'unknown';
}
