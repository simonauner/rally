import { carCardHtml, difficultyItems, fillCards, type Photos } from './eventCards';
import { factTile } from '../stageMenu';
import midnight from '../assets/cup-midnight.webp';
import { formatTime } from '../hud';
import { decimal, ordinal, t, tn } from '../i18n';
import { carImage, stageBackdrop } from '../images';
import { backItem, showMenu } from '../menu';
import { CARS } from '../physics/params';
import type { CupId } from '../account/cupResults';
import { settings } from '../settings';
import { pickTyre } from '../tyreMenu';
import { eventStage, rulesOf, rulesSummary } from './eventRules';
import { formatMoney } from './career';
import { carUnlocked, championshipKm, legWeather, type Difficulty } from './championship';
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

function cupPreview(cup: Cup, detail: string) {
  return `<div class="rally-preview" data-event="${cup.id}"><strong>${t('Specialtävling', 'Special event')}</strong><h2>${tn(cup.name)}</h2>
        <div class="route-facts"><div class="facts">
          ${factTile(t('Etapper', 'Stages'), String(cup.legs.length))}
          ${factTile(t('Distans', 'Distance'), decimal(championshipKm(cup)) + ' km')}
        </div><p>${cup.legs.map(tn).join(' → ')}</p>${rules(cup)}<br>${rulesSummary(cup)}
        ${rulesOf(cup).service === 'none' ? '' : ' · ' + t('Reparationer kostar pengar', 'Repairs cost money')}</div>
        <p>${detail}</p></div>`;
}

function eventRow(label: string, image: string | undefined, status?: string) {
  return `${image ? `<img src="${image}" alt="">` : ''}<b>${label}</b>${status ? `<small>${status}</small>` : ''}`;
}

type Offer = ReturnType<typeof invitations>[number]['value'];
type SpecialChoice = Cup | 'collection' | 'masters' | Offer;

export async function specialMenu(getOffers: typeof invitations, photos: Photos, focus?: Offer | 'masters'): Promise<Launch | { dealer: string } | Offer | null> {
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
    const final = mastersItem(c);
    let cup: SpecialChoice | null = await showMenu<SpecialChoice | null>({
      title: specialTitle(), side: true, hero: true, calendar: 'list',
      initial: selected ?? offers.find(o => o.badge)?.value ?? offers[0]?.value
        ?? (qualification(c).qualified ? 'masters' : available[0]),
      items: [...offers.map((offer, i) => ({
        heading: i ? undefined : t('Inbjudningar', 'Invitations'),
        label: eventRow(offer.label, offer.image, offer.badge), image: offer.image, value: offer.value, title: '',
        note: `<div class="rally-preview"><strong>${offer.label}</strong><h2>${offer.title}</h2>
          <div class="route-facts">${offer.note}<p>${offer.detail}</p></div></div>`,
      })), ...(cups.length ? [{
        ...final, label: eventRow(final.label, final.image), title: '', detail: undefined,
        note: `<div class="rally-preview"><strong>${final.heading}</strong><h2>${final.label}</h2>
          <div class="route-facts">${final.detail}<p>${final.note}</p></div></div>`,
      }] : []), ...available.map((d, i) => {
        const result = c.cupResults?.[d.id];
        const bestLabel = rulesOf(d).scoring === 'power' ? t('Bästa justerade tid', 'Best adjusted time') : t('Bästa tid', 'Best time');
        const best = result ? `<br>${t('Bästa placering', 'Best place')} ${ordinal(result.place)} · ${bestLabel} ${formatTime(result.best)} (${result.car})` : '';
        return {
          heading: i ? undefined : t('Cuper', 'Cups'),
          label: eventRow(tn(d.name), cupImage(d), result?.place === 1 ? t('Vunnen', 'Won') : undefined), value: d, title: '',
          image: cupImage(d),
          note: cupPreview(d, (c.specialClaims?.includes(d.id) ? t('Kör igen för en bättre tid', 'Replay to improve your time') : t('Första segern', 'First win') + ' · ' + cupReward(d.id)) + best),
        };
      }), ...(cups.length ? [{
        heading: t('Priser', 'Prizes'),
        label: eventRow(collection, carImage(LJUNG), `${count}/${cups.length}`), title: collection, value: 'collection' as const, image: carImage(LJUNG),
        note: t('Se vunna priser och vilka bilar de passar.', 'See your prizes and which cars can use them.'),
      }] : []), backItem(null)],
      cancel: null,
    });
    if (!cup || cup === 'factory' || cup === 'challenge') return cup;
    selected = cup;
    if (cup === 'masters') {
      const next = await mastersMenu(photos);
      if (next) return next;
      continue;
    }
    if (cup === 'collection') {
      cup = await showMenu<Cup | null>({
        title: collection, side: true, hero: true, calendar: 'list',
        items: [...cups.map((d, i) => {
          const prize = CUP_PRIZES[d.id];
          const swatch = 'color' in prize ? `<span style="color:#${prize.color.toString(16).padStart(6, '0')}">●</span> ` : '';
          const status = c.specialClaims?.includes(d.id) ? t('Vunnet', 'Earned') : t('Första segern', 'First win');
          return { heading: i ? undefined : `${collection} · ${count}/${cups.length}`,
            label: eventRow(tn(d.name), cupImage(d), status), image: cupImage(d), value: d, title: '',
            note: cupPreview(d, swatch + cupReward(d.id) + '<br>' + t('Priset delas ut en gång. Kör igen för en bättre placering eller tid.', 'Each prize is awarded once. Replay for a better place or time.')) };
        }), backItem(null)], cancel: null,
      });
      if (!cup) continue;
    }
    const next = await selectCar(cup, photos);
    if (next) return next;
  }
}

export async function selectCar(cup: Cup, photos: Photos): Promise<Launch | { dealer: string } | null> {
  const seed = Math.floor(Math.random() * 2 ** 31);
  const stage = eventStage(cup, 0);
  let difficulty: Difficulty = settings.difficulty === 'elite' ? 'hard' : settings.difficulty;
  let car: string | undefined;
  let buildIndex = 0;
  let focus: string | number | undefined;
  for (;;) {
    const c = loadCareer().career;
    if (!cupAvailable(c, cup) || loadChampionship()) return null;
    const cars = CARS.map(nameOf).filter(name => c.garage[name]).map(name => {
      const builds = cupBuilds(c, cup, name);
      return { name, builds, locked: builds.every(b => b.reason) };
    }).sort((a, b) => Number(a.locked) - Number(b.locked));
    const active = cars.find(o => o.name === car && !o.locked) ?? cars.find(o => !o.locked);
    const builds = active?.builds ?? [];
    if (car !== active?.name || !builds[buildIndex] || builds[buildIndex]?.reason) {
      buildIndex = builds.findIndex(b => !b.reason);
    }
    car = active?.name;
    const selected = builds[buildIndex];
    const missing = factoryEntries(cup).filter(name => !c.garage[name]);
    const dealer = missing.find(name => carUnlocked(c, name)) ?? missing[0];
    const menu: Promise<string | number> = showMenu<string | number>({
      title: specialTitle(), side: true, hero: true, calendar: 'entry', heroImage: cupImage(cup),
      still: focus !== undefined,
      body: cupPreview(cup, t('Bygget gäller hela cupen. Bilen i garaget förblir som den är.', 'The build is fixed for the whole cup. Your garage car stays as it is.')),
      items: [
        ...difficultyItems(difficulty),
        ...cars.map(({ name, locked, builds }, i) => ({
          heading: i ? undefined : t('Välj bil', 'Choose car'),
          label: carCardHtml(name, locked ? t('Låst', 'Locked') : t('Klass', 'Class') + ' ' + (name === car ? selected! : builds.find(b => !b.reason)!).spec.tier),
          garageCar: name, chosen: name === car, value: name, locked,
          denied: locked ? () => exclusion(builds[0]!) : undefined,
        })),
        ...builds.map((build, value) => ({
          heading: value ? undefined : t('Välj bygge', 'Choose build'),
          label: (selected === build ? '✓ ' : '') + (build.source === 'current' ? t('Som i garaget', 'As fitted') : build.source === 'factory' ? t('Original', 'Factory') : tn(build.name!)),
          detail: build.reason ? exclusion(build) : t('Klass', 'Class') + ' ' + build.spec.tier + ' · ' + exclusion(build),
          value, chosen: selected === build, locked: !!build.reason,
        })),
        ...(selected ? [{ heading: t('Tävling', 'Race'), label: t('Starta →', 'Start →'), value: 'start' }] : []),
        ...(dealer ? [{ heading: selected ? undefined : t('Ingen tillåten bil', 'No eligible car'), label: t('Till bilhandlaren', 'To the dealer'), value: 'dealer', detail: dealer }] : []),
        backItem('back'),
      ], initial: focus ?? car ?? 'dealer', cancel: 'back',
    });
    fillCards(photos, c);
    const choice = await menu;
    if (choice === 'back') return null;
    if (choice === 'dealer' && dealer) return { dealer };
    if (typeof choice === 'number') {
      buildIndex = choice;
      focus = 'start';
      continue;
    }
    if (choice === 'easy' || choice === 'medium' || choice === 'hard') {
      difficulty = choice;
      focus = car ?? 'dealer';
      continue;
    }
    if (choice !== 'start' || !selected) {
      car = choice;
      focus = cars.find(o => o.name === car)?.builds.findIndex(b => !b.reason);
      buildIndex = focus ?? 0;
      continue;
    }
    focus = 'start';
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
