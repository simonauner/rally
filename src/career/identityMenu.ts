/** The page where the start number or one of the crew's names is written on the car (docs/garage/10.md). */

import { isText } from '../account/protocol';
import { t, tn } from '../i18n';
import { backItem, showMenu, type MenuOptions } from '../menu';
import { measureName, nameSize } from '../render/glassDecals';
import { isStartNumber } from './decor';
import { mountsOf, type TextField } from './decorChoices';
import { setLook } from './garage';
import { commit } from './menuParts';
import { loadCareer } from './store';

const HINT: Record<TextField, string> = {
  number: t('0–999, med inledande nollor om du vill. Tomt ger bilens eget nummer.', '0–999, with leading zeros if you like. Empty gives the car its own number.'),
  driver: t('Står på båda bakre sidorutorna. Tomt tar bort det.', 'On both rear side windows. Empty takes it off.'),
  codriver: t('Står på båda bakre sidorutorna. Tomt tar bort det.', 'On both rear side windows. Empty takes it off.'),
};

/** Why the text can't be on the car, or undefined if it can. */
function wrong(field: TextField, text: string, car: string): string | undefined {
  if (!text) return;
  if (field === 'number') return isStartNumber(text) ? undefined : t('Skriv ett nummer från 0 till 999.', 'Write a number from 0 to 999.');
  if (!isText(text)) return t('Skriv ett namn med bokstäver, siffror och mellanslag, högst 24 tecken.', 'Write a name with letters, digits and spaces, at most 24 characters.');
  const [from, to] = mountsOf(car)!.crew!.z;
  return nameSize(text, to - from, measureName) ? undefined : t('Namnet får inte plats på rutan så att det går att läsa. Korta det.', "The name doesn't fit on the window so that it can be read. Shorten it.");
}

/** Lets the player write the text and saves it. `page` is how the garage's pages look, and `name` the place's. */
export async function writeText(field: TextField, name: string, car: string, page: Pick<MenuOptions<boolean>, 'title' | 'crumbs' | 'side' | 'hero' | 'carView' | 'orbit'>) {
  let value = loadCareer().career.garage[car]?.look?.texts?.[field] ?? '';
  let problem: string | undefined;
  for (;;) {
    const ok = await showMenu<boolean>({
      ...page,
      aside: `<div class="body garage-card">${problem ? `<p class="behind">${problem}</p>` : ''}<p>${HINT[field]}</p></div>`,
      // One letter with its accent rather than two, so that a name counts the same however it was typed.
      input: { placeholder: tn(name), value, onDone: (v) => (value = v.trim().normalize('NFC')) },
      items: [{ label: t('Spara', 'Save'), value: true }, backItem(false)],
      cancel: false,
    });
    if (!ok) return;
    problem = wrong(field, value, car);
    if (problem) continue;
    const after = setLook(loadCareer().career, car, { texts: { [field]: value || null } });
    if (typeof after === 'object') commit(after);
    return;
  }
}
