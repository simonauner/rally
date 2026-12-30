import type { Look } from './protocol';

/** Appearance on the day, plus the mechanical parts frozen at entry. Never an inventory. */
export interface WinningBuild {
  event: string;
  parts: Record<string, number>;
  paint?: number;
  rims?: number;
  look?: Look;
  sponsorLivery?: boolean;
  sponsors: string[];
  wins: number;
  honours?: Honours;
}

export interface Honours {
  stars?: boolean;
  plaque?: boolean;
  badge?: boolean;
}

/** Per model, retained across sales. Event names use the same untranslated names as history. */
export interface Logbook {
  nickname?: string;
  honours?: Honours;
  victories?: Partial<Record<1 | 2 | 3 | 4, WinningBuild>>;
  partial?: boolean;
  /** Older receipts did not distinguish parts from appearance purchases. */
  earlierUpgrades?: number;
  firstCar?: boolean;
  bought?: number;
  firstEvent?: string;
  firstWin?: string;
  firstWins: Record<string, string>;
  streak: number;
  longest: number;
  retired: number;
  hp: number;
  closest?: RecordMark;
  widest?: RecordMark;
  comeback?: RecordMark;
  costs: Record<'purchase' | 'parts' | 'service' | 'repairs' | 'cosmetics' | 'prizes' | 'saved', number>;
}

interface RecordMark {
  event: string;
  value: number;
}

const name = (s: unknown) => typeof s === 'string' && s.length > 0 && s.length <= 40 && !s.includes('<');
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;

export function validHonours(h: Honours | undefined) {
  return h === undefined || (!!h && typeof h === 'object' && !Array.isArray(h) &&
    Object.entries(h).every(([key, enabled]) => ['stars', 'plaque', 'badge'].includes(key) && typeof enabled === 'boolean'));
}

export function isLogbook(value: unknown, text: (v: unknown) => boolean, validBuild: (v: WinningBuild) => boolean): value is Logbook {
  const b = value as Logbook;
  return !!b && typeof b === 'object' &&
    (b.nickname === undefined || (text(b.nickname) && !!b.nickname.trim())) && validHonours(b.honours) &&
    (b.victories === undefined || (!!b.victories && typeof b.victories === 'object' && !Array.isArray(b.victories) &&
      Object.entries(b.victories).every(([tier, build]) => /^[1-4]$/.test(tier) && validBuild(build)))) &&
    [b.partial, b.firstCar].every(v => v === undefined || typeof v === 'boolean') &&
    (b.earlierUpgrades === undefined || count(b.earlierUpgrades)) &&
    (b.bought === undefined || (count(b.bought) && b.bought <= 8.64e15)) &&
    [b.firstEvent, b.firstWin].every(s => s === undefined || name(s)) &&
    !!b.firstWins && typeof b.firstWins === 'object' && !Array.isArray(b.firstWins) &&
    Object.entries(b.firstWins).every(([k, v]) => /^[1-4]-(easy|medium|hard)$/.test(k) && name(v)) &&
    [b.streak, b.longest, b.retired, b.hp].every(count) && b.streak <= b.longest &&
    [b.closest, b.widest, b.comeback].every(m => m === undefined || (!!m && name(m.event) && Number.isFinite(m.value) && m.value >= 0)) &&
    !!b.costs && [b.costs.purchase, b.costs.parts, b.costs.service, b.costs.repairs, b.costs.cosmetics, b.costs.prizes, b.costs.saved].every(count);
}
