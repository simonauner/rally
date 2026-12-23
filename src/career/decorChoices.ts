/** The decor as places in the garage's Appearance tab (LOOKS in garageChoices.ts): what can be chosen, and what a choice does to the car. Pure logic without DOM. */

import type { CareerState } from '../account/protocol';
import type { PartView } from '../carSelect';
import { CARS } from '../physics/params';
import { FLAGS } from '../render/flags';
import { MOUNTS, type Mounts } from '../render/mounts';
import { isWorks } from './career';
import { setLook } from './garage';
import type { Choice, Look, Place } from './garageChoices';

/** Where the model takes the decor; undefined for a works car, which can share its model with a road car. */
export const mountsOf = (car: string): Mounts | undefined => (isWorks(car) ? undefined : MOUNTS[CARS.find((m) => m.make().name === car)!.body]);

/** A text the player writes on the car (Look.texts), empty from the start. identityMenu.ts lets it be written. */
export type TextField = 'number' | 'driver' | 'codriver';

const free = { owned: true, buy: [] as Choice['buy'] };

/** A text field stands in the list as a place with only what is written there. */
const text = (field: TextField, name: string, view?: PartView) => (car: string): Place => ({
  name,
  drives: false,
  view,
  choices: (career) => (mountsOf(car)?.crew ? [{ id: null, name: career.garage[car]?.look?.texts?.[field] ?? '', ...free, worn: true, take: () => 'maxed' }] : []),
});

const flag = (who: 'driver' | 'codriver', name: string) => (car: string): Place => ({
  name,
  drives: false,
  view: 'window',
  choices: (career) => {
    if (!mountsOf(car)?.crew) return [];
    const now = career.garage[car]?.look?.texts?.[`${who}-flag`];
    const take = (code: string | null) => (c: CareerState) => setLook(c, car, { texts: { [`${who}-flag`]: code } });
    return [
      { id: null, name: 'Ingen flagga', ...free, worn: !now || !Object.hasOwn(FLAGS, now), take: take(null) },
      ...Object.entries(FLAGS).map(([code, f]): Choice => ({ id: code, name: f.name, ...free, worn: now === code, take: take(code) })),
    ];
  },
});

const IDENTITY = 'Tävlingsidentitet';
const look = (place: Look['place'], more: Partial<Look> = {}): Look => ({ place, sponsored: false, works: false, ...more });

/** Under a row each at the end of the tab. */
export const DRESSING: Look[] = [
  look(text('number', 'Startnummer'), { group: IDENTITY, text: 'number' }),
  look(text('driver', 'Förare', 'window'), { group: IDENTITY, text: 'driver' }),
  look(flag('driver', 'Förarens flagga'), { group: IDENTITY }),
  look(text('codriver', 'Kartläsare', 'window'), { group: IDENTITY, text: 'codriver' }),
  look(flag('codriver', 'Kartläsarens flagga'), { group: IDENTITY }),
];
