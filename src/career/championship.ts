/**
 * Championships: several stages in a row with the same car. Damage carries over between stages and is repaired
 * for money at service; a player who retires gets the car repaired for free but no prize money. Pure logic
 * without DOM; progress is saved in the browser because the game reloads the page between stages.
 */

import { MASTERS } from './mastersDef';
import { devUnlock } from '../dev';
import { cupById, cupRestriction, LJUNG } from './cupDefs';
import type { CareerState } from '../account/protocol';
import { t } from '../i18n';
import type { DamageState } from '../physics/car';
import { currentCarName, quote, upgradesFor, LIGHT_BAR_PRICE, WORKSHOP_RATE, type Quote, CAR_PRICES, TIER_PACE, TIER_PRIZE, tierOf, TIERS, type Tier } from './career';
import { isRaceSpec, type RaceSpec } from './garage';
import { eventStage, hasServiceBefore, rulesOf, validRules, type EventRules } from './eventRules';
import { isRival, newRivals, raceLeg, standings, RIVAL_COUNT, type Rival } from './rivals';
import { mix, rng } from '../physics/rng';
import { STAGE_LENGTHS } from '../physics/real/lengths';
import { rollWeather, WEATHER_SLOWDOWN, type Weather } from '../physics/weather';

export interface ChampionshipDef {
  id: string;
  name: string;
  /** The stage names, in running order (StageDef.name). */
  legs: string[];
  /** The field's base pace as a fraction of the gold time; no rival gets faster than just below it. */
  pace: number;
  /** Whole special stages from one real rally, unlocked after the short ones (see championshipUnlocked). */
  long?: true;
  rules?: EventRules;
}

// Each championship ends on one of its stages driven backwards (Lungsund's reverse has a terrain ridge, so Lindås).
export const CHAMPIONSHIPS: ChampionshipDef[] = [
  // The short championships, easier first: the field's base pace falls and the stages get more and longer down the list.
  { id: 'skogsrallyt', name: 'Skogsrallyt', legs: ['Grinsbol', 'Tollesrud', 'Åsterud', 'Åsterud baklänges'], pace: 0.985 },
  { id: 'tallmoklassikern', name: 'Tallmoklassikern', legs: ['Södra Hulteby', 'Ämten', 'Lindås', 'Lungsund', 'Lindås baklänges'], pace: 0.985 },
  { id: 'myrkullarallyt', name: 'Myrkullarallyt', legs: ['Botten', 'Rannsjön', 'Larssäter', 'Stor-Jangen', 'Stor-Jangen baklänges'], pace: 0.965 },
  { id: 'ljunghedsrallyt', name: 'Ljunghedsrallyt', legs: ['Sundstorp', 'Bäckelid', 'Niklasdamm', 'Broby', 'Broby baklänges'], pace: 0.965 },
  // Five stages give the field more chances to catch up, so the base pace is a bit lower than for three stages.
  { id: 'vinterrallyt', name: 'Vinterrallyt', legs: ['Åsjön', 'Altarliden', 'Bergtjärnen', 'Torpet', 'Trollberget', 'Trollberget baklänges'], pace: 0.95 },
  { id: 'forsrallyt', name: 'Forsrallyt', legs: ['Näs', 'Rickleån', 'Valsfäboda', 'Valsfäboda baklänges'], pace: 0.945 },
  // Kåretorp and Stocktorp from Midnattssolsrallyt 2025: many medium-fast corners between quick runs, no hairpins.
  {
    id: 'sommarrallyt',
    name: 'Sommarrallyt',
    legs: ['Kärrsätter', 'Stora-Åsa', 'Vikmanstorp', 'Vinsätter', 'Vinsätter baklänges'],
    pace: 0.945,
  },
  { id: 'israllyt', name: 'Israllyt', legs: ['Storberget', 'Hösjöälven', 'Röjmyrberget', 'Flarkån', 'Flarkån baklänges'], pace: 0.945 },
  // Stensjön and Lövhöjden from Royal Rally 2026; seven stages, so the base pace is a bit lower.
  {
    id: 'sjorallyt',
    name: 'Sjörallyt',
    legs: ['Sälsjön', 'Baksjön', 'Gräsjön', 'Svartåna', 'Västana', 'Göranstorp', 'Göranstorp baklänges'],
    pace: 0.94,
  },
  // Västervik on snow; six stages, so the base pace is a bit lower than Israllyt's.
  {
    id: 'kustrallyt',
    name: 'Kustrallyt',
    legs: ['Lustigkulla', 'Högforsen', 'Grubberget', 'Rönnäs', 'Ristråsk', 'Ristråsk baklänges'],
    pace: 0.94,
  },
  // Autumn gravel around Vännäs; seven stages, so the base pace is lower still.
  {
    id: 'hostrallyt',
    name: 'Höstrallyt',
    legs: ['Håknäs', 'Granlundsberget', 'Västerbäck', 'Önskanäs', 'Ytterkolksele', 'Holmbäck', 'Holmbäck baklänges'],
    pace: 0.935,
  },
  // Dremo and Älgsjötorp from Midnattssolsrallyt 2025 in Södermanland; seven stages like Höstrallyt.
  {
    id: 'sormlandsrallyt',
    name: 'Sörmlandsrallyt',
    legs: ['Kråksten', 'Fålludden', 'Stocksjö', 'Olofslund', 'Svenstorp', 'Samuelstorp', 'Samuelstorp baklänges'],
    pace: 0.935,
  },
  // The long championships: one real rally's special stages, each whole. Few but long stages, so the field
  // gets fewer chances to catch up than in the seven-stage ones and the base pace is higher.
  // Royal Rally of Scandinavia 2025 in its running order: Grönlund, Värmskog, Gårdsjö, Colins and Bjurerud.
  {
    id: 'varmlandsrallyt',
    name: 'Värmlandsrallyt',
    legs: ['Grönlund–Backarna', 'Grinsbol–Åsterud', 'Botten–Rannsjön', 'Larssäter–Stor-Jangen', 'Berget–Bjurerud'],
    pace: 0.96,
    long: true,
  },
  // Royal Rally of Scandinavia 2026: the Träfors shakedown, then Stensjön, Bäckelid, Ängebäckstorp and Lövhöjden in their
  // running order.
  { id: 'vanerrallyt', name: 'Vänerrallyt', legs: ['Sanda–Ölmskog', 'Sälsjön–Svartåna', 'Norenberg–Sten', 'Gräsås–Östra Hult', 'Västana–Göranstorp'], pace: 0.955, long: true },
  // Rally Bergslagen 2026 in Västmanland in its running order, 79 km, roads driven only here.
  {
    id: 'malardalsrallyt',
    name: 'Mälardalsrallyt',
    legs: ['Hemlinge', 'Lisjö–Färna', 'Staffas–Tarmansbo', 'Bockhammar–Rönningen', 'Godkärra', 'Ormkärret–Trummelsberg', 'Botvidstorp–Gullarsbo', 'Trugsbo–Djupebo'],
    pace: 0.955,
    long: true,
  },
  // Rally Sweden 2026's stages in Västerbotten in their running order, on snow, without the two in Umeå: Bygdsiljum,
  // Andersvattnet, Bäck, Vännäs, Sarsjöliden, Kolksele and Västervik.
  {
    id: 'vasterbottensrallyt',
    name: 'Västerbottensrallyt',
    legs: [
      'Åsjön–Trollberget',
      'Storberget–Flarkån',
      'Näs–Valsfäboda',
      'Hössjö–Kallhöge',
      'Sarsjön–Fällfors',
      'Pengfors–Mjösjö',
      'Lustigkulla–Ristråsk',
    ],
    pace: 0.945,
    long: true,
  },
  // Nattkröken 2024 in Dalarna, all five special stages in their running order, 60 km, roads driven only here.
  {
    id: 'dalarnarallyt',
    name: 'Dalarnarallyt',
    legs: ['Dalvik–Nysveden', 'Nya Larsbo', 'Saxrönningen–Matsbo', 'Vibberbo–Larsbo', 'Tunkarlsbo–Lexsjöbo'],
    pace: 0.945,
    long: true,
  },
  // Midnattssolsrallyt 2025 in its running order, each road once, 76 km: Dremo (SS1), Kåretorp (SS2/4), Stocktorp (SS3/5),
  // SS6–SS9, Älgsjötorp (SS10) and SS11. SS6–SS9 and SS11 are unnamed on the tracking map and named after places on them.
  {
    id: 'midsommarrallyt',
    name: 'Midsommarrallyt',
    legs: [
      'Kråksten–Olofslund',
      'Kärrsätter–Stora-Åsa',
      'Vikmanstorp–Vinsätter',
      'Öknaby–Solberga',
      'Klickesta',
      'Tybblenäs–Ramsjöhult',
      'Stubbetorp–Jutstugan',
      'Svenstorp–Samuelstorp',
      'Knutsberg',
    ],
    pace: 0.94,
    long: true,
  },
];

/** The field's pace in class 1 gold times: the faster classes drive faster. */
const fieldPace = (def: ChampionshipDef, tier: Tier) => def.pace * TIER_PACE[tier];

/** The key a championship's results in a class are kept under in the career (wonOn, finished): 'skogsrallyt:2'. */
export const resultKey = (def: ChampionshipDef, tier: Tier) => `${def.id}:${tier}`;

/** The difficulties the championship is won on in the class. */
export function wonDifficulties(career: CareerState, def: ChampionshipDef, tier: Tier): Difficulty[] {
  const key = resultKey(def, tier);
  const on = career.wonOn?.[key] ?? [];
  return career.eliteWins?.includes(key) ? [...on, 'elite'] : on;
}

/** Won in the class on the difficulty, or on any difficulty without one. */
export const hasWon = (career: CareerState, def: ChampionshipDef, tier: Tier, difficulty?: Difficulty) => {
  const on = wonDifficulties(career, def, tier);
  return difficulty ? on.includes(difficulty) : on.length > 0;
};

/** The classes the championship is won in. */
export const wonTiers = (career: CareerState, def: ChampionshipDef) => TIERS.filter((k) => hasWon(career, def, k));

/**
 * The best position in the championship in the class, or null if it was never driven there.
 * shortcut: read from the history, which only keeps the latest rows; wins remain in `wonOn`.
 */
export function bestPlace(career: CareerState, def: ChampionshipDef, tier: Tier): number | null {
  const places = (career.history ?? []).filter((e) => e.kind === 'championship' && e.name === def.name && e.place && e.car && (e.tier ?? tierOf(e.car)) === tier).map((e) => e.place!);
  if (hasWon(career, def, tier)) places.push(1);
  return places.length ? Math.min(...places) : null;
}

/** The short and the long championships, each in its own order. */
const SHORT = CHAMPIONSHIPS.filter((c) => !c.long);
const LONG = CHAMPIONSHIPS.filter((c) => c.long);
/** The heading over championship `i` in a list of them, on the first of the short ones and of the long ones. */
export const lengthHeading = (list: ChampionshipDef[], i: number): string | undefined =>
  i > 0 && !list[i]!.long === !list[i - 1]!.long ? undefined : list[i]!.long ? t('Långa', 'Long') : t('Korta', 'Short');
const listOf = (def: ChampionshipDef) => (def.long ? LONG : SHORT);

/** How many of the championships before it in its list must be won in the class: none for the first three, then one more for each. */
const winsNeeded = (def: ChampionshipDef) => Math.max(0, listOf(def).indexOf(def) - 2);
const winsBefore = (career: CareerState, def: ChampionshipDef, tier: Tier) =>
  listOf(def).slice(0, listOf(def).indexOf(def)).filter((c) => hasWon(career, c, tier)).length;

/** The different championships to win in a class to unlock the next class. */
export const TIER_WINS = 5;

/** The different championships won in the class. */
export const tierWins = (career: CareerState, tier: Tier) => CHAMPIONSHIPS.filter((c) => hasWon(career, c, tier)).length;

/** Class 1 is open from the start; each next class when TIER_WINS championships are won in the class below. */
export const tierUnlocked = (career: CareerState, tier: Tier): boolean =>
  devUnlock || tier === 1 || tierWins(career, (tier - 1) as Tier) >= TIER_WINS ||
  // Keep higher-class cars from the former three-win progression playable.
  Object.keys(career.garage).some(car => tierOf(car) >= tier);

/**
 * Whether the championship can be driven in the class: the class must be unlocked, and in it, the first three of a
 * list are open, the fourth once one of the three before it is won, the fifth once two of the four before it are,
 * and so on. The long ones open once every short one is open in the class, by the same rule among themselves.
 */
export const championshipUnlocked = (career: CareerState, def: ChampionshipDef, tier: Tier): boolean =>
  def.id !== MASTERS.id && !cupById(def.id) && (devUnlock ||
  (tierUnlocked(career, tier) &&
    (!def.long || SHORT.every((c) => championshipUnlocked(career, c, tier))) &&
    winsBefore(career, def, tier) >= winsNeeded(def)));

/** The classes the championship can be driven in now. */
export const openTiers = (career: CareerState, def: ChampionshipDef) => TIERS.filter((k) => championshipUnlocked(career, def, k));

/** The class a championship locked everywhere is closest to opening in: the unlocked one with the most wins before it. */
export const closestTier = (career: CareerState, def: ChampionshipDef) =>
  TIERS.filter((k) => tierUnlocked(career, k)).reduce((best, k) => (winsBefore(career, def, k) > winsBefore(career, def, best) ? k : best));

/** The dealer sells a car once its class is unlocked; the price is the only other bar. */
export const carUnlocked = (career: CareerState, car: string) => tierUnlocked(career, tierOf(car));

/** What unlocks the class, for the menus: "Vinn 5 mästerskap i klass 1 (2/5)". */
export const tierHint = (career: CareerState, tier: Tier) =>
  tier === 1
    ? t('Öppen från start', 'Open from the start')
    : `${t(`Vinn ${TIER_WINS} mästerskap i klass ${tier - 1}`, `Win ${TIER_WINS} championships in class ${tier - 1}`)} (${Math.min(TIER_WINS, tierWins(career, (tier - 1) as Tier))}/${TIER_WINS})`;

/** What unlocks the championship in the class, for the menus. */
export function unlockHint(career: CareerState, def: ChampionshipDef, tier: Tier): string {
  if (!tierUnlocked(career, tier)) return tierHint(career, tier);
  const short = SHORT.filter((c) => !championshipUnlocked(career, c, tier)).length;
  if (def.long && short) return t(`Lås upp alla korta mästerskap i klass ${tier} (${short} kvar)`, `Unlock every short championship in class ${tier} (${short} to go)`);
  const n = winsNeeded(def) - winsBefore(career, def, tier);
  return n === 1
    ? t(`Vinn ett mästerskap till av dem före i klass ${tier}`, `Win one more of the championships before it in class ${tier}`)
    : t(`Vinn ${n} mästerskap till av dem före i klass ${tier}`, `Win ${n} more of the championships before it in class ${tier}`);
}

/** What a win opened: the championships (ids, open in a class they were not), the classes and the dealer's cars. */
export interface Unlocks {
  championships: string[];
  /** The classes those championships opened in. */
  openedIn: Tier[];
  tiers: Tier[];
  cars: string[];
  /** Rim colours for every car, by name. */
  rims?: string[];
}
/** `openIn`: the classes a championship can be driven in, entryTiers (carClass.ts) where the player's built cars count too. */
export const newUnlocks = (before: CareerState, after: CareerState, openIn = openTiers): Unlocks => ({
  championships: CHAMPIONSHIPS.filter((c) => {
    const had = openIn(before, c);
    return openIn(after, c).some((k) => !had.includes(k));
  }).map((c) => c.id),
  openedIn: TIERS.filter((k) => CHAMPIONSHIPS.some((c) => openIn(after, c).includes(k) && !openIn(before, c).includes(k))),
  tiers: TIERS.filter((k) => tierUnlocked(after, k) && !tierUnlocked(before, k)),
  cars: Object.keys(CAR_PRICES).filter((car) => carUnlocked(after, car) && !carUnlocked(before, car)),
});

/** How many times the championship is finished and won in the class, and the best total time with its car. */
export const finishedCount = (career: CareerState, def: ChampionshipDef, tier: Tier): NonNullable<CareerState['finished']>[string] =>
  career.finished?.[resultKey(def, tier)] ?? { driven: 0, won: 0 };

/** The career with one more finish of the championship, in `place` with total time `time` in `car`, in the class it was entered in. */
export const withFinish = (career: CareerState, def: ChampionshipDef, place: number, time: number, car: string, tier: Tier = tierOf(car)): CareerState => {
  const n = finishedCount(career, def, tier);
  const best = n.best !== undefined && n.best <= time ? { best: n.best, car: n.car } : { best: time, car };
  return { ...career, finished: { ...career.finished, [resultKey(def, tier)]: { driven: n.driven + 1, won: n.won + (place === 1 ? 1 : 0), ...best } } };
};

/** The career with the championship won in the class on the difficulty. */
export const withWin = (career: CareerState, def: ChampionshipDef, tier: Tier, difficulty: Difficulty = 'easy'): CareerState => {
  if (hasWon(career, def, tier, difficulty)) return career;
  if (difficulty === 'elite') return { ...career, eliteWins: [...(career.eliteWins ?? []), resultKey(def, tier)] };
  const on = STANDARD_DIFFICULTIES.filter((d) => d === difficulty || hasWon(career, def, tier, d));
  return { ...career, wonOn: { ...career.wonOn, [resultKey(def, tier)]: on } };
};

/** What carries over with the car between stages. */
export interface CarDamage {
  body: DamageState;
  /** Damage per wheel, 0..1. */
  wheels: number[];
  /** The engine's remaining power, 0..1. */
  powerFactor: number;
  /** Headlight damage [left, right], 0..1. Missing in progress saved before the lamps. */
  lamps?: number[];
  /** Crack centre and damage [x, y, z, 0..1] for front, rear, left and right glass. */
  glass?: number[][];
  /** Stored separately from the body so changing mounts cannot undo damage. 1 means lost. */
  lightBar?: number;
  /** Names of the model parts that have come off. Missing in progress saved before they were kept. */
  lost?: string[];
  /** Broken fasteners on covers still attached, front then rear. */
  bumperClips?: [number, number];
  /** The hits that dented the body (CarMesh.hitLog), to draw the same dents again. Missing in progress saved before they were kept. */
  hits?: number[][];
}

export interface ChampionshipProgress {
  /** Format frozen alongside the build. Older entries used the original format. */
  rules?: EventRules;
  attemptId?: string;
  id: string;
  /** The car's name (CarParams.name). */
  car: string;
  /** The car as entered: its class, parts and settings all the way (raceTier). Missing in progress saved before it, which loadChampionship completes. */
  spec?: RaceSpec;
  /** The stage to drive next, index in legs. */
  leg: number;
  /** Times for stages driven. */
  times: number[];
  damage: CarDamage | null;
  /** Seed for the rivals' randomness, and the field with times for the stages the player has driven. */
  seed?: number;
  rivals?: Rival[];
  /** The difficulty's pace (DIFFICULTY_PACE); missing in progress saved before it, meaning easy. */
  difficulty?: number;
  /** Money spent on repairs at service so far (kr); missing = none. */
  repairs?: number;
  /** A stage driven so far added damage (addedDamage in achievements.ts); missing = none did. */
  scuffed?: boolean;
  /** The stages (0-based) driven with no record to beat, so their times aren't called new records at the end. */
  firsts?: number[];
}

/** All decisions after entry use the saved rules, including after a page reload. */
export function enteredEvent(p: ChampionshipProgress): ChampionshipDef {
  const def = championshipById(p.id)!;
  // Regular unlocks use calendar object identity. Only special events need overrides.
  return def.rules && p.rules ? { ...def, rules: p.rules } : def;
}

/** The class the championship is driven in, whatever has been done to the car since; the model's own in progress saved before it was kept. */
export const raceTier = (p: ChampionshipProgress): Tier => p.spec?.tier ?? tierOf(p.car);

/** The field's pace per difficulty, as a factor on the championship's base pace (lower = faster). */
export const DIFFICULTY_PACE = { easy: 1, medium: 0.97, hard: 0.94, elite: 0.9 } as const;
export type Difficulty = keyof typeof DIFFICULTY_PACE;
export const STANDARD_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export const DIFFICULTIES: Difficulty[] = [...STANDARD_DIFFICULTIES, 'elite'];
/** Older history readers accept a missing difficulty and ignore the extra flag. */
export const historyDifficulty = (difficulty: Difficulty) =>
  difficulty === 'elite' ? { elite: true as const } : { difficulty };
/** Medal money per difficulty: harder fields pay more, easier less (Skogsrallyt: 20 500 / 27 000 / 34 000). */
const DIFFICULTY_PRIZE: Record<Difficulty, number> = { easy: 0.75, medium: 1, hard: 1.25, elite: 1.25 };
/** The difficulty the championship was started with; progress saved before it counts as easy. */
export const difficultyOf = (p: ChampionshipProgress) =>
  DIFFICULTIES.find((k) => DIFFICULTY_PACE[k] === (p.difficulty ?? 1))!;

/** Prize money per kilometre and position: considerably more than for single stages. */
const CHAMPIONSHIP_MEDALS = [
  { name: 'guld', prize: 1000 },
  { name: 'silver', prize: 700 },
  { name: 'brons', prize: 450 },
] as const;
const FINISH_PER_KM = 80;
/** Medal money for a championship already won on the difficulty: the first win on each difficulty pays in full, so repeating it is no shortcut to money. */
export const REPEAT_PRIZE = 0.3;

/** The championship's stages combined (km), from the precomputed lengths. */
export const championshipKm = (def: ChampionshipDef) => def.legs.reduce((sum, leg) => sum + (STAGE_LENGTHS[leg] ?? 0), 0) / 1000;

/** A long championship pays per stage, as if each were a normal part of about 5 km, plus a bonus for being unlocked late. */
const LONG_LEG_KM = 5;
const LONG_BONUS = 1.5;

/**
 * The distance the prize money is paid for: the real one, but per stage for a long championship, since repairs
 * cost the same per service however long the stage was and few long stages would otherwise pay far more.
 */
const prizeKm = (def: ChampionshipDef) => (def.long ? def.legs.length * LONG_LEG_KM * LONG_BONUS : championshipKm(def));

/** The medals with prize money that grows with distance, so long championships pay for their repairs. `won`: already won on this difficulty. */
export const championshipMedals = (def: ChampionshipDef, tier: Tier, difficulty: Difficulty, won = false) =>
  CHAMPIONSHIP_MEDALS.map((m) => ({
    name: m.name,
    prize: Math.round((m.prize * prizeKm(def) * DIFFICULTY_PRIZE[difficulty] * (won ? REPEAT_PRIZE : 1)) / 500) * 500 * TIER_PRIZE[tier],
  }));

export const regularChampionshipById = (id: string) => CHAMPIONSHIPS.find((c) => c.id === id) ?? null;
export const championshipById = (id: string) => id === MASTERS.id ? MASTERS : regularChampionshipById(id) ?? cupById(id) ?? null;

/** The prize money by championship position (1 = win); `won` if already won on this difficulty. */
export function championshipPrize(def: ChampionshipDef, tier: Tier, place: number, difficulty: Difficulty, won = false): { medal: string | null; prize: number } {
  const medal = championshipMedals(def, tier, difficulty, won)[place - 1];
  return medal ? { medal: medal.name, prize: medal.prize } : { medal: null, prize: Math.max(1000, Math.round(prizeKm(def) * FINISH_PER_KM / 100) * 100) * TIER_PRIZE[tier] };
}

/** How often rain, snowfall, thaw or fog on one stage hangs on to the next, if that stage's season allows it. */
const WEATHER_CARRY = 0.4;
/** It never rains on more stages than this in a row. */
const MOST_RAIN = 2;

/**
 * The weather on every stage of the championship; the same seed gives the same weather after a reload.
 * Each stage rolls its own, but the previous stage's weather sometimes stays on; in all, about as many
 * stages are wet as rollWeather gives (one in five in summer). The stage before rain is overcast, and the one after has wet roads.
 */
export function eventWeather(def: ChampionshipDef, seed = 0): Weather[] {
  const weather = rulesOf(def).weather;
  if (typeof weather !== 'string') return [...weather];
  const stages = def.legs.map((_, i) => eventStage(def, i));
  if (weather === 'demanding') {
    // Use existing weather physics and rival slowdowns, alternating showers and wet stretches.
    return stages.map((s, i) => s.winter ? (i % 2 ? 'thaw' : 'snowfall') : (i % 2 ? 'wetOvercast' : 'rain'));
  }
  const rolls = stages.map((_, leg) => rng(mix(seed + 31 * (leg + 1))));
  const sky: Weather[] = [];
  stages.forEach((stage, leg) => {
    if (!stage) return sky.push('clear');
    const r = rolls[leg]!;
    // The own roll is drier by as much as the carry-over adds, so about as many stages are wet as on a single stage.
    const own = rollWeather(stage, r() / (1 - WEATHER_CARRY));
    const before = sky[leg - 1] ?? 'clear';
    const fits = stage.winter ? before !== 'rain' : before !== 'snowfall' && before !== 'thaw';
    // Overcast is as dry as clear, so it must not hold back the next stage's own weather.
    const next = before !== 'clear' && before !== 'overcast' && fits && r() < WEATHER_CARRY ? before : own;
    const rained = sky.slice(-MOST_RAIN);
    // The roads are wet only after rain, below; what follows rain is no fog, which could then stay on.
    if (next === 'rain' ? rained.length === MOST_RAIN && rained.every((w) => w === 'rain') : before === 'rain' && !stage.winter) return sky.push('clear');
    return sky.push(next === 'wetClear' ? 'clear' : next === 'wetOvercast' ? 'overcast' : next);
  });
  return sky.map((w, leg) => {
    if (w === 'rain' || !stages[leg] || stages[leg].winter) return w;
    const rainNext = sky[leg + 1] === 'rain';
    if (sky[leg - 1] === 'rain') return rainNext || rolls[leg]!() < 0.5 ? 'wetOvercast' : 'wetClear';
    return rainNext ? 'overcast' : w;
  });
}

/** The weather on the stage to drive next, or on `leg`. */
export const legWeather = (p: ChampionshipProgress, leg = p.leg): Weather => eventWeather(enteredEvent(p), p.seed)[leg]!;

/** A new championship with a random field of rivals, in the class of the car as entered (`spec`), or without one in the model's own. */
export function newProgress(def: ChampionshipDef, car: string, seed: number, difficulty: Difficulty = 'easy', spec?: RaceSpec, history?: CareerState['rivalHistory']): ChampionshipProgress {
  const d = DIFFICULTY_PACE[difficulty];
  const tier = spec?.tier ?? tierOf(car);
  const rivals = newRivals(seed, fieldPace(def, tier) * d, tier, history, false, def.id === MASTERS.id);
  if (def.id === 'ljung-cup') for (const rival of rivals) rival.car = LJUNG;
  const rules = rulesOf(def);
  const weather = typeof rules.weather === 'string' ? rules.weather : [...rules.weather];
  return { id: def.id, rules: { ...rules, weather }, car, ...(spec && { spec }), leg: 0, times: [], damage: null, seed, rivals, difficulty: d };
}

/**
 * The rivals' times on the stage the player just drove in `time`. Progress saved before
 * the rivals gets a field whose earlier stages are raced afterwards.
 */
export function raceRivals(p: ChampionshipProgress, time: number): ChampionshipProgress {
  const def = championshipById(p.id)!;
  const seed = p.seed ?? p.times.length * 1000 + Math.round(time * 100);
  const pace = fieldPace(def, raceTier(p)) * (p.difficulty ?? 1);
  let rivals = p.rivals ?? newRivals(seed, pace, raceTier(p), undefined, true);
  const times = [...p.times, time];
  const slowdown = legSlowdown({ ...p, seed });
  for (let leg = p.rivals ? p.leg : 0; leg <= p.leg; leg++) rivals = raceLeg(rivals, def.legs, leg, times.slice(0, leg + 1), seed, slowdown, pace - 0.015, difficultyOf(p) === 'elite');
  return { ...p, seed, rivals };
}

/** How much the weather slows the field on each stage. */
const legSlowdown = (p: ChampionshipProgress) => eventWeather(enteredEvent(p), p.seed).map((w) => WEATHER_SLOWDOWN[w]);

/**
 * The start order on the next stage, name by name ('Du' is the player). The first stage is seeded fastest
 * first with the player last, as an unseeded newcomer; after that the field starts in reverse order of
 * the standings, so the leader goes last and gets the road swept by the others, as in the WRC.
 */
export function startOrder(p: ChampionshipProgress): string[] {
  if (!p.rivals) return ['Du'];
  if (p.leg === 0) return [...[...p.rivals].sort((a, b) => a.pace - b.pace).map((v) => v.name), 'Du'];
  return standings(p.rivals, p.times).map((s) => s.name).reverse();
}

/**
 * The drivers starting before the player on the next stage, with their times there. The times depend only on the seed,
 * the pace and the weather, not on the player's run, so they match what raceRivals gives after the finish.
 */
export function aheadOnRoad(p: ChampionshipProgress): { name: string; time: number }[] {
  if (!p.rivals || p.seed === undefined) return [];
  const def = championshipById(p.id)!;
  const raced = raceLeg(p.rivals, def.legs, p.leg, p.times, p.seed, legSlowdown(p), undefined, difficultyOf(p) === 'elite');
  const order = startOrder(p);
  return order.slice(0, order.indexOf('Du')).map((name) => ({ name, time: raced.find((v) => v.name === name)!.times[p.leg]! }));
}

export type RepairPart = 'body' | 'wheels' | 'engine' | 'lamps' | 'lightBar';

/** List prices before the body sponsor's discount. A new cover includes its fasteners. */
export function bodyBill(d: CarDamage, tier: Tier) {
  const rate = WORKSHOP_RATE[tier];
  const b = d.body;
  const panels = Math.round((b.front + b.rear + b.left + b.right + b.roof) * 1500 / 50) * 50 * rate;
  const bumpers = (['front', 'rear'] as const).map((end, i) => {
    const replace = d.lost?.includes('body_bumper_' + end) ?? false;
    const clips = replace ? 0 : d.bumperClips?.[i] ?? 0;
    return { end, replace, clips, cost: (replace ? 1500 : clips * 100) * rate };
  });
  return { panels, bumpers, total: bumpers.reduce((sum, item) => sum + item.cost, panels) };
}

/** Full loss costs the price of a new kit. Repairing the original costs up to 40% of that. */
export function partCosts(d: CarDamage, tier: Tier = 1, kitPrice: number = LIGHT_BAR_PRICE[tier === 1 ? 1 : 2]): Record<RepairPart, number> {
  const round = (kr: number) => Math.round(kr / 50) * 50 * WORKSHOP_RATE[tier];
  return {
    body: bodyBill(d, tier).total,
    wheels: round(d.wheels.reduce((a, b) => a + b, 0) * 800),
    engine: round((1 - d.powerFactor) * 4000),
    lightBar: d.lightBar === 1 ? kitPrice : Math.round((d.lightBar ?? 0) * kitPrice * 0.4 / 50) * 50,
    lamps: round((d.lamps ?? []).reduce((a, b) => a + b, 0) * 600),
  };
}

/**
 * What each repair costs the driver, with the sponsors' discounts. Whether a car is damaged is read from partCosts and
 * repairCost, which no deal changes.
 */
export function repairQuotes(career: CareerState, d: CarDamage, car: string): Record<RepairPart, Quote> {
  const part = d.lightBar ? upgradesFor(car).find((u) => u.slot === 'lightbar') : undefined;
  const c = partCosts(d, tierOf(car), part?.price);
  const q = (repair: RepairPart) => quote(career, car, { repair }, c[repair]);
  // A lost kit is a purchase with the original part's price and sponsor, including on works cars.
  const lightBar = d.lightBar === 1 && part ? quote(career, car, { part }, part.price) : q('lightBar');
  return { body: q('body'), wheels: q('wheels'), engine: q('engine'), lamps: q('lamps'), lightBar };
}

/** What it costs to repair everything. */
export function repairCost(d: CarDamage, tier: Tier = 1): number {
  const c = partCosts(d, tier);
  return c.body + c.wheels + c.engine + c.lamps + c.lightBar;
}

/** The damage after one part is repaired; the rest is as before. */
export function repairPart(d: CarDamage, part: RepairPart): CarDamage {
  // The headlights are a repair of their own: a lost one stays lost.
  if (part === 'lightBar') return { ...d, lightBar: 0 };
  if (part === 'body') return { ...d, bumperClips: undefined, glass: undefined, body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, lost: d.lost?.filter((name) => name.startsWith('headlight')), hits: [] };
  if (part === 'wheels') return { ...d, wheels: d.wheels.map(() => 0) };
  if (part === 'engine') return { ...d, powerFactor: 1 };
  return { ...d, lamps: [0, 0], lost: d.lost?.filter((name) => !name.startsWith('headlight')) };
}

/** The progress after a stage driven. With `repaired` the car leaves service intact. */
export function afterLeg(p: ChampionshipProgress, time: number, damage: CarDamage, repaired: boolean): ChampionshipProgress {
  const service = hasServiceBefore(enteredEvent(p), p.leg + 1);
  return { ...p, leg: p.leg + 1, times: [...p.times, time], damage: repaired && service ? null : damage };
}

export function isProgress(value: unknown): value is ChampionshipProgress {
  const p = value as ChampionshipProgress;
  if (typeof p !== 'object' || p === null || typeof p.id !== 'string' || typeof p.car !== 'string') return false;
  const def = championshipById(p.id);
  if (!def || !validRules(def, p.rules) || !Number.isInteger(p.leg) || p.leg < 0 || p.leg >= def.legs.length) return false;
  // shortcut: a part taken out of the catalogue ends a championship entered with it; map it on if parts are retired often.
  if (p.spec !== undefined && !(isRaceSpec(p.spec) && currentCarName(p.spec.car) === currentCarName(p.car))) return false;
  const cup = cupById(p.id);
  if (def.id === MASTERS.id && (!p.spec || !p.attemptId || p.rivals?.length !== RIVAL_COUNT)) return false;
  if (cup && (!p.spec || cupRestriction(cup, p.spec) || !p.attemptId || !p.rivals?.length)) return false;
  if (!Array.isArray(p.times) || p.times.length !== p.leg || !p.times.every((t) => Number.isFinite(t) && t > 0)) return false;
  if (p.rivals !== undefined && !(Array.isArray(p.rivals) && p.rivals.every((v) => isRival(v) && v.times.length === p.leg))) return false;
  if (p.attemptId !== undefined && !(typeof p.attemptId === 'string' && /^[a-z0-9-]{1,60}$/.test(p.attemptId))) return false;
  if (p.seed !== undefined && !Number.isFinite(p.seed)) return false;
  if (p.difficulty !== undefined && !Object.values(DIFFICULTY_PACE).includes(p.difficulty as never)) return false;
  if (p.difficulty === DIFFICULTY_PACE.elite && (cup || p.id === MASTERS.id || p.seed === undefined || p.rivals?.length !== RIVAL_COUNT)) return false;
  if (p.repairs !== undefined && !(Number.isInteger(p.repairs) && p.repairs >= 0)) return false;
  if (p.scuffed !== undefined && typeof p.scuffed !== 'boolean') return false;
  if (p.firsts !== undefined && !(Array.isArray(p.firsts) && p.firsts.every(Number.isInteger))) return false;
  if (p.damage === null) return true;
  const d = p.damage;
  const parts = d && d.body ? [d.body.front, d.body.rear, d.body.left, d.body.right, d.body.roof] : [];
  const lamps = d.lamps === undefined ? [] : Array.isArray(d.lamps) && d.lamps.length === 2 ? d.lamps : [NaN];
  if (d.glass !== undefined && !(Array.isArray(d.glass) && d.glass.length === 4 && d.glass.every(
    pane => Array.isArray(pane) && pane.length === 4 && pane.every(Number.isFinite) && pane[3] >= 0 && pane[3] <= 1
  ))) return false;
  if (d.lightBar !== undefined && !(Number.isFinite(d.lightBar) && d.lightBar >= 0 && d.lightBar <= 1)) return false;
  if (d.lost !== undefined && !(Array.isArray(d.lost) && d.lost.every((name) => typeof name === 'string'))) return false;
  if (d.bumperClips !== undefined && !(Array.isArray(d.bumperClips) && d.bumperClips.length === 2 &&
    d.bumperClips.every(n => Number.isInteger(n) && n >= 0 && n < 6))) return false;
  if (d.hits !== undefined && !(Array.isArray(d.hits) && d.hits.every((h) => Array.isArray(h) && h.length === 8 && h.every(Number.isFinite)))) return false;
  return parts.length === 5 && [...parts, ...(Array.isArray(d.wheels) ? d.wheels : [NaN]), d.powerFactor, ...lamps].every((x) => Number.isFinite(x) && x >= 0 && x <= 1);
}
