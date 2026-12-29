/** The garage's choices (docs/garage/06.md): trying changes nothing, taking does what was shown, and builds never buy. */
import { isCareerState, type CareerState } from '../src/account/protocol';
import { buyCar, CAR_PRICES, carWith, fittedLevels, isWorks, newCareer, ownsPart, UPGRADES, upgradesFor, type Levels } from '../src/career/career';
import { fitBuild, saveBuild } from '../src/career/garage';
import { buildChange, carText, change, isDriven, LOOKS, moved, partPlaces, preview, priceOf, settingsOf, STATS, values, type Place } from '../src/career/garageChoices';
import { slotName } from '../src/career/garageTexts';

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) failures++;
}
const done = (c: CareerState | string | null): CareerState => {
  if (typeof c !== 'object' || !c) throw new Error(String(c));
  return c;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const GL = 'Kvarn 240 GL';
const KAZE = 'Kaze 1.8 R';
const groups = [...new Set(UPGRADES.map((u) => u.group))];
const careerWith = (car: string, money = 1_000_000): CareerState => ({ ...newCareer(), money, garage: { [car]: carWith(car, []) } });
const placesOf = (car: string): Place[] => [...groups.flatMap((g) => partPlaces(car, g)), ...LOOKS.map((l) => l.place(car))];

// 1. Every place on every car: a try leaves the career as it was, and taking it gives what was tried.
{
  let choices = 0;
  const wrong: string[] = [];
  for (const car of Object.keys(CAR_PRICES)) {
    const career = careerWith(car);
    const before = JSON.stringify(career);
    for (const place of placesOf(car))
      for (const c of place.choices(career)) {
        choices++;
        const tried = preview(career, c);
        if (c.worn || c.locked || isWorks(car)) continue;
        const taken = c.take(career);
        const ok = tried && typeof taken === 'object' && isCareerState(taken) && same(tried.garage, taken.garage) && taken.money === career.money - priceOf(c) && place.choices(taken).find((x) => x.id === c.id)!.worn;
        // Its original is free, and leads back to the car as it was, with the part still owned.
        const original = typeof taken === 'object' && place.choices(taken).find((x) => x.id === null)!;
        const back = original && original.take(taken);
        const restored = typeof back === 'object' && typeof taken === 'object' && back.money === taken.money && same(fittedLevels(back, car), {}) && place.choices(back).find((x) => x.id === c.id)!.owned && place.choices(back)[0]!.worn;
        const again = typeof back === 'object' && place.choices(back).find((x) => x.id === c.id)!;
        if (!ok || !restored || !again || priceOf(again) !== 0) wrong.push(`${car}: ${place.name} ${c.name}`);
      }
    if (JSON.stringify(career) !== before) wrong.push(`${car}: the career changed`);
  }
  check('choices: tried, taken, put back and fitted again for free', !wrong.length, wrong.join(', ') || `${choices} choices`);
}

// 2. Money: tried without enough, but not taken.
{
  const career = careerWith(GL, 100);
  const c = partPlaces(GL, 'Motor')[0]!.choices(career)[1]!;
  check('too little money: tried but not taken', !!preview(career, c) && preview(career, c)!.money === 0 && c.take(career) === 'poor', `${priceOf(c)} kr of 100`);
}

// 3. The numbers: every part with an effect on the driving moves one, and nothing else is listed.
{
  const silent: string[] = [];
  for (const car of Object.keys(CAR_PRICES).filter((x) => !isWorks(x)))
    for (const u of upgradesFor(car)) {
      const settings = u.settings?.map((_, i) => i + 1) ?? [1];
      // The test drives take their time, so only for a part that shows in nothing else, such as the big discs.
      const shows = (drive: boolean) => moved(car, {}, settings.map((level) => ({ [u.id]: level })), drive).length > 0;
      if (!shows(false) && !shows(true)) silent.push(u.id);
    }
  // A valve is only sound and a light bar only light; the arb's and the others' settings all move something.
  check('numbers: only the valves and the light bars move none', [...new Set(silent)].sort().join() === 'bov,bov1,lightbar,lightbar2', [...new Set(silent)].join(', '));
  const [a, b] = [values(KAZE, {}), values(KAZE, { sequential: 1 })];
  const rows = moved(KAZE, {}, [{ sequential: 1 }]).map((s) => s.id);
  const shift = STATS.find((s) => s.id === 'shift')!;
  check('numbers: a sequential gearbox', rows.includes('shift') && rows.includes('zeroTo100') && !rows.includes('mass') && change(shift, a.shift, b.shift) < 0 && isDriven(KAZE, { sequential: 1 }), rows.join(', '));
  check('numbers: no turbo, no turbo rows', values(KAZE, {}, false).spool === undefined && !moved(KAZE, {}, [{ sequential: 1 }], false).some((s) => s.id === 'spool'), 'Kaze');
  // The brakes decide how many hard stops, and the chassis how far it slides, not a catalyst that tips the test over a limit.
  const driven = ['topSpeed', 'zeroTo100', 'traction', 'stops', 'turnIn', 'slide'];
  const tested = (id: string, on: Levels = {}) => moved('Ljung 1600 S', on, [{ ...on, [id]: 1 }]).map((x) => x.id).filter((x) => driven.includes(x)).join();
  const got = [tested('racecat', { airfilter: 1, exhaust: 1 }), tested('exhaust', { airfilter: 1 }), tested('pads')];
  check('numbers: a test drive only for what the part is about', same(got, ['zeroTo100', 'zeroTo100', 'stops']), got.join(' | '));
}

// 4. Settings.
{
  const arb = upgradesFor(GL).find((u) => u.id === 'arb')!;
  const career = { ...careerWith(GL), garage: { [GL]: carWith(GL, ['arb']) } };
  const list = settingsOf(GL, arb).choices(career);
  const after = done(preview(career, list[2]!));
  check('settings: one on, the others free', list.filter((c) => c.worn).length === 1 && list[0]!.worn && list.every((c) => !c.buy.length) && fittedLevels(after, GL).arb === 3, list.map((c) => c.name).join(', '));
}

// 5. Builds: three with names, what differs, and never a purchase.
{
  let c: CareerState = { ...careerWith(GL, 0), garage: { [GL]: carWith(GL, ['arb', 'pads', 'rallytyres']) } };
  c = done(saveBuild(c, GL, 'Grus'));
  c = done(partPlaces(GL, 'Bromsar').find((p) => p.slot === 'pads')!.choices(c)[0]!.take(c));
  c = done(saveBuild(c, GL, 'Asfalt'));
  c = done(settingsOf(GL, upgradesFor(GL).find((u) => u.id === 'arb')!).choices(c)[1]!.take(c));
  c = done(saveBuild(c, GL, 'Snö'));
  const diff = buildChange(c, GL, 'Grus')!;
  check('builds: what differs', diff.on.map((u) => u.id).join() === 'pads' && !diff.off.length && same(diff.set.map((s) => [s.part.id, s.from, s.to]), [['arb', 1, 0]]) && !diff.missing.length, 'pads on, the bars back');
  const fitted = done(fitBuild(c, GL, 'Grus'));
  check('builds: changing is free, and the difference is gone', fitted.money === 0 && same(diff.after, fitted) && ['on', 'off', 'set'].every((k) => !buildChange(fitted, GL, 'Grus')![k as 'on'].length), 'three builds, no money');

  // A part the game no longer has, as from a newer version, and one that isn't owned.
  const car = c.garage[GL]!;
  const with_ = (id: string, owned: string[]): CareerState => ({ ...c, garage: { [GL]: { ...car, owned, builds: [{ name: 'Gammalt', fitted: { pads: 'pads', future: id } }] } } });
  const unknown = buildChange(with_('hoverpads', [...car.owned, 'hoverpads']), GL, 'Gammalt')!;
  check('builds: a part this game does not know is missing, not bought', unknown.missing.join() === 'hoverpads' && unknown.after!.money === 0 && !fittedLevels(unknown.after!, GL).hoverpads, 'the rest goes on');
  const lost = buildChange(with_('springs', car.owned), GL, 'Gammalt')!;
  check('builds: a part not owned stops the build', lost.missing.join() === 'springs' && lost.after === null && !ownsPart(c, GL, 'springs'), 'nothing fitted, nothing bought');
}

// 6. Every place has a name.
{
  const nameless = [...new Set(UPGRADES.map((u) => u.slot))].filter((s) => slotName(s) === s);
  check('places: all have names', !nameless.length, nameless.join(', ') || `${new Set(UPGRADES.map((u) => u.slot)).size} places`);
}

// 7. A works car: only settings, and no look but the rims' colour and who drives it.
{
  const car = Object.keys(CAR_PRICES).find(isWorks)!;
  const career = done(buyCar({ ...newCareer(), money: 10_000_000 }, car));
  const open = groups.flatMap((g) => partPlaces(car, g)).filter((p) => !p.locked?.(career));
  const looks = LOOKS.filter((l) => l.works);
  check('works car: what can be changed', open.length > 0 && open.every((p) => p.parts.some((u) => u.settings)) && looks.map((l) => l.place(car).name).join() === 'Fälgfärg,Startnummer,Förare,Förarens flagga,Kartläsare,Kartläsarens flagga' && !LOOKS[1]!.place(car).choices(career).length, `${car}: ${open.map((p) => p.name).join(', ')}`);
}

// 8. The car as text: what is on it with its setting, apart from what is only owned, and no gaps on any car.
{
  const career = careerWith(GL);
  career.garage[GL] = { ...carWith(GL, ['airfilter', 'final1', 'pads']), settings: { final1: 2 } };
  delete career.garage[GL]!.fitted.pads;
  const [on, owned] = carText(career, GL).split('\n\n').slice(-2) as [string, string];
  const gaps = Object.keys(CAR_PRICES).filter((car) => /undefined|NaN/.test(carText(careerWith(car), car)));
  check('car as text', on.includes('[airfilter]') && on.includes('[final1:3]') && !on.includes('[pads]') && owned.includes('[pads]') && !owned.includes('[airfilter]') && !gaps.length, gaps.join(', ') || on.replaceAll('\n', ' '));
}

console.log(failures ? `\n${failures} checks failed.` : '\nAll the garage choices passed.');
if (failures) process.exit(1);
