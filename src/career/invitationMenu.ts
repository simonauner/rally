import type { Invitation, TestId } from '../account/invitation';
import { devProfile } from '../dev';
import { formatDelta, formatTime } from '../hud';
import { carImage, stageBackdrop } from '../images';
import { t, tn } from '../i18n';
import { backItem, showMenu } from '../menu';
import { stageByName } from '../physics/stage';
import { factTile } from '../stageMenu';
import { raceSpec } from './carClass';
import { formatMoney } from './career';
import { completeTest, enterTest, pending, settleTest, TESTS } from './invitations';
import type { Launch } from './menus';
import { availableRims } from './levels';
import { commit, line } from './menuParts';
import { keyFor, loadCareer, saveUnlocks } from './store';

export const testTitle = () => t('Fabrikstest', 'Factory test');
export const targetText = (id: TestId) => t('Kör under', 'Beat') + ' ' + formatTime(TESTS[id].target);
function prizeHtml(id: TestId, won = false) {
  if (id === 'kaze-1' || id === 'sora-1') return `<div class="prize"><small>${t('Belöning', 'Reward')}</small><b>${won ? '+' : ''}${formatMoney(TESTS[id].cash)}</b></div>`;
  const next = TESTS['hoshi-1'];
  const title = id === 'brenner-1'
    ? t('Hoshis fabrikstest', 'Hoshi factory test')
    : (won ? '+' : '') + formatMoney(TESTS[id].cash);
  const detail = id === 'brenner-1'
    ? `${next.car} · ${tn(next.stage)}`
    : t('Hoshis blå fälgfärg till alla dina bilar', 'Hoshi blue rim paint for all your cars');
  return `<div class="prize"><small>${won ? t('Din belöning', 'Your reward') : t('Belöning', 'Reward')}</small><b>${title}</b></div><div>${detail}</div>`;
}

// Like the other menu badges, remember this per browser and profile. Dismissing
// the toast leaves the badge until the invitation itself has been opened.
type NoticeId = TestId | 'challenge';
const noticeKey = (id: NoticeId) => keyFor('rally.invitation.' + id, devProfile);
const memory = new Map<NoticeId, string>();

export function invitationNotice(v: Invitation) {
  if (!pending(v) || v.attempts > 0) return 'opened';
  return noticeStatus(v.id);
}

export function noticeStatus(id: NoticeId) {
  try {
    return localStorage.getItem(noticeKey(id)) ?? memory.get(id);
  } catch {
    return memory.get(id);
  }
}

export function markInvitation(id: NoticeId, state: 'shown' | 'opened' | `${number}`) {
  memory.set(id, state);
  try {
    localStorage.setItem(noticeKey(id), state);
  } catch {
    // Storage unavailable: keep the status for this session.
  }
}

export async function invitationMenu(): Promise<Launch | null> {
  const v = loadCareer().career.invitation;
  if (!v || !pending(v)) return null;
  markInvitation(v.id, 'opened');
  const test = TESTS[v.id];
  const changed = stageByName(test.stage)?.version !== v.version;
  const choice = await showMenu({
    title: testTitle(), subtitle: test.car, side: true, hero: true, heroImage: carImage(test.car) ?? stageBackdrop(test.stage),
    body: `<div class="prize test-target"><small>${t('Kör under', 'Beat')}</small><b>${formatTime(test.target)}</b><span class="chip">${tn(test.stage)}</span></div>` +
      `<div class="facts">${factTile(t('Väder', 'Weather'), t('Klart', 'Clear'))}${factTile(t('Däck', 'Tyres'), t('Grus', 'Gravel'))}${v.best ? factTile(t('Din bästa', 'Your best'), formatTime(v.best)) : ''}</div>` +
      `<div class="section"><h2>${t('Uppdrag', 'Challenge')}</h2>${v.id === 'kaze-1' || v.id === 'sora-1'
        ? t(`Du har öppnat klass ${v.id === 'kaze-1' ? 2 : 3}. Slå testförarens tid i den lånade bilen.`,
          `You unlocked class ${v.id === 'kaze-1' ? 2 : 3}. Beat the test driver’s time in the loan car.`)
        : v.id === 'brenner-1'
        ? t('Du har öppnat klass 4. Slå Brenners testförare i en lånad bil i fabriksutförande.',
          'You unlocked class 4. Beat the Brenner test driver in a factory-spec loan car.')
        : t('Du slog Brenners testförare. Nu lånar Hoshi ut sin fabriksbil så att du kan utmana deras förare.',
          'You beat the Brenner test driver. Now Hoshi is lending you a works car to challenge their driver.')}</div>` +
      prizeHtml(v.id) +
      `<div class="note-line">${t('Obegränsat antal gratisförsök. Inget slutdatum. Belöningen delas ut en gång. Inga rekord eller klassvinster.',
        'Free retries with no expiry. One reward only. No records or class wins.')}</div>` +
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
  if (choice === 'decline') commit({ ...c, invitation: completeTest(c.invitation, 'declined') });
  if (choice !== 'start') return null;
  const entry = enterTest(c, v.id);
  if (!entry) return null;
  const { career, loan, stage, run } = entry;
  commit(career);
  return { model: loan.model, stage, spec: raceSpec(loan.car, loan.parts), championship: null,
    weather: 'clear', tyre: 'gravel', invitation: run };
}

/** Commit at the finish line, before the result page can be interrupted. Returns the page's body and the money won. */
export function testResult(run: Invitation, time: number) {
  const before = loadCareer().career;
  const after = settleTest(before, run, time);
  if (after === before) return { html: line(t('Testet kunde inte registreras.', 'This test could not be recorded.')), prize: 0 };
  commit(after);
  const had = availableRims(before).map(r => r.name);
  const rims = availableRims(after).map(r => r.name).filter(name => !had.includes(name));
  if (rims.length) saveUnlocks({ championships: [], openedIn: [], tiers: [], cars: [], rims });
  const { target, stage } = TESTS[run.id];
  const won = after.specialClaims?.includes(run.id);
  const rounded = Math.round(time * 100) / 100;
  const delta = rounded === target ? '' : formatDelta(rounded, target);
  const html = `<div class="result"><small>${t('Din tid', 'Your time')}</small><b>${formatTime(time)}</b>${delta}${won ? `<span class="new-record">${t('Godkänd', 'Passed')}</span>` : ''}</div>` +
    `<div class="facts">${factTile(t('Sträcka', 'Stage'), tn(stage))}${factTile(t('Testförare', 'Test driver'), formatTime(target))}</div>` +
    (won ? prizeHtml(run.id, true)
      : `<div class="section"><h2>${rounded === target ? t('Samma tid', 'Tied') : t('Testföraren var snabbare', 'The test driver was faster')}</h2>${t('Du måste slå testförarens tid. Försök igen direkt eller återkom senare.', 'You need to beat the test driver’s time. Try again now or return later.')}</div>`);
  return { html, prize: after.money - before.money };
}

export function testResultMenu(id: TestId, body: string) {
  return showMenu({
    title: testTitle(), subtitle: TESTS[id].car, side: true, hero: true, backWithItems: true, body,
    items: [
      ...(pending(loadCareer().career.invitation)
        ? [{ label: t('Till inbjudan', 'View invitation'), value: true }] : []),
      { label: t('Till karriären', 'To the career'), value: false },
    ], cancel: false,
  });
}
