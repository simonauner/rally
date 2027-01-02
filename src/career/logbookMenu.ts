import type { CareerState } from '../account/protocol';
import { decimal, locale, t, tn } from '../i18n';
import { carImage } from '../images';
import { factTile } from '../stageMenu';
import { backItem, showMenu } from '../menu';
import { DIFFICULTY_LABEL } from '../settings';
import { formatMoney, isWorks, TIERS } from './career';
import { championshipById, DIFFICULTIES } from './championship';
import { gapSeconds } from './drama';
import { isCup } from './cupDefs';
import { loadChampionship } from './store';
import { bookOf } from './ledger';
import { carLevel, statsOf } from './levels';
import { horsepower } from './logbook';

const row = (label: string, value: string | number) => `<tr><th>${label}</th><td>${value}</td></tr>`;
const note = (text: string) => `<div class="note-line">${text}</div>`;
const table = (rows: string[]) => `<table class="specs">${rows.join('')}</table>`;

export async function showLogbook(c: CareerState, car: string) {
  const b = bookOf(c, car);
  const s = statsOf(c, car);
  const active = loadChampionship();
  const running = active?.car === car && !isCup(active.id) ? championshipById(active.id) : null;
  const firstEvent = b.firstEvent ?? running?.name;
  const wins = TIERS.flatMap(tier => DIFFICULTIES.flatMap(d => {
    const event = d === 'elite' ? b.firstElite?.[tier] : b.firstWins[tier + '-' + d];
    return event ? [row(t('Klass', 'Class') + ' ' + tier + ' · ' + DIFFICULTY_LABEL[d], tn(event))] : [];
  }));
  const partial = b.partial ? note(t('Äldre uppgifter är ofullständiga. Endast kända resultat och belopp visas.', 'Earlier records are incomplete. Only known results and amounts are shown.')) : '';
  const preview = `<div class="rally-preview">
    <strong>${t('Nivå', 'Level')} ${carLevel(s, isWorks(car))}${b.firstCar ? ' · ' + t('Din första bil', 'Your first car') : ''}</strong>
    <h2>${car}</h2><div class="route-facts"><div class="facts">
      ${factTile(t('Körsträcka', 'Distance'), decimal(s.m / 1000) + ' km')}
      ${factTile(t('Etapper', 'Stages'), String(s.stages))}
      ${factTile(t('Segrar', 'Wins'), String(s.wins))}
    </div></div></div>`;
  const overview = table([
    row(t('Senaste köp', 'Last purchased'), b.bought === undefined ? '—' : new Date(b.bought).toLocaleDateString(locale)),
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
  const pages = [overview, results, finances];
  const labels = [t('Bilen', 'Car'), t('Resultat', 'Results'), t('Ekonomi', 'Finances')];
  let page = 0;
  while (page >= 0) {
    page = await showMenu<number>({
      title: t('Bilens historia', 'Car history'), side: true, hero: true, calendar: 'stage', heroImage: carImage(car),
      tabs: labels.map((label, value) => ({ label, value, on: value === page })),
      body: preview, itemsIntro: `<div class="entry-results"><div>${pages[page]}${partial}</div></div>`,
      items: [backItem(-1)], cancel: -1,
    });
  }
}
