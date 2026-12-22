/**
 * The companies that offer sponsor deals, what each covers and its discount (docs/sponsors.md; the rates come from
 * `npm run balance`). Only data and lookups, without imports from career.ts, which prices parts and service with it.
 */

import type { CareerState } from '../account/protocol';
import { t } from '../i18n';
import type { Sponsor } from '../physics/params';
import type { Upgrade } from './career';
import type { RepairPart } from './championship';

/** Something to pay for: a part, an item of SERVICE by its index, a repair or a paint. */
export type Expense = { part: Pick<Upgrade, 'id' | 'group'> } | { service: number } | { repair: RepairPart } | { paint: true };

export interface Company {
  /** The decal, whose name is also the company's id in the career. */
  sponsor: Sponsor;
  /** What the discount is on. */
  about: () => string;
  /** A small one covers a product or a repair, a supplier a whole area. */
  tier: 'small' | 'supplier';
  /** The discount, 0–1. On parts at most 0.75, or selling the car would pay more for them than they cost. */
  rate: number;
  groups?: Upgrade['group'][];
  parts?: string[];
  service?: number;
  repair?: RepairPart;
  paint?: true;
  /** For a small one: the supplier whose area has the same product and takes its place. */
  coveredBy?: string;
}

export const COMPANIES: Company[] = [
  { sponsor: { name: 'STOPPA', fg: '#ffffff', bg: '#e8202a' }, about: () => t('Bromsar, fjädring och bromsservice', 'Brakes, suspension and brake service'), tier: 'supplier', rate: 0.6, groups: ['Bromsar', 'Fjädring'], service: 1 },
  { sponsor: { name: 'Kolvex', fg: '#1d5fa8', bg: '#ffffff' }, about: () => t('Motordelar och motorservice', 'Engine parts and engine service'), tier: 'supplier', rate: 0.4, groups: ['Motor'], service: 3 },
  { sponsor: { name: 'NORDGREPP', fg: '#f2d22e', bg: '#1b1b1b' }, about: () => t('Däck, fälgar och däckbyten', 'Tyres, wheels and tyre changes'), tier: 'supplier', rate: 0.25, groups: ['Däck'], service: 0 },
  { sponsor: { name: 'VäxelVerket', fg: '#ffffff', bg: '#2f7d4f' }, about: () => t('Drivlina och kopplingsbyten', 'Drivetrain and clutch changes'), tier: 'supplier', rate: 0.5, groups: ['Drivlina'], service: 2 },
  { sponsor: { name: 'Plåtslagarn', fg: '#f2d22e', bg: '#1b1b1b' }, about: () => t('Karossdelar och karossreparationer', 'Body parts and body repairs'), tier: 'supplier', rate: 0.2, groups: ['Kaross'], repair: 'body' },
  // The small ones, in the order they make their offers. A free part sells for a quarter of its price with the car: a few hundred kronor.
  { sponsor: { name: 'Andas Filter', fg: '#ffffff', bg: '#d0141c' }, about: () => t('Sportluftfilter och insug', 'Sports air filter and intake'), tier: 'small', rate: 1, parts: ['airfilter', 'intake'], coveredBy: 'Kolvex' },
  { sponsor: { name: 'BRUMM', fg: '#ffffff', bg: '#1b1b1b' }, about: () => t('Avgassystem', 'Exhaust systems'), tier: 'small', rate: 0.5, parts: ['exhaust', 'exhaust2'], coveredBy: 'Kolvex' },
  { sponsor: { name: 'Skivgården', fg: '#f2d22e', bg: '#1b1b1b' }, about: () => t('Bromsskivor och bromsok', 'Brake discs and calipers'), tier: 'small', rate: 0.5, parts: ['drilled', 'bigdiscs', 'calipers'], coveredBy: 'STOPPA' },
  { sponsor: { name: 'Nattljus', fg: '#f2d22e', bg: '#1b1b1b' }, about: () => t('Extraljus', 'Light bars'), tier: 'small', rate: 0.5, parts: ['lightbar', 'lightbar2'], coveredBy: 'Plåtslagarn' },
  { sponsor: { name: 'Kulörverket', fg: '#ffffff', bg: '#6a2fa0' }, about: () => t('Omlackering', 'Repainting'), tier: 'small', rate: 0.5, paint: true },
  { sponsor: { name: 'Lyktglas', fg: '#1b1b1b', bg: '#7fd0e8' }, about: () => t('Reparation av strålkastare', 'Headlight repairs'), tier: 'small', rate: 0.5, repair: 'lamps' },
];

export const companyOf = (name: string) => COMPANIES.find((c) => c.sponsor.name === name);

export function covers(c: Company, e: Expense): boolean {
  if ('part' in e) return !!c.groups?.includes(e.part.group) || !!c.parts?.includes(e.part.id);
  if ('service' in e) return c.service === e.service;
  if ('repair' in e) return c.repair === e.repair;
  return !!c.paint;
}

/** The companies the driver has a deal with, suppliers first. One from a newer client is left out. */
export const partners = (career: CareerState): Company[] => COMPANIES.filter((c) => career.sponsors?.deals.some((d) => d.name === c.sponsor.name));
