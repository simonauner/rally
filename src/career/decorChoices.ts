/** The decor as places in the garage's Appearance tab (LOOKS in garageChoices.ts): what can be chosen, and what a choice does to the car. Pure logic without DOM. */

import type { CareerState } from '../account/protocol';
import type { PartView } from '../carSelect';
import { t } from '../i18n';
import { CARS } from '../physics/params';
import { FLAGS } from '../render/flags';
import { MOUNTS, type Mounts } from '../render/mounts';
import { isWorks, mainOn } from './career';
import { DECOR_COLORS, DECOR_DEFAULTS, decorColor, soldIn, wornDecor, type ColorSlot, type DecorSlot } from './decor';
import { buyCosmetic, cosmeticQuote, setLook, wearEarned } from './garage';
import type { Choice, Look, Place } from './garageChoices';
import { LEVEL_DECOR, LEVEL_KM, levelLock, saleLevel, statsOf } from './levels';
import { isMetallic } from './paints';

const modelMounts = (car: string): Mounts | undefined => MOUNTS[CARS.find((m) => m.make().name === car)!.body];
/** Where the model takes the decor; undefined for a works car, which can share its model with a road car. */
export const mountsOf = (car: string) => (isWorks(car) ? undefined : modelMounts(car));
/** Where the crew's names and flags go, on a works car too. */
export const crewOf = (car: string) => modelMounts(car)?.crew;

/** A text the player writes on the car (Look.texts), empty from the start. identityMenu.ts lets it be written. */
export type TextField = 'number' | 'driver' | 'codriver';

const free = { owned: true, buy: [] as Choice['buy'] };

const EFFECTS: Record<string, string> = {
  'finish-matte': t('Utan klarlackens glans. Kolfiber som syns behåller sin.', 'Without the clear coat\'s shine. Carbon fibre that shows keeps its own.'),
  'finish-metallic': t('Ljusare rakt på och mörkare mot kanterna, med korn som glittrar nära.', 'Lighter straight on and darker towards the edges, with flakes that glint up close.'),
  'stripes-side': t('Längs sidorna, under dörrens nummer.', 'Along the sides, under the door\'s number.'),
  'stripes-single': t('Över huv, tak och baklucka. Kolfiber som syns målas inte över.', 'Over bonnet, roof and boot lid. Carbon fibre that shows is not painted over.'),
  'stripes-double': t('Över huv, tak och baklucka. Kolfiber som syns målas inte över.', 'Over bonnet, roof and boot lid. Carbon fibre that shows is not painted over.'),
  'stripes-classic': t('En bred rand mellan två smala över bilen och två smala längs sidorna, i den färg du vill.', 'A wide stripe between two narrow ones over the car and two narrow ones along the sides, in the colour you like.'),
  'stripes-historic': t('Mörkrött, orange och gult som stiger längs sidorna, som på 70-talet.', 'Dark red, orange and yellow climbing along the sides, as in the seventies.'),
  'mudflaps-turquoise': t('Bakom alla fyra hjulen, i en färg som inte säljs.', 'Behind all four wheels, in a colour that is not sold.'),
  'plate-model': t('Bilens namn över dörrarnas startnummer, i modellens egen färg.', "The car's name over the doors' start numbers, in the model's own colour."),
  'windscreen-jubilee': t('Bilmärket och 1000 km i guld längs rutans överkant.', "The car's make and 1000 km on gold along the top of the glass."),
  mudflaps: t('Bakom alla fyra hjulen, i den färg du vill.', 'Behind all four wheels, in the colour you like.'),
  towhooks: t('Röda, fram och bak.', 'Red, front and rear.'),
  bonnetpins: t('Två på huvens framkant.', 'Two at the bonnet\'s front edge.'),
  'windscreen-strip': t('Bilmärket längs rutans överkant, i den färg du vill.', "The car's make along the top of the glass, in the colour you like."),
  headtape: t('Ett kryss av gul tejp, som mot stenskott. Ljuset är detsamma.', 'A cross of yellow tape, as against flying stones. The light is the same.'),
};

/** The career once the car has got to a level, to show what is locked. */
const reached = (career: CareerState, car: string, level: number): CareerState => ({ ...career, cars: { ...career.cars, [car]: { ...statsOf(career, car), m: LEVEL_KM[level - 1]! * 1000 } } });

/** One of the things bought or earned for a place, or none. `mount`: what the model must have. */
const item = (slot: DecorSlot, name: string, original: string, view?: PartView, mount?: keyof Mounts) => (car: string): Place => ({
  name,
  drives: false,
  view,
  choices: (career) => {
    const mounts = mountsOf(car);
    if (!mounts || (mount && !mounts[mount])) return [];
    const now = career.garage[car]?.look?.items?.[slot];
    const earned = LEVEL_DECOR.filter((x) => x.slot === slot);
    const owns = (c: CareerState, id: string) => !!c.garage[car]?.cosmetics?.includes(id);
    return [
      { id: null, name: original, ...free, worn: ![...soldIn(slot), ...earned].some((x) => x.id === now), take: (c) => setLook(c, car, { items: { [slot]: null } }) },
      // A factory metallic is one already.
      ...soldIn(slot).filter((x) => x.id !== 'finish-metallic' || x.id === now || !isMetallic(car, career.garage[car]?.paint)).map((x): Choice => {
        const owned = owns(career, x.id);
        const locked = owned ? undefined : levelLock(career, car, saleLevel(x.id));
        const there = () => buyCosmetic({ ...reached(career, car, saleLevel(x.id)), money: x.price * 10 }, car, x) as CareerState;
        return {
          id: x.id,
          name: x.name,
          effect: EFFECTS[x.id],
          worn: x.id === now,
          owned,
          buy: owned ? [] : [{ name: x.name, quote: cosmeticQuote(career, car, x) }],
          locked,
          look: locked && { decor: () => wornDecor(there(), car, !!mainOn(career, car)) },
          take: (c) => (owns(c, x.id) ? setLook(c, car, { items: { [slot]: x.id } }) : buyCosmetic(c, car, x)),
        };
      }),
      ...earned.map((x): Choice => {
        const locked = levelLock(career, car, x.level);
        // How it will look once the car has got there.
        const there = () => wearEarned(reached(career, car, x.level), car, x.id) as CareerState;
        return { id: x.id, name: x.name, effect: EFFECTS[x.id], worn: x.id === now, owned: !locked, buy: [], locked, look: locked && { decor: () => wornDecor(there(), car, !!mainOn(career, car)) }, take: (c) => wearEarned(c, car, x.id) };
      }),
    ];
  },
});

/** The colour of something in a place, while it is on. */
const colorOf = (slot: ColorSlot, name: string, view?: PartView) => (car: string): Place => ({
  name,
  drives: false,
  view,
  choices: (career) =>
    !mountsOf(car) || ![...soldIn(slot), ...LEVEL_DECOR.filter((x) => x.slot === slot && x.tinted)].some((x) => x.id === career.garage[car]?.look?.items?.[slot])
      ? []
      : DECOR_COLORS.map(({ name, color }) => ({
          id: name,
          name,
          color,
          ...free,
          worn: decorColor(career, car, slot) === color,
          take: (c) => setLook(c, car, { colors: { [slot]: color === DECOR_DEFAULTS[slot] ? null : color } }),
        })),
});

/** A text field stands in the list as a place with only what is written there. */
const text = (field: TextField, name: string, view?: PartView) => (car: string): Place => ({
  name,
  drives: false,
  view,
  choices: (career) => (crewOf(car) ? [{ id: null, name: career.garage[car]?.look?.texts?.[field] ?? '', ...free, worn: true, take: () => 'maxed' }] : []),
});

const flag = (who: 'driver' | 'codriver', name: string) => (car: string): Place => ({
  name,
  drives: false,
  view: 'window',
  choices: (career) => {
    if (!crewOf(car)) return [];
    const now = career.garage[car]?.look?.texts?.[`${who}-flag`];
    const take = (code: string | null) => (c: CareerState) => setLook(c, car, { texts: { [`${who}-flag`]: code } });
    return [
      { id: null, name: 'Ingen flagga', ...free, worn: !now || !Object.hasOwn(FLAGS, now), take: take(null) },
      ...Object.entries(FLAGS).map(([code, f]): Choice => ({ id: code, name: f.name, ...free, worn: now === code, take: take(code) })),
    ];
  },
});

const IDENTITY = 'Tävlingsidentitet';
const DETAILS = 'Detaljer';
const look = (place: Look['place'], more: Partial<Look> = {}): Look => ({ place, sponsored: false, works: false, ...more });

/** After the paint, in the Appearance tab itself. */
export const PAINTWORK: Look[] = [
  look(item('finish', 'Lackfinish', 'Original'), { sponsored: true }),
  look(item('stripes', 'Ränder', 'Inga ränder'), { sponsored: true }),
  look(colorOf('stripes', 'Randfärg'), { sponsored: true }),
];

/** Under a row each at the end of the tab. */
export const DRESSING: Look[] = [
  look(text('number', 'Startnummer'), { group: IDENTITY, text: 'number', works: true }),
  look(item('plate', 'Dörrskylt', 'Original'), { group: IDENTITY }),
  look(text('driver', 'Förare', 'window'), { group: IDENTITY, text: 'driver', works: true }),
  look(flag('driver', 'Förarens flagga'), { group: IDENTITY, works: true }),
  look(text('codriver', 'Kartläsare', 'window'), { group: IDENTITY, text: 'codriver', works: true }),
  look(flag('codriver', 'Kartläsarens flagga'), { group: IDENTITY, works: true }),
  look(item('mudflaps', 'Stänklappar', 'Original', undefined, 'mudflaps'), { group: DETAILS }),
  look(colorOf('mudflaps', 'Stänklapparnas färg'), { group: DETAILS }),
  look(item('towhooks', 'Bogseröglor', 'Original', 'front', 'towHooks'), { group: DETAILS }),
  look(item('bonnetpins', 'Huvlås', 'Original', 'bonnet', 'bonnetPin'), { group: DETAILS }),
  look(item('windscreen', 'Vindrutedekal', 'Original', 'screen', 'windscreen'), { group: DETAILS }),
  look(colorOf('windscreen', 'Vindrutedekalens färg', 'screen'), { group: DETAILS }),
  look(item('headtape', 'Strålkastartejp', 'Original', 'front', 'headTape'), { group: DETAILS }),
];
