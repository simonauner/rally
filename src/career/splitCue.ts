import type { StageRecord } from '../account/protocol';
import { t } from '../i18n';
import { NoteCaller, type PaceNote } from '../physics/pacenotes';
import type { StageTimer } from '../physics/timing';
import { WEATHER_SLOWDOWN, type Weather } from '../physics/weather';
import { STAGE_TARGETS } from './career';
import { championshipById, type ChampionshipProgress } from './championship';
import { gapSeconds } from './drama';
import { stagePace } from './rivals';

type RecordPace = Pick<StageRecord, 'splits' | 'time'>;

/** The road timing board and the overall estimate must use the same split distances. */
export function splitFraction(best: RecordPace | null, i: number, count: number) {
  if (best && best.splits.length === count && best.splits.every((s, j) => s > (best.splits[j - 1] ?? 0) && s < best.time))
    return best.splits[i]! / best.time;
  return (i + 1) / (count + 1); // StageTimer places its splits at equal distances.
}

interface Boundary {
  lead: number;
  podium: number;
  second: number;
}

/**
 * Stage seconds the player can take to tie the fastest or third-fastest rival overall.
 * Include the gap at the start (index 0). The existing road board knows earlier starters'
 * stage totals. Project later starters from pace alone, never drawing their future errors.
 */
export function splitTargets(p: ChampionshipProgress, weather: Weather, field: { name: string; time: number }[], best: RecordPace | null, count: number) {
  // A provisional total cannot predict who will collect a final-stage bonus.
  if (p.rules?.scoring === 'power') return;
  const legs = championshipById(p.id)?.legs;
  if (!legs || p.leg !== legs.length - 1 || !p.rivals?.length || !count) return;
  const stage = legs[p.leg]!;
  const gold = STAGE_TARGETS[stage]?.[0];
  if (!gold) return;
  const sum = (times: number[]) => times.reduce((a, b) => a + b, 0);
  const own = sum(p.times);
  const forecast = p.rivals.map(r => ({
    gap: sum(r.times) - own,
    time: field.find(f => f.name === r.name)?.time ?? stagePace(r, stage) * gold * WEATHER_SLOWDOWN[weather],
  }));
  return Array.from({ length: count + 1 }, (_, i): Boundary => {
    const fraction = i ? splitFraction(best, i - 1, count) : 0;
    const times = forecast.map(f => f.gap + f.time * fraction).sort((a, b) => a - b);
    return { lead: times[0]!, second: times[1] ?? Infinity, podium: times[2] ?? times[0]! };
  });
}

/** Read one short message only at the split, without a queue or a retry. */
export function clearForSplit(notes: PaceNote[], along: number, speed: number, gripAt?: (s: number) => number) {
  // Probe the same call and braking rules 2.5 seconds ahead under acceleration without
  // touching the real caller's cursor, decisions or acceleration history.
  if (notes.some(n => n.s <= along && n.end > along)) return false;
  const probe = new NoteCaller(notes, gripAt);
  probe.seek(along);
  return !probe.update(along + 2.5 * (speed + 5), speed + 10).length;
}

export function splitCue(targets: Boundary[], timer: Pick<StageTimer, 'state' | 'splits' | 'time'>) {
  const i = timer.splits.length;
  const current = targets[i];
  const at = timer.splits[i - 1];
  if (timer.state !== 'running' || at === undefined || !current || timer.time - at >= 5) return;
  const last = timer.splits[i - 2] ?? 0;
  const before = targets[i - 1]!;
  // Track the podium from third or worse, unless the driver has taken or lost the lead.
  const goal = targets[0]!.second < 0 && at > current.lead && last > before.lead ? 'podium' : 'lead';
  const gap = at - current[goal];
  const previous = last - before[goal];
  const gained = previous - gap;
  const ahead = gap <= 0;
  const changed = ahead !== (previous <= 0);
  const title = goal === 'lead'
    ? ahead ? changed ? t('Upp i ledning', 'Took the lead') : t('Ledning', 'Leading') : t('Till ledning', 'To lead')
    : ahead ? t('På pallen', 'On podium') : t('Till pallen', 'To podium');
  const trend = changed ? '' : Math.abs(gained) < 0.1 ? t('Jämnt tempo', 'Holding pace') :
    gained > 0 ? t(`Vann ${gapSeconds(gained)} s`, `Gained ${gapSeconds(gained)} s`)
      : t(`Tappade ${gapSeconds(-gained)} s`, `Lost ${gapSeconds(-gained)} s`);
  const speech = goal === 'lead'
    ? ahead ? { sv: 'Vi ser ut att leda', en: 'Looks like we lead' }
      : { sv: 'Vi jagar ledningen', en: 'Chasing the lead' }
    : ahead ? { sv: 'Vi ser ut att nå pallen', en: 'Looks like a podium' }
      : { sv: 'Vi jagar pallen', en: 'Chasing the podium' };
  return { gap, gained, changed, title, trend, speech };
}
