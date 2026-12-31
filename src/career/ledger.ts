import type { Logbook } from '../account/logbook';
import { MAX_HISTORY, type CareerState, type HistoryEntry } from '../account/protocol';

function emptyBook(): Logbook {
  return { firstWins: {}, streak: 0, longest: 0, retired: 0, hp: 0,
    costs: { purchase: 0, parts: 0, service: 0, repairs: 0, cosmetics: 0, prizes: 0, saved: 0 } };
}

/** Older rows cannot establish retirements, margins, discounts or the difference between parts and cosmetics. */
export function bookOf(c: CareerState, car: string): Logbook {
  const existing = c.logbooks?.[car];
  if (existing) return existing;
  const book = emptyBook();
  book.partial = true;
  const rows = c.history ?? [];
  const first = rows.find(e => e.kind === 'car');
  if (rows.length < MAX_HISTORY && first?.name === car && first.amount < 0) book.firstCar = true;
  for (const e of rows) {
    if (e.kind === 'car' && e.name === car && e.amount <= 0) {
      if (e.at <= 8.64e15) book.bought = e.at;
      book.costs.purchase += -e.amount;
    }
    if (e.car !== car || e.name === 'Veckans utmaning') continue;
    if (e.kind === 'stage' || e.kind === 'championship') {
      book.firstEvent ??= e.name;
      book.costs.prizes += Math.max(0, e.amount);
      if (e.place === 1) {
        book.firstWin ??= e.name;
        if (e.tier && e.elite) (book.firstElite ??= {})[e.tier] ??= e.name;
        if (e.tier && e.difficulty) book.firstWins[e.tier + '-' + e.difficulty] ??= e.name;
      }
    } else if (e.kind === 'upgrade' && e.amount < 0) {
      if (e.name === 'Service') book.costs.service -= e.amount;
      else if (e.name.startsWith('Lack: ')) book.costs.cosmetics -= e.amount;
      else book.earlierUpgrades = (book.earlierUpgrades ?? 0) - e.amount;
    }
  }
  return book;
}

export function withBook(c: CareerState, car: string, book: Logbook): CareerState {
  return { ...c, logbooks: { ...c.logbooks, [car]: book } };
}

/** Prices are already discounted. Discounts are shown separately and never subtracted twice. */
export function accountFor(c: CareerState, car: string, category: Exclude<keyof Logbook['costs'], 'saved' | 'prizes' | 'purchase'>, amount: number, saved = 0): CareerState {
  const b = bookOf(c, car);
  return withBook(c, car, { ...b, costs: { ...b.costs, [category]: b.costs[category] + amount, saved: b.costs.saved + saved } });
}

export function purchase(c: CareerState, car: string, price: number, at: number): CareerState {
  const firstCar = !Object.keys(c.garage).length && !c.logbooks && !c.history?.some(e => e.kind === 'car') && (c.history?.length ?? 0) < MAX_HISTORY;
  const previous = c.cars?.[car]?.champs || c.history?.some(e => e.kind === 'car' && e.name === car) || c.history?.length === MAX_HISTORY;
  const b = c.logbooks?.[car] ?? (previous ? bookOf(c, car) : emptyBook());
  return withBook(c, car, { ...b, ...(firstCar && { firstCar }), bought: at, costs: { ...b.costs, purchase: b.costs.purchase + price } });
}

export function prizeEntry(c: CareerState, e: Omit<HistoryEntry, 'at'>): CareerState {
  if (!e.car || e.name === 'Veckans utmaning' || (e.kind !== 'championship' && e.kind !== 'stage')) return c;
  const b = bookOf(c, e.car);
  const win = e.kind === 'championship' && e.place === 1;
  const firstElite = win && e.elite && e.tier && !b.firstElite?.[e.tier]
    ? { firstElite: { ...b.firstElite, [e.tier]: e.name } } : {};
  return withBook(c, e.car, { ...b, ...firstElite, firstEvent: b.firstEvent ?? e.name,
    ...(win && !b.firstWin && { firstWin: e.name }), costs: { ...b.costs, prizes: b.costs.prizes + Math.max(0, e.amount) } });
}
