/** Four-round calendar and ranking shared by the dev preview and the monthly server. */
import { weekEnd, weekOf } from '../account/protocol';

/** Select the month by a UTC instant. A fifth Monday belongs only to the weekly challenge. */
export function monthCalendar(at: number) {
  const d = new Date(at);
  const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const monday = weekOf(first - 1) + 1;
  const rounds = Array.from({ length: 4 }, (_, i) => ({
    week: monday + i, start: weekEnd(monday + i - 1), end: weekEnd(monday + i),
  }));
  const fifth = weekEnd(monday + 3);
  const next = new Date(fifth).getUTCMonth() === d.getUTCMonth() ? weekEnd(monday + 4) : fifth;
  return { rounds, next, weeklyOnly: next === fifth ? undefined : fifth };
}

export const MONTH_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] as const;

/** Each account's best verified time for a week, in seconds. */
type Times = ReadonlyMap<string, number>;
interface Finish {
  place: number;
  time: number;
  points: number;
}

function classify(times: Times) {
  const places = new Map<string, Finish>();
  let place = 0;
  let previous: number | undefined;
  for (const [id, time] of [...times].sort((a, b) => a[1] - b[1])) {
    // The weekly board counts only strictly faster times. Equal times take e.g. 1, 1, 3.
    if (time !== previous) place = places.size + 1;
    places.set(id, { time, place, points: MONTH_POINTS[place - 1] ?? 0 });
    previous = time;
  }
  return places;
}

/** Pass started weeks in order, including empty ones. Seal awards only after round four closes. Absent finishes are zero, future weeks have no column. */
export function monthStandings(weeks: readonly Times[]) {
  if (weeks.length > 4) throw new RangeError('A monthly cup has four rounds');
  const results = weeks.map(classify);
  const ids = new Set(weeks.flatMap(times => [...times.keys()]));
  const rows = [...ids].map(id => {
    const rounds = results.map(week => week.get(id));
    // Stable sort drops the latest finish if the worst places match.
    const best = rounds.flatMap((finish, i) => finish ? [{ ...finish, i }] : []).sort((a, b) => a.place - b.place);
    const kept = best.slice(0, 3);
    const points = kept.reduce((sum, finish) => sum + finish.points, 0);
    return { id, rounds, points, dropped: best[3]?.i, kept };
  });
  type Row = typeof rows[number];
  const compare = (a: Row, b: Row) => {
    if (a.points !== b.points) return b.points - a.points;
    for (let i = 0; i < 3; i++) {
      const left = a.kept[i]?.place ?? Infinity;
      const right = b.kept[i]?.place ?? Infinity;
      if (left !== right) return left - right;
    }
    return 0;
  };
  rows.sort(compare);
  let place = 0;
  return rows.map((row, i) => {
    if (!i || compare(rows[i - 1]!, row)) place = i + 1;
    const { kept, ...result } = row;
    return { ...result, place, eligible: weeks.length === 4 && place <= 3 && kept.length === 3 };
  });
}
