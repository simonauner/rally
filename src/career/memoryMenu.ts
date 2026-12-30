import type { Honours, WinningBuild } from '../account/logbook';
import { isText, type CareerState } from '../account/protocol';
import type { Showroom } from '../carSelect';
import { t, tn } from '../i18n';
import { backItem, showMenu } from '../menu';
import { fittedLevels, isWorks, TIERS, type Tier } from './career';
import { bookOf } from './ledger';
import { horsepower } from './logbook';
import { eligible, rename, thresholds, toggleHonour, victoryPreview } from './memories';
import { card, commit, line, PAGE } from './menuParts';
import { VICTORY_PAINT } from './paints';
import { loadCareer } from './store';

export async function nameCar(car: string) {
  let value = loadCareer().career.logbooks?.[car]?.nickname ?? '';
  let problem = false;
  for (;;) {
    const save = await showMenu<boolean>({
      title: t('Smeknamn', 'Nickname'), subtitle: car,
      body: (problem ? line(t('Kontrollera namnet.', 'Check the name.'), 'behind') : '') +
        line(t('Högst 24 tecken. Använd bokstäver, siffror och mellanslag. Lämna tomt för att ta bort namnet.',
          'Up to 24 characters. Use letters, numbers and spaces. Leave blank to remove the name.')),
      input: { placeholder: car, value, onDone: v => { value = v.trim().normalize('NFC'); } },
      items: [{ label: t('Spara', 'Save'), value: true }, backItem(false)], cancel: false,
    });
    if (!save) return;
    if (value && !isText(value)) { problem = true; continue; }
    const now = loadCareer().career;
    if (now.garage[car]) commit(rename(now, car, value));
    return;
  }
}

type Show = (c?: CareerState) => void;

async function preview(car: string, tier: Tier, victory: WinningBuild, show: Show) {
  const view = victoryPreview(car, victory);
  const fitted = fittedLevels(view, car);
  const missing = Object.keys(victory.parts).some(id => fitted[id] !== victory.parts[id]);
  show(view);
  await showMenu({
    ...PAGE, title: tn(victory.event), subtitle: t('Klass', 'Class') + ' ' + tier + ' · ' + car,
    aside: card(line(horsepower(view, car) + t(' hk', ' hp') + ' · ' + Object.keys(fitted).length + t(' delar', ' parts')) +
      line(t('Förhandsvisning. Din bil ändras inte.', 'Preview only. Your car stays as it is.')) +
      (missing ? line(t('Vissa delar har utgått eller ändrats.', 'Some parts have changed or been retired.')) : '')),
    items: [backItem('')], cancel: '',
  });
}

export async function memories(car: string, room: Showroom, show: Show) {
  const names: Record<keyof Honours, string> = {
    stars: t('Segerstjärnor', 'Victory stars'),
    plaque: t('Plakett i kupén', 'Cockpit plaque'),
    badge: t('Jubileumsemblem', 'Jubilee emblem'),
  };
  const restore = room.keepView();
  let selected: string | undefined;
  try {
    for (;;) {
      const c = loadCareer().career;
      if (!c.garage[car]) return;
      const b = bookOf(c, car);
      const wins = c.cars?.[car]?.wins ?? 0;
      const builds = TIERS.flatMap(tier => {
        const v = b.victories?.[tier];
        return v ? [{ label: tn(v.event), detail: t('Visa klass', 'View class') + ' ' + tier, value: String(tier) }] : [];
      });
      const paint = isWorks(car) ? '' : line(wins >= VICTORY_PAINT.wins
        ? t('Segerblå finns nu bland bilens lacker.', 'Victory blue is available among the car’s paints.')
        : t('Vid 25 segrar får du metalliclacken Segerblå.', 'Win 25 championships to earn metallic Victory blue.'));
      const choice = await showMenu<string>({
        ...PAGE, title: t('Minnen', 'Memories'), subtitle: b.nickname ?? car,
        aside: card(line(t('Mästerskapssegrar', 'Championship wins') + ' · ' + wins) + paint +
          line(t('Här kan du se bilen från den första sparade segern i varje klass.', 'See the car from the first recorded win in each class here.'))),
        items: [
          ...builds,
          ...(Object.keys(names) as (keyof Honours)[]).map(item => {
            const locked = !eligible(c, car, item);
            const goal = thresholds[item] + t(thresholds[item] === 1 ? ' seger' : ' segrar', thresholds[item] === 1 ? ' win' : ' wins');
            return { label: names[item], value: item, locked, detail: locked ? goal : b.honours?.[item] ? t('På', 'On') : t('Av', 'Off'), denied: () => locked && goal };
          }),
          backItem(''),
        ],
        initial: selected, cancel: '',
      });
      if (!choice) return;
      selected = choice;
      const tier = TIERS.find(k => String(k) === choice);
      if (tier) {
        await preview(car, tier, b.victories![tier]!, show);
        show();
        continue;
      }
      const updated = toggleHonour(loadCareer().career, car, choice as keyof Honours);
      commit(updated);
      show();
      room.turnTo(choice === 'plaque' ? 'screen' : 'window');
    }
  } finally {
    restore();
    show();
  }
}
