/**
 * Account and sync: how the game and the sync server (sync/) talk. Shared by both, so plain
 * TypeScript without DOM only. The model comes from season-o-meter:
 *
 * The account is a secret of 128 random bits created in the browser. Every request sends it, over HTTPS. The server
 * stores the account under the SHA-256 of the secret and never stores the secret itself. Whoever has the secret
 * (or the recovery key, recoveryKey.ts) can read and write the account.
 */

import { isChallenge, type Challenge } from './challenge';
import { isInvitation, type Invitation } from './invitation';
import { isCupResults, type CupResults } from './cupResults';
import { isLogbook, type Logbook } from './logbook';
import { isRivalHistory, type RivalHistory } from './rivalHistory';

/** 128 random bits, base64url. Account ids have the same shape. */
const TOKEN = /^[A-Za-z0-9_-]{22}$/;

export const isSecret = (value: unknown): value is string => typeof value === 'string' && TOKEN.test(value);

export function toBase64Url(bytes: Uint8Array) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string) {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export const newSecret = () => toBase64Url(crypto.getRandomValues(new Uint8Array(16)));

/** The id the server stores the account under. */
export async function accountIdFor(secret: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return toBase64Url(new Uint8Array(hash).slice(0, 16));
}

/** A value and when it was set (ms since 1970). */
export type Stamped = [value: string, updatedAt: number];

export type AccountData = Record<string, Stamped>;

/**
 * POST /v1/sync with `Authorization: Bearer <secret>`: sends the device's data and gets
 * back everything changed on the server since `since`, the cursor from the previous sync. A large answer comes
 * in parts: with `more`, the rest is fetched by asking again from the new cursor.
 */
export type SyncRequest = { since: number; changes: AccountData };
export type SyncResponse = { cursor: number; changes: AccountData; more?: boolean };

/** The server refuses larger request bodies. */
export const MAX_BODY_BYTES = 8 * 1024 * 1024;

/**
 * Splits the device's data into parts that each fit in one request, since every stage's ghost together does not.
 * There is always at least one part, so a sync with nothing to send still fetches. The default leaves room for
 * what the length misses: the rest of the body and characters that take more than a byte.
 */
export function batches(data: AccountData, maxLength = MAX_BODY_BYTES * 0.75): AccountData[] {
  const parts: AccountData[] = [{}];
  let length = 0;
  for (const [key, stamped] of Object.entries(data)) {
    const added = JSON.stringify([key, stamped]).length;
    if (length && length + added > maxLength) {
      parts.push({});
      length = 0;
    }
    parts.at(-1)![key] = stamped;
    length += added;
  }
  return parts;
}

/** Best run on a stage in a car class. The ghost has the same shape as GhostData in physics/ghost.ts. */
export interface StageRecord {
  time: number;
  splits: number[];
  /** Missing in records saved before the ghost existed. */
  ghost?: { hz: number; frames: number[] };
  /** The stage version the record was set on. Missing in records from before stages were versioned. */
  version?: string;
  /** The car the record was set in. Missing in records from before it was kept. */
  car?: string;
  /**
   * The car as it was driven: its parts (Levels in career/career.ts) and the version of the class rules it was entered
   * under. Missing in records from before they were kept, and where the class is the model's own by rule.
   */
  parts?: Record<string, number>;
  rules?: number;
}

/** A 90 s run is about 90 kB; this is enough for roughly half an hour. */
export const MAX_VALUE_LENGTH = 2_000_000;
const MAX_SPLITS = 20;

/** Whether these could be parts with their settings. Whether they fit the car is the catalogue's (isRaceSpec in career/garage.ts). */
const isLevels = (v: unknown) => isRecord(v, 100, isId, (n) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 10);

export function isStageRecord(value: unknown): value is StageRecord {
  const r = value as StageRecord;
  if (typeof r !== 'object' || r === null) return false;
  if (!(Number.isFinite(r.time) && r.time > 0 && r.time < 3600)) return false;
  if (!Array.isArray(r.splits) || r.splits.length > MAX_SPLITS || !r.splits.every(Number.isFinite)) return false;
  if (r.version !== undefined && !(typeof r.version === 'string' && /^\d+\.\d+\.\d+$/.test(r.version))) return false;
  if (!str(r.car)) return false;
  if (r.parts !== undefined && !isLevels(r.parts)) return false;
  if (r.rules !== undefined && !(Number.isInteger(r.rules) && r.rules >= 0)) return false;
  if (r.ghost === undefined) return true;
  const g = r.ghost;
  return typeof g === 'object' && g !== null && Number.isFinite(g.hz) && g.hz > 0 && g.hz <= 240 && Array.isArray(g.frames) && g.frames.length % 7 === 0 && g.frames.every(Number.isFinite);
}

/**
 * The key for the best run on a stage in a car class (Tier in career/career.ts). The version epoch is included
 * (major and recordsSince, see StageDef), so records from different stage versions are never compared with each
 * other. Every class has its suffix (`:c1` to `:c4`): the keys from before the four classes, with none or `:2`, are dropped.
 */
export const recordKey = (stage: { name: string; version: string; recordsSince: string }, tier: 1 | 2 | 3 | 4) =>
  `best:${stage.name}:${stage.version.split('.')[0]}:${stage.recordsSince}:c${tier}`;

/** A whole special stage is named after its first and last part, with a dash between them. */
const RECORD_KEY = /^best:[\p{L}\p{N} _–-]{1,40}:\d{1,4}:\d{1,4}\.\d{1,4}\.\d{1,4}:c[1-4]$/u;

function parseRecord(value: string): StageRecord | null {
  if (value.length > MAX_VALUE_LENGTH) return null;
  try {
    const r: unknown = JSON.parse(value);
    return isStageRecord(r) ? r : null;
  } catch {
    return null;
  }
}

/** What is chosen of the car's look beyond its paint and rims, by place on the car (docs/garage/02.md). */
export interface Look {
  /** Place → the cosmetic worn there; it is one of the car's `cosmetics`. */
  items?: Record<string, string>;
  /** Place → colour (0xRRGGBB), e.g. of stripes. */
  colors?: Record<string, number>;
  /** Field → text (isText), e.g. a start number or a name. */
  texts?: Record<string, string>;
}

/** Fitted parts and their settings, as on a car or in a saved build. What is not here is the car's original. */
export interface Build {
  /** Place on the car → the part fitted there (Upgrade.slot and id in career/career.ts); an owned one. */
  fitted: Record<string, string>;
  /** Adjustable part → the index of its setting; missing = where it starts. Kept while the part is off the car. */
  settings?: Record<string, number>;
}

/** A car in the garage. */
export interface OwnedCar extends Build {
  metres?: number;
  /** The parts bought for the car, on it or not. A works car's own parts are never here. */
  owned: string[];
  /** Cosmetics bought for the car, worn or not, and those earned by its level that have been put on. */
  cosmetics?: string[];
  /** The paint, and the rims' colour earned by the car's level (0xRRGGBB; missing = the factory's). */
  paint?: number;
  rims?: number;
  /** Bought, or brought over (migrateCareer), since the road cars got the factory's paints (career/paints.ts). */
  factoryPaints?: boolean;
  /** A works car in the main sponsor's livery instead of its own (career/career.ts, mainOn). */
  sponsorLivery?: boolean;
  look?: Look;
  /** Saved builds, by name. */
  builds?: (Build & { name: string })[];
  /** The class the player wants the car to stay in; missing = no wish (career/classChoice.ts). */
  stayIn?: 1 | 2 | 3 | 4;
  /** The class the player knows the car is in; missing = the model's own. In a higher one, the garage tells once. */
  classSeen?: 1 | 2 | 3 | 4;
  /** What was on the car before a class suggestion was taken, to go back to. Beside the saved builds, so it takes none of their places. `gave`: what the suggestion put on. */
  previous?: Build & { gave?: Record<string, string> };
}

/** The career format. A format older games would misread or damage gets a new number, here and in CAREER_KEY. */
export const CAREER_VERSION = 5;

/** The career: money and garage. Shared with the server for validation. */
export interface CareerState {
  version: typeof CAREER_VERSION;
  money: number;
  /** Owned cars by the car's name. */
  garage: Record<string, OwnedCar>;
  /** What the player is still to be told once about the career (career/menus.ts), e.g. what a migration changed. */
  notices?: string[];
  /** The day (YYYY-MM-DD, local time) the daily bonus was last collected. */
  bonusDay?: string;
  /** What the player has done, oldest first: runs, championships and purchases. Missing in careers from before the history. */
  history?: HistoryEntry[];
  /** The difficulties each championship is won on in each class (resultKey, 'skogsrallyt:2' → easy/medium/hard); unlocks championships and classes. */
  wonOn?: Record<string, ('easy' | 'medium' | 'hard')[]>;
  /** Elite uses independent event:class keys to preserve the three-value wonOn format. */
  eliteWins?: string[];
  /** Per championship and class (resultKey): how many times it is finished and won, and the best total time (s) with its car. */
  finished?: Record<string, { driven: number; won: number; best?: number; car?: string }>;
  /** The name on the weekly challenge's leaderboard. */
  driver?: string;
  /** The last week whose weekly challenge result has been paid out (weekOf). */
  weeklyPaid?: number;
  /**
   * What each car has driven (the car's name → its stats), counted from runs finished in the career, the weekly
   * challenge and Party. The car's level follows from it (carLevel in career/levels.ts). Missing in careers from
   * before it was kept, which get it from the history (statsFromHistory in career/achievements.ts).
   */
  cars?: Record<string, CarStats>;
  invitation?: Invitation;
  challenge?: Challenge;
  specialClaims?: string[];
  cupResults?: CupResults;
  /** Best classified Masters finish, then quickest time at that place. */
  masters?: { place: number; time: number; car: string; tier: number };
  logbooks?: Record<string, Logbook>;
  rivalHistory?: RivalHistory;
  /** Recent settled entries, to survive interruption between saving a career and clearing local progress. */
  settledAttempts?: string[];
  /** Unlocked achievements (Achievement.id in career/achievements.ts) → when (ms since 1970). */
  achievements?: Record<string, number>;
  /** Lifetime counters that are not per car (COUNTS in career/achievements.ts, e.g. weekly challenges taken part in). */
  counts?: Record<string, number>;
  /**
   * Sponsor deals (career/deals.ts): those signed, each with the championships finished by then and how many times it
   * is extended; the sponsors whose offers wait; how many wins have been drawn for, how many of the last in a row
   * brought nothing, and every sponsor that has called.
   */
  sponsors?: { deals: { name: string; since: number; level?: number }[]; offers?: string[]; wins?: number; dry?: number; called?: string[] };
}

/**
 * The career in format 4, from before parts could be owned without being fitted. `upgrades` is part → 1 when bought,
 * or for an adjustable part the chosen setting's index + 1: never a number of steps bought, except for the oldest
 * parts (OLD_UPGRADES in career/career.ts). `livery` is from when liveries were sold (true or false = bought).
 */
export interface OldCareerState extends Omit<CareerState, 'version' | 'garage' | 'notices'> {
  garage: Record<string, { metres?: number; upgrades: Record<string, number>; paint?: number; rims?: number; livery?: boolean; sponsorLivery?: boolean }>;
}

/** A car's lifetime stats. Only finished runs count; `m` is the stage's length, not what the car actually drove. */
export interface CarStats {
  /** Metres driven. */
  m: number;
  /** Stages finished, with gold, silver and bronze times, and without new damage. */
  stages: number;
  gold: number;
  silver: number;
  bronze: number;
  clean: number;
  /** Championships finished and won. */
  champs: number;
  wins: number;
}

/** One row in the history. `amount` is prize money (positive) or what the purchase cost (negative). */
export interface HistoryEntry {
  kind: 'stage' | 'championship' | 'upgrade' | 'car';
  /** When it happened (ms since 1970). */
  at: number;
  /** The stage, championship, part or car. */
  name: string;
  /** The car that was driven or upgraded. */
  car?: string;
  /** Position in the championship, and out of how many. */
  place?: number;
  of?: number;
  /** The medal on a single stage, or null without a medal. */
  medal?: string | null;
  /** The stage time or the total championship time (s). */
  time?: number;
  /** The difficulty a championship was driven on (missing on rows from before it was logged). */
  difficulty?: 'easy' | 'medium' | 'hard';
  /** Older clients can still display the row without knowing this difficulty. */
  elite?: true;
  /** The class it was driven in. Missing on rows from before cars could change class, meaning the model's own (tierOf). */
  tier?: 1 | 2 | 3 | 4;
  amount: number;
}

export const MAX_HISTORY = 200;
/** A short name in the career. The menus put these in HTML, and a restored account's career may be someone else's, so no '<'. */
const str = (v: unknown, optional = true) => (v === undefined ? optional : typeof v === 'string' && v.length > 0 && v.length <= 40 && !v.includes('<'));
const num = (v: unknown) => v === undefined || (typeof v === 'number' && Number.isFinite(v));
const count = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_COUNT;
const isTier = (v: unknown) => v === undefined || [1, 2, 3, 4].includes(v as number);
/** A record of at most `max` entries whose keys pass `key` and values pass `value`. */
const isRecord = (v: unknown, max: number, key: (k: string) => boolean, value: (x: unknown) => boolean) =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length <= max && Object.entries(v).every(([k, x]) => key(k) && value(x));
const CAR_STATS = ['m', 'stages', 'gold', 'silver', 'bronze', 'clean', 'champs', 'wins'] as const;
const isCarStats = (v: unknown) => typeof v === 'object' && v !== null && CAR_STATS.every((k) => count((v as CarStats)[k]));
function isSponsors(v: unknown): boolean {
  const s = v as NonNullable<CareerState['sponsors']>;
  return (
    typeof s === 'object' &&
    s !== null &&
    Array.isArray(s.deals) &&
    s.deals.length <= 20 &&
    s.deals.every((d) => typeof d === 'object' && d !== null && str(d.name, false) && count(d.since) && (d.level === undefined || (count(d.level) && d.level <= 2))) &&
    [s.wins, s.dry].every((n) => n === undefined || count(n)) &&
    [s.offers, s.called].every((list) => list === undefined || (Array.isArray(list) && list.length <= 50 && list.every((n) => str(n, false))))
  );
}
/** The id of an achievement, a counter, a part, a cosmetic or a place on the car. */
const ID = /^[a-z0-9-]{1,30}$/;

function isHistoryEntry(value: unknown): value is HistoryEntry {
  const e = value as HistoryEntry;
  return (
    typeof e === 'object' &&
    e !== null &&
    ['stage', 'championship', 'upgrade', 'car'].includes(e.kind) &&
    Number.isInteger(e.at) &&
    e.at >= 0 &&
    str(e.name, false) &&
    str(e.car) &&
    (e.medal === null || str(e.medal)) &&
    [e.place, e.of, e.time].every(num) &&
    (e.difficulty === undefined || ['easy', 'medium', 'hard'].includes(e.difficulty)) &&
    (e.elite === undefined || (e.elite === true && e.kind === 'championship' && e.difficulty === undefined)) &&
    isTier(e.tier) &&
    Number.isInteger(e.amount) &&
    Math.abs(e.amount) <= MAX_MONEY
  );
}

/**
 * The career has a key per format, so a game that only knows the older one can neither read nor overwrite the newer.
 * The four classes started every career over at -4: the account's career from before is dropped.
 */
export const CAREER_KEY = `career-${CAREER_VERSION}`;
/** Format 4, which games not yet reloaded still write. Read only until the career is saved in the new format (career/store.ts). */
export const OLD_CAREER_KEY = 'career-4';
export const MAX_MONEY = 1e9;
/** The most any count may reach: 1e12 m is 2 500 times round the Earth. */
const MAX_COUNT = 1e12;
/** Championship results the career can hold, per class (resultKey); the game has 18 in four classes. */
const MAX_CHAMPIONSHIPS = 200;

/** The most saved builds per car. */
export const MAX_BUILDS = 6;
/** A text the player writes on the car or names a build with: letters in any script, digits, spaces and . _ ' ’ -. Never contains HTML. */
export const isText = (v: unknown): v is string => typeof v === 'string' && /^[\p{L}\p{M}\p{N} ._'’-]{1,24}$/u.test(v);
const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const isColor = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 0xffffff;
const isIdList = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(isId) && new Set(v).size === v.length;

/** Whether the parts are among `owned`, each in one place, and the settings plausible. Which part goes where is the catalogue's (levelsOf in career/career.ts). */
const isBuild = (b: Build, owned: string[]) =>
  isRecord(b.fitted, 100, isId, (id) => owned.includes(id as string)) &&
  new Set(Object.values(b.fitted)).size === Object.keys(b.fitted).length &&
  (b.settings === undefined || isRecord(b.settings, 100, isId, (n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 10));

function isLook(l: Look, cosmetics: string[]): boolean {
  return (
    typeof l === 'object' &&
    l !== null &&
    (l.items === undefined || isRecord(l.items, 40, isId, (id) => cosmetics.includes(id as string))) &&
    (l.colors === undefined || isRecord(l.colors, 40, isId, isColor)) &&
    (l.texts === undefined || isRecord(l.texts, 40, isId, isText))
  );
}

/** What a car has in both formats. */
const isCarBase = (car: Pick<OwnedCar, 'metres' | 'paint' | 'rims' | 'sponsorLivery'>) =>
  (car.metres === undefined || (Number.isSafeInteger(car.metres) && car.metres >= 0)) &&
  [car.paint, car.rims].every((c) => c === undefined || isColor(c)) &&
  (car.sponsorLivery === undefined || typeof car.sponsorLivery === 'boolean');

function isOwnedCar(car: OwnedCar): boolean {
  return (
    isCarBase(car) &&
    isIdList(car.owned, 200) &&
    isBuild(car, car.owned) &&
    (car.cosmetics === undefined || isIdList(car.cosmetics, 200)) &&
    (car.look === undefined || isLook(car.look, car.cosmetics ?? [])) &&
    (car.factoryPaints === undefined || typeof car.factoryPaints === 'boolean') &&
    isTier(car.stayIn) &&
    isTier(car.classSeen) &&
    (car.previous === undefined || (typeof car.previous === 'object' && car.previous !== null && isBuild(car.previous, car.owned) && (car.previous.gave === undefined || isRecord(car.previous.gave, 100, isId, isId)))) &&
    (car.builds === undefined ||
      (Array.isArray(car.builds) &&
        car.builds.length <= MAX_BUILDS &&
        car.builds.every((b) => typeof b === 'object' && b !== null && isText(b.name) && isBuild(b, car.owned)) &&
        new Set(car.builds.map((b) => b.name)).size === car.builds.length))
  );
}

const isOldCar = (car: OldCareerState['garage'][string]) =>
  isCarBase(car) &&
  typeof car.upgrades === 'object' &&
  car.upgrades !== null &&
  Object.entries(car.upgrades).every(([id, level]) => id.length <= 20 && Number.isInteger(level) && level >= 0 && level <= 10) &&
  (car.livery === undefined || typeof car.livery === 'boolean');

export const isCareerState = (value: unknown): value is CareerState => {
  const c = value as CareerState;
  return isCareer(value, isOwnedCar) && c.version === CAREER_VERSION && (c.notices === undefined || isIdList(c.notices, 20));
};
export const isOldCareerState = (value: unknown): value is OldCareerState => isCareer(value, isOldCar) && !('version' in value);

/** What the two formats have in common, with `isCar` for the cars. */
function isCareer<Car>(value: unknown, isCar: (car: Car) => boolean): value is object {
  const c = value as CareerState;
  if (typeof c !== 'object' || c === null) return false;
  if (!(Number.isInteger(c.money) && c.money >= 0 && c.money <= MAX_MONEY)) return false;
  if (c.bonusDay !== undefined && !(typeof c.bonusDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.bonusDay))) return false;
  if (c.eliteWins !== undefined && (!Array.isArray(c.eliteWins) || c.eliteWins.length > MAX_CHAMPIONSHIPS ||
    new Set(c.eliteWins).size !== c.eliteWins.length ||
    !c.eliteWins.every(key => typeof key === 'string' && /^[a-z0-9-]{1,38}:[1-4]$/.test(key)))) return false;
  if (c.history !== undefined && !(Array.isArray(c.history) && c.history.length <= MAX_HISTORY && c.history.every(isHistoryEntry))) return false;
  if (
    c.wonOn !== undefined &&
    !(
      typeof c.wonOn === 'object' &&
      c.wonOn !== null &&
      Object.keys(c.wonOn).length <= MAX_CHAMPIONSHIPS &&
      Object.entries(c.wonOn).every(([id, on]) => str(id, false) && Array.isArray(on) && on.length <= 3 && on.every((d) => ['easy', 'medium', 'hard'].includes(d)))
    )
  )
    return false;
  if (
    c.finished !== undefined &&
    !(
      typeof c.finished === 'object' &&
      c.finished !== null &&
      Object.keys(c.finished).length <= MAX_CHAMPIONSHIPS &&
      Object.entries(c.finished).every(([id, n]) => str(id, false) && typeof n === 'object' && n !== null && Number.isInteger(n.driven) && Number.isInteger(n.won) && n.won >= 0 && n.won <= n.driven && (n.best === undefined || (Number.isFinite(n.best) && n.best > 0)) && str(n.car))
    )
  )
    return false;
  if (c.driver !== undefined && !isDriverName(c.driver)) return false;
  if (c.weeklyPaid !== undefined && !(Number.isInteger(c.weeklyPaid) && c.weeklyPaid >= 0)) return false;
  if (c.challenge !== undefined && !isChallenge(c.challenge)) return false;
  if (c.invitation !== undefined && !isInvitation(c.invitation)) return false;
  if (c.masters !== undefined) {
    const m = c.masters;
    if (!m || typeof m !== 'object' || Object.keys(m).length !== 4 || !str(m.car, false) ||
      !Number.isInteger(m.place) || m.place < 1 || m.place > 8 || !Number.isFinite(m.time) || m.time <= 0 ||
      ![1, 2, 3, 4].includes(m.tier)) return false;
  }
  if (c.cupResults !== undefined && !isCupResults(c.cupResults)) return false;
  if (c.specialClaims !== undefined && (!Array.isArray(c.specialClaims) || c.specialClaims.length > 100 ||
    new Set(c.specialClaims).size !== c.specialClaims.length ||
    !c.specialClaims.every(k => typeof k === 'string' && /^[a-z0-9-]{1,48}$/.test(k)))) return false;
  if (c.logbooks !== undefined && !isRecord(c.logbooks, 100, car => str(car, false), isLogbook)) return false;
  if (c.rivalHistory !== undefined && !isRivalHistory(c.rivalHistory)) return false;
  if (c.settledAttempts !== undefined && !(Array.isArray(c.settledAttempts) && c.settledAttempts.length <= 32 && c.settledAttempts.every(k => typeof k === 'string' && /^[a-z0-9-]{1,80}$/.test(k)))) return false;
  if (c.cars !== undefined && !isRecord(c.cars, 100, (car) => str(car, false), isCarStats)) return false;
  if (c.achievements !== undefined && !isRecord(c.achievements, 200, (id) => ID.test(id), (at) => Number.isInteger(at) && (at as number) >= 0)) return false;
  if (c.counts !== undefined && !isRecord(c.counts, 50, (id) => ID.test(id), count)) return false;
  if (c.sponsors !== undefined && !isSponsors(c.sponsors)) return false;
  if (typeof c.garage !== 'object' || c.garage === null) return false;
  const cars = Object.entries(c.garage);
  if (cars.length > 50) return false;
  return cars.every(([name, car]) => name.length > 0 && name.length <= 40 && typeof car === 'object' && car !== null && isCar(car as Car));
}

/** Every car with every part and all its builds takes about half of this. */
export const MAX_CAREER_LENGTH = 400_000;

function parseCareer<T>(value: string, valid: (v: unknown) => v is T, max: number): T | null {
  if (value.length > max) return null;
  try {
    const c: unknown = JSON.parse(value);
    return valid(c) ? c : null;
  } catch {
    return null;
  }
}

/** Parses the career from sanitized data. */
export const careerOf = (stamped: Stamped | undefined) => (stamped ? parseCareer(stamped[0], isCareerState, MAX_CAREER_LENGTH) : null);
/** Parses a career in the old format from sanitized data (OLD_CAREER_KEY). */
export const oldCareerOf = (stamped: Stamped | undefined) => (stamped ? parseCareer(stamped[0], isOldCareerState, 100_000) : null);
const isCareerKey = (key: string) => key === CAREER_KEY || key === OLD_CAREER_KEY;

/** Keeps only valid keys and values; the rest is silently dropped. */
export function sanitize(input: unknown): AccountData {
  const out: AccountData = {};
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return out;
  for (const [key, stamped] of Object.entries(input)) {
    if (!Array.isArray(stamped) || stamped.length !== 2) continue;
    const [value, updatedAt] = stamped as unknown[];
    if (typeof value !== 'string' || !Number.isInteger(updatedAt) || (updatedAt as number) < 0) continue;
    const clean: Stamped = [value, updatedAt as number];
    const valid = key === CAREER_KEY ? careerOf(clean) : key === OLD_CAREER_KEY ? oldCareerOf(clean) : RECORD_KEY.test(key) && parseRecord(value);
    if (!valid) continue;
    out[key] = clean;
  }
  return out;
}

/** Parses a record from sanitized data. */
export const recordOf = (stamped: Stamped | undefined) => (stamped ? parseRecord(stamped[0]) : null);

/**
 * Per key, the number that decides whether the server takes another value (see replaces): when the career was
 * changed, or a record's stage time. A device sends a key when its number differs from the server's.
 */
export type Marks = Record<string, number>;

/** The marks of sanitized data. */
export function marksOf(data: AccountData): Marks {
  return Object.fromEntries(Object.entries(data).map(([key, stamped]) => [key, isCareerKey(key) ? stamped[1] : recordOf(stamped)!.time]));
}

/**
 * Should `incoming` replace `existing` under `key`? For records the lowest time wins, regardless of
 * device or arrival order, so a record is never overwritten by a worse run.
 * For the career the latest change wins.
 * shortcut: the career is not merged field by field; if two devices play at the same time, the one
 * that saves last wins. Switch to per-field merging if that becomes a problem.
 */
export function replaces(key: string, incoming: Stamped, existing: Stamped | undefined): boolean {
  if (!existing) return true;
  if (isCareerKey(key)) return incoming[1] > existing[1];
  const a = recordOf(incoming);
  const b = recordOf(existing);
  if (!a) return false;
  return !b || a.time < b.time;
}

/** Weeks for the weekly challenge, Monday to Monday in UTC, numbered from the Monday 1970-01-05. */
const WEEK_ZERO = Date.UTC(1970, 0, 5);
const WEEK_MS = 7 * 86_400_000;
export const weekOf = (at = Date.now()) => Math.floor((at - WEEK_ZERO) / WEEK_MS);
/** When the week ends (ms since 1970). */
export const weekEnd = (week: number) => WEEK_ZERO + (week + 1) * WEEK_MS;

/** A name on the leaderboard: letters, digits, spaces and . _ -, starting with a letter or digit. Never contains HTML. */
export const isDriverName = (v: unknown): v is string => typeof v === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,15}$/u.test(v);
/** A plausible stage time in seconds. */
export const isRunTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 30 && v < 3600;

interface WeeklyEntry {
  name: string;
  time: number;
}
/**
 * POST /v1/weekly with `Authorization: Bearer <secret>`: reads the week's leaderboard, and with `time`, `name` and
 * `trace` (traceOf in career/weekly.ts) submits a run in the current week first, after checking it (checkRun).
 * Only the account's best time counts.
 */
export type WeeklyRequest = { week: number; time?: number; name?: string; trace?: number[] };
/** Why the server refused a run; sent as `error` with status 409, 422 or 429. */
export const WEEKLY_ERRORS = ['week-over', 'too-fast', 'bad-trace', 'too-often'] as const;
export type WeeklyError = (typeof WEEKLY_ERRORS)[number];
export type WeeklyResponse = { week: number; top: WeeklyEntry[]; count: number; you: { place: number; time: number } | null };

/** Is this a stage record's key (recordKey)? The leaderboards are kept under the same keys. */
export const isRecordKey = (v: unknown): v is string => typeof v === 'string' && RECORD_KEY.test(v);

/** A row on a stage's leaderboard: the driver's name, their best time, the car it was set in and when (ms since 1970). */
export interface BoardEntry {
  name: string;
  time: number;
  car: string;
  at: number;
}

/**
 * POST /v1/board with `Authorization: Bearer <secret>`: reads the leaderboard of a stage in a car class (`key` is the
 * record's key, recordKey), and with `run` first submits a run, which the server checks (checkBoardRun in
 * career/board.ts). Only the account's best time counts, and its ghost is kept with it.
 */
export type BoardRequest = { key: string; run?: BoardRun };
/**
 * A run for the leaderboard: the record with its ghost and car, and the name to show. `parts` is what was on the car: the
 * server works its class out from them, and a run without any (older games, cars as sold by rule) is one in the model's own class.
 */
export type BoardRun = { name: string; time: number; splits: number[]; car: string; ghost: { hz: number; frames: number[] }; parts?: Record<string, number>; rules?: number };
export type BoardResponse = { top: BoardEntry[]; count: number; you: { place: number; time: number } | null };
/** Why the server refused a run or a read; sent as `error` with status 400, 404, 422 or 429. */
export const BOARD_ERRORS = ['unknown-stage', 'bad-run', 'too-fast', 'bad-trace', 'too-often'] as const;
export type BoardError = (typeof BOARD_ERRORS)[number];

/**
 * POST /v1/board/ghost with `Authorization: Bearer <secret>`: a ghost from the leaderboard under `key`. With `ahead`,
 * the run just faster than the account's own (its time on the board, or `time` if it has none there); without, the
 * fastest. Null when there is none, e.g. `ahead` for the leader.
 */
export type GhostRequest = { key: string; ahead?: boolean; time?: number };
/** `parts` and `rules` as in StageRecord; the rules are the version the server checked the run by. */
export type BoardGhost = BoardEntry & { splits: number[]; ghost: { hz: number; frames: number[] }; parts?: Record<string, number>; rules?: number };

/** POST /v1/board/leads with `Authorization: Bearer <secret>`: the keys of the leaderboards the account leads. */
export type LeadsResponse = { leads: string[] };
