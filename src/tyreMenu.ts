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
import { factTile } from './stageMenu';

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
 * garage). The grip shown includes the car's own grip scale, e.g. from Rallydäck. `leg` of `legs` goes in the title when the
 * stage is one of several. Returns the chosen tyre at start; null = Tillbaka.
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

async function tyreMenu(stage: StageDef, weather: Weather, model: CarModel, career = false, leg = 0, legs = 1): Promise<TyreType | null> {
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
  let initial: 'start' | 'tyre' | Upgrade = 'start';
  for (;;) {
    const career = loadCareer().career;
    const fitted = car ? upgradesFor(car).filter((u) => levelOf(career, car, u.id)) : [];
    const parts = fitted.filter((u) => u.settings);
    const tyreParts = fitted.filter((u) => u.id === 'rallytyres' || u.id === 'gravelslicks').map((u) => `+${tn(u.name)}`);
    const pick: 'start' | 'tyre' | Upgrade | null = await showMenu<'start' | 'tyre' | Upgrade | null>({
      title: legs > 1 ? t(`Inför etapp ${leg + 1} av ${legs}`, `Before stage ${leg + 1} of ${legs}`) : t('Inför etappen', 'Before the stage'),
      subtitle: tn(stage.name),
      side: true,
      initial,
      // The conditions as the stage card's tiles, with what the weather means under them.
      body: `<div class="facts">${factTile(t('Underlag', 'Surface'), shares.map(([s, k]) => `${tn(SURFACES[s].name).toLowerCase()} ${Math.round(k * 100)} %`).join('<br>'))}${weather === 'clear' ? '' : factTile(t('Väder', 'Weather'), tn(WEATHER_NAMES[weather]))}${light === 'day' ? '' : factTile(t('Ljus', 'Light'), DARK_LIGHT_NAMES[light])}</div>${weather === 'clear' || weather === 'overcast' ? '' : `<div class="note-line">${weather === 'fog' || weather === 'snowfall' ? t('Sikten är kort.', 'Visibility is short.') : weather === 'thaw' ? t('Blött slask på snön: dubbarna når inte ner och biter sämre.', 'Wet slush on the snow: the studs cannot reach down and bite less.') : t('Vägen är halare än vanligt.', 'The road is more slippery than usual.')}</div>`}`,
      items: [
        { label: t('Starta etappen →', 'Start the stage →'), value: 'start' },
        { label: tn('Däck'), detail: tn(TYRE_NAMES[tyre]), note: [tyre === best ? t('rekommenderas', 'recommended') : '', gripText(tyre), ...tyreParts].filter(Boolean).join(' · '), value: 'tyre' },
        ...parts.map((u) => {
          const s = u.settings![settingOf(u, levelOf(career, car!, u.id))]!;
          return { label: tn(u.name), detail: s.name, note: s.effect, value: u };
        }),
        { label: t('← Tillbaka', '← Back'), value: null },
      ],
      cancel: null,
    });
    if (pick === null) return null;
    if (pick === 'start') return tyre;
    initial = pick;
    if (pick === 'tyre') {
      const chosen = await showMenu<TyreType | null>({
        title: tn('Däck'),
        subtitle: tn(stage.name),
        side: true,
        initial: tyre,
        items: [
          ...tyres.map((type) => ({ label: tn(TYRE_NAMES[type]), detail: [type === best ? t('rekommenderas', 'recommended') : '', gripText(type)].filter(Boolean).join(' · '), note: tyreInfo(type), value: type, chosen: type === tyre })),
          { label: t('← Tillbaka', '← Back'), value: null },
        ],
        cancel: null,
      });
      if (chosen) tyre = chosen;
    } else await pickSetting(car!, pick);
  }
}

/** The settings of a fitted adjustable part, free to switch. Returns the new setting's name, or null if unchanged. */
export async function pickSetting(car: string, u: Upgrade): Promise<string | null> {
  const career = loadCareer().career;
  const current = settingOf(u, levelOf(career, car, u.id));
  const pick = await showMenu<number>({
    title: tn(u.name),
    initial: current,
    subtitle: car,
    side: true,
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

/** Whether to fit the roof light bar for this stage, like the tyres; a saved "always"/"never" answers without asking. No bar by day. */
export async function mountLightBar(stage: StageDef): Promise<boolean> {
  const light: Light = stage.light ?? 'day';
  if (light === 'day') return false;
  const saved = settings.lightBar(light);
  if (saved !== null) return saved;
  const name = DARK_LIGHT_NAMES[light];
  const c = await showMenu<'yes' | 'no' | 'always' | 'never'>({
    title: tn('Ljusramp'),
    subtitle: tn(stage.name),
    side: true,
    body: `<div>${t(`Etappen körs i ${name}. Vill du ha ljusrampen monterad på taket?`, `The stage is run at ${name}. Do you want the light bar fitted on the roof?`)}</div>`,
    items: [
      { label: t('Ja', 'Yes'), value: 'yes' },
      { label: t('Nej', 'No'), value: 'no' },
      { label: t(`Ja, alltid för ${name}`, `Yes, always at ${name}`), value: 'always' },
      { label: t(`Nej, aldrig för ${name}`, `No, never at ${name}`), value: 'never' },
    ],
    cancel: 'yes',
  });
  if (c === 'always' || c === 'never') settings.setLightBar(light, c === 'always');
  return c === 'yes' || c === 'always';
}
