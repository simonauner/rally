/** Paired synthetic fields for the Elite playtest. Run with node --import tsx tools/rivalBalance.ts. */
import { STAGE_TARGETS, TIER_PACE, type Tier } from '../src/career/career';
import { CHAMPIONSHIPS, DIFFICULTY_PACE, legWeather, newProgress } from '../src/career/championship';
import { raceLeg, stageTraits, standings, type Rival } from '../src/career/rivals';
import { mix } from '../src/physics/rng';
import { stageByName, surfaceShares } from '../src/physics/stage';
import { WEATHER_SLOWDOWN } from '../src/physics/weather';

function distribution(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return [0.05, 0.5, 0.95].map(p => sorted[Math.floor(values.length * p)]!.toFixed(2)).join(' / ');
}

// Isolate style with equal initial pace and identical weather and random draws.
for (const stage of ['Grinsbol', 'Åsjön']) {
  console.log(stage, 'stage seconds, p05 / p50 / p95');
  for (const style of [undefined, 'steady', 'attack', 'snow', 'technical', 'upper'] as const) {
    const driver: Rival = { name: 'Reference', style, pace: 1, times: [] };
    const seconds = Array.from({ length: 10_000 }, (_, seed) => raceLeg([driver], [stage], 0, [999], seed)[0]!.times[0]!);
    console.log(style ?? 'ordinary', distribution(seconds));
  }
}

// Equal weighting per championship, tier and difficulty. Compare complete rallies
// with and without styles, then reduce the driver's times by 3% under the same seed.
const cars = ['Ljung 1600 S', 'Kaze 1.8 R', 'Henry Mesa 2.0 Turbo 4x4', 'Hoshi 2.0 4WD Rally'];
const groups = new Map<string, number[][]>();
for (const def of CHAMPIONSHIPS) {
  const material = def.legs.map(name => surfaceShares(stageByName(name)!));
  const majority = (surface: 'asphalt' | 'snow') => material.filter(s => (s[surface] ?? 0) >= 0.5).length > material.length / 2;
  const surface = majority('snow') ? 'snow' : majority('asphalt') ? 'asphalt' : 'gravel/mixed';
  const technical = def.legs.filter(name => stageTraits(name).technical).length > def.legs.length / 2;
  for (const [i, car] of cars.entries()) for (const difficulty of ['easy', 'medium', 'hard'] as const) {
    const tier = (i + 1) as Tier;
    const base = def.pace * TIER_PACE[tier] * DIFFICULTY_PACE[difficulty];
    for (let n = 0; n < 100; n++) {
      const seed = mix(n + 1);
      const p = newProgress(def, car, seed, difficulty);
      const weather = def.legs.map((_, leg) => WEATHER_SLOWDOWN[legWeather(p, leg)]);
      const drive = (styled: boolean, speedup: number) => {
        let field = styled ? p.rivals! : p.rivals!.map(v => ({ ...v, style: undefined }));
        const times: number[] = [];
        def.legs.forEach((stage, leg) => {
          times.push(STAGE_TARGETS[stage]![0] * weather[leg]! * (base + 0.006) * (1 - speedup));
          field = raceLeg(field, def.legs, leg, times, seed, weather, base - 0.015);
        });
        const table = standings(field, times);
        return table.find(s => s.player)!.total - table.find(s => !s.player)!.total;
      };
      const row = [drive(false, 0), drive(true, 0), drive(true, 0.03)];
      for (const group of ['overall', surface, technical ? 'twisting' : 'other', difficulty, 'class ' + tier]) {
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group)!.push(row);
      }
    }
  }
}
console.log('Group, fields, win % (prior, styled, faster), styled gap to best rival in seconds p05 / p50 / p95');
for (const [group, rows] of groups) {
  const wins = [0, 1, 2].map(i => (100 * rows.filter(r => r[i]! <= 0).length / rows.length).toFixed(1));
  console.log(group, rows.length, wins.join(' / '), distribution(rows.map(r => r[1]!)));
}
