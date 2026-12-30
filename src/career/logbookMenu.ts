import type { Showroom } from '../carSelect';
import type { CareerState } from '../account/protocol';
import { memories, nameCar } from './memoryMenu';
import { decimal, locale, t, tn } from '../i18n';
import { backItem, showMenu } from '../menu';
import { DIFFICULTY_LABEL } from '../settings';
import { formatMoney, isWorks, TIERS } from './career';
import { championshipById, DIFFICULTIES } from './championship';
import { gapSeconds } from './drama';
import { loadCareer, loadChampionship } from './store';
import { bookOf } from './ledger';
import { carLevel, statsOf } from './levels';
import { horsepower } from './logbook';

const row = (label: string, value: string | number) => `<tr><th>${label}</th><td>${value}</td></tr>`;
const note = (text: string) => `<div class="note-line">${text}</div>`;
const table = (rows: string[]) => `<table class="specs">${rows.join('')}</table>`;

function historyPages(c: CareerState, car: string) {
  const b = bookOf(c, car);
  const s = statsOf(c, car);
  const active = loadChampionship();
  const running = active?.car === car ? championshipById(active.id) : null;
  const firstEvent = b.firstEvent ?? running?.name;
  const wins = TIERS.flatMap(tier => DIFFICULTIES.flatMap(d => {
    const event = b.firstWins[tier + '-' + d];
    return event ? [row(t('Klass', 'Class') + ' ' + tier + ' · ' + DIFFICULTY_LABEL[d], tn(event))] : [];
  }));
  const partial = b.partial ? note(t('Äldre uppgifter är ofullständiga. Endast kända resultat och belopp visas.', 'Earlier records are incomplete. Only known results and amounts are shown.')) : '';
  const overview = (b.firstCar ? note(t('Din första bil', 'Your first car')) : '') + table([
    row(t('Senaste köp', 'Last purchased'), b.bought === undefined ? '—' : new Date(b.bought).toLocaleDateString(locale)),
    row(t('Nivå', 'Level'), carLevel(s, isWorks(car))),
    row(t('Körsträcka', 'Distance'), decimal(s.m / 1000) + ' km'),
    row(t('Etapper', 'Stages'), s.stages),
    row(t('Guld · silver · brons', 'Gold · silver · bronze'), [s.gold, s.silver, s.bronze].join(' · ')),
    row(t('Högsta effekt', 'Peak power'), Math.max(b.hp, horsepower(c, car)) + t(' hk', ' hp')),
    row(b.partial ? t('Första kända tävling', 'First known event') : t('Första tävling', 'First event'), firstEvent ? tn(firstEvent) : '—'),
    row(b.partial ? t('Första kända seger', 'First known win') : t('Första mästerskapsseger', 'First championship win'), b.firstWin ? tn(b.firstWin) : '—'),
  ]) + note(t('Statistiken följer modellen även efter återköp.', 'Model totals carry over after a repurchase.'));
  const margin = (m: typeof b.closest) => m ? tn(m.event) + ' · ' + gapSeconds(m.value) + ' s' : '—';
  const known = (n: number) => !n && b.partial ? '—' : n;
  const results = table([
    row(t('Starter · segrar', 'Starts · wins'), (s.champs + b.retired + Number(!!running)) + ' · ' + s.wins),
    row(t('Brutna mästerskap', 'Retirements'), known(b.retired)),
    row(t('Segersvit · längsta', 'Win streak · longest'), known(b.streak) + ' · ' + known(b.longest)),
    row(t('Knappaste seger', 'Closest win'), margin(b.closest)),
    row(t('Största seger', 'Widest win'), margin(b.widest)),
    row(t('Flest placeringar tagna', 'Most places gained'), b.comeback ? tn(b.comeback.event) + ' · +' + b.comeback.value : '—'),
  ]) + (wins.length ? '<h2>' + t('Första segrar', 'First wins') + '</h2>' + table(wins) : '');
  const money = b.costs;
  const paid = (n: number) => !n && b.partial ? '—' : formatMoney(n);
  const finances = table([
    row(t('Priser inkl. sponsorbonus', 'Prizes incl. sponsor bonus'), paid(money.prizes)),
    row(t('Bilköp', 'Car purchases'), paid(money.purchase)),
    row(t('Delar', 'Parts'), paid(money.parts)),
    row(t('Service', 'Service'), paid(money.service)),
    row(t('Reparationer', 'Repairs'), paid(money.repairs)),
    row(t('Utseende', 'Appearance'), paid(money.cosmetics)),
    ...(b.earlierUpgrades ? [row(t('Äldre köp · delar och utseende', 'Earlier parts and appearance'), paid(b.earlierUpgrades))] : []),
    row(t('Sparat med sponsorer', 'Sponsor savings'), paid(money.saved)),
  ]) + note(t('Kostnaderna visas efter rabatt.', 'Costs already include discounts.'));
  return [overview, results, finances].map(page => page + partial);
}

export async function showLogbook(car: string, room: Showroom, show: (c?: CareerState) => void) {
  const labels = [t('Bilen', 'Car'), t('Resultat', 'Results'), t('Ekonomi', 'Finances')];
  let page = 0;
  while (page >= 0) {
    const c = loadCareer().career;
    const nickname = c.logbooks?.[car]?.nickname;
    const choice = await showMenu<number>({
      title: t('Bilens historia', 'Car history'), subtitle: nickname ? nickname + ' · ' + car : car,
      tabs: labels.map((label, value) => ({ label, value, on: value === page })),
      body: historyPages(c, car)[page],
      items: [
        ...(page === 0 ? [
          { label: t('Minnen', 'Memories'), value: -2 },
          { label: t('Smeknamn', 'Nickname'), detail: nickname, value: -3 },
        ] : []),
        backItem(-1),
      ], cancel: -1,
    });
    if (choice === -2) await memories(car, room, show);
    else if (choice === -3) await nameCar(car);
    else page = choice;
  }
}
