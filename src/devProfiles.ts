/**
 * Ready-made careers for trying things out on the dev server: `?profil=<id>`, or Profiler in the career menu. Each is
 * played under its own keys in this tab (devProfile in dev.ts) and starts afresh when picked; the browser's own career
 * is left alone and nothing is synced. Loaded only on the dev server.
 */

import type { CareerState } from './account/protocol';
import { catchUp, championshipEvent, recordChampionship, recordRun } from './career/achievements';
import { carWith, isWorks, localDay, logged, newCareer, serviceBill, stageTargets, tierOf, upgradesFor, type Tier } from './career/career';
import { CHAMPIONSHIPS, championshipKm, championshipPrize, historyDifficulty, withFinish, withWin, type CarDamage, type Difficulty } from './career/championship';
import { bookOf, withBook } from './career/ledger';
import { MASTERS_QUALIFIED, MASTERS_TROPHY } from './career/masters';
import { careerStoreKey, keyFor } from './career/store';
import { devProfile, setDevProfile } from './dev';
import { t } from './i18n';
import { CARS } from './physics/params';

interface Profile {
  id: string;
  name: string;
  about: string;
  money: number;
  /** The cars and how many of their parts are fitted, the cheapest first. */
  cars: Record<string, 'none' | 'half' | 'all'>;
  /** The first championships won in a class, all in one car. */
  wins?: { car: string; count: number; difficulty?: Difficulty; start?: number }[];
  runnerUp?: { car: string; championship: number };
  deals?: string[];
  extensions?: Record<string, number>;
  /** The offers that wait; without them they are drawn for when the career opens. */
  offers?: string[];
}

const GL = 'Kvarn 240 GL';
const KAZE = 'Kaze 1.8 R';
const SORA = 'Sora 2.0 Turbo';
const HOSHI = 'Hoshi 2.0 4WD Rally';
const ALL = CARS.map((m) => m.make().name);

export const PROFILES: Profile[] = [
  { id: 'ny', name: t('Ny spelare', 'New player'), about: t('Ingen bil, startpengarna orörda.', 'No car, the starting money untouched.'), money: newCareer().money, cars: {} },
  { id: 'original', name: t('Första bilen', 'First car'), about: t('240 GL i original, inget kört.', 'A stock 240 GL, nothing driven.'), money: 10_000, cars: { [GL]: 'none' } },
  { id: '1-seger', name: t('1 seger', '1 win'), about: t('240 GL med hälften av delarna. Första sponsorn hör av sig.', 'A 240 GL with half its parts. The first sponsor calls.'), money: 15_000, cars: { [GL]: 'half' }, wins: [{ car: GL, count: 1 }] },
  { id: '3-segrar-original', name: t('3 segrar, original', '3 wins, stock'), about: t('Ljung i original. Sponsorer hör av sig, alla delar kvar att köpa.', 'A stock Ljung. Sponsors call, every part left to buy.'), money: 60_000, cars: { 'Ljung 1600 S': 'none' }, wins: [{ car: 'Ljung 1600 S', count: 3 }] },
  { id: '3-segrar-byggd', name: t('3 segrar, fullbyggd', '3 wins, fully built'), about: t('240 GL med alla delar. Sponsorer hör av sig, bara service att spara på.', 'A 240 GL with every part. Sponsors call, only service to save on.'), money: 60_000, cars: { [GL]: 'all' }, wins: [{ car: GL, count: 3 }] },
  { id: 'klass-2', name: t('Ny i klass 2', 'New in class 2'), about: t('5 segrar. Fullbyggd 240 GL och Kaze i original, avtal med STOPPA och BRUMM.', '5 wins. A fully built 240 GL and a stock Kaze, deals with STOPPA and BRUMM.'), money: 40_000, cars: { [GL]: 'all', [KAZE]: 'none' }, wins: [{ car: GL, count: 5 }], deals: ['STOPPA', 'BRUMM'] },
  { id: '8-segrar', name: t('8 segrar', '8 wins'), about: t('Tre bilar i klass 1 och 2. Avtal med fyra sponsorer, fler hör av sig.', 'Three cars in classes 1 and 2. Deals with four sponsors, more call.'), money: 120_000, cars: { [GL]: 'all', [KAZE]: 'half', 'Bayern 3 Sport': 'none' }, wins: [{ car: GL, count: 5 }, { car: KAZE, count: 3 }], deals: ['STOPPA', 'Andas Filter', 'BRUMM', 'Lyktglas'] },
  { id: '15-segrar', name: t('15 segrar', '15 wins'), about: t('Klass 4 öppen, med en fabriksbil i garaget. Huvudsponsorn att välja, avtal med fem sponsorer.', 'Class 4 open, with a works car in the garage. The main sponsor to choose, deals with five sponsors.'), money: 300_000, cars: { [GL]: 'all', [KAZE]: 'all', [SORA]: 'half', [HOSHI]: 'none' }, wins: [{ car: GL, count: 5 }, { car: KAZE, count: 5 }, { car: SORA, count: 5 }], deals: ['STOPPA', 'VäxelVerket', 'Andas Filter', 'Kulörverket', 'Lyktglas'] },
  { id: 'kalender', name: t('Rallykalender', 'Rally calendar'), about: t('Klass 3 med en andraplats, segrar på fyra nivåer och två öppna mästerskap kvar att prova.', 'Class 3 with a second place, wins on four levels and two open championships left to try.'),
    money: 300_000, cars: { [GL]: 'none', [KAZE]: 'none', [SORA]: 'half' },
    wins: [{ car: GL, count: 5 }, { car: KAZE, count: 5 }, { car: SORA, count: 1, difficulty: 'elite' },
      { car: SORA, start: 1, count: 1 }, { car: SORA, start: 2, count: 1, difficulty: 'medium' },
      { car: SORA, start: 4, count: 1, difficulty: 'hard' }, { car: SORA, start: 5, count: 1 }],
    runnerUp: { car: SORA, championship: 3 } },
  { id: 'utokat', name: t('Utökat avtal', 'Extended deal'), about: t('8 segrar. STOPPA och Kolvex vill utöka samarbetet, Lyktglas vill synas på bilen.', '8 wins. STOPPA and Kolvex want to extend their deals, Lyktglas its name on the car.'), money: 120_000, cars: { [GL]: 'half', [KAZE]: 'half' }, wins: [{ car: GL, count: 5 }, { car: KAZE, count: 3 }], deals: ['STOPPA', 'Kolvex'], extensions: { Kolvex: 1 }, offers: ['STOPPA', 'Kolvex', 'Lyktglas'] },
  { id: 'elit', name: t('Första elitsegern', 'First Elite win'), about: t('240 GL med elitpokalen från Skogsrallyt och en ny fälgfärg i garaget.', 'A 240 GL with the Forest Rally Elite trophy and a new rim colour in the garage.'), money: 60_000, cars: { [GL]: 'none' }, wins: [{ car: GL, count: 1, difficulty: 'elite' }] },
  { id: 'mastare', name: t('Mästarfinalens slutsekvens', 'Masters Final ending'), about: t('Visa slutsekvensen direkt efter första segern.', 'Preview the ending after the first win.'),
    money: 500_000, cars: { [GL]: 'half', [KAZE]: 'none', [SORA]: 'half', [HOSHI]: 'none' },
    wins: [{ car: GL, count: 5 }, { car: KAZE, count: 5 }, { car: SORA, count: 14 }, { car: HOSHI, count: 1 }] },
  { id: 'allt', name: t('Allt vunnet på lätt', 'Everything won on easy'), about: t('Alla bilar, fullbyggda, och alla mästerskap i alla klasser. Inga avtal än.', 'Every car, fully built, and every championship in every class. No deals yet.'), money: 5_000_000, cars: Object.fromEntries(ALL.map((car) => [car, 'all'])), wins: [GL, KAZE, SORA, HOSHI].map((car) => ({ car, count: CHAMPIONSHIPS.length })) },
];

const WHOLE: CarDamage = { body: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, wheels: [0, 0, 0, 0], powerFactor: 1, lamps: [0, 0] };

/** The profile's career, driven with the game's own rules so that levels, achievements, service and history follow. */
export function buildProfile(p: Profile, now = Date.now()): CareerState {
  let c: CareerState = { ...newCareer(), bonusDay: localDay(new Date(now)) };
  for (const [car, share] of Object.entries(p.cars)) {
    const parts = isWorks(car) ? [] : upgradesFor(car).filter((u) => !u.retired).sort((a, b) => a.price - b.price);
    const fitted = parts.slice(0, share === 'all' ? parts.length : share === 'half' ? Math.round(parts.length / 2) : 0);
    c = { ...c, garage: { ...c.garage, [car]: { ...carWith(car, fitted.map((u) => u.id)), factoryPaints: true } } };
  }
  const wins = (p.wins ?? []).flatMap(({ car, count, start = 0, difficulty = 'easy' as const }) =>
    CHAMPIONSHIPS.slice(start, start + count).map((def) => ({ car, def, difficulty, place: 1 })));
  const results = [...wins];
  if (p.runnerUp) results.push({ car: p.runnerUp.car, def: CHAMPIONSHIPS[p.runnerUp.championship]!, difficulty: 'medium', place: 2 });
  results.forEach(({ car, def, difficulty, place }, i) => {
    const tier: Tier = tierOf(car);
    // Silver times all the way.
    const times = def.legs.map((leg) => stageTargets(leg, tier)![1]);
    const total = times.reduce((a, b) => a + b, 0);
    def.legs.forEach((stage, leg) => (c = recordRun(c, { mode: 'championship', stage, car, time: times[leg]!, before: null, after: WHOLE })));
    c = recordChampionship(c, championshipEvent(c, def, car, place, difficulty, times, true, 0));
    c = withFinish(c, def, place, total, car);
    if (place === 1) c = withWin(c, def, tier, difficulty);
    const { end } = serviceBill(c, car, championshipKm(def) * 1000, 0);
    c = { ...c, garage: { ...c.garage, [car]: { ...c.garage[car]!, metres: end } } };
    // An hour apart, the last one an hour ago.
    const { prize } = championshipPrize(def, tier, place, difficulty);
    c = logged(c, { kind: 'championship', name: def.name, car, place, of: 8, time: total, tier, ...historyDifficulty(difficulty), amount: prize }, now - (results.length - i) * 3_600_000);
  });
  if (p.id === 'mastare') {
    c = withBook(c, GL, { ...bookOf(c, GL), firstCar: true });
    c = withBook(c, KAZE, { ...bookOf(c, KAZE), closest: { event: CHAMPIONSHIPS[0]!.name, value: 0.18 } });
    c = { ...c, masters: { car: HOSHI, tier: 4, time: 2147.62, place: 1 },
      specialClaims: [MASTERS_QUALIFIED, MASTERS_TROPHY, 'masters-podium'],
      rivalHistory: { r05: { wins: 4, losses: 3, ties: 0, tier: 2, gap: -0.18, event: CHAMPIONSHIPS[0]!.id } } };
  }
  // The levels and achievements are met, but their money is not wanted: the profile says how much there is.
  c = { ...catchUp(c, now).career, money: p.money };
  return p.deals ? { ...c, sponsors: { deals: p.deals.map((name) => ({ name, since: 0, level: p.extensions?.[name] })), called: p.deals, wins: p.offers ? wins.length : p.deals.length, ...(p.offers && { offers: p.offers }) } } : c;
}

/** Switches to a profile from its start, or with null to the browser's own career, and opens the career menu. */
export async function startProfile(id: string | null) {
  const p = PROFILES.find((x) => x.id === id);
  if (p) {
    for (const key of Object.keys(localStorage)) if (key.endsWith(keyFor('', p.id))) localStorage.removeItem(key);
    const career = buildProfile(p);
    localStorage.setItem(keyFor(careerStoreKey, p.id), JSON.stringify({ career, updatedAt: Date.now() }));
    if (p.id === 'mastare' && career.masters) {
      const { mastersEnding } = await import('./career/mastersEnding');
      document.getElementById('boot')?.remove();
      await mastersEnding(career, career.masters.car, career.masters.time, true);
    }
  }
  setDevProfile(p?.id ?? null);
  location.href = `${location.pathname}?karriar=0${new URLSearchParams(location.search).has('webgl') ? '&webgl' : ''}`;
}

/** Dev server only: the profiles to choose between. Picking one loads the page again. */
export async function profileMenu() {
  // Here rather than at the top: the tests import this file, and Node can't load the menu's sounds.
  const { backItem, showMenu } = await import('./menu');
  const id = await showMenu<string>({
    title: t('Profiler', 'Profiles'),
    subtitle: 'dev',
    body: t('Färdiga karriärer att testa med. En profil börjar om från början när du väljer den. Din egen karriär rörs inte.', 'Ready-made careers to test with. A profile starts afresh when you pick it. Your own career is left alone.'),
    items: [
      { label: t('Egen karriär', 'Own career'), note: t('Den som sparas i webbläsaren.', 'The one saved in the browser.'), value: 'own', chosen: !devProfile },
      ...PROFILES.map((p) => ({ label: p.name, note: p.about, value: p.id, chosen: p.id === devProfile })),
      backItem(''),
    ],
    initial: devProfile ?? 'own',
    cancel: '',
  });
  if (!id) return;
  startProfile(id === 'own' ? null : id);
  // The page is on its way out; nothing more is to be shown.
  await new Promise(() => {});
}
