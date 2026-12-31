/**
 * Car levels: each car climbs by the distance it has driven (CarStats in account/protocol.ts). The level is worked out
 * from the stats and never saved. Rewards are cosmetic or small sums of money, never performance. Pure logic without
 * DOM, and without imports from career.ts, which uses it for the level paints.
 */

import type { CareerState, CarStats } from '../account/protocol';
import { t } from '../i18n';
import type { Cosmetic } from './garage';
import { cupColours } from './cupPrizes';
import { CAR_PAINTS } from './paints';

/** The distance (km) each level starts at: level 1 from the start, level 6 after about 60 stages of 5 km. */
export const LEVEL_KM = [0, 20, 60, 120, 200, 300, 500, 1000];
export const MAX_LEVEL = LEVEL_KM.length;
/** Where a works car's levels end, as levels 7 and 8 only earn decor it can't wear, and what the achievement Veteran asks for. */
export const WORKS_MAX_LEVEL = 6;
export const topLevel = (works: boolean) => (works ? WORKS_MAX_LEVEL : MAX_LEVEL);

export const NO_STATS: CarStats = { m: 0, stages: 0, gold: 0, silver: 0, bronze: 0, clean: 0, champs: 0, wins: 0 };

/** The car's stats in the career, zeros if it has none. */
export const statsOf = (career: CareerState, car: string): CarStats => career.cars?.[car] ?? NO_STATS;

/** The level (1 to topLevel) a car with these stats has reached. */
export const carLevel = (s: CarStats | undefined, works = false) => Math.min(topLevel(works), LEVEL_KM.filter((km) => (s?.m ?? 0) >= km * 1000).length);

/** How far the car is towards its next level: the km driven and where the level starts and ends; null at the top. */
export function levelProgress(s: CarStats | undefined, works = false): { km: number; from: number; to: number } | null {
  const level = carLevel(s, works);
  if (level >= topLevel(works)) return null;
  return { km: (s?.m ?? 0) / 1000, from: LEVEL_KM[level - 1]!, to: LEVEL_KM[level]! };
}

/**
 * Paints every road car earns by its level, beside those of its own (CAR_PAINTS): free once the level is reached. Made up,
 * so they come late. Works cars keep their livery and get only the rims (LEVEL_RIMS) and the money. The names are
 * identifiers, with English in EN_NAMES.
 */
export const LEVEL_PAINTS: { name: string; color: number; level: number }[] = [
  { name: 'Mästarpurpur', color: 0x5a2172, level: 6 },
  { name: 'Veteranlack', color: 0x2b6a70, level: 6 },
  { name: 'Guld', color: 0xc9a227, level: 8 },
];

/** Paints once earned by every car's level, now replaced by each car's own. A car that had reached the level keeps them (migrateCareer). */
export const OLD_LEVEL_PAINTS: typeof LEVEL_PAINTS = [
  { name: 'Grafit', color: 0x3a3d42, level: 3 },
  { name: 'Silverpil', color: 0xb9bec5, level: 4 },
];

/** Rim colours a car earns by its level, on every car, works cars too, except those with `metal`: they shine like bare metal, on road cars only. Names are identifiers, like the paints'. */
export const LEVEL_RIMS: { name: string; color: number; level: number; metal?: true }[] = [
  { name: 'Vita fälgar', color: 0xf2f2ee, level: 2 },
  { name: 'Bronsfälgar', color: 0x9c6b30, level: 3, metal: true },
  { name: 'Svarta fälgar', color: 0x0a0a0a, level: 5 }, // darker than the tyre (0x242424), or the rim disappears into it
];

export const ELITE_RIMS = { name: 'Elitvioletta fälgar', color: 0x9c59ff, level: 1 };

export const availableRims = (c: CareerState): typeof LEVEL_RIMS => [
  ...LEVEL_RIMS,
  ...(c.specialClaims?.includes('hoshi-1') ? [{ name: 'Hoshiblå fälgar', color: 0x197dd6, level: 1 }] : []),
  ...(c.eliteWins?.length ? [ELITE_RIMS] : []),
  ...cupColours(c, 'rims'),
];

/**
 * Decor a road car earns by its level (docs/garage/11.md), beside what is sold in the same places (DECOR in decor.ts) and
 * never for sale itself, so nothing bought early is wasted. The ids are saved and never change. `tinted`: takes the
 * colour chosen for its place.
 */
export const LEVEL_DECOR: (Pick<Cosmetic, 'id' | 'slot' | 'name'> & { level: number; tinted?: true })[] = [
  { id: 'mudflaps-turquoise', slot: 'mudflaps', name: 'Turkosa stänklappar', level: 2 },
  { id: 'stripes-classic', slot: 'stripes', name: 'Klassiska rallyränder', level: 4, tinted: true },
  { id: 'plate-model', slot: 'plate', name: 'Modellskylt', level: 5 },
  { id: 'stripes-historic', slot: 'stripes', name: 'Historiska ränder', level: 7 },
  { id: 'windscreen-jubilee', slot: 'windscreen', name: 'Jubileumsdekal', level: 8 },
];

/** What a level opens for sale rather than gives, by the ids of the cosmetics; `paint` stands for the paints every car can buy (PAINTS). */
export const LEVEL_SALES: { name: string; level: number; ids: string[] }[] = [
  { name: 'Bred rand', level: 3, ids: ['stripes-single'] },
  { name: 'Dubbla ränder', level: 4, ids: ['stripes-double'] },
  { name: 'Fria kulörer', level: 5, ids: ['paint'] },
  { name: 'Matt lack', level: 5, ids: ['finish-matte'] },
  { name: 'Metallic', level: 5, ids: ['finish-metallic'] },
  { name: 'Tävlingsbilarnas fälgar', level: 6, ids: ['rim-volpe-turbo', 'rim-brenner5t', 'rim-henry-hatch', 'rim-corbeau-rally', 'rim-sora-rally'] },
];
/** The level a cosmetic is sold from: 1 for most. */
export const saleLevel = (id: string) => LEVEL_SALES.find((s) => s.ids.includes(id))?.level ?? 1;

/** The names of what a road car earns at a level, to be shown with tn(). */
export const levelRewards = (car: string, level: number) => [
  ...[CAR_PAINTS[car]?.earned[level]].flatMap((p) => p?.name ?? []),
  ...[...LEVEL_PAINTS, ...LEVEL_RIMS, ...LEVEL_DECOR].filter((r) => r.level === level).map((r) => r.name),
];
/** And of what it can buy from then on. */
export const levelSales = (level: number) => LEVEL_SALES.filter((s) => s.level === level).map((s) => s.name);

/** Why a road car can't have what it earns at `level` yet; undefined once it can. */
export const levelLock = (career: CareerState, car: string, level: number) =>
  carLevel(career.cars?.[car]) < level ? { why: t(`Låses upp när bilen når nivå ${level}.`, `Unlocks when the car reaches level ${level}.`), short: t(`nivå ${level}`, `level ${level}`) } : undefined;
