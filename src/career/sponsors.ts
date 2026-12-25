/**
 * The companies that offer sponsor deals, what each covers and its discount (docs/sponsors.md; the rates come from
 * `npm run balance`). Only data and lookups, without imports from career.ts, which prices parts and service with it.
 */

import type { CareerState } from '../account/protocol';
import { t } from '../i18n';
import type { Livery, Sponsor } from '../physics/params';
import type { Upgrade } from './career';
import type { RepairPart } from './championship';

/** Something to pay for: a part, an item of SERVICE by its index, a repair or a paint. */
export type Expense = { part: Pick<Upgrade, 'id' | 'group'> } | { service: number } | { repair: RepairPart } | { paint: true };

export interface Company {
  /** The decal, whose name is also the company's id in the career. */
  sponsor: Sponsor;
  /** What the discount is on. */
  about: () => string;
  /** A sponsor covers a product, a repair or a whole area; a main sponsor dresses the car and pays money. */
  tier: 'sponsor' | 'main';
  /** The discount, 0–1; for a main sponsor what it adds to a championship's prize money. On parts at most 0.75 with every extension, or selling the car would pay more for them than they cost. */
  rate: number;
  /** What each extension of the deal adds to the discount; without one it can't be extended. */
  step?: number;
  /** Whole areas of parts, which make it one of the bigger sponsors: they call after the smaller ones. */
  groups?: Upgrade['group'][];
  parts?: string[];
  service?: number;
  repair?: RepairPart;
  paint?: true;
  /** The bigger sponsor whose area has the same product and takes its place. */
  coveredBy?: string;
  /** A main sponsor's livery and rims, which the cars wear over the driver's own paint and rims. */
  livery?: Livery;
  rims?: number;
}

const NORDOLJA: Sponsor = { name: 'Nordolja', fg: '#ffffff', bg: '#1b2f6e' };
const NORDVOLT: Sponsor = { name: 'NORDVOLT', fg: '#ffffff', bg: '#1d3f7a' };
const TURBOLAGET: Sponsor = { name: 'TURBOLAGET', fg: '#ffffff', bg: '#d0141c' };
/** What every main sponsor adds to the prize money: the choice between them is about looks. */
const MAIN_RATE = 0.15;

export const COMPANIES: Company[] = [
  // A free part sells for a quarter of its price with the car: a few hundred kronor.
  { sponsor: { name: 'Andas Filter', fg: '#ffffff', bg: '#d0141c' }, about: () => t('Sportluftfilter och insug', 'Sports air filter and intake'), tier: 'sponsor', rate: 1, parts: ['airfilter', 'airbox', 'raceintake', 'intake'], coveredBy: 'Kolvex' },
  { sponsor: { name: 'Skivgården', fg: '#f2d22e', bg: '#1b1b1b' }, about: () => t('Bromsskivor och bromsok', 'Brake discs and calipers'), tier: 'sponsor', rate: 0.5, step: 0.1, parts: ['drilled', 'bigdiscs', 'calipers', 'calipers1', 'bigdiscs2'], coveredBy: 'STOPPA' },
  { sponsor: { name: 'BRUMM', fg: '#ffffff', bg: '#1b1b1b' }, about: () => t('Avgassystem', 'Exhaust systems'), tier: 'sponsor', rate: 0.5, step: 0.1, parts: ['exhaust', 'steelexhaust', 'raceexhaust', 'sportexhaust2', 'steelexhaust2', 'exhaust2'], coveredBy: 'Kolvex' },
  { sponsor: { name: 'NORDGREPP', fg: '#f2d22e', bg: '#1b1b1b' }, about: () => t('Däck, fälgar och däckbyten', 'Tyres, wheels and tyre changes'), tier: 'sponsor', rate: 0.2, step: 0.05, groups: ['Däck'], service: 0 },
  { sponsor: { name: 'Lyktglas', fg: '#1b1b1b', bg: '#7fd0e8' }, about: () => t('Reparation av strålkastare', 'Headlight repairs'), tier: 'sponsor', rate: 0.3, step: 0.1, repair: 'lamps' },
  { sponsor: { name: 'STOPPA', fg: '#ffffff', bg: '#e8202a' }, about: () => t('Bromsar, fjädring och bromsservice', 'Brakes, suspension and brake service'), tier: 'sponsor', rate: 0.4, step: 0.1, groups: ['Bromsar', 'Fjädring'], service: 1 },
  { sponsor: { name: 'Nattljus', fg: '#f2d22e', bg: '#1b1b1b' }, about: () => t('Extraljus', 'Light bars'), tier: 'sponsor', rate: 0.5, step: 0.1, parts: ['lightbar', 'lightbar2'], coveredBy: 'Plåtslagarn' },
  { sponsor: { name: 'VäxelVerket', fg: '#ffffff', bg: '#2f7d4f' }, about: () => t('Drivlina och kopplingsbyten', 'Drivetrain and clutch changes'), tier: 'sponsor', rate: 0.3, step: 0.1, groups: ['Drivlina'], service: 2 },
  { sponsor: { name: 'Kulörverket', fg: '#ffffff', bg: '#6a2fa0' }, about: () => t('Omlackering', 'Repainting'), tier: 'sponsor', rate: 0.5, step: 0.1, paint: true },
  { sponsor: { name: 'Plåtslagarn', fg: '#f2d22e', bg: '#1b1b1b' }, about: () => t('Karossdelar och karossreparationer', 'Body parts and body repairs'), tier: 'sponsor', rate: 0.15, step: 0.05, groups: ['Kaross'], repair: 'body' },
  { sponsor: { name: 'Kolvex', fg: '#1d5fa8', bg: '#ffffff' }, about: () => t('Motordelar och motorservice', 'Engine parts and engine service'), tier: 'sponsor', rate: 0.3, step: 0.05, groups: ['Motor'], service: 3 },
  {
    sponsor: NORDOLJA, about: () => t('Mörkblått med rött och vitt', 'Navy with red and white'), tier: 'main', rate: MAIN_RATE, rims: 0xf2f2ee,
    // The oil company's navy, with red oil edged in white pouring back from the nose and swelling over the rear wheel.
    livery: {
      paint: 0x1b2f6e, sponsor: NORDOLJA, large: true, bands: [],
      sides: [
        { color: '#f2f2ee', edge: 'flowing', at: [[-0.1, 0.36], [0.14, 0.02], [0.32, 0.3], [0.5, 0.44], [0.64, 0.2], [0.78, -0.22], [1.1, -0.3], [1.1, 0.95], [0.9, 1.05], [0.76, 0.36], [0.6, 0.6], [0.44, 0.58], [0.28, 0.42], [0.12, 0.42], [-0.1, 0.9]] },
        { color: '#d0141c', edge: 'flowing', at: [[-0.1, 0.42], [0.14, 0.09], [0.32, 0.36], [0.5, 0.49], [0.66, 0.24], [0.8, -0.14], [1.1, -0.2], [1.1, 0.8], [0.92, 0.9], [0.78, 0.26], [0.61, 0.54], [0.44, 0.53], [0.28, 0.37], [0.12, 0.35], [-0.1, 0.8]] },
        { color: '#8f0d14', edge: 'flowing', at: [[0.74, 0.16], [0.86, 0.12], [1.1, 0.36], [1.1, 0.8], [0.93, 0.84], [0.84, 0.34]] },
      ],
      tops: [
        { color: '#f2f2ee', edge: 'flowing', at: [[-0.1, 1.2], [-0.1, 0.1], [0.12, 0.3], [0.24, -0.25], [0.4, 0.1], [0.55, 0.5], [0.72, 0.05], [0.86, -0.35], [1.1, -0.2], [1.1, 1.2]] },
        { color: '#d0141c', edge: 'flowing', at: [[-0.1, 1.2], [-0.1, 0.22], [0.12, 0.42], [0.24, -0.12], [0.4, 0.22], [0.55, 0.62], [0.72, 0.17], [0.86, -0.22], [1.1, -0.08], [1.1, 1.2]] },
      ],
    },
  },
  {
    sponsor: NORDVOLT, about: () => t('Gult och blått i blixtar', 'Yellow and blue in lightning'), tier: 'main', rate: MAIN_RATE, rims: 0x0a0a0a,
    // The battery maker's yellow, struck by blue lightning edged in white: it breaks up over the rear wheel into shards.
    livery: {
      paint: 0xf2d22e, sponsor: NORDVOLT, large: true, bands: [],
      sides: [
        // Shards of amber in the yellow.
        { color: '#e8a91c', at: [[-0.05, 0.3], [0.13, 0.02], [0.09, 0.42], [-0.05, 0.75]] },
        { color: '#f7e26a', at: [[0.13, 0.02], [0.3, -0.05], [0.2, 0.3], [0.09, 0.42]] },
        { color: '#e8a91c', at: [[0.3, 0.12], [0.44, -0.1], [0.6, -0.1], [0.36, 0.5]] },
        { color: '#f7e26a', at: [[0.6, -0.1], [0.72, -0.1], [0.58, 0.34], [0.5, 0.3]] },
        // The bolt: white behind, blue over it.
        { color: '#f2f2ee', at: [[-0.05, 0.9], [0.17, 0.52], [0.15, 0.66], [0.35, 0.4], [0.33, 0.52], [0.585, 0.36], [0.55, 0.5], [0.735, -0.02], [0.715, 0.2], [0.86, -0.3], [1.1, -0.3], [1.1, 1.4], [-0.05, 1.4]] },
        { color: '#1d3f7a', at: [[-0.05, 1.04], [0.2, 0.64], [0.18, 0.78], [0.38, 0.5], [0.36, 0.6], [0.615, 0.45], [0.585, 0.58], [0.76, 0.1], [0.745, 0.3], [0.9, -0.3], [1.1, -0.3], [1.1, 1.4], [-0.05, 1.4]] },
        // Shards in the blue behind the door.
        { color: '#2f6bc4', at: [[0.76, 0.1], [0.745, 0.3], [0.84, 0.02], [0.88, 0.3], [0.8, 0.42], [0.69, 0.42]] },
        { color: '#122a56', at: [[0.88, 0.3], [1.1, 0.02], [1.1, 0.5], [0.93, 0.62]] },
        { color: '#2f6bc4', at: [[0.93, 0.62], [1.1, 0.5], [1.1, 1.3], [0.9, 1.3]] },
        { color: '#f2d22e', at: [[0.87, 0.36], [1.1, -0.06], [1.1, 0.06], [0.93, 0.4], [0.94, 0.3]] },
      ],
      tops: [
        { color: '#e8a91c', at: [[-0.05, -1.2], [0.1, -1.2], [0.2, -0.45], [0.04, -0.2]] },
        { color: '#f7e26a', at: [[0.1, -1.2], [0.36, -1.2], [0.2, -0.45]] },
        { color: '#f2f2ee', at: [[-0.05, 0.62], [0.16, 0.26], [0.14, 0.5], [0.34, -0.02], [0.32, 0.26], [0.52, -0.1], [0.5, 0.2], [0.72, -0.3], [0.7, -0.02], [1.1, -0.75], [1.1, 1.2], [-0.05, 1.2]] },
        { color: '#1d3f7a', at: [[-0.05, 0.76], [0.18, 0.38], [0.16, 0.62], [0.36, 0.1], [0.34, 0.38], [0.54, 0.02], [0.52, 0.32], [0.74, -0.18], [0.72, 0.1], [1.1, -0.6], [1.1, 1.2], [-0.05, 1.2]] },
        { color: '#2f6bc4', at: [[0.18, 0.38], [0.16, 0.62], [0.3, 0.3], [0.26, 0.9], [0.08, 1.2], [0.06, 0.7]] },
        { color: '#2f6bc4', at: [[0.82, 0.1], [1.1, -0.3], [1.1, 0.4], [0.88, 0.9]] },
      ],
    },
  },
  {
    sponsor: TURBOLAGET, about: () => t('Svart med riven röd färg', 'Black with torn red paint'), tier: 'main', rate: MAIN_RATE, rims: 0xc9a227,
    // The turbo shop's black, with slashes of red torn across it and yellow showing in the rips.
    livery: {
      paint: 0x18181a, sponsor: TURBOLAGET, large: true, bands: [],
      sides: [
        { color: '#f2d22e', edge: 'torn', at: [[-0.028, 0.85], [0.182, 0.29], [0.362, -0.15], [0.622, -0.15], [0.422, 0.31], [0.292, 0.47], [0.122, 0.71]] },
        { color: '#f2d22e', edge: 'torn', at: [[0.472, 0.51], [0.682, 0.09], [0.822, -0.25], [1.122, -0.25], [1.122, 0.35], [0.952, 0.29], [0.762, 0.51]] },
        { color: '#f2d22e', edge: 'torn', at: [[0.882, 0.91], [0.992, 0.57], [1.122, 0.49], [1.122, 0.89], [0.942, 1.2]] },
        { color: '#d0141c', edge: 'torn', at: [[-0.05, 0.8], [0.16, 0.24], [0.34, -0.2], [0.6, -0.2], [0.4, 0.26], [0.27, 0.42], [0.1, 0.66]] },
        { color: '#d0141c', edge: 'torn', at: [[0.45, 0.46], [0.66, 0.04], [0.8, -0.3], [1.1, -0.3], [1.1, 0.3], [0.93, 0.24], [0.74, 0.46]] },
        { color: '#d0141c', edge: 'torn', at: [[0.86, 0.86], [0.97, 0.52], [1.1, 0.44], [1.1, 0.84], [0.92, 1.15]] },
      ],
      tops: [
        { color: '#f2d22e', edge: 'torn', at: [[-0.038, 0.54], [0.132, 0.14], [0.312, -0.46], [0.432, -1.16], [0.672, -1.16], [0.512, -0.26], [0.352, 0.34], [0.212, 1.24], [-0.038, 1.24]] },
        { color: '#f2d22e', edge: 'torn', at: [[0.452, 1.24], [0.572, 0.39], [0.772, -0.06], [0.912, -0.66], [1.112, -0.96], [1.112, 0.24], [0.972, 0.44], [0.852, 1.24]] },
        { color: '#d0141c', edge: 'torn', at: [[-0.05, 0.5], [0.12, 0.1], [0.3, -0.5], [0.42, -1.2], [0.66, -1.2], [0.5, -0.3], [0.34, 0.3], [0.2, 1.2], [-0.05, 1.2]] },
        { color: '#d0141c', edge: 'torn', at: [[0.44, 1.2], [0.56, 0.35], [0.76, -0.1], [0.9, -0.7], [1.1, -1], [1.1, 0.2], [0.96, 0.4], [0.84, 1.2]] },
      ],
    },
  },
];

export const companyOf = (name: string) => COMPANIES.find((c) => c.sponsor.name === name);

export function covers(c: Company, e: Expense): boolean {
  if ('part' in e) return !!c.groups?.includes(e.part.group) || !!c.parts?.includes(e.part.id);
  if ('service' in e) return c.service === e.service;
  if ('repair' in e) return c.repair === e.repair;
  return !!c.paint;
}

/** The companies the driver has a deal with, those with a whole area first, whose decals get the best places. One from a newer client is left out. */
export const partners = (career: CareerState): Company[] =>
  COMPANIES.filter((c) => career.sponsors?.deals.some((d) => d.name === c.sponsor.name)).sort((a, b) => Number(!!b.groups) - Number(!!a.groups));

/** How many times a deal can be extended. */
export const MAX_EXTENDED = 2;
/** The company's discount for the driver, with the extensions of their deal. */
export const rateOf = (career: CareerState, c: Company) => c.rate + (career.sponsors?.deals.find((d) => d.name === c.sponsor.name)?.level ?? 0) * (c.step ?? 0);

export const mainSponsor = (career: CareerState) => partners(career).find((c) => c.tier === 'main');
