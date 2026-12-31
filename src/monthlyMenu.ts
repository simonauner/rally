/** A dev-only, self-contained simulation. Only the explicit weekly choice returns to the real weekly menu. */
import './monthlyMenu.css';
import { MONTH_POINTS } from './career/monthly';
import { exampleMonth, SCENARIOS } from './career/monthlyExample';
import { formatTime } from './hud';
import { locale, ordinal, t, tn } from './i18n';
import { backItem, showMenu, stepValue } from './menu';

const day = (at: number) => new Date(at).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const month = (at: number) => new Date(at).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
type Example = ReturnType<typeof exampleMonth>;

function table({ scores, pending, you }: Example) {
  const title = pending ? t('Preliminärt', 'Provisional') : t('Slutställning', 'Final standings');
  const label = t('Poäng', 'Points');
  const gap = scores[0]!.points - you.points;
  const summary = pending ? t(`Vinn finalen för att gå om ${scores[0]!.id}`, `Win the final to overtake ${scores[0]!.id}`)
    : gap > 0 ? t(`${gap} poäng från seger`, `${gap} points off the winning score`) : t('Du vann', 'You won');
  const rows = scores.map(s => {
    const cells = [0, 1, 2, 3].map(i => {
      const points = s.rounds[i]?.points ?? (i >= s.rounds.length ? '…' : '–');
      return `<td>${s.dropped === i ? `<s>${points}</s>` : points}</td>`;
    }).join('');
    return `<tr${s === you ? ' class="you"' : ''}><th><span class="place">${s.place}</span>${tn(s.id)}</th><td>${s.points}</td>${cells}</tr>`;
  }).join('');
  return `<div class="facts"><div><span>${t('Exempel', 'Example')} · ${title}</span><b>${ordinal(you.place)} · ${you.points} ${label.toLowerCase()}</b></div></div>
    <table class="specs standings monthly-table"><tr><th>${t('Förare', 'Driver')}</th><th>${label}</th><th>1</th><th>2</th><th>3</th><th>4</th></tr>${rows}</table>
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

async function rules() {
  await showMenu({
    title: t('Exempel · Poäng', 'Example · Scoring'), side: true,
    body: `<h2>${t('Plats 1–10', 'Places 1–10')}</h2><b>${MONTH_POINTS.join(' · ')}</b>
      <p>${t('De fyra första måndagarna i månaden startar varsin deltävling kl. 00:00 UTC. En femte måndag räknas bara i Veckans utmaning.', 'Rounds start at 00:00 UTC on the first four Mondays of the month. A fifth Monday counts only for the weekly challenge.')}</p>
      <p>${t('Din bästa giltiga tid varje vecka räknas. Lika tider delar plats och poäng. Efter tionde plats eller vid missad vecka får du noll.', 'Your best valid time each week counts. Equal times share place and points. A missed round or a finish outside the top ten scores zero.')}</p>
      <p>${t('De tre bästa resultaten räknas. Vid lika poäng avgör bästa placering, sedan näst bästa och tredje bästa. Är alla lika delas platsen.', 'Keep your best three results. Ties go to the best finish, then second best, then third best. Identical results share a place.')}</p>
      <p>${t('I förslaget krävs tre giltiga resultat och en pallplats för pris. Exemplet delar inte ut priser.', 'Proposed podium prizes require three valid finishes. This example awards no prizes.')}</p>`,
    items: [backItem(false)], cancel: false,
  });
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
    if (choice === 'rules') await rules();
  }
}
