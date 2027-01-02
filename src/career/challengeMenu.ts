import type { Photos } from './eventCards';
import type { Challenge } from '../account/challenge';
import type { CareerState } from '../account/protocol';
import { formatTime } from '../hud';
import { t, tn } from '../i18n';
import { carImage, stageBackdrop } from '../images';
import { backItem, showMenu } from '../menu';
import { factTile } from '../stageMenu';
import { formatMoney } from './career';
import { canStart, challengePrize, currentChallenge, remaining, setChallenge, winterEvents } from './challenges';
import { cupById } from './cupDefs';
import { championshipById, type ChampionshipDef } from './championship';
import { cupImage, selectCar } from './cupMenu';
import { MIDNIGHT_PRIZE } from './cupPrizes';
import { invitationNotice, targetText, testTitle } from './invitationMenu';
import { pending, TESTS } from './invitations';
import { commit } from './menuParts';
import { rivalName } from './rivals';
import { loadCareer, loadChampionship } from './store';

const inboxTitle = () => t('Inbjudningar', 'Invitations');
export function challengeTitle(v: Challenge) {
  switch (v.id) {
    case 'nordvolt': return t('NORDVOLT · Vinteravtal', 'NORDVOLT · Winter deal');
    case 'sponsor': return t(`${v.sponsor} · Pallplats`, `${v.sponsor} · Podium`);
    case 'comeback': return t('Tillbaka i tävling', 'Back in action');
    case 'awd': return t('Fyrhjulsutmaningen', '4WD challenge');
    case 'rival': return t(`Revansch mot ${rivalName(v.rival)}`, `Rematch with ${rivalName(v.rival)}`);
    case 'podium': return t('Jaga pallen', 'Chase the podium');
    default: return tn(cupById(v.id)!.name);
  }
}
function goal(v: Challenge) {
  const d = 'event' in v ? championshipById(v.event) : undefined;
  const rally = d ? tn(d.name) : '';
  switch (v.id) {
    case 'nordvolt': return t('Ta en pallplats i Vinterrallyt eller Israllyt medan du har avtal med NORDVOLT.',
      'Finish on the podium in the Winter Rally or the Ice Rally while signed with NORDVOLT.');
    case 'ljung-cup': return t('Vinn Ljungpokalen med din Ljung 1600 S.', 'Win the Ljung Cup in your Ljung 1600 S.');
    case 'midnight-cup': return t('Vinn på tre nattetapper med tvåhjulsdrift. Ingen service mellan etapperna. Var rädd om lyktorna!',
      'Win over three night stages with two-wheel drive. No service between stages. Protect your headlights!');
    case 'sponsor': return t(`Ta en pallplats i ${rally} medan du har avtal med ${v.sponsor}.`, `Finish on the podium in ${rally} while signed with ${v.sponsor}.`);
    case 'comeback': return t(`Din ${v.car} har stått ett tag. Ta den till pallen i ${rally}.`, `Your ${v.car} has been sitting idle. Take it to the podium in ${rally}.`);
    case 'awd': return t(`Vinn ${rally} med din ${v.car} utan att betala för reparationer.`, `Win ${rally} in your ${v.car} without paying for repairs.`);
    case 'rival': {
      const stage = tn(d!.legs[v.leg]!);
      return t(`Utmana ${rivalName(v.rival)} igen. Kör under ${formatTime(v.target)} på ${stage} (etapp ${v.leg + 1}) och fullfölj ${rally} i klass ${v.tier}.`,
        `Beat ${rivalName(v.rival)}’s time from your last meeting. Go under ${formatTime(v.target)} on ${stage} (stage ${v.leg + 1}) and finish ${rally} in class ${v.tier}.`);
    }
    default: return t(`Ta en pallplats i ${rally}.`, `Finish on the podium in ${rally}.`);
  }
}
function reward(v: Challenge) {
  return v.id === 'ljung-cup' ? t('Historisk Ljunglivré', 'Historic Ljung livery')
    : formatMoney(v.id === 'midnight-cup' ? MIDNIGHT_PRIZE : challengePrize(v.id));
}
function image(v: Challenge) {
  if ('car' in v) return carImage(v.car);
  if ('event' in v) return stageBackdrop(championshipById(v.event)!.legs[v.id === 'rival' ? v.leg : 0]!);
  return v.id === 'nordvolt' ? stageBackdrop('Åsjön') : cupImage(cupById(v.id)!);
}

export function invitations(c: CareerState) {
  const factory = c.invitation;
  const v = currentChallenge(c);
  const items = [];
  if (factory && pending(factory)) {
    const test = TESTS[factory.id];
    items.push({ label: testTitle(), title: test.car, note: `${tn(test.stage)} · ${targetText(factory.id)}`,
      detail: test.cash ? formatMoney(test.cash) : t('Inbjudan till Hoshi', 'Hoshi invitation'), image: carImage(test.car), value: 'factory' as const, badge: invitationNotice(factory) === 'opened' ? undefined : t('Ny', 'New') });
  }
  if (v) items.push({ label: challengeTitle(v), title: challengeTitle(v), note: goal(v), image: image(v),
    detail: reward(v), badge: v.state === 'offered' ? t('Ny', 'New') : undefined, value: 'challenge' as const });
  return items;
}

type Destination = Awaited<ReturnType<typeof selectCar>> | { event: ChampionshipDef; terms: Challenge } | void;
export async function challengeMenu(photos: Photos): Promise<Destination> {
  const c = loadCareer().career;
  const v = currentChallenge(c);
  if (!v) return;
  const { id } = v;
  if (v.state === 'offered') commit(setChallenge(c, id, 'opened'));
  const cup = cupById(id);
  const events = 'event' in v ? [championshipById(v.event)!].filter(d =>
    canStart(c, d, 'car' in v ? v.car : undefined, v.id === 'rival' ? v.tier : undefined)) : winterEvents(c);
  const route = cup?.legs.map(tn).join(' → ');
  const busy = !!loadChampionship();
  // Cups need no accepting: choosing a car enters them.
  const status = cup ? '' : v.state === 'accepted' ? `<div class="note-line"><span class="chip">${t('Accepterat', 'Accepted')}</span></div>`
    : `<div class="note-line"><span class="chip">${t('Inte accepterat', 'Not accepted')}</span> <b>${t('Acceptera uppdraget innan du startar rallyt, annars får du ingen belöning.',
      'Accept the challenge before you start the rally, or you get no reward.')}</b></div>`;
  const choice = await showMenu<string>({
    title: challengeTitle(v), subtitle: inboxTitle(), hero: true, side: true, heroImage: image(v),
    body: `<div class="facts challenge-terms">${factTile(t('Belöning', 'Reward'), reward(v))}${factTile(t('Mästerskap kvar', 'Championships left'), String(remaining(c, v)))}</div>${status}
      <div class="section"><h2>${t('Uppdrag', 'Challenge')}</h2>${goal(v)}</div>
      ${route ? `<div class="section"><h2>${t('Etapper', 'Stages')}</h2>${route}</div>` : ''}
      <div class="note-line">${t('Bara slutförda vanliga mästerskap räknas, även om du väntar. Cuper och avbrutna lopp räknas inte.',
        'Only completed regular championships count, even if you wait. Cups and retirements do not count.')}</div>` +
      (cup ? `<div class="note-line">${t('Du får försöka igen. Inbjudan upphör om du säljer din sista godkända bil.', 'Retries are allowed. Selling your last eligible car ends the invitation.')}</div>` : '') +
      (busy ? `<div class="note-line">${t('Avsluta pågående tävling först.', 'Finish the current event first.')}</div>`
        : !cup && !events.length ? `<div class="note-line">${t('Du behöver en bil i rätt klass för att starta.', 'You need a car in an eligible class to enter.')}</div>` : ''),
    items: [
      ...(busy ? [] : cup ? [{ label: t('Välj bil', 'Choose car'), value: 'enter' }]
        : v.state !== 'accepted' ? [{ label: t('Acceptera uppdraget', 'Accept challenge'), value: 'accept' }]
        : events.map(d => ({ label: tn(d.name), value: d.id }))),
      { label: t('Kör senare', 'Maybe later'), value: 'back' },
      { label: t('Avstå', 'Decline'), value: 'decline', confirm: () => t('Avstå den här gången?', 'Decline this invitation?') },
      backItem('back'),
    ], cancel: 'back',
  });
  const now = loadCareer().career;
  if (currentChallenge(now)?.id !== id || now.challenge?.issued !== v.issued || choice === 'back') return;
  if (choice === 'decline') return commit(setChallenge(now, id, 'declined'));
  if (loadChampionship()) return;
  if (choice === 'accept') {
    commit(setChallenge(now, id, 'accepted'));
    return challengeMenu(photos);
  }
  if (choice === 'enter' && cup) return selectCar(cup, photos);
  const event = events.find(d => d.id === choice);
  if (event) return { event, terms: v };
}
