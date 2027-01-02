import { FIRST_MONTH, isMonthly, latestMonth, monthId, monthStart, type MonthlyResponse } from './account/monthly';
import { accountIdFor } from './account/protocol';
import { account, call, SYNC_URL, syncAvailable } from './account/sync';
import { trophy } from './career/menus';
import { monthCalendar } from './career/monthly';
import { weeklyChallenge } from './career/weekly';
import { formatTime } from './hud';
import { locale, ordinal, t, tn } from './i18n';
import { stageBackdrop } from './images';
import { backItem, showLoading, showMenu } from './menu';
import { day, month, scoringHtml, monthlyTable } from './monthlyView';

const CACHE = 'rally.monthly.v1';
const title = () => t('Månadscup', 'Monthly cup');

/** A small, account-specific offline view. It is never submitted, used for scoring or merged into a save. */
async function cached(secret: string, requested?: string, fresh?: MonthlyResponse) {
  try {
    const owner = await accountIdFor(secret);
    if (account().secret !== secret) return;
    const saved = JSON.parse(localStorage.getItem(CACHE) ?? 'null');
    const pages: MonthlyResponse[] = saved?.owner === owner && saved?.server === SYNC_URL && Array.isArray(saved.pages)
      ? saved.pages.slice(0, 6).filter(isMonthly) : [];
    const key = requested ?? fresh?.month ?? latestMonth(Date.now());
    const previous = pages.find(b => b.month === key);
    if (!fresh) return previous;
    if (previous && previous.at > fresh.at) return;
    const updated = [fresh, ...pages.filter(b => b.month !== key)].slice(0, 6);
    localStorage.setItem(CACHE, JSON.stringify({ owner, server: SYNC_URL, pages: updated }));
  } catch {
    // Blocked or corrupt storage never keeps a live response off the screen.
  }
}

async function readMonth(requested?: string) {
  if (!syncAvailable) return { board: undefined, offline: true };
  const secret = account().secret;
  let timeout: number | undefined;
  let loading: ReturnType<typeof showLoading> | undefined;
  const notice = window.setTimeout(() => {
    loading = showLoading(title(), t('Du kan missa en av fyra veckor och ändå vinna.', 'You can miss one of the four weeks and still win.'));
  }, 400);
  try {
    const res = await Promise.race([
      call('/v1/monthly', requested ? { month: requested } : {}, secret),
      new Promise<null>(resolve => { timeout = window.setTimeout(() => resolve(null), 5000); }),
    ]);
    if (res?.ok && isMonthly(res.body) && (!requested || requested === res.body.month) && account().secret === secret) {
      await cached(secret, requested, res.body);
      if (account().secret === secret) return { board: res.body, offline: false };
    }
  } catch {
    // The weekly challenge remains available when this endpoint cannot be reached.
  } finally {
    clearTimeout(timeout);
    clearTimeout(notice);
    loading?.hide();
  }
  return { board: await cached(secret, requested), offline: true };
}

function standings(board: MonthlyResponse) {
  const { top, you, index, count } = board;
  const rows = [...top];
  if (you && index < 0) rows.push(you);
  const mine = you ? `${ordinal(you.place)} · ${you.points} ${t('poäng', 'points')}` : t('Ingen tid', 'No time');
  const status = board.final ? t('Slutställning', 'Final standings') : t('Preliminärt', 'Provisional');
  const badge = board.trophy ? `<div class="monthly-trophy">${trophy(board.trophy.place)}<div><span>${title()} · ${month(monthStart(board.month))}</span><b>${mine}</b></div></div>`
    : `<div class="facts"><div><span>${status}</span><b>${mine}</b></div></div>`;
  const total = t(`${count} förare`, `${count} ${count === 1 ? 'driver' : 'drivers'}`);
  const gap = you && top[0] ? top[0].points - you.points : 0;
  const summary = gap > 0 && !board.final ? t(`${gap} poäng till ledaren`, `${gap} points behind the leader`) : t('Tre bästa räknas', 'Best three count');
  return `${badge}${monthlyTable(rows, index < 0 && you ? rows.length - 1 : index)}<div class="count">${total} · ${summary}</div>`;
}

function schedule(id: string, board?: MonthlyResponse) {
  const { rounds, next, weeklyOnly } = monthCalendar(monthStart(id));
  const now = board?.at ?? Date.now();
  const events = rounds.map(({ start, end, week }, i) => {
    const { model, stage } = weeklyChallenge(week);
    const finish = board?.you?.rounds[i];
    const points = finish && `${finish.points} p`;
    const status = finish ? `${ordinal(finish.place)} · ${formatTime(finish.time)} · ${board?.you?.dropped === i ? `<s>${points}</s> ${t('stryks', 'dropped')}` : points}`
      : start > now ? t('Preliminär lottning', 'Provisional draw') : !board ? '' : end <= now ? t('Missad', 'Missed') : t('Ingen tid än', 'No time yet');
    const live = start <= now && now < end;
    return `<div class="cup-round${live ? ' open' : ''}">
      <img alt="" src="${stageBackdrop(stage.name)}">
      <div><small>${i + 1} · ${day(start)} – ${day(end - 1)}${live ? t(' · Pågår', ' · Open') : ''}</small>
      <b>${tn(stage.name)}</b>${model.make().name}</div>
      <span>${status}</span></div>`;
  }).join('');
  const start = rounds.find(r => r.start > now)?.start ?? next;
  const nextAt = start > now ? `<b>${t('Nästa start', 'Next start')} · ${day(start)} 00:00 UTC</b>` : '';
  const extra = weeklyOnly ? `<div>${day(weeklyOnly)} · ${t('Bara veckopris', 'Weekly prize only')}</div>` : '';
  const featured = rounds.find(r => r.start <= now && now < r.end) ?? rounds[0]!;
  return {
    heroImage: stageBackdrop(weeklyChallenge(featured.week).stage.name),
    body: `<div class="rally-preview cup-month"><strong>${t('Tre bästa av fyra', 'Best three of four')}</strong>
      <h2>${month(monthStart(id))}</h2>${events}<div class="cup-next">${nextAt}${extra}</div></div>`,
  };
}

/** One month per request. Older trophies are read from their season, even after switching devices. */
export async function liveMonthlyMenu() {
  type Choice = 'previous' | 'next' | 'refresh' | 'rules' | 'weekly';
  let requested: string | undefined;
  let focus: Choice = 'refresh';
  for (;;) {
    const { board, offline } = await readMonth(requested);
    const current = latestMonth(!offline && board ? board.at : Math.max(Date.now(), board?.at ?? 0));
    const id = board?.month ?? requested ?? current;
    const start = monthStart(id);
    const stamp = board && new Date(board.at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
    const status = !board ? t('Resultat saknas', 'Results unavailable') : offline
      ? t(`Sparad vy · ${stamp}`, `Saved view · ${stamp}`) : t(`Uppdaterad · ${stamp}`, `Updated · ${stamp}`);
    const preview = schedule(id, board);
    const layout = { ...preview, title: title(), side: true, hero: true, calendar: 'stage' as const };
    // Scoring rules share the current snapshot, even when the server is offline.
    let choice: Choice;
    for (;;) {
      choice = await showMenu<Choice>({
        ...layout,
        itemsIntro: `<div class="cup-panel"><h3>${t('Ställning', 'Standings')}</h3>
          <div class="cup-status">${status}</div>
          ${board ? standings(board) : t('Anslut till synkservern och välj Uppdatera för att se resultaten.', 'Connect to the sync server and select Refresh to see the results.')}</div>`,
        items: [
          { label: t('Uppdatera', 'Refresh'), value: 'refresh' },
          ...(id > FIRST_MONTH ? [{ label: t('Föregående månad', 'Previous month'), value: 'previous' as const }] : []),
          ...(id < current ? [{ label: t('Nästa månad', 'Next month'), value: 'next' as const }] : []),
          { label: t('Poängregler', 'Scoring rules'), value: 'rules' },
          backItem('weekly'),
        ],
        initial: focus, cancel: 'weekly',
      });
      if (choice === 'weekly') return;
      focus = choice;
      if (choice !== 'rules') break;
      await showMenu({
        ...layout, still: true,
        itemsIntro: `<div class="cup-panel"><h3>${t('Poängregler', 'Scoring rules')}</h3>${scoringHtml()}</div>`,
        items: [backItem(false)], cancel: false,
      });
    }
    if (choice === 'previous') requested = monthId(start - 1);
    if (choice === 'next') {
      const date = new Date(start);
      const next = monthId(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
      requested = next === current ? undefined : next;
    }
  }
}
