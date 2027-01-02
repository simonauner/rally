/** Free drive stage selection and career leaderboards. */

import { stageBoard } from './account/sync';
import { flushPending, GHOST_CHOICES, ghostChoice, noteBoard, setGhostChoice, type GhostChoice, type Submitted } from './board';
import { boardKey, boardStage } from './career/board';
import type { Tier } from './career/career';
import type { ChampionshipDef } from './career/championship';
import { loadCareer } from './career/store';
import { formatTime } from './hud';
import { ordinal, t, tn } from './i18n';
import { backItem, fitMaps, moveClick, setHeroImage, showMenu, stepValue } from './menu';
import { stageBackdrop } from './images';
import { flyMap } from './mapFlight';
import type { StageDef } from './physics/stage';
import { rollWeather, weatherName, type Weather } from './physics/weather';
import { loadRecord } from './records';
import { browsedTitle, stageMapHtml, stagePreviewHtml, warmStage } from './stageMenu';
import { showToast } from './toast';
import { askName, boardHtml } from './weeklyMenu';

export const GHOST_LABELS: Record<GhostChoice, string> = {
  own: t('din egen bästa', 'your own best'),
  ahead: t('närmast före dig på topplistan', 'the one just ahead of you on the leaderboard'),
  top: t('snabbast på topplistan', 'the fastest on the leaderboard'),
  off: t('av', 'off'),
};

/** The weathers rollWeather can give the stage, in the order it gives them. */
export const weathersOf = (s: StageDef) => [...new Set(Array.from({ length: 100 }, (_, i) => rollWeather(s, i / 100)))];
export const weatherLabel = (s: StageDef, w?: Weather) => (w ? tn(weatherName(w, s.light)) : t('slumpat', 'random'));

const classLabel = (tier: Tier) => `${t('Klass', 'Class')} ${tier}`;
const spinner = `<div class="loading"><span class="spinner"></span><span>${t('Hämtar topplistan…', 'Fetching the leaderboard…')}</span></div>`;

export async function stageLeaderboard(stage: StageDef, tier: Tier) {
  const key = boardKey(stage, tier);
  if (!key) return;
  for (;;) {
    const menu = showMenu({
      title: tn(stage.name),
      subtitle: `${t('Topplista', 'Leaderboard')} · ${classLabel(tier)}`,
      side: true, hero: true, heroImage: stageBackdrop(stage.name),
      body: `<div class="board"><div class="board-rows">${spinner}</div></div>`,
      items: [
        { label: t('Förarnamn', 'Driver name'), detail: loadCareer().career.driver ?? t('Välj namn', 'Pick a name'), value: 'name' },
        backItem('back'),
      ],
      cancel: 'back',
      initial: 'back',
    });
    const rows = document.querySelector('#menu .board-rows')!;
    void flushPending().then(() => stageBoard({ key })).then(result => {
      if ('board' in result) noteBoard(key, result.board);
      if (rows.isConnected) rows.innerHTML = boardHtml('board' in result ? result.board : null, t('Ingen har kört etappen än. Bli först!', 'Nobody has driven the stage yet. Be the first!'), 5);
    });
    if (await menu === 'back') return;
    await askName();
  }
}

/** Browse a rally or a custom stage in free drive. */
export async function stageBoardMenu(
  champ: ChampionshipDef | undefined,
  stages: StageDef[],
  tiers: Tier[],
  choice: { weather?: Weather },
  start?: StageDef,
  path: string[] = [],
): Promise<StageDef | null> {
  const n = stages.length;
  let leg = Math.max(0, stages.indexOf(start!));
  let weather: Weather | undefined = start ? choice.weather : undefined;
  const stage = () => stages[leg]!;

  const titleHtml = () => browsedTitle(stage().name, n > 1, champ?.legs.indexOf(stage().name) ?? -1, champ?.legs.length ?? 0);
  const factsHtml = (s: StageDef) => {
    const tiles = tiers.map((k) => {
      const best = loadRecord(s, k);
      const label = `${t('Din bästa', 'Your best')}${tiers.length > 1 ? ` ${t('i klass', 'in class')} ${k}` : ''}`;
      return best ? `<div><small>${label}</small><b>${formatTime(best.time)}</b>${best.car ? `<span>${best.car}</span>` : ''}</div>` : '';
    });
    return tiles.some(Boolean) ? `<div class="facts bests">${tiles.join('')}</div>` : '';
  };
  /** The stage's facts with the map in a column of its own, as Se etapper. */
  const bodyHtml = () => {
    const s = stage();
    return `${stagePreviewHtml(s, false)}<div>${factsHtml(s)}</div>${stageMapHtml(s, weather)}`;
  };
  /** Fetches the pictures of the stages one step away, so a step shows its picture at once; the rest are not fetched. */
  const warm = () => {
    for (const d of [1, -1]) warmStage(stages[(leg + d + n) % n]!);
  };
  const step = (d: number) => {
    moveClick();
    leg = (leg + d + n) % n;
    // A weather the new stage never has (snowfall in summer) goes back to random.
    if (weather && !weathersOf(stage()).includes(weather)) weather = undefined;
    document.querySelector('#menu button[data-i="1"] small')!.innerHTML = stepValue(weatherLabel(stage(), weather));
    document.querySelector('#menu h1')!.innerHTML = titleHtml();
    flyMap(menu, () => {
      document.querySelector('#menu .body')!.innerHTML = bodyHtml();
      fitMaps(menu);
    });
    setHeroImage(stageBackdrop(stage().name));
    warm();
  };
  /** The arrows work only while this screen is up, not in the driver name's dialog. */
  let active = false;
  const click = (e: MouseEvent) => {
    if (!active) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-leg]');
    if (el) step(Number(el.dataset.leg));
  };
  const menu = document.getElementById('menu')!;
  menu.addEventListener('click', click);
  type Choice = 'go' | 'weather' | 'ghost' | 'back';
  let c: Choice | undefined;
  try {
    for (;;) {
      // Which way a value row steps: its ‹ gives -1; its ›, Enter and a click on the row go on.
      let dir: -1 | 1 = 1;
      const turn = (d: -1 | 1) => (dir = d);
      const next = <V>(list: readonly V[], cur: V) => list[(list.indexOf(cur) + dir + list.length) % list.length]!;
      const shown = showMenu<Choice>({
        title: titleHtml(),
        path: champ && [...path, tn(champ.name)],
        side: true,
        hero: true,
        // The choices at the right, as on the other pages about a stage.
        carView: true,
        // Back below the choices, not up beside the heading.
        backWithItems: true,
        still: c !== undefined,
        heroImage: stageBackdrop(stage().name),
        stepper: n > 1 ? { label: t('byter etapp', 'changes stage'), step } : undefined,
        body: bodyHtml(),
        items: [
          { label: t('Välj bil och kör', 'Choose a car and drive'), value: 'go' },
          // Second, at data-i 1, where step updates its detail.
          { label: t('Väder', 'Weather'), detail: stepValue(weatherLabel(stage(), weather)), value: 'weather', step: turn },
          { label: t('Spökbil', 'Ghost'), detail: stepValue(GHOST_LABELS[ghostChoice()]), value: 'ghost', step: turn },
          backItem('back'),
        ],
        // The highlight stays on the row while cycling it.
        initial: c,
        cancel: 'back',
      });
      active = true;
      warm();
      c = await shown;
      active = false;
      if (c === 'back') {
        return null;
      }
      if (c === 'go') {
        choice.weather = weather;
        return stage();
      }
      if (c === 'weather') weather = next([undefined, ...weathersOf(stage())], weather);
      if (c === 'ghost') setGhostChoice(next(GHOST_CHOICES, ghostChoice()));
    }
  } finally {
    menu.removeEventListener('click', click);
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
