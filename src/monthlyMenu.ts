/** A dev-only, self-contained simulation. Only the explicit weekly choice returns to the real weekly menu. */
import { day, month, monthlyRules, monthlyTable } from './monthlyView';
import { exampleMonth, SCENARIOS } from './career/monthlyExample';
import { formatTime } from './hud';
import { ordinal, t, tn } from './i18n';
import { backItem, showMenu, stepValue } from './menu';

type Example = ReturnType<typeof exampleMonth>;

function table({ scores, pending, you }: Example) {
  const title = pending ? t('Preliminärt', 'Provisional') : t('Slutställning', 'Final standings');
  const label = t('Poäng', 'Points');
  const gap = scores[0]!.points - you.points;
  const summary = pending ? t(`Vinn finalen för att gå om ${scores[0]!.id}`, `Win the final to overtake ${scores[0]!.id}`)
    : gap > 0 ? t(`${gap} poäng från seger`, `${gap} points off the winning score`) : t('Du vann', 'You won');
  return `<div class="facts"><div><span>${t('Exempel', 'Example')} · ${title}</span><b>${ordinal(you.place)} · ${you.points} ${label.toLowerCase()}</b></div></div>
    ${monthlyTable(scores.map(s => ({ ...s, name: tn(s.id), rounds: s.rounds.map(r => r ?? null) })), scores.indexOf(you))}
    <div class="count">${summary} · ${t('Tre bästa räknas', 'Best three count')}</div>`;
}

function calendar({ rounds, you, pending, next, weeklyOnly }: Example) {
  const rows = rounds.map(({ start, end, stage, car }, i) => {
    const finish = you.rounds[i];
    const points = finish && `${finish.points} p`;
    const status = finish ? `${ordinal(finish.place)} · ${formatTime(finish.time)} · ${i === you.dropped ? `<s>${points}</s> ${t('stryks', 'dropped')}` : points}`
      : i === you.rounds.length ? t('Återstår', 'Pending') : t('Missad', 'Missed');
    return `<div class="section"><h2>${i + 1} · ${day(start)} – ${day(end - 1)}</h2>
      <div>${tn(stage)} · ${car}</div><b>${status}</b></div>`;
  }).join('');
  const nextAt = pending ? rounds[3]!.start : next;
  const extra = weeklyOnly ? `<div>${day(weeklyOnly)} · ${t('Bara veckopris', 'Weekly prize only')}</div>` : '';
  return `<h1>${t('Dina deltävlingar', 'Your rounds')}</h1><div class="body">
    <b>${t('Nästa start', 'Next start')} · ${day(nextAt)} 00:00 UTC</b>${extra}${rows}</div>`;
}

export async function monthlyExampleMenu(): Promise<'weekly' | 'back'> {
  type Choice = 'scenario' | 'past' | 'rules' | 'weekly' | 'back';
  let past = false;
  let index = 0;
  let focus: Choice = 'scenario';
  const options = [t('Återstår', 'Pending'), ordinal(1), ordinal(2), ordinal(3), ordinal(4), t('Missad', 'Missed')];
  for (;;) {
    const view = exampleMonth(past, SCENARIOS[index]!);
    let direction = 1;
    const choice: Choice = await showMenu<Choice>({
      heading: `<h1>${t('Månadscup · Exempel', 'Monthly cup · Example')}</h1><div class="subtitle">${t('Påhittade resultat · Inga priser delas ut', 'Fictional results · No prizes awarded')}</div>`,
      title: month(view.rounds[0]!.start), side: true, aside: calendar(view), body: table(view),
      items: [
        ...(!past ? [{
          label: t('Simulera finalen', 'Simulate final'), detail: stepValue(options[index]!),
          value: 'scenario' as const, step: (d: -1 | 1) => { direction = d; },
        }] : []),
        { label: past ? t('Till december', 'Back to December') : t('Förra månaden', 'Previous month'), value: 'past' },
        { label: t('Poängregler', 'Scoring rules'), value: 'rules' },
        { label: tn('Veckans utmaning'), value: 'weekly' },
        backItem('back'),
      ],
      initial: focus, cancel: 'back',
    });
    if (choice === 'weekly' || choice === 'back') return choice;
    focus = choice;
    if (choice === 'scenario') index = (index + direction + SCENARIOS.length) % SCENARIOS.length;
    if (choice === 'past') past = !past;
    if (choice === 'rules') await monthlyRules(true);
  }
}
