/**
 * The garage's pages about a car's competition class: the class to stay in, the ways to build the car down, and what it
 * says when a car has moved up. The garage and the entry to a competition open them; what they offer comes from
 * classChoice.ts. docs/garage/05.md tells the whole.
 */

import type { CareerState } from '../account/protocol';
import type { Showroom } from '../carSelect';
import { t, tn } from '../i18n';
import { backItem, onOff, showMenu, type MenuOptions } from '../menu';
import { classChange } from './carClass';
import { fittedLevels, tierOf, UPGRADES, type Tier } from './career';
import { classOf, easyFitted, goalsFor, leavesGoal, maxPoints, maxHp, classMove, setGoal, settled, suggestFitted, takeFitted, takePrevious } from './classChoice';
import { carChange } from './garageChoices';
import { CANCEL, classAbout, classTitle, FIT_FREE, ORIGINAL, RACING } from './garageTexts';
import { buildDiffHtml, card, cardOrNone, commit, line, list, PAGE } from './menuParts';
import { isRacing, loadCareer } from './store';

/** Puts the car on the turntable as it would be in `career`, or without one as it is. */
type Show = (career?: CareerState) => void;

const signed = (n: number) => (n < 0 ? `−${-n}` : `${n}`);

/** The class and points before and after, and the room left in the class the player wants, or else in the lower of the two. `base` adds the lowest class it can have. */
export function classHtml(career: CareerState, car: string, after: CareerState, base = false): string {
  const [from, to] = [classOf(career, car), classOf(after, car)];
  // On the way down it is the room in the class it comes to that matters.
  const goal = career.garage[car]?.stayIn ?? (Math.min(from.tier, to.tier) as Tier);
  const metric = (old: number, next: number, max: number | null, unit: string) => {
    const value = old === next ? String(next) : `${old} → ${next}`;
    if (max === null) return `${value} ${unit}`;
    const left = max - next;
    return `${value} / ${max} ${unit} <span class="${left < 0 ? 'behind' : ''}">(${signed(left)})</span>`;
  };
  const points = metric(from.points, to.points, maxPoints(goal), t('poäng', 'points'));
  const power = metric(from.hp, to.hp, maxHp(goal), t('hk', 'hp'));
  const caption = goal === 4 ? t('Ingen övre gräns', 'No upper limit')
    : (career.garage[car]?.stayIn ? t(`Målklass ${goal}`, `Target class ${goal}`) + ' · ' : '') +
      t('Max (marginal)', 'Max (margin)');
  return line(
    `<b class="chip">${classTitle(from.tier, to.tier)}</b> <small>${caption}</small><br><small>${points}<br>${power}</small>` +
    (base ? `<br><small>${t(`Grundklass ${tierOf(car)}. Starkaste motorläget räknas.`, `Base class ${tierOf(car)}. The strongest engine setting counts.`)}</small>` : ''),
    'class',
  );
}

/** What another class means, or nothing where it stays. */
export function classChangeHtml(career: CareerState, car: string, after: CareerState): string {
  const { from, to, causes } = classChange(car, fittedLevels(career, car), fittedLevels(after, car));
  if (from.tier === to.tier) return '';
  // The part that did most of it, where several changed.
  const cause = causes.length > 1 && (causes[0]!.on ?? causes[0]!.off);
  const reason = to.tier > from.tier && to.hp > maxHp(from.tier)!
    ? t(`Starkaste motorläget ger ${to.hp} hk. Klass ${from.tier} tillåter högst ${maxHp(from.tier)} hk.`, `Peak output is ${to.hp} hp. Class ${from.tier} allows up to ${maxHp(from.tier)} hp.`) : '';
  return line(`${reason ? reason + '<br>' : ''}${classAbout(from.tier, to.tier)}${cause ? `<br>${t('Mest på grund av', 'Mostly because of')} ${tn(UPGRADES.find((u) => u.id === cause)!.name)}.` : ''}`);
}

/** The question of a change that takes the car out of the class it was to stay in; empty when it stays. */
export function leaveText(career: CareerState, car: string, after: CareerState): string {
  const tier = leavesGoal(career, car, after);
  return tier ? t(`Lämna klass ${career.garage[car]!.stayIn} för klass ${tier}?`, `Leave class ${career.garage[car]!.stayIn} for class ${tier}?`) : '';
}
export const LEAVE = t('Lämna klassen', 'Leave the class');

/** Whether the garage lists only what keeps the car in its class; kept while the page is open. */
let only = false;
export const inClassOnly = (on = only) => (only = on);
/** The switch for it, under a list where a choice would take the car out of the class. */
export const filterItem = <T>(value: T) => ({
  label: t('Visa bara delar som håller mig i klassen', 'Show only parts that keep me in the class'),
  detail: onOff(only),
  value,
});

/** The row that leads here from the car's page. */
export function classItem(career: CareerState, car: string) {
  const { stayIn } = career.garage[car]!;
  return { label: t('Klass och förslag', 'Class and suggestions'), detail: stayIn ? t(`stannar i klass ${stayIn}`, `staying in class ${stayIn}`) : `${t('klass', 'class')} ${classOf(career, car).tier}`, value: 'class' };
}

/**
 * A suggested build beside the one on the car, tried on it, and the choice to fit it. `make` gives the career with it on.
 * With `keepable`, each part it takes off can be kept instead, by its place on the car, and `make` finds another way.
 * Returns what to say afterwards, or null if it wasn't taken.
 */
async function suggestion(car: string, room: Showroom, show: Show, title: string, make: (career: CareerState, keep: string[]) => CareerState | 'unknown' | null, keepable = false): Promise<string | null> {
  const restoreView = room.keepView();
  const career = loadCareer().career;
  let keep: string[] = [];
  let after = make(career, keep);
  if (!after || after === 'unknown') return null;
  let pick: string | undefined;
  do {
    const shown: CareerState = after;
    show(shown);
    const { fitted } = career.garage[car]!;
    const toggled = (slot: string) => (keep.includes(slot) ? keep.filter((s) => s !== slot) : [...keep, slot]);
    const places = keepable ? Object.keys(fitted).filter((slot) => keep.includes(slot) || shown.garage[car]!.fitted[slot] !== fitted[slot]) : [];
    pick = await showMenu<string>({
      ...PAGE,
      title: car,
      crumbs: [title],
      aside: card(
        [
          // First, as the list of what comes off can fill a phone's card.
          classHtml(career, car, shown),
          classChangeHtml(career, car, shown),
          buildDiffHtml({ ...carChange(career, car, shown), missing: [], after: shown }, false),
          line(t('Inget köps eller säljs. Bygget du har nu sparas som Förra bygget, bredvid dina sparade byggen.', 'Nothing is bought or sold. The build you have now is kept as Previous build, beside your saved builds.')),
        ].join(''),
      ),
      items: [
        {
          label: t('Montera förslaget', 'Fit the suggestion'),
          detail: t('gratis', 'free'),
          value: 'fit',
          denied: () => isRacing(car) && RACING,
          confirm: () => leaveText(career, car, shown) || t('Byta till det här bygget?', 'Change to this build?'),
          answers: [leavesGoal(career, car, shown) ? LEAVE : FIT_FREE, CANCEL],
        },
        ...places.map((slot) => {
          const name = tn(UPGRADES.find((u) => u.id === fitted[slot])!.name);
          return {
            label: t(`Behåll ${name}`, `Keep ${name}`),
            detail: onOff(keep.includes(slot)),
            value: slot,
            denied: () => !make(career, toggled(slot)) && t('Går inte: då når bilen inte klassen med det du behåller.', "Not possible: the car can't reach the class with what you keep."),
          };
        }),
        backItem(''),
      ],
      initial: pick,
      onUnflip: restoreView,
      cancel: '',
    });
    if (places.includes(pick)) {
      keep = toggled(pick);
      after = make(career, keep) as CareerState;
    }
  } while (pick && pick !== 'fit');
  // Read again: a sync may have brought a newer career while the page was open, and only what was shown may be fitted.
  const fresh = pick && make(loadCareer().career, keep);
  let message: string | null = null;
  if (fresh && fresh !== 'unknown' && !isRacing(car)) {
    const same = JSON.stringify(fittedLevels(fresh, car)) === JSON.stringify(fittedLevels(after, car));
    if (same) commit(fresh);
    message = same
      ? line(t('Klart. Förra bygget finns kvar under Klass och förslag.', 'Done. The previous build is under Class and suggestions.'), 'ahead')
      : line(t('Bilen har ändrats sedan du öppnade sidan. Titta på förslaget igen.', 'The car has changed since you opened the page. Look at the suggestion again.'), 'behind');
  }
  show();
  restoreView();
  return message;
}

/** The suggestion with the fewest changes that takes the car to the class. */
export const suggestClass = (car: string, room: Showroom, show: Show, goal: Tier) =>
  suggestion(car, room, show, t(`Förslag för klass ${goal}`, `Suggestion for class ${goal}`), (c, keep) => {
    const fitted = suggestFitted(c, car, goal, keep);
    return fitted && takeFitted(c, car, fitted);
  }, true);

/** The car's class: the one to stay in, and the builds suggested. Returns what the page it was opened from is to say. */
export async function classPage(car: string, room: Showroom, show: Show): Promise<string> {
  let row: string | undefined;
  let message = '';
  for (;;) {
    const career = loadCareer().career;
    const owned = career.garage[car]!;
    const { tier } = classOf(career, car);
    const lower = ([1, 2, 3] as const).filter((k) => k >= tierOf(car) && k < tier);
    const goals = goalsFor(career, car);
    const easy = easyFitted(career, car);
    const items: MenuOptions<string>['items'] = [
      ...lower.map((k) => ({ label: t(`Visa förslag för klass ${k}`, `Show a suggestion for class ${k}`), detail: t('minsta antal byten', 'fewest changes'), value: `down ${k}` })),
      ...goals.map((k) => ({
        label: t(`Stanna i klass ${k}`, `Stay in class ${k}`),
        detail: `${owned.stayIn === k ? `${t('valt', 'chosen')} · ` : ''}${t(`högst ${maxPoints(k)} poäng · ${maxHp(k)} hk`, `at most ${maxPoints(k)} points · ${maxHp(k)} hp`)}`,
        value: `goal ${k}`,
        chosen: owned.stayIn === k,
      })),
      ...(owned.stayIn ? [{ label: t('Ingen målklass', 'No class to stay in'), value: 'goal 0' }] : []),
      ...(easy ? [{ label: t('Lättkörd', 'Easy to drive'), detail: t('originalmotor, dina bromsar och chassi', 'original engine, your brakes and chassis'), value: 'easy' }] : []),
      ...(Object.keys(owned.fitted).length ? [{ label: ORIGINAL, detail: t('som ny · gratis', 'as new · free'), value: 'stock' }] : []),
      ...(owned.previous ? [{ label: t('Förra bygget', 'Previous build'), detail: t('från före förslaget', 'from before the suggestion'), value: 'previous' }] : []),
      backItem(''),
    ];
    const pick = await showMenu<string>({
      ...PAGE,
      title: car,
      crumbs: [t('Klass', 'Class')],
      aside: cardOrNone([
        message,
        isRacing(car) ? line(RACING) : '',
        classHtml(career, car, career, true),
        line(t('Med en målklass frågar garaget innan en del tar bilen ur den. Du kan alltid prova allt.', 'With a class to stay in, the garage asks before a part takes the car out of it. You can always try everything.')),
      ]),
      items,
      initial: items.some((i) => i.value === row) ? row : undefined,
      cancel: '',
    });
    message = '';
    if (!pick) return '';
    row = pick;
    const [kind, k] = pick.split(' ');
    if (kind === 'goal') commit(setGoal(loadCareer().career, car, (Number(k) || null) as Tier | null));
    else if (kind === 'down') message = (await suggestClass(car, room, show, Number(k) as Tier)) ?? '';
    else
      message =
        (kind === 'easy'
          ? await suggestion(car, room, show, t('Lättkörd', 'Easy to drive'), (c) => {
              const fitted = easyFitted(c, car);
              return fitted && takeFitted(c, car, fitted);
            })
          : kind === 'stock'
            ? await suggestion(car, room, show, ORIGINAL, (c) => takeFitted(c, car, {}))
            : await suggestion(car, room, show, t('Förra bygget', 'Previous build'), (c) => takePrevious(c, car))) ?? '';
  }
}

/**
 * Tells that a car is in a higher class than the player knows, e.g. one built before parts counted: what did it, and
 * whether to keep the build or see one for the class it was in. Nothing changes until the player says so, and going back
 * asks again the next time. Nothing for a car that hasn't moved, or is locked in a championship. Returns what the page after it is to say.
 */
export async function tellMoved(car: string, room: Showroom, show: Show): Promise<string> {
  for (;;) {
    const career = loadCareer().career;
    const moved = classMove(career, car);
    if (!moved || isRacing(car)) return '';
    const { from, to } = moved;
    if (to < from) {
      const confirmed = await showMenu<'ok' | ''>({
        ...PAGE,
        title: car,
        crumbs: [t('Ny klass', 'New class')],
        aside: card(
          line(t(`Klassgränserna och däckens poäng har ändrats. Bilen går från klass ${from} till ${to} och kör precis som förut. Tidigare resultat ligger kvar i sin klass.`,
            `Class limits and tyre points have changed. The car moves from class ${from} to ${to} and drives exactly as before. Past results stay in their class.`)) +
          classHtml(career, car, career),
        ),
        items: [{ label: t('Fortsätt', 'Continue'), value: 'ok' }],
        cancel: '',
      });
      if (confirmed) commit(settled(loadCareer().career, car));
      return '';
    }
    const { causes } = classChange(car, {}, fittedLevels(career, car));
    const parts = causes.filter((c) => c.on && (c.points > 0 || c.hp > 0)).slice(0, 3).map((c) => UPGRADES.find((u) => u.id === c.on)!.name);
    const pick = await showMenu<'keep' | 'show' | ''>({
      ...PAGE,
      title: car,
      crumbs: [t('Ny klass', 'New class')],
      aside: card(
        [
          line(`<b>${t(`Bilen tävlar nu i klass ${to}.`, `The car now competes in class ${to}.`)}</b>`),
          line(t(`Klassen räknas numera på hur bilen är byggd, och delarna lyfter den från klass ${from}. Dina resultat och rekord står kvar i den klass där du körde dem.`, `The class now goes by how the car is built, and its parts lift it from class ${from}. Your results and records stay in the class you drove them in.`)),
          parts.length && line(`${t('Mest på grund av', 'Mostly because of')} ${list(parts)}.`),
          classHtml(career, car, career),
        ].filter(Boolean).join(''),
      ),
      items: [
        { label: t('Behåll bygget', 'Keep the build'), detail: `${t('klass', 'class')} ${to}`, value: 'keep' },
        { label: t(`Visa förslag för klass ${from}`, `Show a suggestion for class ${from}`), value: 'show' },
        backItem(''),
      ],
      cancel: '',
    });
    if (!pick) return '';
    if (pick === 'keep') {
      commit(settled(loadCareer().career, car));
      return '';
    }
    const done = await suggestClass(car, room, show, from);
    if (done) return done;
  }
}
