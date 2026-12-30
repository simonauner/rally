/**
 * What a car wears and is saved as, beyond its mechanical parts (career.ts): bought cosmetics, the texts and colours on
 * the car, saved builds, and the build frozen for a competition. Pure logic without DOM; every function returns a new
 * career. The catalogues of cosmetics live with what draws them. How it all fits together is in docs/garage/02.md.
 */

import { accountFor } from './ledger';
import { isCareerState, type CareerState, type Look, type OwnedCar } from '../account/protocol';
import { CAR_PRICES, clash, currentCarName, fittedLevels, isWorks, logged, quote, tierOf, TIERS, upgradesFor, type BuyResult, type Levels, type Quote, type Tier } from './career';
import { carLevel, LEVEL_DECOR, saleLevel } from './levels';
import type { Expense } from './sponsors';

/** Something bought once per car that only changes how it looks. */
export interface Cosmetic {
  /** Saved in the garage, so it never changes: lower-case letters, digits and dashes, at most 30. */
  id: string;
  /** The place on the car it takes, shaped like the id; one is worn there at a time. */
  slot: string;
  /** Swedish; saved in the history, with English in EN_NAMES. At most 40 characters. */
  name: string;
  /** For this car: the caller applies the class's factor (TIER_PRIZE) if there is one. */
  price: number;
  /** What a sponsor's discount would be on; without it there is none. */
  expense?: Expense;
}

/** The career with the car changed, or 'unknown' if it could then not be loaded again (too many, or a bad id, colour or text). */
function changed(career: CareerState, car: string, owned: OwnedCar): CareerState | 'unknown' {
  const next = { ...career, garage: { ...career.garage, [car]: owned } };
  return isCareerState(next) ? next : 'unknown';
}

const ownsCosmetic = (career: CareerState, car: string, id: string) => !!career.garage[car]?.cosmetics?.includes(id);

/** What the cosmetic costs now: nothing once it is bought for the car. */
export const cosmeticQuote = (career: CareerState, car: string, item: Cosmetic): Quote =>
  ownsCosmetic(career, car, item.id) ? { list: 0, price: 0 } : item.expense ? quote(career, car, item.expense, item.price) : { list: item.price, price: item.price };

/** Buys a cosmetic and puts it on the car. 'maxed' when it is owned already (setLook puts it on), 'unknown' before the car's level opens it (LEVEL_SALES). A works car keeps its look. */
export function buyCosmetic(career: CareerState, car: string, item: Cosmetic): BuyResult {
  const owned = career.garage[car];
  if (!owned || isWorks(car)) return 'unknown';
  if (ownsCosmetic(career, car, item.id)) return 'maxed';
  if (carLevel(career.cars?.[car]) < saleLevel(item.id)) return 'unknown';
  const { price, list } = cosmeticQuote(career, car, item);
  if (career.money < price) return 'poor';
  const paid = logged({ ...accountFor(career, car, 'cosmetics', price, list - price), money: career.money - price }, { kind: 'upgrade', name: item.name, car, amount: -price });
  return changed(paid, car, { ...owned, cosmetics: [...(owned.cosmetics ?? []), item.id], look: { ...owned.look, items: { ...owned.look?.items, [item.slot]: item.id } } });
}

/** Puts on decor the car has earned by its level (LEVEL_DECOR), for free. It joins the cosmetics as it is put on, since what is worn must be there (isLook). */
export function wearEarned(career: CareerState, car: string, id: string): CareerState | 'unknown' {
  const owned = career.garage[car];
  const item = LEVEL_DECOR.find((x) => x.id === id);
  if (!owned || !item || isWorks(car) || carLevel(career.cars?.[car]) < item.level) return 'unknown';
  return changed(career, car, { ...owned, cosmetics: [...new Set([...(owned.cosmetics ?? []), id])], look: { ...owned.look, items: { ...owned.look?.items, [item.slot]: id } } });
}

/** `from` with the changes in `to`, where null takes the key away; undefined when nothing is left. */
function patched<T>(from: Record<string, T> | undefined, to: Record<string, T | null> = {}): Record<string, T> | undefined {
  const next = Object.entries({ ...from, ...to }).filter((e): e is [string, T] => e[1] !== null);
  return next.length ? Object.fromEntries(next) : undefined;
}

/** Changes the look for free: owned cosmetics by place, colours and texts. Null goes back to the original; what isn't named stays. A works car takes only texts. */
export function setLook(career: CareerState, car: string, change: { [K in keyof Look]: Record<string, NonNullable<Look[K]>[string] | null> }): CareerState | 'unknown' {
  const owned = career.garage[car];
  if (!owned || (isWorks(car) && (change.items || change.colors))) return 'unknown';
  const { look, ...rest } = owned;
  const items = patched(look?.items, change.items);
  const colors = patched(look?.colors, change.colors);
  const texts = patched(look?.texts, change.texts);
  return changed(career, car, items || colors || texts ? { ...rest, look: { ...(items && { items }), ...(colors && { colors }), ...(texts && { texts }) } } : rest);
}

/** The factory's look, for free: paint, rims, cosmetics and texts. What was bought stays owned. */
export function restoreLook(career: CareerState, car: string): CareerState | 'unknown' {
  const owned = career.garage[car];
  if (!owned || isWorks(car)) return 'unknown';
  const { paint: _paint, rims: _rims, look: _look, ...rest } = owned;
  return changed(career, car, rest);
}

/** Saves the parts on the car now, with their settings, under a name; one already named so is replaced. 'unknown' when there is no room (MAX_BUILDS) or the name won't do (isText). */
export function saveBuild(career: CareerState, car: string, name: string): CareerState | 'unknown' {
  const owned = career.garage[car];
  if (!owned) return 'unknown';
  // The settings as they are, also those never chosen, so that the build is the same whatever is chosen later.
  const settings = Object.fromEntries(Object.entries(fittedLevels(career, car)).map(([id, level]) => [id, level - 1]));
  const build = { name, fitted: owned.fitted, settings };
  const builds = owned.builds ?? [];
  return changed(career, car, { ...owned, builds: builds.some((b) => b.name === name) ? builds.map((b) => (b.name === name ? build : b)) : [...builds, build] });
}

/** Puts a saved build on the car, for free: every part in it is owned. */
export function fitBuild(career: CareerState, car: string, name: string): CareerState | 'unknown' {
  const owned = career.garage[car];
  const build = owned?.builds?.find((b) => b.name === name);
  return owned && build ? changed(career, car, { ...owned, fitted: build.fitted, settings: { ...owned.settings, ...build.settings } }) : 'unknown';
}

export function removeBuild(career: CareerState, car: string, name: string): CareerState | 'unknown' {
  const owned = career.garage[car];
  if (!owned?.builds?.some((b) => b.name === name)) return 'unknown';
  return changed(career, car, { ...owned, builds: owned.builds.filter((b) => b.name !== name) });
}

/** A car as it enters a competition, which later changes in the garage don't touch. */
export interface RaceSpec {
  /** The version of the class rules `tier` was worked out with; 0 = the model's own class (tierOf). */
  rules: number;
  car: string;
  tier: Tier;
  /** The parts on the car, for applyUpgrades. */
  parts: Levels;
}

/** Freezes the car as it stands. `tier` and `rules` come from the class calculation once there is one. */
export function freezeRace(career: CareerState, car: string, tier: Tier = tierOf(car), rules = 0): RaceSpec | null {
  return career.garage[car] ? { rules, car, tier, parts: fittedLevels(career, car) } : null;
}

/** The spec as saved with a record and sent with a run, beside its car. One in the model's own class (rules 0) is marked by having none. */
export const runBuild = ({ rules, parts }: RaceSpec): { rules?: number; parts?: Levels } => (rules ? { rules, parts } : {});

/** Whether a stored or received spec is a car that can be built. Its class is only checked against the model's own: work it out again rather than trust it. */
export function isRaceSpec(value: unknown): value is RaceSpec {
  const s = value as RaceSpec;
  if (typeof s !== 'object' || s === null || !Number.isInteger(s.rules) || s.rules < 0 || typeof s.car !== 'string') return false;
  const car = currentCarName(s.car);
  if (!Object.hasOwn(CAR_PRICES, car) || !TIERS.includes(s.tier) || s.tier < tierOf(car)) return false;
  if (typeof s.parts !== 'object' || s.parts === null || Array.isArray(s.parts)) return false;
  const catalogue = upgradesFor(car);
  const parts = Object.entries(s.parts).map(([id, level]) => ({ u: catalogue.find((u) => u.id === id), level }));
  return (
    parts.every(({ u, level }) => u && Number.isInteger(level) && level >= 1 && level <= (u.settings?.length ?? 1)) &&
    !parts.some(({ u: a }, i) => parts.slice(i + 1).some(({ u: b }) => clash(a!, b!))) &&
    // A works car always has all of its own.
    (!isWorks(car) || parts.length === catalogue.length)
  );
}
