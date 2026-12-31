/** Run with node --import tsx tools/elite.ts. Add --drive for physics-driven seasons. */
import { raceSpec } from '../src/career/carClass';
import { levelsOf } from '../src/career/career';
import { CHAMPIONSHIPS } from '../src/career/championship';
import { decider } from '../src/career/drama';
import { STAGE_LENGTHS } from '../src/physics/real/lengths';
import { stageTraits, standings } from '../src/career/rivals';
import { mix } from '../src/physics/rng';
import { eliteResult, expectation, inputs, paired, replay, trial } from './eliteTrial';
import { builds, driveSeason, measuredSeason, reportSeason } from './eliteDrive';

if (process.argv.includes('--drive')) {
  const events = await driveSeason();
  console.log([builds, ...events].map(event => JSON.stringify(event)).join('\n'));
  process.exit(0);
}
reportSeason(measuredSeason());

const cars = ['Ljung 1600 S', 'Kaze 1.8 R', 'Sora 2.0 Turbo', 'Hoshi 2.0 4WD Rally'];
let example = false;
const groups = new Map<string, ReturnType<typeof measure>[]>();
function measure(def: typeof CHAMPIONSHIPS[number], car: string, seed: number, pace: number) {
  const spec = raceSpec(car, levelsOf(car, { fitted: {} }));
  const t = trial(def, spec, seed);
  const pred = expectation(t, pace);
  const times = inputs(t, pace);
  const { baseline, fixed, plain, improved, saved, retained, fixedGain } = paired(t, times, times.map(time => time * 0.97));
  const table = standings(baseline.rivals, times);
  const place = baseline.place;
  const winter = def.id === 'vinterrallyt' || def.id === 'israllyt';
  const last = def.legs.at(-1)!;
  // decider reads only pre-final standings, but also drop the final pace update and last split.
  if (!example && winter && spec.tier === 3 && pred.place > 3 && place === 3) {
    const partial = times.slice(0, -1);
    const before = replay(t, partial);
    const cue = decider(before.rivals, partial, STAGE_LENGTHS[last]! / 1000, t.gold.at(-1), undefined, last)!;
    if (cue.place > 3) {
      console.log('Winter podium example', def.id, spec.car, seed, pace, pred, cue.place, cue.target,
        'final gap to target', table[place - 1]!.total - table.find(v => v.name === cue.target.name)!.total);
      example = true;
    }
  }
  return {
    tier: spec.tier, gap: baseline.gap, win: place === 1, fixed: fixed.place === 1, plain: plain.place === 1,
    faster: improved.place === 1, worse: improved.place > place, saved, retained, fixedGain,
    lost: retained < 0, leadChange: baseline.legs.some(l => l.change),
    forecast: pred.place, beat: place < pred.place, beatTarget: place < 1 + table.findIndex(v => v.name === pred.target),
    podium: place <= 3, third: place === 3 && pred.place > 3,
  };
}

for (const def of CHAMPIONSHIPS) {
  const snow = def.legs.filter(name => stageTraits(name).snow).length > def.legs.length / 2;
  for (const car of cars) for (const pace of [0.90, 0.95, 0.99]) {
    for (let n = 1; n <= 100; n++) {
      const row = measure(def, car, mix(n), pace);
      const groupsForRace = ['all', 'pace ' + pace, 'class ' + row.tier, snow ? 'snow' : 'gravel/mixed',
        row.forecast === 1 ? 'forecast win' : row.forecast <= 3 ? 'forecast 2–3' : 'forecast 4+'];
      if (def.id === 'vinterrallyt' || def.id === 'israllyt') groupsForRace.push('winter goal');
      for (const key of groupsForRace) {
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(row);
      }
    }
  }
}

console.log('Group | N | wins % normal / static / no styles / 3% faster | gap p05 / p50 / p95 | retained % normal / static | lost margin / worse place (counts) | lead change / podium / beats forecast / beats target % | unexpected thirds');
for (const [key, rows] of groups) {
  const gaps = rows.map(r => r.gap).sort((a, b) => a - b);
  const dist = [0.05, 0.5, 0.95].map(q => gaps[Math.floor(rows.length * q)]!.toFixed(2)).join('/');
  const sum = (k: keyof typeof rows[number]) => rows.reduce((a, r) => a + Number(r[k]), 0);
  const pct = (k: keyof typeof rows[number], n = rows.length) => (100 * sum(k) / n).toFixed(1);
  console.log(key, rows.length, pct('win'), pct('fixed'), pct('plain'), pct('faster'), dist,
    pct('retained', sum('saved')), pct('fixedGain', sum('saved')), sum('lost'), sum('worse'),
    pct('leadChange'), pct('podium'), pct('beat'), pct('beatTarget'), sum('third'));
}

// Faster test profiles around the Elite finish threshold. Use fresh fields under identical weather.
console.log('Pace | surface | N | Hard wins % | Elite wins % | Elite lead changes % | Elite gap p05 / p50 / p95');
for (const pace of [0.90, 0.87, 0.85]) for (const snow of [false, true]) {
  const gaps: number[] = [];
  let hard = 0, wins = 0, changes = 0;
  for (const def of CHAMPIONSHIPS) {
    if ((def.legs.filter(name => stageTraits(name).snow).length > def.legs.length / 2) !== snow) continue;
    for (const car of cars) {
      const spec = raceSpec(car, levelsOf(car, { fitted: {} }));
      for (let n = 1; n <= 100; n++) {
        const t = trial(def, spec, mix(n));
        const times = inputs(t, pace);
        const elite = eliteResult(t, times);
        if (replay(t, times).place === 1) hard++;
        if (elite.place === 1) wins++;
        if (elite.change) changes++;
        gaps.push(elite.gap);
      }
    }
  }
  gaps.sort((a, b) => a - b);
  const pct = (n: number) => (n * 100 / gaps.length).toFixed(1);
  console.log(pace, snow ? 'snow' : 'gravel/mixed', gaps.length, pct(hard), pct(wins), pct(changes),
    [0.05, 0.5, 0.95].map(q => gaps[Math.floor(gaps.length * q)]!.toFixed(2)).join('/'));
}
