/** The weekly challenge's menu: the week's stage, car and weather, the leaderboard and last week's payout. */

import { isDriverName, weekEnd, weekOf, type WeeklyResponse } from './account/protocol';
import { syncAvailable, weeklyBoard, type WeeklyResult } from './account/sync';
import { commit, trophy } from './career/menus';
import { loadCareer } from './career/store';
import { formatMoney } from './career/career';
import { settleWeek, weeklyChallenge, weeklyPrize, type WeeklyChallenge } from './career/weekly';
import { formatTime } from './hud';
import { coins, showMenu } from './menu';
import { stageMapHtml, stagePreviewHtml } from './stageMenu';

/** Why a run did not count, for the finish screen. */
const REFUSED: Record<Exclude<WeeklyResult, { board: WeeklyResponse }>['error'], string> = {
  'too-fast': 'Tiden underkändes: den är snabbare än vad som går att köra på etappen.',
  'bad-trace': 'Tiden underkändes: körningen följde inte vägen från start till mål.',
  'too-often': 'Tiden underkändes: för tätt efter förra tiden. Vänta en stund och kör igen.',
  'week-over': 'Veckan hann ta slut innan tiden skickades, så den räknas inte.',
  failed: 'Tiden kunde inte skickas: servern svarade inte.',
};

/** The leaderboard as a table, with the player's own row below if outside the top ten. */
export function boardHtml(board: WeeklyResponse | null): string {
  if (!board) return '<div class="behind">Topplistan kunde inte hämtas.</div>';
  if (!board.count) return '<div>Ingen har kört än den här veckan.</div>';
  // The server only stores names that pass isDriverName, which never contain HTML; checked again here.
  const rows = board.top
    .slice(0, 10)
    .map((e, i) => `<tr${board.you?.place === i + 1 ? ' class="ahead"' : ''}><th>${i + 1}. ${isDriverName(e.name) ? e.name : '?'}</th><td>${formatTime(e.time)}</td></tr>`)
    .join('');
  const you = board.you && board.you.place > 10 ? `<tr class="ahead"><th>${board.you.place}. Du</th><td>${formatTime(board.you.time)}</td></tr>` : '';
  return `<table class="specs">${rows}${you}</table><div>${board.count} förare har kört.</div>`;
}

/** The finish screen's verdict on a submitted run of `time` seconds, with the leaderboard if it counted. */
export function runResultHtml(result: WeeklyResult, time: number): string {
  if ('error' in result) return `<div class="behind">${REFUSED[result.error]}</div>`;
  const { you, count } = result.board;
  const kept = you && you.time < time - 0.005 ? ` Din bästa tid ${formatTime(you.time)} gäller.` : '';
  return `<div class="ahead">✓ Godkänd av servern.</div>${you ? `<div>Du ligger ${you.place}:a av ${count} den här veckan.${kept}</div>` : ''}${boardHtml(result.board)}`;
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
    if (text) text.textContent = 'Servern kontrollerar körningen…';
  }, 600);
  void Promise.all([result, new Promise((r) => setTimeout(r, 1400))]).then(([r]) => {
    clearTimeout(step);
    el.innerHTML = runResultHtml(r, time);
  });
}

/** The placeholder the finish screen shows until showRunResult has the verdict. */
export const RUN_RESULT_PENDING =
  '<div><b>Veckans utmaning</b></div><div class="weekly-result"><div class="loading"><span class="spinner"></span><span>Laddar upp körningen…</span></div></div>';

/** Last week's result, paid out once to the career. Returns a line for the menu, or ''. */
async function settleLastWeek(): Promise<string> {
  const last = weekOf() - 1;
  const career = loadCareer().career;
  if ((career.weeklyPaid ?? -1) >= last) return '';
  const result = await weeklyBoard({ week: last });
  if ('error' in result) return '';
  const board = result.board;
  const settled = settleWeek(loadCareer().career, last, board.you, board.count);
  commit(settled);
  if (!board.you) return '';
  coins();
  return `<div>Förra veckan: ${board.you.place}:a av ${board.count}, <span class="ahead">+${formatMoney(weeklyPrize(board.you.place))}</span> till karriären.</div>`;
}

/** Asks for the driver name; saved in the career so it follows the account. Null = cancelled. */
export async function askName(): Promise<string | null> {
  let wrong = false;
  for (;;) {
    let typed = '';
    const c = await showMenu<'ok' | 'cancel'>({
      title: 'Förarnamn',
      side: true,
      body: `Namnet syns för andra förare: på topplistan och i Party.${wrong ? '<div class="behind">2–16 tecken: bokstäver, siffror, mellanslag och . _ -</div>' : ''}`,
      input: { placeholder: 'Ditt namn', onDone: (v) => (typed = v.trim()) },
      items: [
        { label: 'Spara', value: 'ok' },
        { label: 'Avbryt', value: 'cancel' },
      ],
      cancel: 'cancel',
    });
    if (c === 'cancel') return null;
    if (!isDriverName(typed)) {
      wrong = true;
      continue;
    }
    commit({ ...loadCareer().career, driver: typed });
    return typed;
  }
}

/** A rosette for a top-ten place. */
const RIBBON =
  '<svg class="trophy" viewBox="0 0 24 24" role="img" aria-label="topp tio"><path d="M8.5 13 6 22l3.5-1.8L12 23l1-9zM15.5 13 18 22l-3.5-1.8L12 23l-1-9z" fill="#2f6fd6" stroke="#1b437f" stroke-width=".6"/><circle cx="12" cy="9" r="7" fill="#3d82ea" stroke="#1b437f" stroke-width=".8"/><circle cx="12" cy="9" r="4.2" fill="#f2c230" stroke="#9a7413" stroke-width=".6"/></svg>';
/** A chequered flag for having driven. */
const FLAG =
  '<svg class="trophy" viewBox="0 0 24 24" role="img" aria-label="kört"><path d="M5 2.5v20" stroke="#ccc" stroke-width="1.6" stroke-linecap="round"/><rect x="5.8" y="3" width="15" height="10" fill="#fff" stroke="#222" stroke-width=".6"/><path d="M5.8 3h3.75v3.33H5.8zM13.3 3h3.75v3.33H13.3zM9.55 6.33h3.75v3.33H9.55zM17.05 6.33h3.75v3.33h-3.75zM5.8 9.67h3.75V13H5.8zM13.3 9.67h3.75V13H13.3z" fill="#222"/></svg>';
/** What each place pays out: the podium's trophies, a rosette for the rest of the top ten and a flag for everyone who drove. */
const prizesHtml = () => `<table class="specs">${[1, 2, 3].map((p) => `<tr><th>${trophy(p)}${p}:a</th><td>${formatMoney(weeklyPrize(p))}</td></tr>`).join('')}<tr><th>${RIBBON}4–10:a</th><td>${formatMoney(weeklyPrize(10))}</td></tr><tr><th>${FLAG}Alla som kört</th><td>${formatMoney(weeklyPrize(11))}</td></tr></table>`;

/** The weekly challenge; returns the challenge to drive, or null for Tillbaka. */
export async function weeklyMenu(): Promise<WeeklyChallenge | null> {
  const c = weeklyChallenge(weekOf());
  const [paid, board] = await Promise.all([settleLastWeek(), weeklyBoard({ week: c.week })]);
  const ends = new Date(weekEnd(c.week)).toLocaleString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  for (;;) {
    const driver = loadCareer().career.driver;
    const choice = await showMenu<'go' | 'name' | 'back'>({
      // The challenge and its deadline above both panels, so the stage and car line up with the rules' heading.
      heading: `<h1>Veckans utmaning</h1><div class="subtitle">slutar ${ends}</div>`,
      title: `${c.stage.name} · ${c.model.make().name}`,
      side: true,
      // The rules, the prizes and the choices in a panel of their own to the card's right, like the other stage screens.
      aside: `<h1>Så funkar det</h1><div class="body">${paid}<div>Alla kör samma etapp med samma standardbil och väder hela veckan. Kör hur många gånger du vill; bästa tiden räknas. När veckan är slut betalar placeringen ut till karriären:</div>${prizesHtml()}${syncAvailable ? '' : '<div>Topplistan kräver synkservern; utan den räknas bara dina egna tider.</div>'}</div>`,
      itemsInAside: true,
      body: `${stagePreviewHtml(c.stage, false, c.weather)}<div class="mapside">${stageMapHtml(c.stage)}${syncAvailable ? `<div class="board">${boardHtml('board' in board ? board.board : null)}</div>` : ''}</div>`,
      items: [
        { label: 'Kör', detail: driver ? `som ${driver}` : 'välj förarnamn först', value: 'go' },
        ...(driver ? [{ label: 'Byt förarnamn', value: 'name' as const }] : []),
        { label: '← Tillbaka', value: 'back' },
      ],
      cancel: 'back',
    });
    if (choice === 'back') return null;
    if (choice === 'name') await askName();
    if (choice === 'go' && (driver || (await askName()))) return c;
  }
}
