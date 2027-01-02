import { decimal, t, tn } from './i18n';
import { backItem, stepValue, showMenu } from './menu';
import { startBeams } from './beams';
import { settings } from './settings';
import type { Light } from './physics/stage';
import { gripOf, WEATHER_NAMES, type Weather } from './physics/weather';
import { bestTyre, surfaceShares, type StageDef } from './physics/stage';
import { SURFACES, TYRE_GRIP, TYRE_NAMES, type SurfaceId, type TyreType } from './physics/surfaces';
import type { CarModel, LightBarMode } from './physics/params';
import { adjustUpgrade, fittedLevels, levelOf, settingOf, upgradesFor, type Levels, type Upgrade } from './career/career';
import { loadCareer, loadChampionship, saveCareer } from './career/store';
import { syncNow } from './account/sync';
import { championshipStageTitle, showStagePage, stageLook, stagePreviewHtml, stageTitle } from './stageMenu';
import type { ChampionshipDef, ChampionshipProgress } from './career/championship';
import { legBrief, nextService } from './career/eventRules';
import { formatTime } from './hud';
import { rivalName } from './career/rivals';
import { entryList } from './career/rivalView';
import type { Showroom } from './carSelect';

/** ?vader=soligt|mulet|regn|dimma|snöfall|tö (the Swedish names in either language), or wetClear|wetOvercast, forces a weather for debugging. */
export const forcedWeather = () =>
  forcedLightning() ? 'rain' : (Object.keys(WEATHER_NAMES) as Weather[]).find((w) => [w, WEATHER_NAMES[w]].includes(new URLSearchParams(location.search).get('vader') ?? ''));

/** ?vader=åska forces rain with lightning, for debugging. */
export const forcedLightning = () => new URLSearchParams(location.search).get('vader') === 'åska';

const FOG_KINDS: Record<string, boolean> = { jämn: false, sänkor: true };
/** &dimma=sänkor forces fog or mist in the dips, in any weather, and jämn none, for debugging. */
export const forcedFogKind = () => FOG_KINDS[new URLSearchParams(location.search).get('dimma') ?? ''];

/** What each tyre is for, in a line under it in the tyre menu. */
const tyreInfo = (type: TyreType) =>
  ({
    tarmac: t('Mjukt gummi för hård, torr väg. Halkar på löst underlag.', 'Soft rubber for hard, dry roads. Slides on loose surfaces.'),
    gravel: t('Grovt mönster som griper i grus och lera.', 'A coarse tread that grips in gravel and mud.'),
    snow: t('Mjukt vintergummi med lameller: bra på snö, klarar också slask och barmark.', 'Soft winter rubber with sipes: good on snow, also copes with slush and bare road.'),
    studded: t('Dubbar som biter i packad snö: bäst där och förlåter mer i sladd, men glider på asfalt och tappar i slask.', 'Studs that bite into packed snow: the best there and more forgiving in a slide, but slide on tarmac and lose grip in slush.'),
  })[type];

/** True for a tyre name, e.g. from ?mastarskap=<tyre>. */
export const isTyre = (v: string | null): v is TyreType => v !== null && Object.hasOwn(TYRE_GRIP, v);

/** Why a car in a championship can't be changed. */
export const frozenText = () => t('Bilen är låst som den anmäldes tills mästerskapet är slut.', 'The car is locked as it was entered until the championship ends.');

/**
 * The setup before the start: Starta etappen on top, then the tyres (the one with the best average grip on the stage's
 * surface preselected) and the settings of the career car's adjustable parts (`career` only for a car from the career
 * garage), and the auxiliary lights if the car has one (the choice kept per time of day, see stageLights). The grip
 * shown includes the car's own grip scale, e.g. from Rallydäck. In a championship (`rally`) the title says which `leg` it is,
 * and the stage's card stands to the left as on the loading screen. A `room` behind the menu shows the light bar going on
 * and off, and the lamps the car starts with. `frozen`: the car as entered in a championship under way, whose settings can be seen but not changed. Returns the chosen tyre at start; null = Tillbaka.
 */
export async function pickTyre(...args: Parameters<typeof tyreMenu>): Promise<TyreType | null> {
  const tyre = await tyreMenu(...args);
  // Back: the room as it was before.
  if (!tyre) args[6]?.lightBar();
  return tyre;
}

async function tyreMenu(stage: StageDef, weather: Weather, model: CarModel, career = false, leg = 0, rally?: ChampionshipDef | null, room?: Showroom | null, frozen?: Levels, lostBar = false, entry?: ChampionshipProgress | null): Promise<TyreType | null> {
  const params = model.make();
  const car = career ? params.name : undefined;
  const grip = (t: TyreType, s: SurfaceId) => gripOf(t, s, weather) * params.gripScale;
  const shares = Object.entries(surfaceShares(stage)) as [SurfaceId, number][];
  shares.sort((a, b) => b[1] - a[1]);
  const best = bestTyre(stage, weather);
  const tyres = (Object.keys(TYRE_GRIP) as TyreType[]).sort((a, b) => (a === best ? -1 : b === best ? 1 : 0));
  const gripText = (type: TyreType) => shares.map(([s]) => `${tn(SURFACES[s].name).toLowerCase()} ${decimal(grip(type, s), 2)}`).join(' · ');
  const light: Light = stage.light ?? 'day';
  let tyre = best;
  const modes: LightBarMode[] = ['off', 'roof', 'front'];
  const labels = { off: t('Av', 'Off'), roof: t('Tak', 'Roof'), front: t('Front', 'Front') };
  let bar: LightBarMode = lostBar ? 'off' : stageLights(stage);
  /** The car behind the menu with the lights it will start with. */
  const showLights = () => room?.lightBar(bar, startBeams(light, weather, params.lightBar ? bar : 'off'));
  showLights();
  const barNote = () =>
    lostBar && rally && nextService(rally, leg).finish ? t('Ingen mer service före mål.', 'No service before the finish.')
      : lostBar ? t('Köp en ny ramp i service.', 'Buy a replacement at service.')
      : bar === 'front' ? t('Sitter fram och kan skadas vid en frontkrock.', 'Mounted at the front. Vulnerable to frontal impacts.')
      : bar === 'roof' ? t('Sitter på taket och kan skadas om bilen välter.', 'Mounted on the roof. Vulnerable in a rollover.')
      : t('Kör utan extraljus.', 'Drive without auxiliary lights.');
  type Choice = 'start' | 'tyre' | 'lightBar' | 'field' | Upgrade;
  let initial: Choice = 'start';
  for (;;) {
    let direction = 1;
    const career = loadCareer().career;
    const levels = frozen ?? (car ? fittedLevels(career, car) : {});
    const fitted = car ? upgradesFor(car).filter((u) => levels[u.id]) : [];
    const parts = fitted.filter((u) => u.settings);
    const tyreParts = fitted.filter((u) => u.id === 'rallytyres' || u.id === 'gravelslicks').map((u) => `+${tn(u.name)}`);
    const note = `${weather === 'clear' || weather === 'overcast' ? '' : `<div class="note-line">${weather === 'fog' || weather === 'snowfall' ? t('Sikten är kort.', 'Visibility is short.') : weather === 'thaw' ? t('Blött slask på snön: dubbarna når inte ner och biter sämre.', 'Wet slush on the snow: the studs cannot reach down and bite less.') : weather !== 'rain' ? t('Vägen är våt efter regnet och lite halare än vanligt.', 'The road is wet after the rain and a little more slippery than usual.') : t('Vägen är halare än vanligt.', 'The road is more slippery than usual.')}</div>`}`;
    // The stage's card stays at the left on the tyre list too, so the page only changes at the right.
    const brief = rally && legBrief(rally, leg, entry?.damage ?? undefined);
    const duel = career.challenge;
    const target = duel?.id === 'rival' && duel.state === 'accepted' && duel.event === rally?.id && duel.leg === leg &&
      (entry ?? loadChampionship())?.spec?.tier === duel.tier
      ? `<div class="note-line"><span class="chip">${t('Revansch', 'Rematch')}</span> ${rivalName(duel.rival)} · ${t('Kör under', 'Beat')} ${formatTime(duel.target)}</div>` : '';
    const title = career && rally ? championshipStageTitle(rally, leg) : stageTitle(stage, rally ?? undefined, rally ? leg : -1);
    const head = { title, card: stagePreviewHtml(stage, true, weather) + target + note + (brief ? `<div class="note-line">${brief}</div>` : '') };
    const field = entry?.rivals?.length ? entryList(entry, career.rivalHistory) : null;
    const pick: Choice | null = await showStagePage<Choice | null>(stage, {
      // In a championship the stage's card, whose chip says which leg it is.
      ...head,
      room,
      initial,
      backWithItems: true,
      items: [
        { label: t('Starta etappen', 'Start the stage'), value: 'start' },
        { label: tn('Däck'), detail: tn(TYRE_NAMES[tyre]), note: [tyre === best ? t('rekommenderas', 'recommended') : '', gripText(tyre), ...tyreParts].filter(Boolean).join(' · '), value: 'tyre' },
        ...(field ? [{ label: `<span class="entry-setup">${t('Startlista', 'Start list')}</span>`, note: field.note, value: 'field' as const }] : []),
        ...parts.map((u) => {
          const s = u.settings![settingOf(u, levels[u.id]!)]!;
          return { label: tn(u.name), detail: s.name, note: s.effect, value: u, ...(frozen && { locked: true, denied: () => frozenText() }) };
        }),
        ...(params.lightBar
          ? [{
              label: tn('Extraljus'),
              detail: lostBar ? t('Saknas', 'Missing') : stepValue(labels[bar]),
              note: barNote(),
              value: 'lightBar' as const,
              locked: lostBar,
              step: (d: -1 | 1) => (direction = d),
              // Changes its own row only: the page drawn again would blink, map and all.
              act: (select: (value: 'lightBar') => void) => {
                bar = modes[(modes.indexOf(bar) + direction + modes.length) % modes.length]!;
                direction = 1;
                settings.setLightBar(light, bar);
                showLights();
                select('lightBar');
                const row = document.querySelector('#menu .items > button.selected')!;
                row.querySelector('small')!.innerHTML = stepValue(labels[bar]);
                row.querySelector('.inline-note')!.textContent = barNote();
              },
            }]
          : []),
        backItem(null),
      ],
      cancel: null,
    });
    if (pick === null) return null;
    if (pick === 'start') return tyre;
    initial = pick;
    if (pick === 'field') {
      await showStagePage(stage, {
        title: t('Startlista', 'Start list'),
        subtitle: rally ? tn(rally.name) : undefined,
        card: field!.html,
        room,
        items: [backItem(0)],
        cancel: 0,
      });
    } else if (pick === 'tyre') {
      const chosen = await showStagePage<TyreType | null>(stage, {
        ...head,
        room,
        initial: tyre,
        backWithItems: true,
        items: [
          ...tyres.map((type) => ({
            label: tn(TYRE_NAMES[type]),
            detail: type === tyre ? t('vald', 'chosen') : type === best ? t('rekommenderas', 'recommended') : undefined,
            note: `<span>${[type === best ? t('rekommenderas', 'recommended') : '', gripText(type)].filter(Boolean).join(' · ')}</span><span>${tyreInfo(type)}</span>`,
            value: type,
            chosen: type === tyre,
          })),
          backItem(null),
        ],
        cancel: null,
      });
      if (chosen) {
        tyre = chosen;
        initial = 'start';
      }
    } else if (pick !== 'lightBar') await pickSetting(car!, pick, { ...stageLook(stage, room), backWithItems: true });
  }
}


/**
 * The settings of a fitted adjustable part, free to switch; `look` lays the page out as the screen it is opened from
 * (the tyres' full-screen one). Returns the new setting's name, or null if unchanged.
 */
export async function pickSetting(car: string, u: Upgrade, look?: { hero: boolean; carView?: boolean; heroImage?: string; backWithItems?: boolean }): Promise<string | null> {
  const career = loadCareer().career;
  const current = settingOf(u, levelOf(career, car, u.id));
  const pick = await showMenu<number>({
    title: tn(u.name),
    initial: current,
    subtitle: car,
    side: true,
    ...look,
    items: [
      ...u.settings!.map((s, i) => ({ label: s.name, note: s.effect, detail: i === current ? t('vald', 'chosen') : '', value: i, chosen: i === current })),
      backItem(-1),
    ],
    cancel: -1,
  });
  if (pick < 0 || pick === current) return null;
  // Read again: a sync may have brought a newer career while the menu was open.
  const result = adjustUpgrade(loadCareer().career, car, u.id, pick);
  if (result === 'unknown') return null;
  saveCareer(result);
  void syncNow();
  return u.settings![pick]!.name;
}

/** The last mount selected for this time of day. */
export const stageLights = (stage: StageDef) => settings.lightBar(stage.light ?? 'day');
