import type { RivalHistory, RivalMeeting } from '../account/rivalHistory';
import { t, tn } from '../i18n';
import { gapSeconds } from './drama';
import { championshipById, startOrder, type ChampionshipProgress } from './championship';
import { rallyMark } from './championshipPreview';
import { rivalId, type Rival } from './rivals';

/** Follow the closest previous duel in this field, from the start list to the results. */
function opponent(p: ChampionshipProgress, history?: RivalHistory) {
  if (!history) return;
  return p.rivals?.flatMap(v => {
    const id = rivalId(v);
    return id && history[id] ? [{ id, name: v.name, meeting: history[id]! }] : [];
  }).sort((a, b) => Math.abs(a.meeting.gap) - Math.abs(b.meeting.gap))[0];
}

function gapText(gap: number) {
  if (!gap) return t('samma tid', 'level on time');
  const seconds = gapSeconds(Math.abs(gap));
  return t(`${seconds} s ${gap > 0 ? 'före dig' : 'efter dig'}`, `${seconds} s ${gap > 0 ? 'ahead of you' : 'behind you'}`);
}

const record = (m: RivalMeeting) => `${m.wins}–${m.losses}${m.ties ? t(` · oavgjorda: ${m.ties}`, ` · ties: ${m.ties}`) : ''}`;

function drivingStyle(style: Rival['style']) {
  switch (style) {
    case 'snow': return t('Snöspecialist', 'Snow specialist');
    case 'technical': return t('Snabb på krokiga vägar', 'Strong on twisting roads');
    case 'steady': return t('Jämn och säker', 'Consistent and careful');
    case 'attack': return t('Snabb men chansar', 'Fast but takes risks');
    case 'upper': return t('Stark i klass 3 och 4', 'Strong in classes 3 and 4');
  }
}

export function entryList(p: ChampionshipProgress, history?: RivalHistory) {
  const match = opponent(p, history);
  const event = match && championshipById(match.meeting.event);
  const note = match && t(`${match.name} var ${match.meeting.gap ? gapText(match.meeting.gap) : 'jämnsnabb med dig'} senast.`,
    `${match.name} finished ${gapText(match.meeting.gap)} last time.`);
  const previous = match ? `<div class="section"><h2>${t('Senaste mötet', 'Last meeting')} · ${event ? tn(event.name) + ' · ' : ''}${t('Klass', 'Class')} ${match.meeting.tier}</h2>
    ${note} <b>${t('Inbördes möten', 'Your record')} ${record(match.meeting)}</b></div>` : '';
  const local = rallyMark(p.id)?.local;
  const rows = startOrder(p).map((name, i) => {
    const player = name === 'Du';
    const rival = p.rivals?.find(v => v.name === name);
    const home = local && rival && rivalId(rival) === local;
    const style = [home && t('Hemmaförare', 'Local driver'), drivingStyle(rival?.style)].filter(Boolean).join(' · ');
    const car = player ? p.car : rival?.car;
    return `<tr${player ? ' class="you"' : ''}><th>${i + 1}. ${player ? tn(name) : name}${style ? `<br><small>${style}</small>` : ''}</th><td>${car ?? '–'}</td></tr>`;
  });
  return { note, html: `${previous}<table class="specs standings entry-list">${rows.join('')}</table>` };
}

export function rematchHeadline(p: ChampionshipProgress, before?: RivalHistory, after?: RivalHistory): string {
  const match = opponent(p, before);
  const result = match && after?.[match.id];
  if (!match || !result) return '';
  const revenge = match.meeting.gap > 0 && result.gap < 0;
  return `${revenge ? t('Revansch! ', 'Revenge! ') : ''}${match.name} · ${gapText(result.gap)} · ${record(result)}`;
}
