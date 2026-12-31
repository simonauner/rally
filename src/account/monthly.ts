/** The monthly board is read-only. The account and the clock come from the server. */
import { isDriverName, isRunTime, weekEnd, weekOf } from './protocol';

export const MONTH_TOP = 10;
/** The first full month after the weekly challenge launched. */
export const FIRST_MONTH = '2026-12';
export const monthId = (at: number) => new Date(at).toISOString().slice(0, 7);
/** A round that runs through New Year still belongs to the month of its Monday. */
export const latestMonth = (at: number) => monthId(weekEnd(weekOf(at) - 1));
export const monthStart = (month: string) => Date.parse(month + '-01T00:00:00Z');
export const validMonth = (id: unknown): id is string =>
  typeof id === 'string' && /^\d{4}-(0[1-9]|1[012])$/.test(id) && id >= FIRST_MONTH;

export interface MonthlyEntry {
  name: string;
  place: number;
  points: number;
  rounds: ({ place: number; points: number; time: number } | null)[];
  dropped?: number;
}
export interface MonthlyResponse {
  version: 1;
  month: string;
  at: number;
  final: boolean;
  count: number;
  top: MonthlyEntry[];
  you: MonthlyEntry | null;
  /** Zero-based index among the leaders, including when names and times match. */
  index: number;
  /** A permanent trophy on this account. The same receipt is returned on every read. */
  trophy: { id: string; place: number } | null;
}

const place = (n: number) => Number.isSafeInteger(n) && n > 0;
const points = (n: number) => Number.isInteger(n) && n >= 0 && n <= 75;
function entry(e: MonthlyEntry) {
  return !!e && isDriverName(e.name) && place(e.place) && points(e.points) &&
    Array.isArray(e.rounds) && e.rounds.length <= 4 &&
    e.rounds.every(r => r === null || (r && place(r.place) && points(r.points) && isRunTime(r.time))) &&
    (e.dropped === undefined || (Number.isInteger(e.dropped) && e.dropped >= 0 && e.dropped < 4));
}

/** Both old servers and a damaged local cache must fail closed. */
export function isMonthly(value: unknown): value is MonthlyResponse {
  const b = value as MonthlyResponse;
  return !!b && b.version === 1 && validMonth(b.month) && Number.isSafeInteger(b.at) && b.at > 0 && b.at < 8.64e15 &&
    typeof b.final === 'boolean' && Number.isSafeInteger(b.count) && b.count >= 0 &&
    Array.isArray(b.top) && b.top.length <= MONTH_TOP && b.top.every(entry) &&
    Number.isInteger(b.index) && b.index >= -1 && b.index < b.top.length &&
    (b.you === null ? b.index === -1 : entry(b.you)) &&
    (b.trophy === null || (b.final && b.trophy?.id === 'monthly-v1-' + b.month &&
      b.trophy.place === b.you?.place && [1, 2, 3].includes(b.trophy.place)));
}
