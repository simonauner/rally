import assert from 'node:assert/strict';
import { CHAMPIONSHIPS, newProgress, raceRivals } from '../src/career/championship';
import { finishStory } from '../src/career/drama';
import { isRaceSpec } from '../src/career/garage';
import { mix } from '../src/physics/rng';
import { builds, measuredSeason } from '../tools/eliteDrive';
import { expectation, inputs, paired, replay, trial } from '../tools/eliteTrial';

assert.ok(builds.every(b => b.tier === 3 && isRaceSpec(b)));
assert.notDeepEqual(builds[0]!.parts, builds[1]!.parts);
const measured = measuredSeason();
assert.ok(measured.every(event => event.legs.every(leg => leg.runs.length === builds.length &&
  leg.runs.every(r => r.offs >= 0 && (r.time === null || r.time > 0)))));
const spec = builds[0]!;
let changes = 0, improvements = 0;
for (const def of CHAMPIONSHIPS) for (const n of [1, 19, 45]) {
  const seed = mix(n);
  const t = trial(def, spec, seed);
  const original = structuredClone(t.field);
  const forecast = expectation(t, 0.9);
  assert.ok(t.field.some(r => r.name === forecast.target));
  const times = inputs(t, 0.9);
  assert.deepEqual(inputs(t, 0.9), times);
  const faster = times.map(time => time * 0.97);
  const { baseline, fixed, improved, saved, fixedGain } = paired(t, times, faster);
  let progress = newProgress(def, spec.car, seed, 'hard', spec);
  for (const time of times) {
    const next = raceRivals(progress, time);
    progress = { ...next, leg: next.leg + 1, times: [...next.times, time] };
  }
  assert.deepEqual(baseline.rivals, progress.rivals);
  assert.equal(baseline.gap, finishStory(progress.rivals!, times).margin);
  assert.deepEqual(t.field, original);
  assert.deepEqual(expectation(t, 0.9), forecast);
  assert.deepEqual(baseline, replay(t, times));
  assert.deepEqual(fixed.rivals.map(r => r.pace), original.map(r => r.pace));
  assert.deepEqual(fixed.rivals.map(r => r.times), replay(t, faster, false).rivals.map(r => r.times));
  assert.ok(Math.abs(saved - fixedGain) < 1e-8);
  // A last-leg gain cannot alter any opponent's time, even with adaptation.
  const final = [...times];
  final[final.length - 1] = final.at(-1)! - 1;
  assert.ok(Math.abs(baseline.gap - replay(t, final).gap - 1) < 1e-8);
  if (baseline.legs.some(l => l.change)) changes++;
  if (improved.place < baseline.place) improvements++;
}
assert.ok(changes > 0 && improvements > 0);
console.log('Hard replays match production, preserve frozen inputs and isolate adaptation.');
