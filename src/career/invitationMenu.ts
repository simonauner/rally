import type { Invitation, TestId } from '../account/invitation';
import { formatTime } from '../hud';
import { stageBackdrop } from '../images';
import { t, tn } from '../i18n';
import { backItem, showMenu } from '../menu';
import { stageByName } from '../physics/stage';
import { raceSpec } from './carClass';
import { formatMoney } from './career';
import { enterTest, pending, settleTest, TESTS } from './invitations';
import type { Launch } from './menus';
import { commit, line } from './menuParts';
import { loadCareer } from './store';

export const testTitle = () => t('Fabrikstest', 'Factory test');
export const targetText = (id: TestId) => t('Kör under', 'Beat') + ' ' + formatTime(TESTS[id].target);
const prize = (id: TestId) => id === 'brenner-1'
  ? t('En exklusiv inbjudan till Hoshis fabrikstest på Grinsbol.', 'An exclusive invitation to the Hoshi factory test on Grinsbol.')
  : formatMoney(TESTS[id].cash) + t(' och Hoshis blå fälgfärg till alla dina bilar.', ' and Hoshi blue rim paint for all your cars.');

export async function invitationMenu(): Promise<Launch | null> {
  const v = loadCareer().career.invitation;
  if (!v || !pending(v)) return null;
  const test = TESTS[v.id];
  const changed = stageByName(test.stage)?.version !== v.version;
  const choice = await showMenu({
    title: testTitle(), subtitle: test.car, side: true, hero: true, heroImage: stageBackdrop(test.stage),
    body: `<div class="facts"><div><small>${t('Sträcka', 'Stage')}</small><b>${tn(test.stage)}</b></div>
      <div><small>${t('Kör under', 'Beat')}</small><b>${formatTime(test.target)}</b></div></div>` +
      line(v.id === 'brenner-1'
        ? t('Du har öppnat klass 4. Brenner lånar ut en tävlingsbil om du vill utmana testföraren.',
          'You unlocked class 4. Brenner will lend you a works car to challenge the test driver.')
        : t('Du slog Brenners testförare. Nu vill Hoshi se dig köra.', 'You beat the Brenner driver. Now Hoshi wants to see you drive.')) +
      line(t('Fabriksutförande · klart väder · grusdäck', 'Factory spec · clear weather · gravel tyres')) +
      line(t('Belöning', 'Reward') + ' · ' + prize(v.id), 'ahead') +
      (v.best ? line(t('Bästa testtid', 'Best test time') + ' · ' + formatTime(v.best)) : '') +
      line(t('Obegränsat antal gratisförsök. Inget slutdatum. Priset delas ut en gång. Inga rekord eller klassvinster.',
        'Free retries with no expiry. One prize only. No records or class wins.')) +
      (changed ? line(t('Sträckan har ändrats. Testet kan inte köras på den nya versionen.', 'The stage changed. This test needs its original version.')) : ''),
    items: [
      ...(!changed ? [{ label: t('Starta fabrikstest', 'Start factory test'), value: 'start' }] : []),
      { label: t('Kör senare', 'Maybe later'), value: 'later' },
      { label: t('Tacka nej', 'Decline'), value: 'decline',
        confirm: () => t('Ta bort inbjudan permanent?', 'Permanently remove this invitation?') },
      backItem('back'),
    ], cancel: 'back',
  });
  const c = loadCareer().career;
  if (c.invitation?.id !== v.id || !pending(c.invitation)) return null;
  if (choice === 'decline') commit({ ...c, invitation: { ...c.invitation, state: 'declined' } });
  if (choice !== 'start') return null;
  const entry = enterTest(c, v.id);
  if (!entry) return null;
  const { career, loan, stage, run } = entry;
  commit(career);
  return { model: loan.model, stage, spec: raceSpec(loan.car, loan.parts), championship: null,
    weather: 'clear', tyre: 'gravel', invitation: run };
}

/** Commit at the finish line, before the result page can be interrupted. */
export function testResult(run: Invitation, time: number) {
  const before = loadCareer().career;
  const after = settleTest(before, run, time);
  if (after === before) return line(t('Testet kunde inte registreras.', 'This test could not be recorded.'));
  commit(after);
  return line(`<b>${formatTime(time)}</b> · ${targetText(run.id)}`) +
    (after.specialClaims?.includes(run.id)
      ? line(t('Du slog testföraren!', 'You beat the test driver!'), 'ahead') + line(prize(run.id))
      : line(t('Du kan försöka igen direkt eller återkomma senare.', 'Try again now or return later.')));
}
