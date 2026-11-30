import { showMenu } from './menu';
import { DARK_LIGHT_NAMES, settings } from './settings';
import type { Light } from './physics/stage';
import { WEATHER_GRIP, WEATHER_NAMES, type Weather } from './physics/weather';
import { bestTyre, surfaceShares, type StageDef } from './physics/stage';
import { SURFACES, TYRE_GRIP, TYRE_NAMES, type SurfaceId, type TyreType } from './physics/surfaces';

/** ?vader=regn|dimma|snöfall forces a weather for debugging. */
export const forcedWeather = () =>
  forcedLightning() ? 'rain' : (Object.keys(WEATHER_NAMES) as Weather[]).find((w) => WEATHER_NAMES[w] === new URLSearchParams(location.search).get('vader'));

/** ?vader=åska forces rain with lightning, for debugging. */
export const forcedLightning = () => new URLSearchParams(location.search).get('vader') === 'åska';

/** True for a tyre name, e.g. from ?mastarskap=<tyre>. */
export const isTyre = (v: string | null): v is TyreType => v !== null && Object.hasOwn(TYRE_GRIP, v);

/** Tyre choice before the start, with the stage's surface and the tyre with the best average grip preselected. Null = Tillbaka. */
export async function pickTyre(stage: StageDef, weather: Weather): Promise<TyreType | null> {
  const grip = (t: TyreType, s: SurfaceId) => TYRE_GRIP[t][s] * (WEATHER_GRIP[weather][s] ?? 1);
  const shares = Object.entries(surfaceShares(stage)) as [SurfaceId, number][];
  shares.sort((a, b) => b[1] - a[1]);
  const best = bestTyre(stage);
  const tyres = (Object.keys(TYRE_GRIP) as TyreType[]).sort((a, b) => (a === best ? -1 : b === best ? 1 : 0));
  return showMenu<TyreType | null>({
    title: 'Däck',
    subtitle: stage.name,
    side: true,
    body: `${weather === 'clear' ? '' : `<div><b>Väder: ${WEATHER_NAMES[weather]}.</b> ${weather === 'fog' ? 'Sikten är kort.' : 'Vägen är halare än vanligt.'}</div>`}<div>Underlag: ${shares.map(([s, k]) => `${SURFACES[s].name.toLowerCase()} ${Math.round(k * 100)} %`).join(', ')}.</div>`,
    items: [
      ...tyres.map((t) => ({
        label: TYRE_NAMES[t],
        detail: [t === best ? 'rekommenderas' : '', ...shares.map(([s]) => `${SURFACES[s].name.toLowerCase()} ${grip(t, s).toFixed(2)}`)].filter(Boolean).join(' · '),
        value: t,
      })),
      { label: '← Tillbaka', value: null },
    ],
    cancel: null,
  });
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
