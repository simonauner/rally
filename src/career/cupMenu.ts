import { formatTime } from '../hud';
import { decimal, ordinal, t, tn } from '../i18n';
import { carImage, stageBackdrop } from '../images';
import { backItem, showMenu } from '../menu';
import { CARS } from '../physics/params';
import { stageByName } from '../physics/stage';
import { DIFFICULTY_LABEL, settings } from '../settings';
import { pickTyre } from '../tyreMenu';
import { carClass } from './carClass';
import { formatMoney } from './career';
import { championshipKm, DIFFICULTIES, legWeather, type Difficulty } from './championship';
import { CUP_DEFS, LJUNG, type Cup } from './cupDefs';
import { cupBuilds, cupEntry, STOCK_PRIZE } from './cups';
import type { Launch } from './menus';
import { nameOf, raceModel } from './menuParts';
import { loadCareer, loadChampionship, saveChampionship } from './store';

const title = () => t('Specialcuper', 'Special cups');
const rules = (cup: Cup) => cup.id === 'ljung-cup'
  ? t('Bara Ljung 1600 S. Alla byggen tillåtna.', 'Ljung 1600 S only. All builds welcome.')
  : t('Fabriksdelar och fabriksinställningar krävs. Utseendet väljer du själv.', 'Factory parts and settings required. Your choice of appearance.');
const reward = (cup: Cup) => cup.id === 'ljung-cup' ? t('Historisk Ljunglivré', 'Historic Ljung livery') : formatMoney(STOCK_PRIZE);
const route = (cup: Cup) => cup.legs.map(tn).join(' → ') + ' · ' + decimal(championshipKm(cup)) + ' km';

/** The dealer opens through the career's usual route so test drives and purchases work there too. */
export async function cupMenu(): Promise<Launch | { dealer: string } | null> {
  let selected: Cup | undefined;
  while (!loadChampionship()) {
    const c = loadCareer().career;
    const cup = await showMenu<Cup | null>({
      title: title(), side: true, hero: true, initial: selected,
      items: [...CUP_DEFS.map(d => {
        const result = c.cupResults?.[d.id];
        const best = result ? `<br>${t('Bästa placering', 'Best place')} ${ordinal(result.place)} · ${t('Bästa tid', 'Best time')} ${formatTime(result.best)} (${result.car})` : '';
        return {
          label: tn(d.name), value: d, badge: result?.place === 1 ? t('Vunnen', 'Won') : undefined,
          image: d.id === 'ljung-cup' ? carImage(LJUNG) : stageBackdrop(d.legs[0]!),
          note: `${rules(d)}<br>${route(d)}${best}`,
          detail: result?.place === 1 ? t('Kör igen för en bättre tid', 'Replay to improve your time') : t('Första segern', 'First win') + ' · ' + reward(d),
        };
      }), backItem(null)],
      cancel: null,
    });
    if (!cup) return null;
    selected = cup;
    const next = await selectCar(cup);
    if (next) return next;
  }
  return null;
}

async function selectCar(cup: Cup): Promise<Launch | { dealer: string } | null> {
  let focus: string | undefined;
  for (;;) {
    const c = loadCareer().career;
    const cars = CARS.map(nameOf).filter(car => c.garage[car]);
    const options = cars.map(car => {
      const current = cupBuilds(c, cup, car)[0]!;
      const wrongModel = current.reason === 'model';
      const note = wrongModel ? t('Kräver en Ljung 1600 S.', 'Requires a Ljung 1600 S.')
        : current.reason ? t('Ändrad bil. Välj ett originalbygge för cupen.', 'Modified car. Select a stock build for the cup.')
        : t('Kan starta som den är.', 'Eligible as fitted.');
      return { label: car, value: car, note, locked: wrongModel, denied: wrongModel ? () => note : undefined };
    }).sort((a, b) => Number(a.locked) - Number(b.locked));
    const dealer = CARS.map(nameOf).find(car => !c.garage[car] && (cup.id !== 'ljung-cup' || car === LJUNG));
    const car = await showMenu<string>({
      title: tn(cup.name), path: [title()], subtitle: route(cup), side: true, initial: focus,
      body: rules(cup) + '<br>' + t('Lägst totaltid vinner. Du kan betala för reparationer mellan etapperna. Cupen räknas separat.', 'Lowest total time wins. Repairs between stages cost money. Cup results count separately.'),
      items: [...options, ...(dealer ? [{ label: t('Till bilhandlaren', 'To the dealer'), value: 'dealer', detail: cup.id === 'ljung-cup' ? LJUNG : undefined }] : []), backItem('')],
      cancel: '',
    });
    if (!car) return null;
    if (car === 'dealer' && dealer) return { dealer };
    focus = car;
    const launch = await selectBuild(cup, car);
    if (launch) return launch;
  }
}

async function selectBuild(cup: Cup, car: string): Promise<Launch | null> {
  let focus = 0;
  let difficulty = settings.difficulty;
  const seed = Math.floor(Math.random() * 2 ** 31);
  const stage = stageByName(cup.legs[0]!)!;
  for (;;) {
    const c = loadCareer().career;
    const builds = cupBuilds(c, cup, car);
    if (!builds.length || loadChampionship()) return null;
    const index = await showMenu<number>({
      title: car, subtitle: tn(cup.name), side: true, initial: focus,
      body: t('Bygget gäller båda etapperna. Bilen i garaget förblir som den är.', 'The build is fixed for both stages. Your garage car stays as it is.'),
      items: [
        ...builds.map(({ source, spec, name, reason }, value) => {
          const label = source === 'current' ? t('Som i garaget', 'As fitted') : source === 'factory' ? t('Original för cupen', 'Factory setup for this cup') : tn(name!);
          const { hp, points } = carClass(car, spec.parts);
          const note = reason === 'parts' ? t('Delar eller inställningar avviker från original.', 'Parts or settings differ from stock.')
            : reason ? t('Bygget är inte tillåtet.', 'This build is ineligible.')
            : `${hp} ${t('hk', 'hp')} · ${points} ${t('poäng', 'points')}`;
          return { label, note, detail: t('Klass', 'Class') + ' ' + spec.tier, value, locked: !!reason, denied: reason ? () => note : undefined };
        }),
        { label: t('Svårighet', 'Difficulty'), value: -2, detail: DIFFICULTY_LABEL[difficulty] },
        backItem(-1),
      ], cancel: -1,
    });
    if (index === -1) return null;
    focus = index;
    if (index === -2) {
      difficulty = await showMenu<Difficulty>({
        title: t('Svårighet', 'Difficulty'), side: true, initial: difficulty,
        items: DIFFICULTIES.map(value => ({ label: DIFFICULTY_LABEL[value], value })), cancel: difficulty,
      });
      continue;
    }
    const selected = builds[index]!;
    const now = Date.now();
    const p = cupEntry(loadCareer().career, cup, selected, difficulty, seed, now);
    const model = p?.spec && raceModel(p.spec);
    if (!p?.spec || !model) continue;
    const weather = legWeather(p);
    const tyre = await pickTyre(stage, weather, model, true, 0, cup, null, p.spec.parts, false, p);
    if (!tyre) continue;
    if (loadChampionship() || !cupEntry(loadCareer().career, cup, selected, difficulty, seed, now)) return null;
    saveChampionship(p);
    return { stage, model, spec: p.spec, weather, tyre, championship: p };
  }
}
