/**
 * The career in the browser. The account (account/sync.ts) syncs it; the latest change wins.
 * A career that was never changed has timestamp 0, so a new device never overwrites the account's.
 */

import { isCareerState, type CareerState } from '../account/protocol';
import { devProfile } from '../dev';
import { currentCarName, migrateCareer, newCareer, TIERS } from './career';
import { isProgress, type ChampionshipProgress, type Unlocks } from './championship';

/** Where a value is kept: a ready-made career on the dev server has keys of its own, beside the browser's own career. */
export function keyFor(key: string, profile: string | null) {
  return profile ? `${key}@${profile}` : key;
}

/** The four classes started every career over (-4); the ones from before are left unread. */
export const careerStoreKey = 'rally.career-4';
const KEY = keyFor(careerStoreKey, devProfile);

interface Stored {
  career: CareerState;
  /** When it was last changed here (ms), or 0 for a new career. */
  updatedAt: number;
}

export function loadCareer(): Stored {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null;
    if (s && isCareerState(s.career) && Number.isInteger(s.updatedAt)) return { ...s, career: migrateCareer(s.career) };
  } catch {
    // Broken data: start over.
  }
  return { career: newCareer(), updatedAt: 0 };
}

/**
 * Saves a career changed on this device, or (with updatedAt) one that came from the account. A change is always newer
 * than what it changes: a career from a device whose clock is ahead would otherwise win over every change made here.
 */
export function saveCareer(career: CareerState, updatedAt = Math.max(Date.now(), loadCareer().updatedAt + 1)) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ career, updatedAt }));
  } catch {
    // Private mode or full storage: the change only lasts this session.
  }
}

const CHAMPIONSHIP_KEY = keyFor('rally.championship-4', devProfile);

/**
 * The championship in progress. Only in this browser, since it lives for minutes, not days.
 * shortcut: not synced; switching device mid-championship starts it over.
 */
export function loadChampionship(): ChampionshipProgress | null {
  try {
    const p: unknown = JSON.parse(localStorage.getItem(CHAMPIONSHIP_KEY) ?? 'null');
    return isProgress(p) ? { ...p, car: currentCarName(p.car) } : null;
  } catch {
    return null;
  }
}

export function saveChampionship(p: ChampionshipProgress | null) {
  try {
    if (p) localStorage.setItem(CHAMPIONSHIP_KEY, JSON.stringify(p));
    else localStorage.removeItem(CHAMPIONSHIP_KEY);
  } catch {
    // Private mode: the championship cannot be continued after a reload.
  }
}

const UNLOCKS_KEY = keyFor('rally.unlocks', devProfile);

/** What the championship just won unlocked, kept for the career menu's notices on the other side of the page reload. */
export function saveUnlocks(u: Unlocks) {
  try {
    localStorage.setItem(UNLOCKS_KEY, JSON.stringify(u));
  } catch {
    // Private mode: no notices.
  }
}

const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** The saved unlocks, once: they are removed as they are read. */
export function takeUnlocks(): Unlocks {
  try {
    const u = JSON.parse(localStorage.getItem(UNLOCKS_KEY) ?? 'null') as Partial<Unlocks> | null;
    localStorage.removeItem(UNLOCKS_KEY);
    return { championships: names(u?.championships), tiers: Array.isArray(u?.tiers) ? u.tiers.filter((k) => TIERS.includes(k)) : [], cars: names(u?.cars) };
  } catch {
    return { championships: [], tiers: [], cars: [] };
  }
}

/** What can have a Ny badge: championships, cars and achievements. */
type NewKind = keyof Unlocks | 'achievements';
const newKey = (kind: NewKind) => keyFor(`rally.new.${kind}`, devProfile);

/** The championships (ids, only those not open in any class before), cars or achievements (ids) unlocked but not looked at yet, which have a Ny badge in the menus. Only in this browser, not synced. */
export function loadNew(kind: NewKind): string[] {
  try {
    return names(JSON.parse(localStorage.getItem(newKey(kind)) ?? '[]'));
  } catch {
    return [];
  }
}

export function saveNew(kind: NewKind, ids: string[]) {
  try {
    localStorage.setItem(newKey(kind), JSON.stringify(ids));
  } catch {
    // Private mode: no badges.
  }
}
