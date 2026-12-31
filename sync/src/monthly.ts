import { MONTH_TOP, monthStart, type MonthlyEntry, type MonthlyResponse } from '../../src/account/monthly';
import { monthCalendar, monthStandings } from '../../src/career/monthly';

/** Only the server sees these rows. Page by the primary key, independently of the public weekly top list. */
export type Run = { account: string; name: string; time: number };
export const PAGE_SIZE = 512;
type Page = (week: number, after: string, close: boolean) => Promise<Run[]>;
type Winner = { account: string; entry: MonthlyEntry };
type Summary = { count: number; leaders: Winner[] };
type Receipt = { entry: MonthlyEntry; trophy: MonthlyResponse['trophy'] };

/** A separate object per calendar month and scoring version, sharing the weekly namespace. */
export async function monthlyBoard(storage: DurableObjectStorage, month: string, account: string, at: number, page: Page): Promise<MonthlyResponse> {
  const { kv } = storage;
  const response = ({ count, leaders }: Summary, mine: Receipt | undefined, final: boolean): MonthlyResponse => ({
    version: 1, month, at, final, count, top: leaders.map(r => r.entry),
    index: leaders.findIndex(r => r.account === account), you: mine?.entry ?? null, trophy: mine?.trophy ?? null,
  });
  const archived = () => {
    const summary = kv.get<Summary>('final');
    return summary && response(summary, kv.get<Receipt>('driver:' + account), true);
  };
  const existing = archived();
  if (existing) return existing;
  const { rounds } = monthCalendar(monthStart(month));
  const names = new Map<string, string>();
  const weeks: Map<string, number>[] = [];
  for (const { week, start, end } of rounds) {
    if (start > at) break;
    const times = new Map<string, number>();
    let cursor = '';
    for (;;) {
      const runs = await page(week, cursor, end <= at);
      for (const run of runs) {
        times.set(run.account, run.time);
        // Chronological reads keep the latest submitted public name, even on a slower run.
        names.set(run.account, run.name);
      }
      if (runs.length < PAGE_SIZE) break;
      cursor = runs.at(-1)!.account;
    }
    weeks.push(times);
  }
  const scores = monthStandings(weeks);
  const leaders: Winner[] = [];
  const summary = { count: scores.length, leaders };
  const final = rounds[3]!.end <= at;
  let mine: Receipt | undefined;
  // No writes until every page has arrived. Another reader may have finished during the RPCs.
  return storage.transactionSync(() => {
    const finished = archived();
    if (finished) return finished;
    for (const score of scores) {
      if (!final && leaders.length >= MONTH_TOP && score.id !== account) continue;
      const entry: MonthlyEntry = {
        name: names.get(score.id)!, place: score.place, points: score.points,
        rounds: score.rounds.map(r => r ?? null), dropped: score.dropped,
      };
      if (leaders.length < MONTH_TOP) leaders.push({ account: score.id, entry });
      const receipt: Receipt = {
        entry, trophy: final && score.eligible ? { id: 'monthly-v1-' + month, place: score.place } : null,
      };
      if (score.id === account) mine = receipt;
      // The award is the receipt itself, outside the mutable career. No client acknowledgement or money transfer.
      if (final) kv.put('driver:' + score.id, receipt);
    }
    if (final) kv.put('final', summary);
    return response(summary, mine, final);
  });
}
