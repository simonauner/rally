/**
 * A single stage's screen in the career: a championship's stages one at a time with arrows, as Se etapper, and in a
 * panel beside it the stage's leaderboard in each unlocked car class with the choices under it: drive, which ghost to race
 * and the driver name the leaderboards show.
 */

import { syncAvailable, stageBoard, type BoardResult } from './account/sync';
import { flushPending, GHOST_CHOICES, ghostChoice, noteBoard, setGhostChoice, type GhostChoice, type Submitted } from './board';
import { boardKey, boardStage } from './career/board';
import type { Tier } from './career/career';
import type { ChampionshipDef } from './career/championship';
import { loadCareer } from './career/store';
import { formatTime } from './hud';
import { ordinal, t, tn } from './i18n';
import { moveClick, showMenu } from './menu';
import type { StageDef } from './physics/stage';
import { loadRecord } from './records';
import { stageMapHtml, stagePreviewHtml, stageTitle } from './stageMenu';
import { showToast } from './toast';
import { askName, boardHtml } from './weeklyMenu';

const GHOST_LABELS: Record<GhostChoice, string> = {
  own: t('din egen bästa', 'your own best'),
  ahead: t('närmast före dig på topplistan', 'the one just ahead of you on the leaderboard'),
  top: t('snabbast på topplistan', 'the fastest on the leaderboard'),
};

const classLabel = (tier: Tier) => `${t('Klass', 'Class')} ${tier}`;
const spinner = `<div class="loading"><span class="spinner"></span><span>${t('Hämtar topplistan…', 'Fetching the leaderboard…')}</span></div>`;

/**
 * Picks one of `stages` (a championship's, from pickStage) to drive as a single stage, starting on the first. `tiers`
 * are the classes the career has unlocked, each with a leaderboard. `extra` adds a line under the
 * stage's facts, e.g. the medal times. The ghost chosen is kept (ghostChoice) for the stage to read. Null = Tillbaka.
 */
export async function stageBoardMenu(
  champ: ChampionshipDef,
  stages: StageDef[],
  tiers: Tier[],
  scenery: (stage: StageDef | null) => void,
  extra?: (s: StageDef) => string,
): Promise<StageDef | null> {
  const n = stages.length;
  let leg = 0;
  // Records waiting for a name or the server go first, so the boards include them.
  const flushed = flushPending();
  const boards = new Map<string, Promise<BoardResult>>();
  const boardOf = (key: string) => {
    if (!boards.has(key))
      boards.set(
        key,
        flushed.then(async () => {
          const result = await stageBoard({ key });
          if ('board' in result) noteBoard(key, result.board);
          return result;
        }),
      );
    return boards.get(key)!;
  };
  const stage = () => stages[leg]!;

  const titleHtml = () => {
    const name = tn(stage().name);
    return stageTitle(stage(), champ, champ.legs.indexOf(stage().name), n > 1 ? `<span class="leg-nav"><span data-leg="-1">‹</span>${name}<span data-leg="1">›</span></span>` : name);
  };
  /** The extra, or without one the stage's own best per unlocked class, one line each (the career's prize cards show the best themselves). */
  const factsHtml = (s: StageDef) => {
    const more = extra?.(s);
    if (more) return more;
    return tiers
      .map((k) => {
        const best = loadRecord(s, k);
        return best ? `<div>${t('Din bästa', 'Your best')}${tiers.length > 1 ? ` ${t('i klass', 'in class')} ${k}` : ''}: ${formatTime(best.time)}${best.car ? ` (${best.car})` : ''}</div>` : '';
      })
      .join('');
  };
  /** The stage's facts with the map in a column of its own, as Se etapper. */
  const bodyHtml = () => {
    const s = stage();
    return `${stagePreviewHtml(s, false)}<div>${factsHtml(s)}</div>${n > 1 ? `<div class="hint"><kbd class="kbd">←</kbd> <kbd class="kbd">→</kbd> ${t('byter etapp', 'changes stage')}</div>` : ''}${stageMapHtml(s)}`;
  };
  /**
   * The panel to the card's right: the stage's leaderboard in each unlocked class, then the menu's heading, under
   * which showMenu puts the choices.
   */
  const asideHtml = () => {
    const lists = tiers.map((k) => `${tiers.length > 1 ? `<div class="chip">${classLabel(k)}</div>` : ''}<div class="board-rows" data-tier="${k}">${spinner}</div>`).join('');
    const board = syncAvailable ? `<h1>${t('Topplista', 'Leaderboard')}</h1><div class="body board">${lists}</div>` : '';
    return `${board}<h1>${t('Meny', 'Menu')}</h1>`;
  };
  /** Fills in the shown stage's leaderboards, top five each, as they come, unless the stage has changed since. */
  const fillBoard = () => {
    if (!syncAvailable) return;
    for (const k of tiers) {
      const key = boardKey(stage(), k);
      if (!key) continue;
      void boardOf(key).then((result) => {
        const el = document.querySelector(`#menu .board-rows[data-tier="${k}"]`);
        if (el && boardKey(stage(), k) === key) el.innerHTML = boardHtml('board' in result ? result.board : null, t('Ingen har kört etappen än. Bli först!', 'Nobody has driven the stage yet. Be the first!'), 5);
      });
    }
  };
  const step = (d: number) => {
    moveClick();
    leg = (leg + d + n) % n;
    document.querySelector('#menu h1')!.innerHTML = titleHtml();
    document.querySelector('#menu .body')!.innerHTML = bodyHtml();
    for (const rows of document.querySelectorAll('#menu .board-rows')) rows.innerHTML = spinner;
    scenery(stage());
    fillBoard();
  };
  /** The arrows work only while this screen is up, not in the driver name's dialog. */
  let active = false;
  const click = (e: MouseEvent) => {
    if (!active) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-leg]');
    if (el) step(Number(el.dataset.leg));
  };
  // Captured before the menu's own listener, which stops the key press.
  const key = (e: KeyboardEvent) => {
    const d = e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : e.code === 'ArrowRight' || e.code === 'KeyD' ? 1 : 0;
    if (active && d && n > 1) step(d);
  };
  const menu = document.getElementById('menu')!;
  menu.addEventListener('click', click);
  addEventListener('keydown', key, true);
  scenery(stage());
  type Choice = 'go' | 'ghost' | 'name' | 'back';
  let c: Choice | undefined;
  try {
    for (;;) {
      const driver = loadCareer().career.driver;
      const shown = showMenu<Choice>({
        title: titleHtml(),
        side: true,
        body: bodyHtml(),
        // The leaderboard and the choices in a panel of their own to the card's right (the first h1 above stays the card's).
        aside: asideHtml(),
        itemsInAside: true,
        items: [
          { label: t('Välj bil och kör', 'Choose a car and drive'), value: 'go' },
          ...(syncAvailable
            ? [
                { label: 'Ghost', detail: GHOST_LABELS[ghostChoice()], value: 'ghost' as const },
                {
                  label: t('Förarnamn', 'Driver name'),
                  detail: driver ?? t('inget: välj ett för att synas på topplistan', 'none: pick one to be on the leaderboard'),
                  value: 'name' as const,
                },
              ]
            : []),
          { label: t('← Tillbaka', '← Back'), value: 'back' },
        ],
        // The highlight stays on the row while cycling it.
        initial: c,
        cancel: 'back',
      });
      fillBoard();
      active = true;
      c = await shown;
      active = false;
      if (c === 'back') {
        scenery(null);
        return null;
      }
      if (c === 'go') return stage();
      if (c === 'ghost') setGhostChoice(GHOST_CHOICES[(GHOST_CHOICES.indexOf(ghostChoice()) + 1) % GHOST_CHOICES.length]!);
      if (c === 'name' && (await askName())) {
        // The records sent with the new name show on the boards once read again.
        boards.clear();
        await flushPending();
      }
    }
  } finally {
    menu.removeEventListener('click', click);
    removeEventListener('keydown', key, true);
  }
}

/** Why the leaderboard did not take a run, for the finish screen. */
const REFUSED: Record<Exclude<Submitted, null | 'no-name' | { board: unknown }>['error'], string> = {
  'too-fast': t('Topplistan tog inte emot tiden: den är snabbare än vad som går att köra på etappen.', 'The leaderboard did not take the time: it is faster than the stage can be driven.'),
  'bad-trace': t('Topplistan tog inte emot tiden: körningen följde inte vägen från start till mål.', 'The leaderboard did not take the time: the run did not follow the road from start to finish.'),
  'bad-run': t('Topplistan tog inte emot tiden.', 'The leaderboard did not take the time.'),
  'unknown-stage': t('Etappen har ingen topplista i den här versionen av spelet.', 'The stage has no leaderboard in this version of the game.'),
  'too-often': t('Tiden kunde inte skickas till topplistan just nu. Den skickas senare om den är ditt rekord.', 'The time could not be sent to the leaderboard just now. It is sent later if it is your record.'),
  failed: t('Tiden kunde inte skickas till topplistan just nu. Den skickas senare om den är ditt rekord.', 'The time could not be sent to the leaderboard just now. It is sent later if it is your record.'),
};

/** The finish screen's line on the leaderboard: the place, or why the run is not on it. */
function submittedHtml(s: Submitted): string {
  if (!s) return '';
  if (s === 'no-name')
    return `<div>${t('Välj ett förarnamn under Enstaka lopp så kommer rekordet med på topplistan.', 'Pick a driver name under Single stage and the record joins the leaderboard.')}</div>`;
  if ('error' in s) return `<div class="behind">${REFUSED[s.error]}</div>`;
  const { you, count } = s.board;
  return you ? `<div>${t(`Topplistan: du ligger ${ordinal(you.place)} av ${count}, med ${formatTime(you.time)}.`, `Leaderboard: you're ${ordinal(you.place)} of ${count}, with ${formatTime(you.time)}.`)}</div>` : '';
}

/** The placeholder the finish screen shows until showBoardResult has the answer. */
export const BOARD_RESULT_PENDING = `<div class="board-result"><div class="loading"><span class="spinner"></span><span>${t('Skickar till topplistan…', 'Sending to the leaderboard…')}</span></div></div>`;

/** Fills in the finish screen's leaderboard line once the run is sent; `body` is the menu body it is in. */
export function showBoardResult(body: Element | null, submitted: Promise<Submitted>) {
  void submitted.then((s) => {
    const el = body?.querySelector('.board-result');
    if (el) el.innerHTML = submittedHtml(s);
  });
}

/** A notice for the leads lost since last seen (takeLeads): the stages with their classes. */
export function toastLostLeads(keys: string[]) {
  const names = keys.flatMap((k) => {
    const b = boardStage(k);
    return b ? [`${tn(b.stage.name)} (${t('klass', 'class')} ${b.tier})`] : [];
  });
  if (names.length) showToast(t(`Någon har slagit din tid och tagit ledningen på ${names.join(', ')}.`, `Someone has beaten your time and taken the lead on ${names.join(', ')}.`));
}
