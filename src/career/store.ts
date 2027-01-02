/**
 * The career in the browser. The account (account/sync.ts) syncs it; the latest change wins.
 * A career that was never changed has timestamp 0, so a new device never overwrites the account's.
 */

import { CAREER_KEY, isCareerState, isOldCareerState, OLD_CAREER_KEY, type CareerState, type OldCareerState } from '../account/protocol';
import { devProfile } from '../dev';
import { currentCarName, migrateCareer, newCareer, TIERS, type Tier } from './career';
import { settledAttempt } from './logbook';
import { freezeRace } from './garage';
import { isProgress, type ChampionshipProgress, type Unlocks } from './championship';

/** Where a value is kept: a ready-made career on the dev server has keys of its own, beside the browser's own career. */
export function keyFor(key: string, profile: string | null) {
  return profile ? `${key}@${profile}` : key;
}

/** A key per format, like the account's (CAREER_KEY). The careers from before the four classes (-4) are left unread. */
export const careerStoreKey = `rally.${CAREER_KEY}`;
const KEY = keyFor(careerStoreKey, devProfile);
const OLD_KEY = keyFor(`rally.${OLD_CAREER_KEY}`, devProfile);

/** Local calendar preference, independent of the synced career and its timestamp. */
const CALENDAR_TIER = keyFor('rally.calendarTier', devProfile);

export function loadCalendarTier(): Tier {
  try {
    const saved = localStorage.getItem(CALENDAR_TIER);
    return TIERS.find(tier => String(tier) === saved) ?? 1;
  } catch {
    return 1;
  }
}

export function saveCalendarTier(tier: Tier) {
  try {
    localStorage.setItem(CALENDAR_TIER, String(tier));
  } catch {
    // The menu still remembers the class for this session.
  }
}

interface Stored {
  career: CareerState;
  /** When it was last changed here (ms), or 0 for a new career. */
  updatedAt: number;
  /** The career as saved in format 4, when nothing has been saved in the current one yet. `career` is then what it becomes. */
  old?: OldCareerState;
}

function read<T>(key: string, valid: (v: unknown) => v is T): { career: T; updatedAt: number } | null {
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? 'null') as { career: unknown; updatedAt: number } | null;
    return s && valid(s.career) && Number.isInteger(s.updatedAt) ? { career: s.career, updatedAt: s.updatedAt } : null;
  } catch {
    return null; // Broken data: start over.
  }
}

/**
 * The career here. One in format 4 is migrated each time it is read and left as it is until something changes the
 * career, which saves it in the current format; the old one then stays behind as it was before the migration.
 */
export function loadCareer(): Stored {
  const now = read(KEY, isCareerState);
  if (now) return { ...now, career: migrateCareer(now.career) };
  const old = read(OLD_KEY, isOldCareerState);
  if (old) return { career: migrateCareer(old.career), updatedAt: old.updatedAt, old: old.career };
  return { career: newCareer(), updatedAt: 0 };
}

const changes = new EventTarget();

/** Refresh an open dealer when a sync replaces this career here or in a different tab. */
export function watchCareer(refresh: () => void) {
  const stored = (event: StorageEvent) => {
    if (event.key === KEY || event.key === OLD_KEY || event.key === null) refresh();
  };
  changes.addEventListener('change', refresh);
  window.addEventListener('storage', stored);
  return () => {
    changes.removeEventListener('change', refresh);
    window.removeEventListener('storage', stored);
  };
}

/**
 * Saves a career changed on this device, or (with updatedAt) one that came from the account. A change is always newer
 * than what it changes: a career from a device whose clock is ahead would otherwise win over every change made here.
 */
export function saveCareer(career: CareerState, updatedAt = Math.max(Date.now(), loadCareer().updatedAt + 1)) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ career, updatedAt }));
    changes.dispatchEvent(new Event('change'));
  } catch {
    // Private mode or full storage: the change only lasts this session.
  }
}

/** Takes over an account's career in format 4, from before any of its devices saved one in the current format. */
export function saveOldCareer(career: OldCareerState, updatedAt: number) {
  try {
    localStorage.setItem(OLD_KEY, JSON.stringify({ career, updatedAt }));
    localStorage.removeItem(KEY);
    changes.dispatchEvent(new Event('change'));
  } catch {
    // Private mode or full storage: as in saveCareer.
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
    if (!isProgress(p)) return null;
    // A reload between the two writes at the finish must not bring a settled race back.
    if (settledAttempt(loadCareer().career, p)) {
      saveChampionship(null);
      return null;
    }
    const car = currentCarName(p.car);
    if (p.spec) return { ...p, car, spec: { ...p.spec, car } };
    // From before the car was frozen: it goes on in the model's own class, where its field was drawn, with the parts it has now.
    const spec = freezeRace(loadCareer().career, car);
    if (!spec) return { ...p, car };
    const frozen = { ...p, car, spec };
    saveChampionship(frozen);
    return frozen;
  } catch {
    return null;
  }
}

/** Whether the car is entered in a championship under way: nothing that changes how it drives can be done to it until that ends. */
export const isRacing = (car: string) => loadChampionship()?.car === car;

export function saveChampionship(p: ChampionshipProgress | null) {
  try {
    if (p) localStorage.setItem(CHAMPIONSHIP_KEY, JSON.stringify(p));
    else localStorage.removeItem(CHAMPIONSHIP_KEY);
  } catch {
    // Private mode: the championship cannot be continued after a reload.
  }
}

const START_KEY = keyFor('rally.startmoney', devProfile);

/** Whether the dealer is to hand out the starting money, true once per browser. Only for show: a new career has it from the start. */
export function takeStartMoney(): boolean {
  try {
    if (localStorage.getItem(START_KEY)) return false;
    localStorage.setItem(START_KEY, '1');
    return true;
  } catch {
    return false; // Private mode: the money is simply there.
  }
}

const UNLOCKS_KEY = keyFor('rally.unlocks', devProfile);

/** What the championship or factory test just won unlocked, kept for the career menu's notices on the other side of the page reload. */
export function saveUnlocks(u: Unlocks) {
  try {
    localStorage.setItem(UNLOCKS_KEY, JSON.stringify(u));
  } catch {
    // Private mode: no notices.
  }
}

const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const tiers = (v: unknown) => (Array.isArray(v) ? TIERS.filter((k) => v.includes(k)) : []);

/** The saved unlocks, once: they are removed as they are read. */
export function takeUnlocks(): Unlocks {
  try {
    const u = JSON.parse(localStorage.getItem(UNLOCKS_KEY) ?? 'null') as Partial<Unlocks> | null;
    localStorage.removeItem(UNLOCKS_KEY);
    return { championships: names(u?.championships), openedIn: tiers(u?.openedIn), tiers: tiers(u?.tiers), cars: names(u?.cars), rims: names(u?.rims) };
  } catch {
    return { championships: [], openedIn: [], tiers: [], cars: [] };
  }
}

/** What can have a Ny badge: championships, cars and achievements. */
type NewKind = 'championships' | 'cars' | 'achievements';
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
