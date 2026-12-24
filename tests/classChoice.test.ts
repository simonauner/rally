/** What the player can do about a car's class (src/career/classChoice.ts) and cars frozen at entry: npm run test:garage. docs/garage/05.md. */

import { isCareerState, sanitize, CAREER_KEY, type CareerState, type HistoryEntry } from '../src/account/protocol';
import { builtTiers, carClass, CLASS_LIMITS, CLASS_RULES, entryTiers, raceSpec } from '../src/career/carClass';
import { applyUpgrades, CAR_PRICES, carWith, clash, fittedLevels, isWorks, levelsOf, newCareer, ownsPart, removePart, salePrice, tierOf, upgradesFor, type Tier } from '../src/career/career';
import { bestPlace, championshipPrize, CHAMPIONSHIPS, finishedCount, isProgress, newProgress, raceRivals, raceTier, withFinish, withWin } from '../src/career/championship';
import { classOf, easyFitted, goalsFor, leavesGoal, maxPoints, classMove, setGoal, settled, suggestFitted, takeFitted, takePrevious } from '../src/career/classChoice';
import { fitBuild, isRaceSpec, runBuild, saveBuild } from '../src/career/garage';
import { standings } from '../src/career/rivals';
import { factory } from './classBuilds';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const done = (r: CareerState | string): CareerState => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};
const LJUNG = 'Ljung 1600 S';
const ARASHI = 'Arashi III 2.0 Turbo';
const GL = 'Kvarn 240 GL';
const SORA = 'Sora 2.0 Turbo';
const garage = (car: string, parts: string[]): CareerState => ({ ...newCareer(), money: 5000, garage: { [car]: { ...carWith(car, parts), metres: 81_500 } } });
const off = (c: CareerState, car: string, fitted: Record<string, string>) => Object.entries(c.garage[car]!.fitted).filter(([slot, id]) => fitted[slot] !== id).map(([, id]) => id);

// 1. The suggestion.
{
  const at141 = garage(LJUNG, ['airfilter', 'rallytyres']);
  const c = garage(LJUNG, ['airfilter', 'rallytyres', 'cams', 'exhaust', 'racecat', 'stripped']);
  const fitted = suggestFitted(c, LJUNG, 1)!;
  check('suggestion: the Ljung only needs its interior back', classOf(at141, LJUNG).points === 141 && classOf(c, LJUNG).points === 160 && same(off(c, LJUNG, fitted), ['stripped']) && classOf(done(takeFitted(c, LJUNG, fitted)), LJUNG).tier === 1, `141, 160, off: ${off(c, LJUNG, fitted)}`);
  check('suggestion: none for a car already there, or below its own class', suggestFitted(at141, LJUNG, 1) === null && suggestFitted(garage('Kaze 1.8 R', ['gravelslicks']), 'Kaze 1.8 R', 1) === null, 'null');

  const keep = suggestFitted(c, LJUNG, 1, ['interior'])!;
  check('suggestion: the interior kept, something else goes', keep['interior'] === 'stripped' && off(c, LJUNG, keep).length > 0 && classOf(done(takeFitted(c, LJUNG, keep)), LJUNG).tier === 1, `off: ${off(c, LJUNG, keep)}`);
  check('suggestion: none when everything is kept', suggestFitted(c, LJUNG, 1, Object.keys(c.garage[LJUNG]!.fitted)) === null, 'null');

  const turbo = garage(GL, ['turbokit']);
  const stock = garage(GL, []);
  check('power alone leaves the goal', leavesGoal(setGoal(stock, GL, 1), GL, turbo) === 2 && classOf(turbo, GL).points < CLASS_LIMITS[2], 'GL turbo');
  check('power alone: remove the turbo, or no suggestion when kept', same(suggestFitted(turbo, GL, 1), {}) && suggestFitted(turbo, GL, 1, ['turbokit']) === null, 'GL turbo');

  const slicks = garage(ARASHI, ['gravelslicks']);
  check('suggestion: the Arashi on gravel slicks', classOf(garage(ARASHI, []), ARASHI).points === 210 && classOf(slicks, ARASHI).points === 226 && classOf(slicks, ARASHI).tier === 3 && suggestFitted(slicks, ARASHI, 3) === null, '210 to 226, still in class 3');

  slicks.garage[ARASHI]!.classSeen = 4;
  const acknowledged = settled(slicks, ARASHI);
  check('rules 3: announce a lower class once without touching parts', same(classMove(slicks, ARASHI), { from: 4, to: 3 }) && !classMove(acknowledged, ARASHI) && same(fittedLevels(slicks, ARASHI), fittedLevels(acknowledged, ARASHI)), '4 to 3');

  // Every road car with every part, to each class below: reaches it with owned parts that go together, and no fewer changes do.
  const wrong: string[] = [];
  let tried = 0;
  let slowest = 0;
  for (const car of Object.keys(CAR_PRICES).filter((x) => !isWorks(x))) {
    const full = garage(car, upgradesFor(car).map((u) => u.id));
    for (let goal = classOf(full, car).tier - 1; goal >= tierOf(car); goal--) {
      tried++;
      const to = suggestFitted(full, car, goal as Tier)!;
      const on = Object.values(to).map((id) => upgradesFor(car).find((u) => u.id === id)!);
      if (carClass(car, levelsOf(car, { ...full.garage[car]!, fitted: to })).tier > goal) wrong.push(`${car} not in ${goal}`);
      if (on.some((a, i) => !ownsPart(full, car, a.id) || on.slice(i + 1).some((b) => clash(a, b)))) wrong.push(`${car} can't be built`);
      // Whatever it takes off can be kept instead: that stays on and the class is still reached, or there is no way.
      for (const slot of Object.keys(full.garage[car]!.fitted).filter((x) => to[x] !== full.garage[car]!.fitted[x])) {
        const start = performance.now();
        const other = suggestFitted(full, car, goal as Tier, [slot]);
        slowest = Math.max(slowest, performance.now() - start);
        if (other && (other[slot] !== full.garage[car]!.fitted[slot] || carClass(car, levelsOf(car, { ...full.garage[car]!, fitted: other })).tier > goal)) wrong.push(`${car} to ${goal} keeping ${slot}`);
      }
      const n = off(full, car, to).length;
      const slots = Object.keys(full.garage[car]!.fitted);
      // Every way to change one place fewer; past three changes there are too many to go through here.
      if (n < 2 || n > 3) continue;
      const fewer = (now: Record<string, string>, from: number, left: number): boolean => {
        if (!left) return carClass(car, levelsOf(car, { ...full.garage[car]!, fitted: now })).tier <= goal;
        for (let i = from; i + left <= slots.length; i++) {
          const { [slots[i]!]: _, ...rest } = now;
          for (const u of [null, ...upgradesFor(car).filter((x) => x.slot === slots[i] && x.id !== now[slots[i]!])]) if (fewer(u ? { ...rest, [u.slot]: u.id } : rest, i + 1, left - 1)) return true;
        }
        return false;
      };
      if (fewer(full.garage[car]!.fitted, 0, n - 1)) wrong.push(`${car} to ${goal} with fewer than ${n}`);
    }
  }
  check('suggestion: every full build, to every class below it', !wrong.length && tried === 11, wrong.join(', ') || `${tried} suggestions, up to three changes shown to be the fewest; at most ${Math.round(slowest)} ms with a part kept`);

}

// 2. Taking it, and going back.
{
  let c = garage(LJUNG, ['airfilter', 'rallytyres', 'cams', 'exhaust', 'racecat', 'stripped']);
  c = done(saveBuild(c, LJUNG, 'Grus'));
  const row: HistoryEntry = { at: 1, kind: 'championship', name: CHAMPIONSHIPS[0]!.name, car: LJUNG, tier: 2, place: 1, amount: 100 };
  c = { ...c, history: [row] };
  const before = JSON.stringify(c);
  const next = done(takeFitted(c, LJUNG, suggestFitted(c, LJUNG, 1)!));
  const [a, b] = [c.garage[LJUNG]!, next.garage[LJUNG]!];
  check('taken: only the car\'s parts change', next.money === c.money && same(next.history, c.history) && same(a.owned, b.owned) && same(a.builds, b.builds) && a.metres === b.metres && salePrice(c, LJUNG) === salePrice(next, LJUNG), 'money, history, parts owned, saved builds, distance and price as before');
  check('taken: the build before is kept beside the saved ones', same(b.previous?.fitted, a.fitted) && isCareerState(next), JSON.stringify(b.previous?.fitted));
  const back = done(takePrevious(next, LJUNG));
  check('taken: going back gives the same car, and forth again', same(fittedLevels(back, LJUNG), fittedLevels(c, LJUNG)) && same(fittedLevels(done(takePrevious(back, LJUNG)), LJUNG), fittedLevels(next, LJUNG)), 'swapped');
  const twice = done(takeFitted(next, LJUNG, {}));
  check('taken: a second suggestion keeps the build from before the first', same(twice.garage[LJUNG]!.previous?.fitted, a.fitted), 'still the player\'s own');
  check('taken: nothing is changed in place', JSON.stringify(c) === before, 'same career');
  const synced = sanitize({ [CAREER_KEY]: [JSON.stringify(setGoal(next, LJUNG, 1)), 5] });
  check('sync: the goal and the build before survive', same(JSON.parse(synced[CAREER_KEY]![0]).garage[LJUNG], setGoal(next, LJUNG, 1).garage[LJUNG]), 'round trip');
  const bad = (previous: unknown) => !isCareerState({ ...next, garage: { [LJUNG]: { ...b, previous } } });
  check('sync: a build before with a part not owned is refused', bad({ fitted: { exhaust: 'raceexhaust' }, settings: {} }) && bad('x') && !isCareerState({ ...next, garage: { [LJUNG]: { ...b, stayIn: 9 } } }), 'refused');
}

// 3. The class to stay in, its edges, and being told.
{
  const c = setGoal(garage(LJUNG, ['airfilter', 'rallytyres']), LJUNG, 1);
  const over = { ...c, garage: { [LJUNG]: { ...c.garage[LJUNG]!, ...carWith(LJUNG, ['airfilter', 'rallytyres', 'cams', 'exhaust', 'racecat', 'stripped']) } } };
  check('goal: leaving is told, staying is not', leavesGoal(c, LJUNG, over) === 2 && leavesGoal(c, LJUNG, c) === null && leavesGoal(setGoal(c, LJUNG, null), LJUNG, over) === null, 'class 2');
  const left = settled(over, LJUNG);
  check('goal: left on purpose, it is gone and not told again', left.garage[LJUNG]!.stayIn === undefined && classMove(left, LJUNG) === null, 'cleared');
  const home = settled(done(removePart(left, LJUNG, 'stripped')), LJUNG);
  check('goal: back in its own class, a new move is told again', home.garage[LJUNG]!.classSeen === undefined, 'class 1');
  check('goal: the most points are one under the next limit', ([1, 2, 3] as const).every((k) => maxPoints(k) === CLASS_LIMITS[(k + 1) as 2 | 3 | 4] - 1) && maxPoints(4) === null, '159, 184, 249, none');
  check('goal: from the class it is in', same(goalsFor(over, LJUNG), [2, 3]) && same(goalsFor(garage(ARASHI, ['gravelslicks']), ARASHI), [3]) && same(goalsFor(garage(ARASHI, ['gravelslicks', 'boost', 'stripped', 'intercooler', 'intake', 'lightweight']), ARASHI), []), 'class 4 has none');
  check('told: a car above its own class, once', same(classMove(over, LJUNG), { from: 1, to: 2 }) && classMove(c, LJUNG) === null, '1 to 2');
  const saved = done(fitBuild(done(saveBuild(over, LJUNG, 'Full')), LJUNG, 'Full'));
  check('goal: a saved build counts too', leavesGoal(c, LJUNG, saved) === 2, 'class 2');

  // Carbon fibre lifts points as any part does; a car on the limit is above it.
  const panels = upgradesFor(SORA).filter((u) => u.id.startsWith('carbon')).map((u) => u.id);
  const [plain, carbon] = [classOf(garage(SORA, []), SORA).points, classOf(garage(SORA, panels), SORA).points];
  check('carbon fibre: counted', panels.length > 0 && carbon >= plain, `${panels.length} panels, ${plain} to ${carbon}`);
}

// 4. Easy to drive.
{
  const wrong: string[] = [];
  for (const car of Object.keys(CAR_PRICES).filter((x) => !isWorks(x))) {
    const full = garage(car, upgradesFor(car).map((u) => u.id));
    const fitted = easyFitted(full, car, tierOf(car))!;
    const p = applyUpgrades(factory(car), levelsOf(car, { ...full.garage[car]!, fitted }));
    const on = Object.values(fitted).map((id) => upgradesFor(car).find((u) => u.id === id)!);
    if (carClass(car, levelsOf(car, { ...full.garage[car]!, fitted })).tier !== tierOf(car)) wrong.push(`${car} leaves its class`);
    if (!same(p.engine, factory(car).engine) || on.some((u) => u.group === 'Motor')) wrong.push(`${car} engine`);
    if (!on.some((u) => u.group === 'Bromsar') || !on.some((u) => u.group === 'Fjädring')) wrong.push(`${car} without brakes or suspension`);
  }
  check('easy: the original engine with the brakes and suspension owned', !wrong.length, wrong.join(', ') || 'every road car');
  // As the garage's page asks for it: the full Arashi in class 4 with no class chosen.
  const all = garage(ARASHI, upgradesFor(ARASHI).map((u) => u.id));
  const [free, held] = [all, setGoal(all, ARASHI, 4)].map((c) => classOf(done(takeFitted(c, ARASHI, easyFitted(c, ARASHI)!)), ARASHI));
  check('easy: keeps the tyres when they fit the original class', free!.points === 224 && free!.tier === 3 && same(free, held), `${free!.points} points in class ${free!.tier}, ${held!.points} in class ${held!.tier}`);
  check('easy: nothing to offer an original car or a works car', easyFitted(garage(GL, []), GL, 1) === null && easyFitted(garage('Hoshi 2.0 4WD Rally', []), 'Hoshi 2.0 4WD Rally', 4) === null, 'null');
}

// 5. Frozen at entry: the same rivals, prize and class after a reload and a rebuild.
{
  const def = CHAMPIONSHIPS[0]!;
  const c = garage(LJUNG, ['airfilter', 'rallytyres', 'cams', 'exhaust', 'racecat', 'stripped']);
  const spec = raceSpec(LJUNG, fittedLevels(c, LJUNG));
  check('entry: the car as it stands', spec.tier === 2 && spec.rules === CLASS_RULES && isRaceSpec(spec) && builtTiers(c).has(2) && entryTiers(c, def).includes(2), `class ${spec.tier}, rules ${spec.rules}`);
  const p = newProgress(def, LJUNG, 7, 'hard', spec);
  const reloaded: unknown = JSON.parse(JSON.stringify(p));
  const [a, b] = [raceRivals(p, 100), raceRivals(isProgress(reloaded) ? reloaded : p, 100)];
  const base = newProgress(def, LJUNG, 7, 'hard');
  check('entry: a reload mid-championship changes nothing', isProgress(reloaded) && same(a, b) && same(standings(a.rivals!, a.times), standings(b.rivals!, b.times)) && raceTier(b) === 2, `${a.rivals!.length} rivals, class ${raceTier(b)}`);
  check('entry: rivals and prize follow the class entered', !same(base.rivals, p.rivals) && raceTier(base) === 1 && championshipPrize(def, raceTier(p), 1, 'hard').prize > championshipPrize(def, raceTier(base), 1, 'hard').prize, 'class 2 pays more than class 1');
  check('entry: a false or impossible car is no progress', !isProgress({ ...p, spec: { ...spec, car: GL } }) && !isProgress({ ...p, spec: { ...spec, parts: { nonsense: 1 } } }), 'refused');

  // The same car's results in two classes stay apart, whatever is built afterwards.
  const win = (career: CareerState, tier: Tier, place: number, time: number): CareerState => {
    const next = withFinish(place === 1 ? withWin(career, def, tier) : career, def, place, time, LJUNG, tier);
    return { ...next, history: [...(next.history ?? []), { at: 1, kind: 'championship', name: def.name, car: LJUNG, tier, place, amount: 0 }] };
  };
  const both = win(win(c, 2, 3, 900), 1, 1, 1000);
  const results = (k: CareerState) => JSON.stringify(([1, 2] as const).map((t) => [bestPlace(k, def, t), finishedCount(k, def, t)]));
  const rebuilt = done(takeFitted(both, LJUNG, {}));
  check('results: apart in two classes, and a rebuild moves none', bestPlace(both, def, 1) === 1 && bestPlace(both, def, 2) === 3 && results(rebuilt) === results(both) && classOf(rebuilt, LJUNG).tier === 1, results(both));
  const old = { ...c, history: [{ at: 1, kind: 'championship' as const, name: def.name, car: LJUNG, place: 2, amount: 0 }] };
  check('results: a row from before has the model\'s own class', bestPlace(old, def, 1) === 2 && bestPlace(old, def, 2) !== 2, 'class 1');
  check('records: marked only when built by the new rules', same(runBuild(spec), { rules: CLASS_RULES, parts: spec.parts }) && same(runBuild({ ...spec, rules: 0 }), {}), 'rules and parts');
}

if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\nAll class choice tests passed');
