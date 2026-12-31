import type { CareerState } from '../account/protocol';
import { formatTime } from '../hud';
import { decimal, ordinal, t, tn } from '../i18n';
import { stageBackdrop } from '../images';
import { backItem, showMenu } from '../menu';
import { weatherName } from '../physics/weather';
import { DIFFICULTY_LABEL, settings } from '../settings';
import { pickTyre } from '../tyreMenu';
import { fittedLevels, formatMoney } from './career';
import { carClass } from './carClass';
import { championshipKm, STANDARD_DIFFICULTIES, eventWeather, type Difficulty } from './championship';
import { championshipPreview } from './championshipPreview';
import { eventStage, nextService } from './eventRules';
import { MASTERS_PODIUM, MASTERS_TROPHY, mastersEntry, qualification } from './masters';
import { MASTERS } from './mastersDef';
import type { Launch } from './menus';
import { nameOf, ownedModels, raceModel } from './menuParts';
import { loadCareer, loadChampionship, saveChampionship } from './store';

export function mastersTrophy() {
  const title = t('Mästarbucklan', 'Masters Trophy');
  return `<span><svg class="trophy" style="width:44px;height:52px" viewBox="0 0 44 52" role="img" aria-label="${title}">
    <path fill="#d79533" d="M7 6H0L4 22L17 29V25L7 19L5 10H8ZM37 6H44L40 22L27 29V25L37 19L39 10H36Z"/>
    <path fill="#ffd972" d="M6 3H38L35 23L24 34V40H34L38 49H6L10 40H20V34L9 23Z"/>
    <path fill="#213752" d="M10 7H34L31 21L22 29L13 21ZM12 42H32L34 47H10Z"/>
    <path fill="#ffdb6a" d="M22 8L24 14L31 14L26 18L28 25L22 21L16 25L18 18L13 14L20 14Z"/>
  </svg>${title}</span>`;
}

function requirements(c: CareerState) {
  const q = qualification(c);
  const a = q.class4 ? 1 : 0;
  const b = Math.min(q.long, 2);
  return t(`Vinn ett mästerskap i klass 4 (${a}/1) och två olika långa mästerskap i valfri klass (${b}/2). En seger kan räknas till båda.`,
    `Win a class 4 championship (${a}/1) and two different long championships in any class (${b}/2). One win can count towards both.`);
}

function record(c: CareerState) {
  const r = c.masters;
  if (!r) return '';
  const best = `${ordinal(r.place)} · ${formatTime(r.time)} · ${r.car} · ${t('klass', 'class')} ${r.tier}`;
  return `<div class="note-line">${c.specialClaims?.includes(MASTERS_TROPHY) ? mastersTrophy() + ' · ' : ''}${t('Bäst', 'Best')} ${best}</div>`;
}

const distance = () => `${decimal(championshipKm(MASTERS))} km`;
const rules = () => t('10 etapper · Service efter 2, 4, 6 och 8', '10 stages · Service after 2, 4, 6 and 8');

export function mastersItem(c: CareerState) {
  return {
    heading: t('Karriärfinal', 'Career final'), label: tn(MASTERS.name), value: 'masters' as const,
    image: stageBackdrop('Trollberget'),
    detail: `${distance()} · ${rules()} · ${t('Lägst totaltid vinner', 'Lowest total wins')}`,
    note: `${qualification(c).qualified ? `<span class="ahead">${t('Du är kvalificerad!', 'You qualified!')}</span><br>` : ''}${requirements(c)}<br>${t('Alla egna bilar kan starta. Motståndet följer byggets klass.',
      'Enter any car you own. Rivals match the class of your build.')}${record(c)}`,
  };
}

function routeCard() {
  const { legs } = championshipPreview(MASTERS);
  const weather = eventWeather(MASTERS);
  const rows = [];
  for (let i = 0; i < legs.length; ) {
    const { end, km } = nextService(MASTERS, i);
    const stages = legs.slice(i, end).map((l, j) =>
      `${tn(l.name)} · ${l.light} · ${tn(weatherName(weather[i + j]!, eventStage(MASTERS, i + j).light))}`);
    rows.push(`<tr><th>${i + 1}–${end}</th><td>${stages.join('<br>')}</td><td>${decimal(km)}&nbsp;km</td></tr>`);
    i = end;
  }
  return `<table class="specs standings">${rows.join('')}</table>`;
}

function terms(c: CareerState) {
  const prize = formatMoney(MASTERS_PODIUM);
  const podium = c.specialClaims?.includes('masters-podium') ? t('Pallpriset är utdelat.', 'Podium prize already paid.')
    : t(`Första pallplatsen ger ${prize}.`, `First podium pays ${prize}.`);
  return `${podium} ${t('Första segern ger Mästarbucklan. Kör om för bättre resultat. Avbrott ger inget pris.',
    'First victory earns the Masters Trophy. Replay to improve. Retiring earns no prize.')}`;
}

export async function mastersMenu(): Promise<Launch | null> {
  const seed = Math.floor(Math.random() * 2 ** 31);
  let car: string | undefined;
  let difficulty: Difficulty = settings.difficulty === 'elite' ? 'hard' : settings.difficulty;
  let focus: 'start' | 'car' | 'difficulty' | undefined;
  const route = routeCard();
  while (!loadChampionship()) {
    const c = loadCareer().career;
    const cars = ownedModels(c).map(nameOf);
    if (!cars.length) return null;
    if (!car || !cars.includes(car)) car = cars[0]!;
    const detail = (name: string) => {
      const cls = carClass(name, fittedLevels(c, name));
      return `${t('Klass', 'Class')} ${cls.tier} · ${cls.hp} ${t('hk', 'hp')}`;
    };
    const open = qualification(c).qualified;
    const choice = await showMenu<'start' | 'car' | 'difficulty' | null>({
      title: tn(MASTERS.name), side: true, initial: focus,
      subtitle: `${distance()} · ${rules()}`,
      body: `<div class="masters-route">${open ? terms(c) : requirements(c)}<div>${t('Grus och asfalt, sedan snö från etapp 7. Fritt däckval inför varje start.',
        'Gravel and tarmac, then snow from stage 7. Choose tyres at each start.')}</div>${route}</div>`,
      items: [...(open ? [
        { label: t('Starta', 'Start'), value: 'start' as const, detail: t('Fast bygge · Reparationer kostar', 'Fixed build · Paid repairs') },
        { label: t('Bil', 'Car'), detail: car + ' · ' + detail(car), value: 'car' as const },
        { label: t('Svårighet', 'Difficulty'), detail: DIFFICULTY_LABEL[difficulty], value: 'difficulty' as const },
      ] : []), backItem(null)],
      cancel: null,
    });
    if (!choice) return null;
    focus = choice;
    if (choice === 'car') {
      car = await showMenu<string>({
        title: t('Välj bil', 'Choose a car'), side: true, initial: car,
        items: cars.map(name => ({ label: name, detail: detail(name), value: name })), cancel: car,
      });
    } else if (choice === 'difficulty') {
      difficulty = await showMenu<Difficulty>({
        title: t('Svårighet', 'Difficulty'), side: true, initial: difficulty,
        items: STANDARD_DIFFICULTIES.map(value => ({ label: DIFFICULTY_LABEL[value], value })), cancel: difficulty,
      });
    } else {
      const now = Date.now();
      const p = mastersEntry(c, car, difficulty, seed, now);
      const model = p?.spec && raceModel(p.spec);
      if (!p?.spec || !model) return null;
      const stage = eventStage(MASTERS, 0);
      const weather = eventWeather(MASTERS)[0]!;
      const tyre = await pickTyre(stage, weather, model, true, 0, MASTERS, null, p.spec.parts, false, p);
      if (!tyre) continue;
      const live = mastersEntry(loadCareer().career, car, difficulty, seed, now);
      if (loadChampionship() || !live || JSON.stringify(live.spec) !== JSON.stringify(p.spec)) continue;
      saveChampionship(p);
      return { stage, model, spec: p.spec, weather, tyre, championship: p };
    }
  }
  return null;
}
