/** The weekly challenge's menu: the week's stage, car and weather, the leaderboard and last week's payout. */

import { isDriverName, weekEnd, weekOf, type WeeklyResponse } from './account/protocol';
import { caughtUp, syncAvailable, weeklyBoard, type WeeklyResult } from './account/sync';
import { flushPending } from './board';
import { commitEarned, FLAG, placingHtml, prizeCard, prizeLine, trophy } from './career/menus';
import { commit } from './career/menuParts';
import { seeded, withCount } from './career/achievements';
import { currentCarName } from './career/career';
import { loadCareer } from './career/store';
import { settleWeek, weeklyChallenge, weeklyPrize, type WeeklyChallenge } from './career/weekly';
import { formatTime } from './hud';
import { locale, ordinal, t, tn } from './i18n';
import { backItem, coins, showMenu } from './menu';
import { stageMapHtml, stagePreviewHtml } from './stageMenu';

/** Why a run did not count, for the finish screen. */
const REFUSED: Record<Exclude<WeeklyResult, { board: WeeklyResponse }>['error'], string> = {
  'too-fast': t('Tiden underkändes: den är snabbare än vad som går att köra på etappen.', 'The time was rejected: it is faster than the stage can be driven.'),
  'bad-trace': t('Tiden underkändes: körningen följde inte vägen från start till mål.', 'The time was rejected: the run did not follow the road from start to finish.'),
  'too-often': t('Tiden underkändes: för tätt efter förra tiden. Vänta en stund och kör igen.', 'The time was rejected: too soon after the last one. Wait a while and drive again.'),
  'week-over': t('Veckan hann ta slut innan tiden skickades, så den räknas inte.', "The week ended before the time was sent, so it doesn't count."),
  failed: t('Tiden kunde inte skickas: servern svarade inte.', 'The time could not be sent: the server did not answer.'),
};

/**
 * A leaderboard as a table, with the player's own row below if outside the top ten. Rows that name their car and when
 * the time was set show them after the time. `empty` is shown when nobody has driven.
 */
export function boardHtml(
  board: { top: { name: string; time: number; car?: string; at?: number }[]; count: number; you: { place: number; time: number } | null } | null,
  empty = t('Ingen har kört än den här veckan.', 'Nobody has driven yet this week.'),
  shown = 10,
): string {
  if (!board) return `<div class="behind">${t('Topplistan kunde inte hämtas.', 'The leaderboard could not be fetched.')}</div>`;
  if (!board.count) return `<div>${empty}</div>`;
  // The server only stores names that pass isDriverName, which never contain HTML; checked again here. Car names come
  // from the game's own list (checked by the server too), but are escaped all the same.
  const car = (name?: string) => (name === undefined ? '' : `<td class="car">${currentCarName(name).replace(/[<>&"]/g, '')}</td>`);
  const year = new Date().getFullYear();
  const day = (at?: number) => {
    if (at === undefined) return '';
    const d = new Date(at);
    return `<td class="car">${d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: d.getFullYear() === year ? undefined : 'numeric' })}</td>`;
  };
  const mine = ` <span class="badge">${t('du', 'you')}</span>`;
  const rows = board.top
    .slice(0, shown)
    .map((e, i) => {
      const you = board.you?.place === i + 1;
      return `<tr${you ? ' class="you"' : ''}><th><span class="place">${i + 1}</span>${isDriverName(e.name) ? e.name : '?'}${you ? mine : ''}</th><td>${formatTime(e.time)}</td>${car(e.car)}${day(e.at)}</tr>`;
    })
    .join('');
  // Further down: a gap, then the own row; the server sends its place and time, the name is the career's.
  const driver = loadCareer().career.driver;
  const you =
    board.you && board.you.place > shown
      ? `${board.you.place > shown + 1 ? '<tr class="gap"><th></th></tr>' : ''}<tr class="you"><th><span class="place">${board.you.place}</span>${driver && isDriverName(driver) ? driver : tn('Du')}${mine}</th><td>${formatTime(board.you.time)}</td></tr>`
      : '';
  return `<table class="specs">${rows}${you}</table><div class="count">${t(`${board.count} förare har kört.`, `${board.count} ${board.count === 1 ? 'driver has' : 'drivers have'} driven.`)}</div>`;
}

/** The finish screen's verdict on a submitted run of `time` seconds, with the leaderboard if it counted. */
function runResultHtml(result: WeeklyResult, time: number): string {
  if ('error' in result) return `<div class="behind">${REFUSED[result.error]}</div>`;
  const { you, count } = result.board;
  const kept = you && you.time < time - 0.005 ? t(` Din bästa tid ${formatTime(you.time)} gäller.`, ` Your best time ${formatTime(you.time)} counts.`) : '';
  const standing = you ? placingHtml(you.place, count, t('Du ligger', "You're"), t('Du leder veckan!', "You're leading the week!")) : '';
  return `${standing}<div class="note-line">${t('Godkänd av servern.', 'Approved by the server.')}${kept}</div>${boardHtml(result.board)}`;
}

/**
 * The finish screen's weekly part: a spinner while the run is uploaded and checked, then the verdict. Shown for at
 * least a moment, so the check does not flash past. `body` is the menu body the part is in.
 */
export function showRunResult(body: Element | null, result: Promise<WeeklyResult>, time: number) {
  const el = body?.querySelector('.weekly-result');
  if (!el) return;
  const step = setTimeout(() => {
    const text = el.querySelector('.loading > span:last-child');
    if (text) text.textContent = t('Servern kontrollerar körningen…', 'The server is checking the run…');
  }, 600);
  void Promise.all([result, new Promise((r) => setTimeout(r, 1400))]).then(([r]) => {
    clearTimeout(step);
    el.innerHTML = runResultHtml(r, time);
  });
}

/** The placeholder the finish screen shows until showRunResult has the verdict. */
export const RUN_RESULT_PENDING = `<div class="section"><h2>${tn('Veckans utmaning')}</h2><div class="weekly-result"><div class="loading"><span class="spinner"></span><span>${t('Laddar upp körningen…', 'Uploading the run…')}</span></div></div></div>`;

/** Last week's result, paid out once to the career. Returns a line for the menu, or ''. */
async function settleLastWeek(): Promise<string> {
  const last = weekOf() - 1;
  const paid = () => (loadCareer().career.weeklyPaid ?? -1) >= last;
  if (paid()) return '';
  const [result, synced] = await Promise.all([weeklyBoard({ week: last }), caughtUp()]);
  // Checked again: the sync may have brought a career already paid on another device.
  if ('error' in result || !synced || paid()) return '';
  const board = result.board;
  const career = loadCareer().career;
  // Counters from the history first, so this week's row isn't counted from it as well.
  const settled = settleWeek(seeded(career), last, board.you, board.count);
  // Taking part and the podium count towards achievements.
  const counted = board.you ? withCount(board.you.place <= 3 ? withCount(settled, 'podiums') : settled, 'weeks') : settled;
  commitEarned(career, counted);
  if (!board.you) return '';
  coins();
  return prizeLine(weeklyPrize(board.you.place), `${t('Förra veckan', 'Last week')}: ${ordinal(board.you.place)} ${t('av', 'of')} ${board.count}`);
}

/** Asks for the driver name; saved in the career so it follows the account. Null = cancelled. */
export async function askName(): Promise<string | null> {
  let wrong = false;
  for (;;) {
    let typed = '';
    const c = await showMenu<'ok' | 'cancel'>({
      title: t('Förarnamn', 'Driver name'),
      side: true,
      body: `${t('Namnet syns för andra förare: på topplistorna och i Party.', 'Other drivers see the name: on the leaderboards and in Party.')}${wrong ? `<div class="behind">${t('2–16 tecken: bokstäver, siffror, mellanslag och . _ -', '2–16 characters: letters, digits, spaces and . _ -')}</div>` : ''}`,
      input: { placeholder: t('Ditt namn', 'Your name'), value: loadCareer().career.driver, onDone: (v) => (typed = v.trim()) },
      items: [
        { label: t('Spara', 'Save'), value: 'ok' },
        { label: t('Avbryt', 'Cancel'), value: 'cancel' },
      ],
      cancel: 'cancel',
    });
    if (c === 'cancel') return null;
    if (!isDriverName(typed)) {
      wrong = true;
      continue;
    }
    commit({ ...loadCareer().career, driver: typed });
    // Records that waited for a name go to their leaderboards now.
    void flushPending();
    return typed;
  }
}

/** A rosette for a top-ten place. */
const RIBBON =
  `<svg class="trophy" viewBox="0 0 24 24" role="img" aria-label="${t('topp tio', 'top ten')}"><path d="M8.5 13 6 22l3.5-1.8L12 23l1-9zM15.5 13 18 22l-3.5-1.8L12 23l-1-9z" fill="#2f6fd6" stroke="#1b437f" stroke-width=".6"/><circle cx="12" cy="9" r="7" fill="#3d82ea" stroke="#1b437f" stroke-width=".8"/><circle cx="12" cy="9" r="4.2" fill="#f2c230" stroke="#9a7413" stroke-width=".6"/></svg>`;
/**
 * What each place pays out, as the stage view's prize cards: the podium's trophies, a rosette for the rest of the top
 * ten and a flag for everyone who drove. The row your current `place` pays is lit.
 */
const prizesHtml = (place?: number) => {
  const got = !place ? -1 : place <= 3 ? place - 1 : place <= 10 ? 3 : 4;
  const rows: [string, string, number][] = [
    ...[1, 2, 3].map((p): [string, string, number] => [trophy(p), ordinal(p), weeklyPrize(p)]),
    [RIBBON, t('4–10:a', '4th–10th'), weeklyPrize(10)],
    [FLAG, t('Alla som kört', 'Everyone who drove'), weeklyPrize(11)],
  ];
  return `<div class="prize-cards">${prizeCard(rows, got)}</div>`;
};

/** The weekly challenge; returns the challenge to drive, or null for Tillbaka. */
export async function weeklyMenu(): Promise<WeeklyChallenge | null> {
  // The example stays separate from the live board, claims and driver name.
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('manad')) {
    const { monthlyExampleMenu } = await import('./monthlyMenu');
    if (await monthlyExampleMenu() === 'back') return null;
  }
  const c = weeklyChallenge(weekOf());
  const [paid, board] = await Promise.all([settleLastWeek(), weeklyBoard({ week: c.week })]);
  type Choice = 'go' | 'name' | 'monthly' | 'back';
  let monthly = false;
  const ends = new Date(weekEnd(c.week)).toLocaleString(locale, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  for (;;) {
    const driver = loadCareer().career.driver;
    const choice: Choice = await showMenu<Choice>({
      // The challenge and its deadline above both panels, so the stage and car line up with the rules' heading.
      heading: `<h1>${tn('Veckans utmaning')}</h1><div class="subtitle">${t('slutar', 'ends')} ${ends}</div>`,
      title: `${tn(c.stage.name)} · ${c.model.make().name}`,
      side: true,
      // The leaderboard and the choices in a panel of their own to the card's right, like Enstaka lopp's stage screen.
      aside: `${syncAvailable ? `<h1>${t('Topplista', 'Leaderboard')}</h1><div class="body board">${boardHtml('board' in board ? board.board : null)}</div>` : ''}`,
      itemsInAside: true,
      // The rules and the prizes under the stage's facts, beside its map.
      body: `${stagePreviewHtml(c.stage, false, c.weather)}<div class="section"><h2>${t('Så funkar det', 'How it works')}</h2>${paid}<div>${t(
        'Alla kör samma etapp med samma standardbil och väder hela veckan. Kör hur många gånger du vill; bästa tiden räknas. När veckan är slut betalar placeringen ut till karriären:',
        'Everyone drives the same stage with the same standard car and weather all week. Drive as many times as you like; your best time counts. When the week is over, your place pays out to your career:',
      )}</div>${prizesHtml('board' in board ? board.board.you?.place : undefined)}${syncAvailable ? '' : `<div>${t('Topplistan kräver synkservern; utan den räknas bara dina egna tider.', 'The leaderboard needs the sync server; without it only your own times count.')}</div>`}</div>${stageMapHtml(c.stage, c.weather)}`,
      items: [
        { label: t('Kör', 'Drive'), detail: driver ? `${t('som', 'as')} ${driver}` : t('välj förarnamn först', 'pick a driver name first'), value: 'go' },
        { label: t('Månadscup', 'Monthly cup'), detail: t('tre bästa av fyra', 'best three of four'), value: 'monthly' },
        ...(driver ? [{ label: t('Byt förarnamn', 'Change driver name'), value: 'name' as const }] : []),
        backItem('back'),
      ],
      initial: monthly ? 'monthly' : 'go', cancel: 'back',
    });
    if (choice === 'back') return null;
    monthly = choice === 'monthly';
    if (monthly) await (await import('./monthlyLive')).liveMonthlyMenu();
    if (choice === 'name') await askName();
    if (choice === 'go' && (driver || (await askName()))) return c;
  }
}
