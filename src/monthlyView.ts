import './monthlyMenu.css';
import type { MonthlyEntry } from './account/monthly';
import { MONTH_POINTS } from './career/monthly';
import { locale, t } from './i18n';
import { escapeHtml } from './keybinds';
import { backItem, showMenu } from './menu';

export const day = (at: number) => new Date(at).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const month = (at: number) => new Date(at).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function monthlyTable(entries: MonthlyEntry[], index: number) {
  const rows = entries.map((s, at) => {
    const cells = [0, 1, 2, 3].map(i => {
      const points = s.rounds[i]?.points ?? (i >= s.rounds.length ? '…' : '–');
      return `<td>${s.dropped === i ? `<s>${points}</s>` : points}</td>`;
    }).join('');
    return `<tr${at === index ? ' class="you"' : ''}><th><span class="place">${s.place}</span>${escapeHtml(s.name)}</th><td>${s.points}</td>${cells}</tr>`;
  }).join('');
  return `<table class="specs standings monthly-table"><tr><th>${t('Förare', 'Driver')}</th><th>${t('Poäng', 'Points')}</th><th>1</th><th>2</th><th>3</th><th>4</th></tr>${rows}</table>`;
}

export function scoringHtml(example = false) {
  return `<h2>${t('Plats 1–10', 'Places 1–10')}</h2><b>${MONTH_POINTS.join(' · ')}</b>
      <p>${t('De fyra första måndagarna i månaden startar varsin deltävling kl. 00:00 UTC. En femte måndag räknas bara i Veckans utmaning.', 'Rounds start at 00:00 UTC on the first four Mondays of the month. A fifth Monday counts only for the weekly challenge.')}</p>
      <p>${t('Din bästa giltiga tid varje vecka räknas. Lika tider delar plats och poäng. Efter tionde plats eller vid missad vecka får du noll.', 'Your best valid time each week counts. Equal times share place and points. A missed round or a finish outside the top ten scores zero.')}</p>
      <p>${t('De tre bästa resultaten räknas. Vid lika poäng avgör bästa placering, sedan näst bästa och tredje bästa. Är alla lika delas platsen.', 'Keep your best three results. Ties go to the best finish, then second best, then third best. Identical results share a place.')}</p>
      <p>${example ? t('Exemplet delar inte ut priser.', 'This example awards no prizes.') : t('Minst tre giltiga resultat och en pallplats ger en daterad pokal på ditt konto. Pokalen visas i månadens slutställning. Veckopriserna är oförändrade.', 'Three or more valid finishes and a podium place earn a dated trophy for your account. Find it in the final standings for that month. Weekly prizes stay the same.')}</p>`;
}

export async function monthlyRules(example = false) {
  await showMenu({
    title: example ? t('Exempel · Poäng', 'Example · Scoring') : t('Månadscup · Poäng', 'Monthly cup · Scoring'), side: true,
    body: scoringHtml(example),
    items: [backItem(false)], cancel: false,
  });
}
