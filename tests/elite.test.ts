import assert from 'node:assert/strict';
import { isCareerState, type CareerState } from '../src/account/protocol';
import { catchUp } from '../src/career/achievements';
import { carWith, fitRims, logged, newCareer, serviceBill } from '../src/career/career';
import {
  CHAMPIONSHIPS, newProgress, raceRivals, aheadOnRoad, championshipPrize, difficultyOf, hasWon, historyDifficulty, isProgress, STANDARD_DIFFICULTIES,
  tierUnlocked, tierWins, withWin, wonDifficulties,
} from '../src/career/championship';
import { winCount } from '../src/career/deals';
import { ELITE_RIMS } from '../src/career/levels';
import { finishFacts, recordFinish, settledAttempt } from '../src/career/logbook';
import { qualification } from '../src/career/masters';
import { standings } from '../src/career/rivals';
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

const opener = CHAMPIONSHIPS[0]!;
const fresh: CareerState = { ...newCareer(), garage: { [spec.car]: carWith(spec.car, []) } };
const reload = <T>(v: T): T => JSON.parse(JSON.stringify(v));
for (const d of STANDARD_DIFFICULTIES) {
  const legacy = reload({ ...newProgress(opener, spec.car, 15, d), rules: undefined });
  assert.ok(isProgress(legacy) && difficultyOf(legacy) === d);
}
const old = { ...newProgress(opener, spec.car, 0), difficulty: undefined, rivals: undefined };
assert.ok(isProgress(old) && difficultyOf(old) === 'easy');
assert.ok(!isProgress({ ...old, difficulty: 0.9 }));
assert.ok(!isProgress({ ...old, difficulty: 0.89 }));

let eliteOvertakes = 0;
for (const def of CHAMPIONSHIPS) for (const n of [1, 19, 45]) {
  const seed = mix(n);
  const t = trial(def, spec, seed);
  const times = inputs(t, 0.86);
  const faster = times.map((x, i) => i ? x : x - 5);
  const run = (drive: number[]) => {
    let p = newProgress(def, spec.car, seed, 'elite', spec);
    assert.ok(p.rivals!.every((r, i) => r.pace < t.field[i]!.pace));
    const pace = p.rivals!.map(r => r.pace);
    for (const time of drive) {
      p = reload(p);
      assert.ok(isProgress(p) && difficultyOf(p) === 'elite');
      const ahead = aheadOnRoad(p);
      const next = raceRivals(p, time);
      for (const a of ahead) assert.equal(a.time, next.rivals!.find(r => r.name === a.name)!.times[p.leg]);
      assert.deepEqual(next.rivals!.map(r => r.pace), pace);
      p = { ...next, leg: next.leg + 1, times: [...next.times, time] };
    }
    return p.rivals!;
  };
  const field = run(times);
  assert.deepEqual(field, run(faster));
  const result = finishStory(field, times);
  const better = finishStory(field, faster);
  assert.ok(Math.abs(result.margin - better.margin - 5) < 1e-8 && better.positions.at(-1)! <= result.positions.at(-1)!);
  if (result.positions.some((pos, i) => i && pos < result.positions[i - 1]!)) eliteOvertakes++;
}
assert.ok(eliteOvertakes > 0);

const base = STANDARD_DIFFICULTIES.reduce((c, d) => withWin(c, opener, 3, d), fresh);
assert.equal(fitRims(base, spec.car, ELITE_RIMS.color), 'unknown');
const first = withWin(base, opener, 3, 'elite');
assert.deepEqual(first.wonOn, base.wonOn);
assert.deepEqual(wonDifficulties(first, opener, 3), ['easy', 'medium', 'hard', 'elite']);
assert.deepEqual(first.eliteWins, [opener.id + ':3']);
assert.equal(winCount(first), 1);
assert.equal(withWin(first, opener, 3, 'elite'), first);
assert.ok(isCareerState(reload(first)));
assert.ok(!isCareerState({ ...first, eliteWins: ['skogsrallyt:5'] }));
assert.ok(!isCareerState({ ...first, eliteWins: [...first.eliteWins!, ...first.eliteWins!] }));
assert.ok(!isCareerState({ ...first, wonOn: { 'skogsrallyt:3': ['elite'] } }));
const rims = fitRims(first, spec.car, ELITE_RIMS.color);
assert.ok(typeof rims === 'object' && rims.money === first.money && isCareerState(rims));
const eliteOnly = CHAMPIONSHIPS.slice(0, 5).reduce((c, def) => withWin(c, def, 1, 'elite'), fresh);
assert.equal(tierWins(eliteOnly, 1), 5);
assert.ok(tierUnlocked(eliteOnly, 2));
assert.ok(!hasWon(eliteOnly, opener, 1, 'hard'));
const complete = CHAMPIONSHIPS.reduce((c, def) => withWin(c, def, 4, 'hard'), fresh);
assert.ok(qualification(complete).qualified);
const completed = catchUp(complete).career;
assert.ok(completed.achievements?.['hard-all'] && completed.achievements?.['long-hard']);
const extraWin = catchUp(withWin(completed, opener, 4, 'elite'));
assert.equal(extraWin.awards.length, 0);
assert.deepEqual(extraWin.career.achievements, completed.achievements);
assert.ok(qualification(extraWin.career).qualified);
const eliteCalendar = CHAMPIONSHIPS.reduce((c, def) => withWin(c, def, 4, 'elite'), fresh);
const eliteAwards = catchUp(eliteCalendar).career.achievements!;
assert.ok(qualification(eliteCalendar).qualified && eliteAwards['tier4-all']);
assert.ok(!eliteAwards['hard-all'] && !eliteAwards['long-hard']);
const laterEasy = withWin(eliteCalendar, opener, 4, 'easy');
assert.deepEqual(wonDifficulties(laterEasy, opener, 4), ['easy', 'elite']);
assert.deepEqual(laterEasy.wonOn?.[opener.id + ':4'], ['easy']);
assert.ok(isCareerState(laterEasy));
assert.deepEqual(withWin(first, opener, 2, 'easy').eliteWins, first.eliteWins);

const prize = championshipPrize(opener, 3, 1, 'elite', hasWon(base, opener, 3, 'elite')).prize;
const repeat = championshipPrize(opener, 3, 1, 'elite', hasWon(first, opener, 3, 'elite')).prize;
assert.ok(prize > repeat && repeat > 0);
const p = newProgress(opener, spec.car, 54, 'elite', spec);
const times = opener.legs.map(() => 90);
for (const [i, time] of times.entries()) p.rivals = raceRivals({ ...p, leg: i, times: times.slice(0, i) }, time).rivals;
assert.ok(standings(p.rivals!, times)[0]!.player);
const facts = finishFacts(opener, p, times, finishStory(p.rivals!, times), prize, 0, serviceBill(first, spec.car, 100, prize), []);
const history = logged(first, { kind: 'championship', name: opener.name, tier: 3, place: 1, car: spec.car,
  amount: prize, ...historyDifficulty('elite') });
const settled = reload(recordFinish(history, facts));
assert.ok(isCareerState(settled) && settledAttempt(settled, p));
assert.equal(recordFinish(settled, facts), settled);
assert.equal(settled.logbooks?.[spec.car]?.firstElite?.[3], opener.name);
assert.equal(settled.history?.at(-1)?.elite, true);
assert.equal(settled.history?.at(-1)?.difficulty, undefined);
assert.ok(!isCareerState({ ...settled, history: [{ ...settled.history!.at(-1), difficulty: 'hard' }] }));
console.log('Elite fixed pace, reload, overtakes, payout, trophy, rim entitlement and previous completion checks passed.');
