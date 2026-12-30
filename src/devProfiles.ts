/**
 * Ready-made careers for trying things out on the dev server: `?profil=<id>`, or Profiler in the career menu. Each is
 * played under its own keys in this tab (devProfile in dev.ts) and starts afresh when picked; the browser's own career
 * is left alone and nothing is synced. Loaded only on the dev server.
 */

import type { CareerState } from './account/protocol';
import { catchUp, championshipEvent, recordChampionship, recordRun } from './career/achievements';
import { carWith, isWorks, localDay, logged, newCareer, serviceBill, stageTargets, tierOf, upgradesFor, type Tier } from './career/career';
import { CHAMPIONSHIPS, championshipKm, championshipPrize, withFinish, withWin, type CarDamage, type Difficulty } from './career/championship';
import { bookOf, withBook } from './career/ledger';
import { captureVictory } from './career/memories';
import { VICTORY_PAINT } from './career/paints';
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
  wins?: { car: string; count: number; tier?: Tier; difficulty?: Difficulty }[];
  deals?: string[];
  /** The offers that wait; without them they are drawn for when the career opens. */
  offers?: string[];
}

const LJUNG = 'Ljung 1600 S';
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
  { id: 'utokat', name: t('Utökat avtal', 'Extended deal'), about: t('8 segrar. STOPPA och Kolvex vill utöka samarbetet, Lyktglas vill synas på bilen.', '8 wins. STOPPA and Kolvex want to extend their deals, Lyktglas its name on the car.'), money: 120_000, cars: { [GL]: 'half', [KAZE]: 'half' }, wins: [{ car: GL, count: 5 }, { car: KAZE, count: 3 }], deals: ['STOPPA', 'Kolvex'], offers: ['STOPPA', 'Kolvex', 'Lyktglas'] },
  { id: 'minnen', name: t('Minnen', 'Memories'), about: t('En Ljung med 25 segrar, segertecken och två tidigare byggen.', 'A Ljung with 25 wins, victory marks and two past builds.'), money: 120_000, cars: { [LJUNG]: 'all' }, wins: [{ car: LJUNG, count: 18 }, { car: LJUNG, count: 7, tier: 2 }] },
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
  const wins = (p.wins ?? []).flatMap(({ car, count, tier = tierOf(car), difficulty = 'easy' as const }) => CHAMPIONSHIPS.slice(0, count).map((def) => ({ car, def, difficulty, tier })));
  wins.forEach(({ car, def, difficulty, tier }, i) => {
    // Silver times all the way.
    const times = def.legs.map((leg) => stageTargets(leg, tier)![1]);
    const total = times.reduce((a, b) => a + b, 0);
    def.legs.forEach((stage, leg) => (c = recordRun(c, { mode: 'championship', stage, car, tier, time: times[leg]!, before: null, after: WHOLE })));
    c = recordChampionship(c, { ...championshipEvent(c, def, car, 1, difficulty, times, true, 0), tier });
    c = withWin(withFinish(c, def, 1, total, car), def, tier, difficulty);
    const { end } = serviceBill(c, car, championshipKm(def) * 1000, 0);
    c = { ...c, garage: { ...c.garage, [car]: { ...c.garage[car]!, metres: end } } };
    // An hour apart, the last one an hour ago.
    const { prize } = championshipPrize(def, tier, 1, difficulty);
    c = logged(c, { kind: 'championship', name: def.name, car, tier, place: 1, of: 8, time: total, difficulty, amount: prize }, now - (wins.length - i) * 3_600_000);
  });
  if (p.id === 'minnen') {
    const b = bookOf(c, LJUNG);
    const first = captureVictory(c, LJUNG, CHAMPIONSHIPS[0]!.name, {})!;
    const second = captureVictory(c, LJUNG, CHAMPIONSHIPS[0]!.name)!;
    c = withBook(c, LJUNG, { ...b, nickname: 'Blåbäret', honours: { stars: true, badge: true, plaque: true },
      victories: {
        1: { ...first, wins: 0 },
        2: { ...second, wins: 18, paint: 0xc8141c, look: { texts: { number: '18' } }, honours: { stars: true } },
      },
    });
    c.garage[LJUNG] = { ...c.garage[LJUNG]!, paint: VICTORY_PAINT.color, classSeen: 2, look: { texts: { number: '25', driver: 'A. Lind', codriver: 'S. Alm' } } };
  }
  // The levels and achievements are met, but their money is not wanted: the profile says how much there is.
  c = { ...catchUp(c, now).career, money: p.money };
  return p.deals ? { ...c, sponsors: { deals: p.deals.map((name) => ({ name, since: 0 })), called: p.deals, wins: p.offers ? wins.length : p.deals.length, ...(p.offers && { offers: p.offers }) } } : c;
}

/** Switches to a profile from its start, or with null to the browser's own career, and opens the career menu. */
export function startProfile(id: string | null) {
  const p = PROFILES.find((x) => x.id === id);
  if (p) {
    for (const key of Object.keys(localStorage)) if (key.endsWith(keyFor('', p.id))) localStorage.removeItem(key);
    localStorage.setItem(keyFor(careerStoreKey, p.id), JSON.stringify({ career: buildProfile(p), updatedAt: Date.now() }));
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
