/**
 * What covers a carbon fibre panel (docs/garage/09b.md): its weave, or the car's paint once that has been bought for the
 * panel. The panels themselves are parts (UPGRADES), and the paint a cosmetic, so it never reaches the physics or the class.
 */

import type { CareerState } from '../account/protocol';
import type { CarbonPanel } from '../physics/params';
import { levelOf } from './career';
import type { Cosmetic } from './garage';

/** The paint for each panel, worn in the place named as the panel. The same price in every class, as the panels'. */
export const PANEL_PAINTS: Record<CarbonPanel, Cosmetic> = {
  bonnet: { id: 'carbon-bonnet-paint', slot: 'bonnet', name: 'Lackerad motorhuv', price: 1200, expense: { paint: true } },
  roof: { id: 'carbon-roof-paint', slot: 'roof', name: 'Lackerat tak', price: 1500, expense: { paint: true } },
  lid: { id: 'carbon-lid-paint', slot: 'lid', name: 'Lackerad baklucka', price: 1000, expense: { paint: true } },
};
export const CARBON_PANELS = Object.keys(PANEL_PAINTS) as CarbonPanel[];

export const isPainted = (career: CareerState, car: string, panel: CarbonPanel) => career.garage[car]?.look?.items?.[panel] === PANEL_PAINTS[panel].id;
export const hasCarbon = (career: CareerState, car: string, panel: CarbonPanel) => levelOf(career, car, `carbon-${panel}`) > 0;

/** The panels on the car whose weave shows (CarModel.carbon). */
export const visibleCarbon = (career: CareerState, car: string) => CARBON_PANELS.filter((panel) => hasCarbon(career, car, panel) && !isPainted(career, car, panel));
