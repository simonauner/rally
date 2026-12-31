/** Wrangler test entry only. Production index.ts has no clock override or route to seed a board. */
import worker, { Weekly as ProductionWeekly } from '../sync/src/index';
import { monthlyBoard } from '../sync/src/monthly';
import { monthCalendar } from '../src/career/monthly';
import { accountIdFor } from '../src/account/protocol';
export { Account, Board, CustomStages, Leaders, Room } from '../sync/src/index';

export class Weekly extends ProductionWeekly {
  /** Exercise the real aggregate and durable transaction over four synthetic, already verified leaderboards. */
  async simulate(id, mode) {
    const five = mode === 'five';
    const { rounds } = monthCalendar(Date.UTC(2027, five ? 10 : 11, 1));
    const at = five ? Date.UTC(2027, 10, 30) : Date.UTC(2028, 0, 3) - (mode === 'live' ? 1 : 0);
    return monthlyBoard(this.ctx.storage, five ? '2027-11' : '2027-12', id, at, async (week, after, close) => {
      const i = rounds.findIndex(r => r.week === week);
      if (i < 0 || mode === 'archived' || (mode === 'fail' && i === 3)) throw new Error('Unavailable round');
      if (close !== (rounds[i].end <= at)) throw new Error('Bad closing boundary');
      // 512 other finishers make the winner appear on the second internal page.
      if (!after) return Array.from({ length: 512 }, (_, n) => ({
        account: 'other' + n, name: 'Other' + n, time: 160 + n,
      }));
      if (i === 2) return [];
      return [
        { account: id, name: i === 3 ? 'Renamed' : 'Earlier', time: 100 },
        { account: 'rival', name: 'Rival', time: 100 },
      ];
    });
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/test/month') return worker.fetch(request, env);
    const { mode } = await request.json();
    const obj = env.WEEKLY.get(env.WEEKLY.idFromName(mode === 'five' ? 'five' : 'fixture'));
    try {
      const result = await obj.simulate(await accountIdFor(request.headers.get('Authorization').slice(7)), mode);
      return Response.json(result);
    } catch {
      return Response.json({}, { status: 503 });
    }
  },
};
