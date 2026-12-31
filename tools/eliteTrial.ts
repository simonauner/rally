/** Paired replays use production weather, pace, style and random draws. No career writes. */
import { STAGE_TARGETS, TIER_PACE } from '../src/career/career';
import { DIFFICULTY_PACE, eventWeather, newProgress, raceRivals, type ChampionshipDef } from '../src/career/championship';
import type { RaceSpec } from '../src/career/garage';
import { raceLeg, stagePace, standings } from '../src/career/rivals';
import { rng, mix } from '../src/physics/rng';
import { WEATHER_SLOWDOWN } from '../src/physics/weather';
import type { RivalHistory } from '../src/account/rivalHistory';

export function trial(def: ChampionshipDef, spec: RaceSpec, seed: number, history?: RivalHistory) {
  const start = newProgress(def, spec.car, seed, 'hard', spec, history);
  const weather = eventWeather(def, seed);
  const slowdown = weather.map(w => WEATHER_SLOWDOWN[w]);
  const gold = def.legs.map((name, i) => STAGE_TARGETS[name]![0] * slowdown[i]!);
  const floor = def.pace * TIER_PACE[spec.tier] * DIFFICULTY_PACE.hard - 0.015;
  return { def, spec, seed, gold, slowdown, floor, field: start.rivals! };
}

export type Trial = ReturnType<typeof trial>;

/** No future times or adaptation in the forecast. One expected ordinary error per ten stages. */
export function expectation({ def, field, gold, spec }: Trial, pace: number) {
  const player = gold.reduce((sum, ref) => sum + ref * pace * TIER_PACE[spec.tier] + 1.1, 0);
  const predicted = field.map(v => ({
    name: v.name,
    time: def.legs.reduce((sum, stage, i) => sum + gold[i]! * stagePace(v, stage) +
      (v.style === 'steady' ? 0.32 : v.style === 'attack' ? 3.2 : 1.1), 0),
  })).sort((a, b) => a.time - b.time);
  const place = 1 + predicted.filter(r => r.time < player).length;
  return { place, target: predicted[Math.max(0, place - 2)]!.name };
}

/** A fixture independent of rival pace. All drivers see the same errors at the same checkpoints. */
export function inputs({ seed, gold, spec }: Trial, pace: number) {
  const r = rng(mix(seed ^ 0x7f5a));
  return gold.map(ref => {
    const noise = (r() + r() - 1) * 0.03;
    const mistake = r() < 0.1 ? 4 + 14 * r() : 0;
    return ref * TIER_PACE[spec.tier] * pace * (1 + noise) + mistake;
  });
}

/** With adaptation off, keep the same times drawn this leg and discard only pace updates for later legs. */
export function replay(t: Trial, times: number[], adapt = true, styles = true) {
  const { field, def, slowdown, floor, seed } = t;
  if (!times.length || times.length > def.legs.length) throw new RangeError('Wrong number of stage times');
  let rivals = styles ? field : field.map(v => ({ ...v, style: undefined }));
  const partial: number[] = [];
  let previous = '';
  const legs = times.map((time, i) => {
    partial.push(time);
    rivals = raceLeg(rivals, def.legs, i, partial, seed, slowdown, floor);
    if (!adapt) rivals.forEach((v, j) => { v.pace = field[j]!.pace; });
    const table = standings(rivals, partial);
    const place = table.findIndex(v => v.player) + 1;
    const leader = table[0]!.name;
    const change = !!previous && previous !== leader;
    previous = leader;
    const gap = table[place - 1]!.total - table.find(v => !v.player)!.total;
    const stageGap = time - Math.min(...rivals.map(v => v.times[i]!));
    return { place, leader, change, stageGap, gap, pace: time / t.gold[i]! };
  });
  const result = legs.at(-1)!;
  return { rivals, legs, gap: result.gap, place: result.place };
}

/** Seconds retained in the margin against the fastest rival per second actually saved. */
export function paired(t: Trial, times: number[], faster: number[]) {
  const baseline = replay(t, times);
  const fixed = replay(t, times, false);
  const plain = replay(t, times, true, false);
  const improved = replay(t, faster);
  const staticImproved = replay(t, faster, false);
  const saved = times.reduce((sum, time, i) => sum + time - faster[i]!, 0);
  const retained = baseline.gap - improved.gap;
  const fixedGain = fixed.gap - staticImproved.gap;
  return { baseline, fixed, plain, improved, saved, retained, fixedGain };
}

/** Rerun the same stage inputs through the production Elite field, including forecasts and weather. */
export function eliteResult(t: Trial, times: number[], history?: RivalHistory) {
  let p = newProgress(t.def, t.spec.car, t.seed, 'elite', t.spec, history);
  let leader = '', change = false;
  for (const time of times) {
    const next = raceRivals(p, time);
    p = { ...next, leg: next.leg + 1, times: [...p.times, time] };
    const first = standings(p.rivals!, p.times)[0]!.name;
    if (leader && leader !== first) change = true;
    leader = first;
  }
  const table = standings(p.rivals!, times);
  const gap = table.find(r => r.player)!.total - table.find(r => !r.player)!.total;
  return { gap, place: 1 + table.findIndex(r => r.player), change };
}
