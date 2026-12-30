/** The decider compares cumulative times at full precision. standings puts the player first on a tie. */
import { decimal, ordinal, t } from '../i18n';
import { stagePace, standings, type Rival } from './rivals';

export function decider(rivals: Rival[] | undefined, times: number[], km: number, reference?: number, best?: number, stage = '') {
  if (!times.length || !rivals?.length || rivals.some((r) => r.times.length < times.length)) return null;
  const table = standings(rivals, times);
  const index = table.findIndex((s) => s.player);
  if (index === 2 && !table[3]) return null;
  const own = table[index]!.total;
  const compare = (i: number) => {
    const other = table[i]!;
    const gap = own - other.total;
    return { name: other.name, place: i + 1, gap, perKm: km > 0 ? Math.abs(gap) / km : undefined };
  };
  // Chase the podium from outside it, defend it in third, otherwise race for the win.
  const target = compare(index === 0 ? 1 : index === 2 ? 3 : index >= 3 ? 2 : 0);
  const nearby = [...new Set([0, index - 1, index + 1])]
    .filter((i) => i >= 0 && i < table.length && i !== index && i + 1 !== target.place)
    .map(compare);
  // Estimate from known pace and weather only. Never sample the actual final leg.
  const pace = stagePace(rivals.find((r) => r.name === target.name)!, stage);
  const estimate = reference ? reference * pace - target.gap : 0;
  const comparison = estimate > 0 && best ? { estimate, best } : undefined;
  return { place: index + 1, target, nearby, comparison };
}

export function finishStory(rivals: Rival[], times: number[]) {
  // Include each checkpoint's own leader, even if a different rival leads at the finish.
  const legs = times.map((_, i) => {
    const table = standings(rivals, times.slice(0, i + 1));
    const index = table.findIndex((s) => s.player);
    return { place: index + 1, margin: table[index]!.total - table[index === 0 ? 1 : 0]!.total };
  });
  const positions = legs.map((l) => l.place);
  const { place, margin } = legs.at(-1)!;
  const comeback = Math.max(...positions) - place;
  const recovered = Math.max(...legs.map((l) => l.margin)) - Math.max(0, margin);
  const lateLead = positions.length > 1 && (positions.at(-2) === 1) !== (place === 1);
  return { positions, margin, comeback, recovered: Math.max(0, recovered), lateLead };
}

export type FinishStory = ReturnType<typeof finishStory>;

/** A positive gap that rounds to zero is still a gap. */
export const gapSeconds = (seconds: number) => seconds > 0 && seconds < 0.005 ? '&lt;' + decimal(0.01, 2) : decimal(seconds, 2);

export function finishHeadline(story: FinishStory, closest?: number) {
  const margin = gapSeconds(Math.abs(story.margin));
  const win = story.margin <= 0;
  if (story.margin === 0) return t('Seger på samma tid!', 'You win on a tie!');
  if (win && closest !== undefined && -story.margin < closest)
    return t(`Bilens knappaste seger · ${margin} s!`, `This car's closest win · ${margin} s!`);
  if (win && -story.margin < 1) return t(`Seger med ${margin} s!`, `Victory by ${margin} s!`);
  if (story.lateLead) return win ? t('Seger på sista etappen!', 'Victory on the final stage!') : t('Tappade ledningen på sista etappen', 'Lead lost on the final stage');
  if (story.comeback >= 2) {
    const from = ordinal(Math.max(...story.positions));
    const to = ordinal(story.positions.at(-1)!);
    return t(`Från ${from} till ${to}!`, `From ${from} to ${to}!`);
  }
  return win ? t('Du vann mästerskapet!', 'You won the championship!') : undefined;
}
