import { showMenu } from './menu';
import { DARK_LIGHT_NAMES, settings } from './settings';
import type { Light } from './physics/stage';
import { WEATHER_GRIP, WEATHER_NAMES, type Weather } from './physics/weather';
import { bestTyre, surfaceShares, type StageDef } from './physics/stage';
import { SURFACES, TYRE_GRIP, TYRE_NAMES, type SurfaceId, type TyreType } from './physics/surfaces';
import { adjustUpgrade, levelOf, settingOf, upgradesFor, type Upgrade } from './career/career';
import { loadCareer, saveCareer } from './career/store';
import { localChanged } from './account/sync';

/** ?vader=regn|dimma|snöfall forces a weather for debugging. */
export const forcedWeather = () =>
  forcedLightning() ? 'rain' : (Object.keys(WEATHER_NAMES) as Weather[]).find((w) => WEATHER_NAMES[w] === new URLSearchParams(location.search).get('vader'));

/** ?vader=åska forces rain with lightning, for debugging. */
export const forcedLightning = () => new URLSearchParams(location.search).get('vader') === 'åska';

/** True for a tyre name, e.g. from ?mastarskap=<tyre>. */
export const isTyre = (v: string | null): v is TyreType => v !== null && Object.hasOwn(TYRE_GRIP, v);

/**
 * The setup before the start: the tyres, with the stage's surface and the tyre with the best average grip preselected,
 * and the settings of the career car's adjustable parts (`car` only for a car from the career garage). Picking a tyre
 * starts; null = Tillbaka.
 */
export async function pickTyre(stage: StageDef, weather: Weather, car?: string): Promise<TyreType | null> {
  const grip = (t: TyreType, s: SurfaceId) => TYRE_GRIP[t][s] * (WEATHER_GRIP[weather][s] ?? 1);
  const shares = Object.entries(surfaceShares(stage)) as [SurfaceId, number][];
  shares.sort((a, b) => b[1] - a[1]);
  const best = bestTyre(stage);
  const tyres = (Object.keys(TYRE_GRIP) as TyreType[]).sort((a, b) => (a === best ? -1 : b === best ? 1 : 0));
  let initial: TyreType | Upgrade | undefined;
  for (;;) {
    const career = loadCareer().career;
    const parts = car ? upgradesFor(car).filter((u) => u.settings && levelOf(career, car, u.id)) : [];
    const pick = await showMenu<TyreType | Upgrade | null>({
      title: parts.length ? 'Inför etappen' : 'Däck',
      subtitle: stage.name,
      side: true,
      initial,
      body: `${weather === 'clear' ? '' : `<div><b>Väder: ${WEATHER_NAMES[weather]}.</b> ${weather === 'fog' ? 'Sikten är kort.' : 'Vägen är halare än vanligt.'}</div>`}<div>Underlag: ${shares.map(([s, k]) => `${SURFACES[s].name.toLowerCase()} ${Math.round(k * 100)} %`).join(', ')}.</div>${parts.length ? '<div>Välj däck för att starta. Justera bilen först om du vill.</div>' : ''}`,
      items: [
        ...tyres.map((t) => ({
          label: TYRE_NAMES[t],
          detail: [t === best ? 'rekommenderas' : '', ...shares.map(([s]) => `${SURFACES[s].name.toLowerCase()} ${grip(t, s).toFixed(2)}`)].filter(Boolean).join(' · '),
          value: t,
        })),
        ...parts.map((u) => {
          const s = u.settings![settingOf(u, levelOf(career, car!, u.id))]!;
          return { label: u.name, detail: s.name, note: s.effect, value: u };
        }),
        { label: '← Tillbaka', value: null },
      ],
      cancel: null,
    });
    if (typeof pick !== 'object' || pick === null) return pick;
    initial = pick;
    await pickSetting(car!, pick);
  }
}

/** The settings of a fitted adjustable part, free to switch. Returns the new setting's name, or null if unchanged. */
export async function pickSetting(car: string, u: Upgrade): Promise<string | null> {
  const career = loadCareer().career;
  const current = settingOf(u, levelOf(career, car, u.id));
  const pick = await showMenu<number>({
    title: u.name,
    initial: current,
    subtitle: car,
    side: true,
    items: [
      ...u.settings!.map((s, i) => ({ label: s.name, note: s.effect, detail: i === current ? 'vald' : '', value: i })),
      { label: '← Tillbaka', value: -1 },
    ],
    cancel: -1,
  });
  if (pick < 0 || pick === current) return null;
  const result = adjustUpgrade(career, car, u.id, pick);
  if (result === 'unknown') return null;
  saveCareer(result);
  localChanged();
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
    title: 'Ljusramp',
    subtitle: stage.name,
    side: true,
    body: `<div>Etappen körs i ${name}. Vill du ha ljusrampen monterad på taket?</div>`,
    items: [
      { label: 'Ja', value: 'yes' },
      { label: 'Nej', value: 'no' },
      { label: `Ja, alltid för ${name}`, value: 'always' },
      { label: `Nej, aldrig för ${name}`, value: 'never' },
    ],
    cancel: 'yes',
  });
  if (c === 'always' || c === 'never') settings.setLightBar(light, c === 'always');
  return c === 'yes' || c === 'always';
}
