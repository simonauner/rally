/** Per model, retained across sales. Event names use the same untranslated names as history. */
export interface Logbook {
  partial?: boolean;
  /** Older receipts did not distinguish parts from appearance purchases. */
  earlierUpgrades?: number;
  firstCar?: boolean;
  bought?: number;
  firstEvent?: string;
  firstWin?: string;
  firstWins: Record<string, string>;
  /** Separate from firstWins so older clients accept a new logbook. */
  firstElite?: Record<string, string>;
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

export function isLogbook(value: unknown): value is Logbook {
  const b = value as Logbook;
  return !!b && typeof b === 'object' &&
    [b.partial, b.firstCar].every(v => v === undefined || typeof v === 'boolean') &&
    (b.earlierUpgrades === undefined || count(b.earlierUpgrades)) &&
    (b.bought === undefined || (count(b.bought) && b.bought <= 8.64e15)) &&
    [b.firstEvent, b.firstWin].every(s => s === undefined || name(s)) &&
    !!b.firstWins && typeof b.firstWins === 'object' && !Array.isArray(b.firstWins) &&
    Object.entries(b.firstWins).every(([k, v]) => /^[1-4]-(easy|medium|hard)$/.test(k) && name(v)) &&
    (b.firstElite === undefined || (!!b.firstElite && typeof b.firstElite === 'object' && !Array.isArray(b.firstElite) &&
      Object.entries(b.firstElite).every(([k, v]) => /^[1-4]$/.test(k) && name(v)))) &&
    [b.streak, b.longest, b.retired, b.hp].every(count) && b.streak <= b.longest &&
    [b.closest, b.widest, b.comeback].every(m => m === undefined || (!!m && name(m.event) && Number.isFinite(m.value) && m.value >= 0)) &&
    !!b.costs && [b.costs.purchase, b.costs.parts, b.costs.service, b.costs.repairs, b.costs.cosmetics, b.costs.prizes, b.costs.saved].every(count);
}
