/**
 * Championships: several stages in a row with the same car. Damage carries over between stages and is repaired
 * for money at service; a player who retires gets the car repaired for free but no prize money. Pure logic
 * without DOM; progress is saved in the browser because the game reloads the page between stages.
 */

import { devUnlock } from '../dev';
import type { CareerState } from '../account/protocol';
import { t, tn } from '../i18n';
import type { DamageState } from '../physics/car';
import { CAR_PRICES, TIER_PACE, TIER_PRIZE, tierOf, type Tier } from './career';
import { isRival, newRivals, raceLeg, standings, type Rival } from './rivals';
import { mix, rng } from '../physics/rng';
import { STAGE_LENGTHS } from '../physics/real/lengths';
import { stageByName } from '../physics/stage';
import { rollWeather, WEATHER_SLOWDOWN, type Weather } from '../physics/weather';

export interface ChampionshipDef {
  id: string;
  name: string;
  /** The stage names, in running order (StageDef.name). */
  legs: string[];
  /** The field's base pace as a fraction of the gold time; no rival gets faster than just below it. */
  pace: number;
  /** The car class allowed to enter. */
  tier: Tier;
  /** Whole special stages from one real rally, in a class of their own ("Klass 1 lång"), unlocked later (see championshipUnlocked). */
  long?: true;
  /** A long championship opened by winning these (ids), the class's earlier long ones, in place of the class's ordinary championships. */
  unlockedBy?: string[];
}

// Each championship ends on one of its stages driven backwards (Lungsund's reverse has a terrain ridge, so Lindås).
export const CHAMPIONSHIPS: ChampionshipDef[] = [
  { id: 'skogsrallyt', name: 'Skogsrallyt', legs: ['Grinsbol', 'Tollesrud', 'Åsterud', 'Åsterud baklänges'], pace: 0.985, tier: 1 },
  { id: 'myrkullarallyt', name: 'Myrkullarallyt', legs: ['Botten', 'Rannsjön', 'Larssäter', 'Stor-Jangen', 'Stor-Jangen baklänges'], pace: 0.965, tier: 1 },
  // Five stages give the field more chances to catch up, so the base pace is a bit lower than for three stages.
  { id: 'vinterrallyt', name: 'Vinterrallyt', legs: ['Åsjön', 'Altarliden', 'Bergtjärnen', 'Torpet', 'Trollberget', 'Trollberget baklänges'], pace: 0.95, tier: 1 },
  // Class 2 has its own real roads and a faster field.
  { id: 'tallmoklassikern', name: 'Tallmoklassikern', legs: ['Södra Hulteby', 'Ämten', 'Lindås', 'Lungsund', 'Lindås baklänges'], pace: 0.985, tier: 2 },
  { id: 'ljunghedsrallyt', name: 'Ljunghedsrallyt', legs: ['Sundstorp', 'Bäckelid', 'Niklasdamm', 'Broby', 'Broby baklänges'], pace: 0.965, tier: 2 },
  { id: 'israllyt', name: 'Israllyt', legs: ['Storberget', 'Hösjöälven', 'Röjmyrberget', 'Flarkån', 'Flarkån baklänges'], pace: 0.945, tier: 2 },
  // Autumn gravel around Vännäs; seven stages, so the base pace is lower still.
  {
    id: 'hostrallyt',
    name: 'Höstrallyt',
    legs: ['Håknäs', 'Granlundsberget', 'Västerbäck', 'Önskanäs', 'Ytterkolksele', 'Holmbäck', 'Holmbäck baklänges'],
    pace: 0.935,
    tier: 2,
  },
  // Västervik on snow; six stages, so the base pace is a bit lower than Israllyt's.
  {
    id: 'kustrallyt',
    name: 'Kustrallyt',
    legs: ['Lustigkulla', 'Högforsen', 'Grubberget', 'Rönnäs', 'Ristråsk', 'Ristråsk baklänges'],
    pace: 0.94,
    tier: 2,
  },
  // Placed last so that class 2 is still unlocked by the first three class 1 championships.
  { id: 'forsrallyt', name: 'Forsrallyt', legs: ['Näs', 'Rickleån', 'Valsfäboda', 'Valsfäboda baklänges'], pace: 0.945, tier: 1 },
  // Stensjön and Lövhöjden from Royal Rally 2026; seven stages, so the base pace is a bit lower.
  {
    id: 'sjorallyt',
    name: 'Sjörallyt',
    legs: ['Sälsjön', 'Baksjön', 'Gräsjön', 'Svartåna', 'Västana', 'Göranstorp', 'Göranstorp baklänges'],
    pace: 0.94,
    tier: 1,
  },
  // Träfors, Royal Rally 2026's shakedown stage, in two short parts and back; four stages like Forsrallyt.
  { id: 'traforsrallyt', name: 'Träforsrallyt', legs: ['Sanda', 'Sanda baklänges', 'Ölmskog', 'Ölmskog baklänges'], pace: 0.945, tier: 1 },
  // Dremo and Älgsjötorp from Midnattssolsrallyt 2025 in Södermanland; seven stages like Höstrallyt.
  {
    id: 'sormlandsrallyt',
    name: 'Sörmlandsrallyt',
    legs: ['Kråksten', 'Fålludden', 'Stocksjö', 'Olofslund', 'Svenstorp', 'Samuelstorp', 'Samuelstorp baklänges'],
    pace: 0.935,
    tier: 2,
  },
  // Kåretorp and Stocktorp from Midnattssolsrallyt 2025: many medium-fast corners between quick runs, no hairpins.
  {
    id: 'sommarrallyt',
    name: 'Sommarrallyt',
    legs: ['Kärrsätter', 'Stora-Åsa', 'Vikmanstorp', 'Vinsätter', 'Vinsätter baklänges'],
    pace: 0.945,
    tier: 1,
  },
  // The long championships: one real rally's special stages, each whole. Few but long stages, so the field
  // gets fewer chances to catch up than in the seven-stage ones and the base pace is higher.
  // Royal Rally of Scandinavia 2025 in its running order: Grönlund, Värmskog, Gårdsjö, Colins and Bjurerud.
  {
    id: 'varmlandsrallyt',
    name: 'Värmlandsrallyt',
    legs: ['Grönlund–Backarna', 'Grinsbol–Åsterud', 'Botten–Rannsjön', 'Larssäter–Stor-Jangen', 'Berget–Bjurerud'],
    pace: 0.96,
    tier: 1,
    long: true,
  },
  // Royal Rally of Scandinavia 2026: Stensjön, Bäckelid, Ängebäckstorp and Lövhöjden in their running order. Träfors was
  // only the shakedown.
  { id: 'vanerrallyt', name: 'Vänerrallyt', legs: ['Sälsjön–Svartåna', 'Norenberg–Sten', 'Gräsås–Östra Hult', 'Västana–Göranstorp'], pace: 0.955, tier: 1, long: true },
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
    tier: 2,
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
    tier: 2,
    long: true,
  },
  // Rally Bergslagen 2026 in Västmanland in its running order, 79 km, roads driven only here; opened by the two earlier long class 1 championships.
  {
    id: 'malardalsrallyt',
    name: 'Mälardalsrallyt',
    legs: ['Hemlinge', 'Lisjö–Färna', 'Staffas–Tarmansbo', 'Bockhammar–Rönningen', 'Godkärra', 'Ormkärret–Trummelsberg', 'Botvidstorp–Gullarsbo', 'Trugsbo–Djupebo'],
    pace: 0.955,
    tier: 1,
    long: true,
    unlockedBy: ['varmlandsrallyt', 'vanerrallyt'],
  },
  // Nattkröken 2024 in Dalarna, all five special stages in their running order, 60 km, roads driven only here; opened by the two earlier long class 2 championships.
  {
    id: 'dalarnarallyt',
    name: 'Dalarnarallyt',
    legs: ['Dalvik–Nysveden', 'Nya Larsbo', 'Saxrönningen–Matsbo', 'Vibberbo–Larsbo', 'Tunkarlsbo–Lexsjöbo'],
    pace: 0.945,
    tier: 2,
    long: true,
    unlockedBy: ['midsommarrallyt', 'vasterbottensrallyt'],
  },
];

/** The field's pace in class 1 gold times: class 2 drives faster. */
const fieldPace = (def: ChampionshipDef) => def.pace * TIER_PACE[def.tier];

/** Won on any difficulty; wins from before `won` are read from the history. */
const wonAny = (career: CareerState, def: ChampionshipDef) =>
  !!career.won?.includes(def.id) || !!career.history?.some((e) => e.kind === 'championship' && e.place === 1 && e.name === def.name);

/** The difficulties the championship is won on; wins from before `wonOn` count as easy. */
export const wonDifficulties = (career: CareerState, def: ChampionshipDef): Difficulty[] =>
  career.wonOn?.[def.id] ?? (wonAny(career, def) ? ['easy'] : []);

/** Won on the difficulty, or on any difficulty without one. */
export const hasWon = (career: CareerState, def: ChampionshipDef, difficulty?: Difficulty) =>
  difficulty ? wonDifficulties(career, def).includes(difficulty) : wonAny(career, def);

/**
 * The best position in the championship, or null if it was never driven.
 * shortcut: read from the history, which only keeps the latest rows; wins remain in `won`.
 */
export function bestPlace(career: CareerState, def: ChampionshipDef): number | null {
  const places = (career.history ?? []).filter((e) => e.kind === 'championship' && e.name === def.name && e.place).map((e) => e.place!);
  if (hasWon(career, def)) places.push(1);
  return places.length ? Math.min(...places) : null;
}

/** The championships in the same class that come before it in the list. */
const earlierInTier = (def: ChampionshipDef) => CHAMPIONSHIPS.slice(0, CHAMPIONSHIPS.indexOf(def)).filter((c) => c.tier === def.tier && !c.long);

/** The long championships to win before one that names them in unlockedBy. */
const unlockersOf = (def: ChampionshipDef) => CHAMPIONSHIPS.filter((c) => def.unlockedBy?.includes(c.id));

/** The championships to win for the class: those before the class's first one in the list. */
const opening = (tier: Tier) => CHAMPIONSHIPS.slice(0, CHAMPIONSHIPS.findIndex((c) => c.tier === tier));

/** The class is unlocked when those championships are won. */
export const tierUnlocked = (career: CareerState, tier: Tier) => devUnlock || opening(tier).every((c) => hasWon(career, c));

/** Class 1 cars that are only sold once the first championship is won; at the start the player picks between the others. */
const FIRST_WIN_CARS = ['Kvarn 240 Turbo', 'Corbeau 1.6 GT', 'Nami 1.6 Roadster'];

/**
 * Class 2 cars that are only sold once enough class 2 championships are won on medium or hard, and how many:
 * a count, so it holds as championships are added.
 */
const LATE_CAR_WINS: Record<string, number> = {
  'Henry 2.0 Turbo 4x4': 3,
  'Hoshi 2.0 4WD': 3,
  'Sora 2.0 Turbo': 6,
  'Arashi III 2.0 Turbo': 6,
  'Volpe 2.0 Turbo 16V Rally': 3,
  'Brenner 5T Coupé Rally': 3,
  'Henry 2.0 4x4 Rally': 6,
  'Hoshi 2.0 4WD Rally': 6,
};
/** The rally-built ones among them, whose wins must all be on hard. */
const HARD_WIN_CARS = ['Volpe 2.0 Turbo 16V Rally', 'Brenner 5T Coupé Rally', 'Henry 2.0 4x4 Rally', 'Hoshi 2.0 4WD Rally'];
/** The ones among them that count only long class 2 championships; the others count only the regular ones. */
const LONG_WIN_CARS = ['Volpe 2.0 Turbo 16V Rally', 'Brenner 5T Coupé Rally'];
const lateCarDifficulties = (car: string): Difficulty[] => (HARD_WIN_CARS.includes(car) ? ['hard'] : ['medium', 'hard']);

/** How many class 2 championships, long or regular, are won on one of the difficulties. */
const tier2WonOn = (career: CareerState, difficulties: Difficulty[], long: boolean) =>
  CHAMPIONSHIPS.filter((c) => c.tier === 2 && !!c.long === long && difficulties.some((d) => hasWon(career, c, d))).length;

/**
 * Whether the dealer sells the car: the class must be unlocked, the 240 Turbo, the Corbeau and the Nami require a championship won, the late cars require three or six class 2
 * championships won on medium or hard, the rally-built ones six on hard and the Volpe and Brenner three long ones on hard.
 */
export const carUnlocked = (career: CareerState, car: string) =>
  devUnlock ||
  (tierUnlocked(career, tierOf(car)) &&
  (!FIRST_WIN_CARS.includes(car) || CHAMPIONSHIPS.some((c) => hasWon(career, c))) &&
  tier2WonOn(career, lateCarDifficulties(car), LONG_WIN_CARS.includes(car)) >= (LATE_CAR_WINS[car] ?? 0));

/** What unlocks the car, for the dealer's button. */
export const carUnlockHint = (car: string) =>
  LATE_CAR_WINS[car]
    ? LONG_WIN_CARS.includes(car)
      ? t(`Vinn ${LATE_CAR_WINS[car]} mästerskap i klass 2 lång på svår`, `Win ${LATE_CAR_WINS[car]} long class 2 championships on hard`)
      : HARD_WIN_CARS.includes(car)
      ? t(`Vinn ${LATE_CAR_WINS[car]} mästerskap i klass 2 på svår`, `Win ${LATE_CAR_WINS[car]} class 2 championships on hard`)
      : t(`Vinn ${LATE_CAR_WINS[car]} mästerskap i klass 2 på medel`, `Win ${LATE_CAR_WINS[car]} class 2 championships on medium`)
    : FIRST_WIN_CARS.includes(car)
      ? t('Vinn ditt första mästerskap', 'Win your first championship')
      : tierOf(car) === 1
        ? t('Start', 'Start')
        : t(`Vinn de ${opening(2).length} första mästerskapen i klass 1`, `Win the first ${opening(2).length} class 1 championships`);

/** The dealer's cars grouped by what unlocks them, in the order a career gets there. */
export const unlockSteps = () => {
  const rank = (car: string) =>
    tierOf(car) * 100 +
    (LATE_CAR_WINS[car] ?? 0) * 2 +
    Number(HARD_WIN_CARS.includes(car) || FIRST_WIN_CARS.includes(car)) +
    Number(LONG_WIN_CARS.includes(car)) * 50;
  const steps = new Map<string, string[]>();
  for (const car of Object.keys(CAR_PRICES).sort((a, b) => rank(a) - rank(b))) {
    const goal = carUnlockHint(car);
    steps.set(goal, [...(steps.get(goal) ?? []), car]);
  }
  return [...steps].map(([goal, cars]) => ({ goal, cars }));
};

/**
 * Skogsrallyt is always open; after that the class must be unlocked and the class's earlier championships won.
 * The long ones come after every ordinary championship in the list, so a long one needs its whole class won, on any difficulty.
 */
export const championshipUnlocked = (career: CareerState, def: ChampionshipDef) =>
  devUnlock ||
  (tierUnlocked(career, def.tier) && (def.unlockedBy
      ? unlockersOf(def).every((c) => hasWon(career, c))
      : earlierInTier(def).every((c) => hasWon(career, c))));

/** What a win opened: the championships (ids) and the dealer's cars that are unlocked in `after` but were not in `before`. */
export interface Unlocks {
  championships: string[];
  cars: string[];
}
export const newUnlocks = (before: CareerState, after: CareerState): Unlocks => ({
  championships: CHAMPIONSHIPS.filter((c) => championshipUnlocked(after, c) && !championshipUnlocked(before, c)).map((c) => c.id),
  cars: Object.keys(CAR_PRICES).filter((car) => carUnlocked(after, car) && !carUnlocked(before, car)),
});

/**
 * What unlocks the championship, for the menu: only the last unwon one before it, the earlier ones follow from it.
 * The class's first championship has none before it in the class; there it is the championships that unlock the class.
 */
export const unlockHint = (career: CareerState, def: ChampionshipDef) => {
  if (def.unlockedBy)
    return `${t('vinn', 'win')} ${unlockersOf(def)
      .filter((c) => !hasWon(career, c))
      .map((c) => tn(c.name))
      .join(t(' och ', ' and '))}`;
  const name = [...opening(def.tier), ...earlierInTier(def)].filter((c) => !hasWon(career, c)).at(-1)!.name;
  return `${t('vinn', 'win')} ${tn(name)}`;
};

/** How many times the championship is finished and won, and the best total time; what the career lacks is counted from the history. */
export const finishedCount = (career: CareerState, def: ChampionshipDef): NonNullable<CareerState['finished']>[string] => {
  const runs = career.history?.filter((e) => e.kind === 'championship' && e.name === def.name) ?? [];
  const best = runs.filter((e) => e.time !== undefined).sort((a, b) => a.time! - b.time!)[0];
  // Counts saved before the best time was kept take it from the history.
  return { driven: runs.length, won: runs.filter((e) => e.place === 1).length, best: best?.time, car: best?.car, ...career.finished?.[def.id] };
};

/** The career with one more finish of the championship, in `place` with total time `time` in `car`. */
export const withFinish = (career: CareerState, def: ChampionshipDef, place: number, time: number, car: string): CareerState => {
  const n = finishedCount(career, def);
  const best = n.best !== undefined && n.best <= time ? { best: n.best, car: n.car } : { best: time, car };
  return { ...career, finished: { ...career.finished, [def.id]: { driven: n.driven + 1, won: n.won + (place === 1 ? 1 : 0), ...best } } };
};

/** The career with the championship won on the difficulty; `won` keeps any-difficulty wins for unlocking. */
export const withWin = (career: CareerState, def: ChampionshipDef, difficulty: Difficulty = 'easy'): CareerState => {
  if (hasWon(career, def, difficulty) && career.won?.includes(def.id)) return career;
  const on = DIFFICULTIES.filter((d) => d === difficulty || hasWon(career, def, d));
  return { ...career, won: career.won?.includes(def.id) ? career.won : [...(career.won ?? []), def.id], wonOn: { ...career.wonOn, [def.id]: on } };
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
  /** Names of the model parts that have come off. Missing in progress saved before they were kept. */
  lost?: string[];
  /** The hits that dented the body (CarMesh.hitLog), to draw the same dents again. Missing in progress saved before they were kept. */
  hits?: number[][];
}

export interface ChampionshipProgress {
  id: string;
  /** The car's name (CarParams.name). */
  car: string;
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
}

/** The field's pace per difficulty, as a factor on the championship's base pace (lower = faster). */
export const DIFFICULTY_PACE = { easy: 1, medium: 0.97, hard: 0.94 } as const;
export type Difficulty = keyof typeof DIFFICULTY_PACE;
export const DIFFICULTIES = Object.keys(DIFFICULTY_PACE) as Difficulty[];
/** Medal money per difficulty: harder fields pay more, easier less (Skogsrallyt: 20 500 / 27 000 / 34 000). */
const DIFFICULTY_PRIZE: Record<Difficulty, number> = { easy: 0.75, medium: 1, hard: 1.25 };
/** The difficulty the championship was started with; progress saved before it counts as easy. */
export const difficultyOf = (p: ChampionshipProgress) =>
  DIFFICULTIES.find((k) => DIFFICULTY_PACE[k] === (p.difficulty ?? 1))!;

/** Prize money per kilometre and position: considerably more than for single stages. */
const CHAMPIONSHIP_MEDALS = [
  { name: 'guld', prize: 1500 },
  { name: 'silver', prize: 1000 },
  { name: 'brons', prize: 625 },
] as const;
const CHAMPIONSHIP_FINISH_PRIZE = 1000;
/** Medal money for a championship already won on the difficulty: the first win on each difficulty pays in full, so repeating it is no shortcut to money. */
export const REPEAT_PRIZE = 0.4;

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
export const championshipMedals = (def: ChampionshipDef, difficulty: Difficulty, won = false) =>
  CHAMPIONSHIP_MEDALS.map((m) => ({
    name: m.name,
    prize: Math.round((m.prize * prizeKm(def) * DIFFICULTY_PRIZE[difficulty] * (won ? REPEAT_PRIZE : 1)) / 500) * 500 * TIER_PRIZE[def.tier],
  }));

export const championshipById = (id: string) => CHAMPIONSHIPS.find((c) => c.id === id) ?? null;

/** The prize money by championship position (1 = win); `won` if already won on this difficulty. */
export function championshipPrize(def: ChampionshipDef, place: number, difficulty: Difficulty, won = false): { medal: string | null; prize: number } {
  const medal = championshipMedals(def, difficulty, won)[place - 1];
  return medal ? { medal: medal.name, prize: medal.prize } : { medal: null, prize: CHAMPIONSHIP_FINISH_PRIZE * TIER_PRIZE[def.tier] };
}

/** How often rain, snowfall, thaw or fog on one stage hangs on to the next, if that stage's season allows it. */
const WEATHER_CARRY = 0.4;

/**
 * The weather on the stage to drive next; the same seed gives the same weather after a reload.
 * Each stage rolls its own, but the previous stage's weather sometimes stays on; in all, about as many
 * stages are wet as rollWeather gives (one in five in summer).
 */
export function legWeather(p: ChampionshipProgress, leg = p.leg): Weather {
  const def = championshipById(p.id)!;
  const stage = stageByName(def.legs[leg]!);
  if (!stage) return 'clear';
  const r = rng(mix((p.seed ?? 0) + 31 * (leg + 1)));
  // The own roll is drier by as much as the carry-over adds, so about as many stages are wet as on a single stage.
  const own = rollWeather(stage, r() / (1 - WEATHER_CARRY));
  const before = leg > 0 ? legWeather(p, leg - 1) : 'clear';
  const fits = stage.winter ? before !== 'rain' : before !== 'snowfall' && before !== 'thaw';
  // Overcast is as dry as clear, so it must not hold back the next stage's own weather.
  return before !== 'clear' && before !== 'overcast' && fits && r() < WEATHER_CARRY ? before : own;
}

/** A new championship with a random field of rivals. */
export function newProgress(def: ChampionshipDef, car: string, seed: number, difficulty: Difficulty = 'easy'): ChampionshipProgress {
  const d = DIFFICULTY_PACE[difficulty];
  return { id: def.id, car, leg: 0, times: [], damage: null, seed, rivals: newRivals(seed, fieldPace(def) * d), difficulty: d };
}

/**
 * The rivals' times on the stage the player just drove in `time`. Progress saved before
 * the rivals gets a field whose earlier stages are raced afterwards.
 */
export function raceRivals(p: ChampionshipProgress, time: number): ChampionshipProgress {
  const def = championshipById(p.id)!;
  const seed = p.seed ?? p.times.length * 1000 + Math.round(time * 100);
  const pace = fieldPace(def) * (p.difficulty ?? 1);
  let rivals = p.rivals ?? newRivals(seed, pace);
  const times = [...p.times, time];
  const slowdown = legSlowdown({ ...p, seed });
  for (let leg = p.rivals ? p.leg : 0; leg <= p.leg; leg++) rivals = raceLeg(rivals, def.legs, leg, times.slice(0, leg + 1), seed, slowdown, pace - 0.015);
  return { ...p, seed, rivals };
}

/** How much the weather slows the field on each stage. */
const legSlowdown = (p: ChampionshipProgress) => championshipById(p.id)!.legs.map((_, i) => WEATHER_SLOWDOWN[legWeather(p, i)]);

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
  const raced = raceLeg(p.rivals, def.legs, p.leg, p.times, p.seed, legSlowdown(p));
  const order = startOrder(p);
  return order.slice(0, order.indexOf('Du')).map((name) => ({ name, time: raced.find((v) => v.name === name)!.times[p.leg]! }));
}

export type RepairPart = 'body' | 'wheels' | 'engine' | 'lamps';

/** What it costs to repair each part: body, wheels, engine and headlights. Rounded to 50 kr. */
export function partCosts(d: CarDamage): Record<RepairPart, number> {
  const round = (kr: number) => Math.round(kr / 50) * 50;
  return {
    body: round((d.body.front + d.body.rear + d.body.left + d.body.right + d.body.roof) * 1500),
    wheels: round(d.wheels.reduce((a, b) => a + b, 0) * 800),
    engine: round((1 - d.powerFactor) * 4000),
    lamps: round((d.lamps ?? []).reduce((a, b) => a + b, 0) * 600),
  };
}

/** What it costs to repair everything. */
export function repairCost(d: CarDamage): number {
  const c = partCosts(d);
  return c.body + c.wheels + c.engine + c.lamps;
}

/** The damage after one part is repaired; the rest is as before. */
export function repairPart(d: CarDamage, part: RepairPart): CarDamage {
  // The headlights are a repair of their own: a lost one stays lost.
  if (part === 'body') return { ...d, body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, lost: d.lost?.filter((name) => name.startsWith('headlight')), hits: [] };
  if (part === 'wheels') return { ...d, wheels: d.wheels.map(() => 0) };
  if (part === 'engine') return { ...d, powerFactor: 1 };
  return { ...d, lamps: [0, 0], lost: d.lost?.filter((name) => !name.startsWith('headlight')) };
}

/** The progress after a stage driven. With `repaired` the car leaves service intact. */
export function afterLeg(p: ChampionshipProgress, time: number, damage: CarDamage, repaired: boolean): ChampionshipProgress {
  return { ...p, leg: p.leg + 1, times: [...p.times, time], damage: repaired ? null : damage };
}

export function isProgress(value: unknown): value is ChampionshipProgress {
  const p = value as ChampionshipProgress;
  if (typeof p !== 'object' || p === null || typeof p.id !== 'string' || typeof p.car !== 'string') return false;
  const def = championshipById(p.id);
  if (!def || !Number.isInteger(p.leg) || p.leg < 0 || p.leg >= def.legs.length) return false;
  if (!Array.isArray(p.times) || p.times.length !== p.leg || !p.times.every((t) => Number.isFinite(t) && t > 0)) return false;
  if (p.rivals !== undefined && !(Array.isArray(p.rivals) && p.rivals.every((v) => isRival(v) && v.times.length === p.leg))) return false;
  if (p.seed !== undefined && !Number.isFinite(p.seed)) return false;
  if (p.difficulty !== undefined && !Object.values(DIFFICULTY_PACE).includes(p.difficulty as never)) return false;
  if (p.repairs !== undefined && !(Number.isInteger(p.repairs) && p.repairs >= 0)) return false;
  if (p.scuffed !== undefined && typeof p.scuffed !== 'boolean') return false;
  if (p.damage === null) return true;
  const d = p.damage;
  const parts = d && d.body ? [d.body.front, d.body.rear, d.body.left, d.body.right, d.body.roof] : [];
  const lamps = d.lamps === undefined ? [] : Array.isArray(d.lamps) && d.lamps.length === 2 ? d.lamps : [NaN];
  if (d.lost !== undefined && !(Array.isArray(d.lost) && d.lost.every((name) => typeof name === 'string'))) return false;
  if (d.hits !== undefined && !(Array.isArray(d.hits) && d.hits.every((h) => Array.isArray(h) && h.length === 8 && h.every(Number.isFinite)))) return false;
  return parts.length === 5 && [...parts, ...(Array.isArray(d.wheels) ? d.wheels : [NaN]), d.powerFactor, ...lamps].every((x) => Number.isFinite(x) && x >= 0 && x <= 1);
}
