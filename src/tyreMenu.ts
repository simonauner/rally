import { decimal, t, tn } from './i18n';
import { showMenu } from './menu';
import { DARK_LIGHT_NAMES, settings } from './settings';
import type { Light } from './physics/stage';
import { gripOf, WEATHER_NAMES, type Weather } from './physics/weather';
import { bestTyre, surfaceShares, type StageDef } from './physics/stage';
import { SURFACES, TYRE_GRIP, TYRE_NAMES, type SurfaceId, type TyreType } from './physics/surfaces';
import type { CarModel } from './physics/params';
import { adjustUpgrade, levelOf, settingOf, upgradesFor, type Upgrade } from './career/career';
import { loadCareer, saveCareer } from './career/store';
import { syncNow } from './account/sync';
import { stageImage } from './images';
import { factTile, stagePreviewHtml, stageTitle } from './stageMenu';
import type { ChampionshipDef } from './career/championship';
import type { Showroom } from './carSelect';

/** ?vader=mulet|regn|dimma|snöfall|tö (the Swedish names in either language) forces a weather for debugging. */
export const forcedWeather = () =>
  forcedLightning() ? 'rain' : (Object.keys(WEATHER_NAMES) as Weather[]).find((w) => WEATHER_NAMES[w] === new URLSearchParams(location.search).get('vader'));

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

/**
 * The setup before the start: Starta etappen on top, then the tyres (the one with the best average grip on the stage's
 * surface preselected) and the settings of the career car's adjustable parts (`career` only for a car from the career
 * garage), and on a dark stage the light bar if the car has one (the choice kept per time of day, see lightBarOn). The grip
 * shown includes the car's own grip scale, e.g. from Rallydäck. In a championship (`rally`) the title says which `leg` it is,
 * and the stage's card stands to the left as on the loading screen. A `room` behind the menu shows the light bar going on
 * and off. Returns the chosen tyre at start; null = Tillbaka.
 */
export async function pickTyre(...args: Parameters<typeof tyreMenu>): Promise<TyreType | null> {
  // Hides the light picker of a room standing behind (index.html): these screens are about the stage, not the room.
  document.body.classList.add('tyres');
  try {
    return await tyreMenu(...args);
  } finally {
    document.body.classList.remove('tyres');
  }
}

async function tyreMenu(stage: StageDef, weather: Weather, model: CarModel, career = false, leg = 0, rally?: ChampionshipDef | null, room?: Showroom | null): Promise<TyreType | null> {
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
  let bar = lightBarOn(stage);
  // Off by day too: the car shown goes to the stage as it will drive it.
  if (params.lightBar) room?.lightBar(bar);
  let initial: 'start' | 'tyre' | 'lightBar' | Upgrade = 'start';
  for (;;) {
    const career = loadCareer().career;
    const fitted = car ? upgradesFor(car).filter((u) => levelOf(career, car, u.id)) : [];
    const parts = fitted.filter((u) => u.settings);
    const tyreParts = fitted.filter((u) => u.id === 'rallytyres' || u.id === 'gravelslicks').map((u) => `+${tn(u.name)}`);
    const title = rally ? t(`Inför etapp ${leg + 1} av ${rally.legs.length}`, `Before stage ${leg + 1} of ${rally.legs.length}`) : t('Inför etappen', 'Before the stage');
    // The conditions as the stage card's tiles, with what the weather means under them; beside the card, which has the name and conditions, only the meaning.
    const tiles = `<div class="facts">${factTile(t('Underlag', 'Surface'), shares.map(([s, k]) => `${tn(SURFACES[s].name).toLowerCase()} ${Math.round(k * 100)} %`).join('<br>'))}${weather === 'clear' ? '' : factTile(t('Väder', 'Weather'), tn(WEATHER_NAMES[weather]))}${light === 'day' ? '' : factTile(t('Ljus', 'Light'), DARK_LIGHT_NAMES[light])}</div>`;
    const note = `${weather === 'clear' || weather === 'overcast' ? '' : `<div class="note-line">${weather === 'fog' || weather === 'snowfall' ? t('Sikten är kort.', 'Visibility is short.') : weather === 'thaw' ? t('Blött slask på snön: dubbarna når inte ner och biter sämre.', 'Wet slush on the snow: the studs cannot reach down and bite less.') : t('Vägen är halare än vanligt.', 'The road is more slippery than usual.')}</div>`}`;
    const pick: 'start' | 'tyre' | 'lightBar' | Upgrade | null = await showMenu<'start' | 'tyre' | 'lightBar' | Upgrade | null>({
      // In a championship the stage's card, whose chip says which leg it is.
      ...(rally ? { title: stageTitle(stage, rally, leg), body: stagePreviewHtml(stage, true, weather) + note } : { title, subtitle: tn(stage.name), body: tiles + note }),
      side: true,
      ...heroOf(stage, room),
      initial,
      items: [
        { label: t('Starta etappen →', 'Start the stage →'), value: 'start' },
        { label: tn('Däck'), detail: tn(TYRE_NAMES[tyre]), note: [tyre === best ? t('rekommenderas', 'recommended') : '', gripText(tyre), ...tyreParts].filter(Boolean).join(' · '), value: 'tyre' },
        ...parts.map((u) => {
          const s = u.settings![settingOf(u, levelOf(career, car!, u.id))]!;
          return { label: tn(u.name), detail: s.name, note: s.effect, value: u };
        }),
        ...(params.lightBar && light !== 'day'
          ? [{ label: tn('Ljusramp'), detail: bar ? t('på taket', 'on the roof') : t('av', 'off'), note: t('Lyser upp vägen långt fram.', 'Lights the road far ahead.'), value: 'lightBar' as const }]
          : []),
        { label: t('← Tillbaka', '← Back'), value: null },
      ],
      cancel: null,
    });
    if (pick === null) return null;
    if (pick === 'start') return tyre;
    initial = pick;
    if (pick === 'lightBar') {
      bar = !bar;
      settings.setLightBar(light, bar);
      room?.lightBar(bar);
    } else if (pick === 'tyre') {
      const chosen = await showMenu<TyreType | null>({
        title: tn('Däck'),
        subtitle: tn(stage.name),
        side: true,
        ...heroOf(stage, room),
        initial: tyre,
        items: [
          ...tyres.map((type) => ({
            label: tn(TYRE_NAMES[type]),
            detail: type === tyre ? t('vald', 'chosen') : type === best ? t('rekommenderas', 'recommended') : undefined,
            note: `<span>${[type === best ? t('rekommenderas', 'recommended') : '', gripText(type)].filter(Boolean).join(' · ')}</span><span>${tyreInfo(type)}</span>`,
            value: type,
            chosen: type === tyre,
          })),
          { label: t('← Tillbaka', '← Back'), value: null },
        ],
        cancel: null,
      });
      if (chosen) tyre = chosen;
    } else await pickSetting(car!, pick, heroOf(stage, room));
  }
}

/** The tyre screens' full-screen layout: over the room behind if there is one (the car at the start), else over the stage's picture. */
const heroOf = (stage: StageDef, room?: Showroom | null) => ({ hero: true, heroImage: room ? undefined : stageImage(stage.name) });

/**
 * The settings of a fitted adjustable part, free to switch; `look` lays the page out as the screen it is opened from
 * (the tyres' full-screen one). Returns the new setting's name, or null if unchanged.
 */
export async function pickSetting(car: string, u: Upgrade, look?: { hero: boolean; heroImage?: string }): Promise<string | null> {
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
      { label: t('← Tillbaka', '← Back'), value: -1 },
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

/** Whether the roof light bar goes on for this stage, if the car has one: never by day, else as last chosen at this time of day. */
export const lightBarOn = (stage: StageDef) => !!stage.light && stage.light !== 'day' && settings.lightBar(stage.light);
