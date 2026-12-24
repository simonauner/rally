/** node --import tsx tools/tyreCalibration.ts — paired runs from docs/garage/12.md.
 * Fit on the analogue trigger, check on the keyboard. Give each car/surface one vote.
 */
import { readFileSync } from 'node:fs';
import { carClass, previousClass } from '../src/career/carClass';
import { CAR_PRICES, isWorks, upgradesFor } from '../src/career/career';

type Row = { car: string; hands: string; place: string; build: string; runs: { time: number | null }[] };
const rows: Row[] = JSON.parse(readFileSync(new URL('./buildDrives.json', import.meta.url), 'utf8')).tyres;
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2;
};
// Existing time value of one point for engine upgrades and rally tyres (garage 12).
const percentPerPoint = 0.14;
for (const hands of ['trigger', 'keys']) {
  const samples = rows.filter(r => r.hands === hands);
  const gains: number[] = [];
  for (const row of samples.filter(r => r.build !== 'original')) {
    const stock = samples.find(r => r.car === row.car && r.place === row.place && r.build === 'original')!;
    const paired = row.runs.flatMap(({ time }, i) => {
      const before = stock.runs[i]!.time;
      return time && before ? [100 * (1 - time / before)] : [];
    });
    if (paired.length >= 3) gains.push(median(paired));
  }
  const gain = median(gains);
  console.log(hands, gains.length, 'groups, median gain', gain.toFixed(2), '%, equivalent points', (gain / percentPerPoint).toFixed(2));
}
for (const car of Object.keys(CAR_PRICES).filter(c => !isWorks(c))) {
  const tyre = upgradesFor(car).find(u => u.slot === 'tyres')!;
  const parts = { [tyre.id]: 1 };
  console.log(car, 'stock', carClass(car, {}).points, 'tyres v2', previousClass(car, parts).points, 'v3', carClass(car, parts).points);
}

// Independent check: compare predicted and observed gains on the class test stages.
type Times = Record<'times' | 'keys', Record<string, number | null>>;
const stages: Record<string, Times> = JSON.parse(readFileSync(new URL('./classTimes.json', import.meta.url), 'utf8'));
for (const mode of ['times', 'keys'] as const) {
  const errors = [previousClass, carClass].map(score => {
    const values: number[] = [];
    for (const car of Object.keys(CAR_PRICES).filter(c => !isWorks(c))) {
      const tyre = upgradesFor(car).find(u => u.slot === 'tyres')!;
      const predicted = (score(car, { [tyre.id]: 1 }).points - score(car, {}).points) * percentPerPoint;
      const before = stages[car + ' | as sold']![mode];
      const after = stages[car + ' | tyres']![mode];
      for (const [stage, t] of Object.entries(before)) {
        const upgraded = after[stage];
        if (t && upgraded) values.push(Math.abs(predicted - 100 * (1 - upgraded / t)));
      }
    }
    return { pairs: values.length, meanAbsoluteError: (values.reduce((a, b) => a + b, 0) / values.length).toFixed(3) };
  });
  console.log(mode, 'v2 vs v3, percentage points', errors);
}
