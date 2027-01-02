import type { CareerState } from '../account/protocol';
import { t } from '../i18n';
import { carImage } from '../images';
import { CARS, type CarModel } from '../physics/params';
import { DIFFICULTY_LABEL } from '../settings';
import { STANDARD_DIFFICULTIES, type Difficulty } from './championship';
import { modelIn, nameOf } from './menuParts';

export type Photos = (cards: HTMLElement, models: Map<string, CarModel>) => void;

/** Puts the photos of the player's cars, as they are built, on the car cards on screen. */
export function fillCards(photos: Photos, career: CareerState) {
  const cards = document.querySelector<HTMLElement>("#menu .garage-fleet");
  if (cards) photos(cards, new Map(CARS.filter((m) => career.garage[nameOf(m)]).map((m) => [nameOf(m), modelIn(m, () => career)])));
}

/** What is on a car's card: its picture, which fillCards replaces with a photo, its name and a tag. */
export const carCardHtml = (car: string, tag: string, detail = "") =>
  `<img loading="lazy" src="${carImage(car, false)}" alt=""><b>${car}${detail && `<span>${detail}</span>`}</b><small>${tag}</small>`;


export function difficultyItems(selected: Difficulty) {
  return STANDARD_DIFFICULTIES.map((value, i) => ({
    heading: i ? undefined : t('Välj svårighet', 'Choose difficulty'),
    label: DIFFICULTY_LABEL[value].replace(/^./, c => c.toUpperCase()),
    value, chosen: value === selected,
  }));
}
