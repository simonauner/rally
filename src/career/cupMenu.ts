import midnight from '../assets/cup-midnight.webp';
import { formatTime } from '../hud';
import { decimal, ordinal, t, tn } from '../i18n';
import { carImage, stageBackdrop } from '../images';
import { backItem, showMenu } from '../menu';
import { CARS } from '../physics/params';
import type { CupId } from '../account/cupResults';
import { DIFFICULTY_LABEL, settings } from '../settings';
import { pickTyre } from '../tyreMenu';
import { eventStage, rulesOf, rulesSummary } from './eventRules';
import { formatMoney } from './career';
import { carUnlocked, championshipKm, STANDARD_DIFFICULTIES, legWeather, type Difficulty } from './championship';
import { cupSpecs, LJUNG, SMALL_MAX_HP, SMALL_MAX_KG, type Cup } from './cupDefs';
import { CUP_PRIZES } from './cupPrizes';
import { cupAvailable, cupBuilds, cupEntry, factoryEntries, visibleCups } from './cups';
import type { invitations } from './challengeMenu';
import { qualification } from './masters';
import { mastersItem, mastersMenu } from './mastersMenu';
import type { Launch } from './menus';
import { nameOf, raceModel } from './menuParts';
import { loadCareer, loadChampionship, saveChampionship } from './store';

export const cupImage = (cup: Cup) => cup.id === 'midnight-cup' ? midnight
  : cup.id === 'ljung-cup' ? carImage(LJUNG) : stageBackdrop(cup.legs[0]!);

export const specialTitle = () => t('Specialtävlingar', 'Special events');
function rules(cup: Cup) {
  switch (cup.id) {
    case 'ljung-cup': return t('Bara Ljung 1600 S. Alla byggen tillåtna.', 'Ljung 1600 S only. All builds welcome.');
    case 'stock-cup': return t('Fabriksdelar och fabriksinställningar krävs. Utseendet väljer du själv.', 'Factory parts and settings required. Your choice of appearance.');
    case 'rwd-cup': return t('Bara bakhjulsdrift på snö.', 'Rear-wheel drive only, on snow.');
    case 'turbo-cup': return t('Tvåhjulsdrift med turbo. Turbosats på Kvarn 240 GL går också bra.', 'Two-wheel drive with a turbo. A Kvarn 240 GL with a turbo kit also qualifies.');
    case 'small-cup': return t(`Högst ${SMALL_MAX_KG} kg och ${SMALL_MAX_HP} hk med valda delar.`, `Up to ${SMALL_MAX_KG} kg and ${SMALL_MAX_HP} hp with the selected parts.`);
    case 'vintage-cup': return t('Utvalda veteraner', 'Selected classics') + ' · ' + factoryEntries(cup).join(', ');
    case 'works-cup': return t('Bara fabriksbyggda tävlingsbilar.', 'Works rally cars only.');
    case 'midnight-cup': return t('Bara tvåhjulsdrift. Var rädd om lyktorna.', 'Two-wheel drive only. Protect your headlights.');
  }
}

export function cupReward(id: CupId) {
  const reward = CUP_PRIZES[id];
  switch (reward.kind) {
    case 'cash': return formatMoney(reward.cash);
    case 'heritage': return t('Historisk Ljunglivré', 'Historic Ljung livery');
    case 'paint': return tn(reward.name) + ' · ' + t('lack för alla gatbilar', 'paint for every road car');
    case 'rims': return tn(reward.name) + ' · ' + t('alla bilar', 'all cars');
  }
}

type BuildOption = ReturnType<typeof cupBuilds>[number];

function exclusion({ reason, spec }: BuildOption) {
  switch (reason) {
    case 'parts': return t('Delar eller inställningar avviker från original.', 'Parts or settings differ from stock.');
    case 'rwd': return t('Kräver bakhjulsdrift.', 'Rear-wheel drive required.');
    case 'awd': return t('Fyrhjulsdrift är inte tillåten.', 'Four-wheel drive is ineligible.');
    case 'turbo': return spec.car === 'Kvarn 240 GL' ? t('Montera en turbosats i garaget.', 'Fit a turbo kit in the garage.') : t('Turbo krävs.', 'Turbo required.');
    case 'mass': return t(`För tung · ${cupSpecs(spec).kg} kg`, `Too heavy · ${cupSpecs(spec).kg} kg`);
    case 'power': return t(`För hög effekt · ${cupSpecs(spec).hp} hk`, `Too powerful · ${cupSpecs(spec).hp} hp`);
    case 'model': return t('Modellen ingår inte i cupen.', 'This model is outside the cup roster.');
    case 'invalid': return t('Ogiltigt bygge.', 'Invalid build.');
    default: {
      const { hp, kg } = cupSpecs(spec);
      return `${kg} kg · ${hp} ${t('hk', 'hp')}`;
    }
  }
}

const route = (cup: Cup) => cup.legs.map(tn).join(' → ') + ' · ' + decimal(championshipKm(cup)) + ' km';

type Offer = ReturnType<typeof invitations>[number]['value'];
type SpecialChoice = Cup | 'collection' | 'masters' | Offer;

export async function specialMenu(getOffers: typeof invitations, focus?: Offer | 'masters'): Promise<Launch | { dealer: string } | Offer | null> {
  let selected: SpecialChoice | undefined = focus;
  for (;;) {
    const c = loadCareer().career;
    const offers = getOffers(c);
    const cups = loadChampionship() || !Object.keys(c.garage).length ? [] : visibleCups(c);
    if (!cups.length && !offers.length) return null;
    // An invited cup has one entry point but still counts towards the prize collection.
    const invited = offers.some(o => o.value === 'challenge') ? c.challenge?.id : undefined;
    const available = cups.filter(d => d.id !== invited);
    const count = cups.filter(d => c.specialClaims?.includes(d.id)).length;
    const collection = t('Prissamling', 'Prize collection');
    let cup: SpecialChoice | null = await showMenu<SpecialChoice | null>({
      title: specialTitle(), side: true, hero: true,
      initial: selected ?? offers.find(o => o.badge)?.value ?? offers[0]?.value
        ?? (qualification(c).qualified ? 'masters' : available[0]),
      items: [...offers.map((offer, i) => ({
        ...offer, heading: i ? undefined : t('Inbjudningar', 'Invitations'),
      })), ...(cups.length ? [mastersItem(c)] : []), ...available.map((d, i) => {
        const result = c.cupResults?.[d.id];
        const bestLabel = rulesOf(d).scoring === 'power' ? t('Bästa justerade tid', 'Best adjusted time') : t('Bästa tid', 'Best time');
        const best = result ? `<br>${t('Bästa placering', 'Best place')} ${ordinal(result.place)} · ${bestLabel} ${formatTime(result.best)} (${result.car})` : '';
        return {
          heading: i ? undefined : t('Cuper', 'Cups'),
          label: tn(d.name), value: d, badge: result?.place === 1 ? t('Vunnen', 'Won') : undefined,
          image: cupImage(d),
          note: `${rules(d)}<br>${route(d)}<br>${rulesSummary(d)}${best}`,
          detail: c.specialClaims?.includes(d.id) ? t('Kör igen för en bättre tid', 'Replay to improve your time') : t('Första segern', 'First win') + ' · ' + cupReward(d.id),
        };
      }), ...(cups.length ? [{
        heading: t('Priser', 'Prizes'),
        label: collection, value: 'collection' as const, image: carImage(LJUNG), badge: `${count}/${cups.length}`,
        note: t('Se vunna priser och vilka bilar de passar.', 'See your prizes and which cars can use them.'),
      }] : []), backItem(null)],
      cancel: null,
    });
    if (!cup || cup === 'factory' || cup === 'challenge') return cup;
    selected = cup;
    if (cup === 'masters') {
      const next = await mastersMenu();
      if (next) return next;
      continue;
    }
    if (cup === 'collection') {
      cup = await showMenu<Cup | null>({
        title: collection, subtitle: `${count}/${cups.length}`, side: true,
        body: t('Priset delas ut en gång. Kör igen för en bättre placering eller tid.', 'Each prize is awarded once. Replay for a better place or time.'),
        items: [...cups.map(d => {
          const prize = CUP_PRIZES[d.id];
          const swatch = 'color' in prize ? `<span style="color:#${prize.color.toString(16).padStart(6, '0')}">●</span> ` : '';
          return { label: tn(d.name), value: d, note: swatch + cupReward(d.id),
            detail: c.specialClaims?.includes(d.id) ? t('Vunnet', 'Earned') : t('Första segern', 'First win') };
        }), backItem(null)], cancel: null,
      });
      if (!cup) continue;
    }
    const next = await selectCar(cup);
    if (next) return next;
  }
}

export async function selectCar(cup: Cup): Promise<Launch | { dealer: string } | null> {
  let focus: string | undefined;
  for (;;) {
    const c = loadCareer().career;
    if (!cupAvailable(c, cup) || loadChampionship()) return null;
    const cars = CARS.map(nameOf).filter(car => c.garage[car]);
    const options = cars.map(car => {
      const builds = cupBuilds(c, cup, car);
      const current = builds[0]!;
      const locked = !builds.some(b => !b.reason);
      const note = exclusion(current) + (!locked && current.reason ? ' ' + t('Välj ett annat bygge.', 'Choose another build.') : '');
      return { label: car, value: car, note, locked, denied: locked ? () => note : undefined };
    }).sort((a, b) => Number(a.locked) - Number(b.locked));
    const missing = factoryEntries(cup).filter(car => !c.garage[car]);
    const dealer = missing.find(car => carUnlocked(c, car)) ?? missing[0];
    const car = await showMenu<string>({
      title: tn(cup.name), path: [specialTitle()], subtitle: route(cup), side: true, initial: focus,
      body: rules(cup) + '<br>' + rulesSummary(cup) + (rulesOf(cup).service === 'none' ? '' : ' · ' + t('Reparationer kostar pengar', 'Repairs cost money')),
      items: [...options, ...(dealer ? [{ label: t('Till bilhandlaren', 'To the dealer'), value: 'dealer', detail: dealer }] : []), backItem('')],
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
  let difficulty: Difficulty = settings.difficulty === 'elite' ? 'hard' : settings.difficulty;
  const seed = Math.floor(Math.random() * 2 ** 31);
  const stage = eventStage(cup, 0);
  for (;;) {
    const c = loadCareer().career;
    const builds = cupBuilds(c, cup, car);
    if (!builds.length || !cupAvailable(c, cup) || loadChampionship()) return null;
    const index = await showMenu<number>({
      title: car, subtitle: tn(cup.name), side: true, initial: focus,
      body: t('Bygget gäller hela cupen. Bilen i garaget förblir som den är.', 'The build is fixed for the whole cup. Your garage car stays as it is.'),
      items: [
        ...builds.map((build, value) => {
          const { source, spec, name, reason } = build;
          const label = source === 'current' ? t('Som i garaget', 'As fitted') : source === 'factory' ? t('Original för cupen', 'Factory setup for this cup') : tn(name!);
          const note = exclusion(build);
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
        items: STANDARD_DIFFICULTIES.map(value => ({ label: DIFFICULTY_LABEL[value], value })), cancel: difficulty,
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
