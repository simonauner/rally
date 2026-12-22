/**
 * Sponsor deals: which the driver's wins open, and signing, declining and ending them. Pure logic without DOM.
 * The rules are in docs/sponsors.md; what a deal takes off a price is in career.ts (quote).
 */

import type { CareerState } from '../account/protocol';
import { carriesDeals, levelOf, quote, upgradesFor } from './career';
import { COMPANIES, companyOf, covers, mainSponsor, partners, type Company } from './sponsors';

/** The wins that open the small sponsors' places, the first supplier, the second and the main sponsor. */
export const DEAL_WINS = { small: 1, supplier: 3, second: 8, main: 15 };
const SMALL_PLACES = 3;
/** Before the second supplier there are only these to choose between. */
const FIRST_SUPPLIERS = 3;
/** Championship finishes between the small sponsors' offers, and before a deal can be ended. */
export const DEAL_FINISHES = 3;

type Sponsors = NonNullable<CareerState['sponsors']>;
const NONE: Sponsors = { deals: [], next: 0 };

/** The championships won, once per class whatever the difficulty. */
export const winCount = (career: CareerState) => Object.values(career.wonOn ?? {}).filter((on) => on.length).length;
/** The championships finished, every time counted. */
export const finishCount = (career: CareerState) => Object.values(career.finished ?? {}).reduce((sum, f) => sum + f.driven, 0);

/** How many deals of the kind the driver's wins allow. */
export function places(career: CareerState, tier: Company['tier']): number {
  const wins = winCount(career);
  if (tier === 'small') return wins >= DEAL_WINS.small ? SMALL_PLACES : 0;
  if (tier === 'main') return wins >= DEAL_WINS.main ? 1 : 0;
  return wins >= DEAL_WINS.second ? 2 : wins >= DEAL_WINS.supplier ? 1 : 0;
}
const freePlace = (career: CareerState, tier: Company['tier']) => partners(career).filter((c) => c.tier === tier).length < places(career, tier);

/** The suppliers to choose between now; none while their places are taken. */
export function supplierOffers(career: CareerState): Company[] {
  if (!freePlace(career, 'supplier')) return [];
  const all = COMPANIES.filter((c) => c.tier === 'supplier');
  return (places(career, 'supplier') > 1 ? all : all.slice(0, FIRST_SUPPLIERS)).filter((c) => !partners(career).includes(c));
}

/** The main sponsors to choose between now; none once there is a deal with one. */
export const mainOffers = (career: CareerState): Company[] => (freePlace(career, 'main') ? COMPANIES.filter((c) => c.tier === 'main') : []);

/** Whether a small sponsor has anything to give: a product no supplier covers, for a car that carries its name. A main sponsor decides the paint. */
function useful(career: CareerState, c: Company): boolean {
  const own = partners(career);
  if (own.includes(c) || own.some((s) => s.sponsor.name === c.coveredBy) || (c.paint && mainSponsor(career))) return false;
  const cars = Object.keys(career.garage).filter((car) => carriesDeals(career, car));
  return c.parts ? cars.some((car) => upgradesFor(car).some((u) => covers(c, { part: u }) && !levelOf(career, car, u.id))) : cars.length > 0;
}

/** The small sponsor whose offer waits for an answer. */
export function smallOffer(career: CareerState): Company | undefined {
  const c = companyOf(career.sponsors?.offer ?? '');
  return c && freePlace(career, 'small') && useful(career, c) ? c : undefined;
}

/**
 * The career with a small sponsor's offer if one is due; otherwise the same career. The order is fixed, with those
 * declined last, so loading the game again never changes who calls.
 */
export function withOffer(career: CareerState): CareerState {
  const s = career.sponsors ?? NONE;
  if (smallOffer(career) || !freePlace(career, 'small') || finishCount(career) < s.next) return career;
  const declined = s.declined ?? [];
  const last = (c: Company) => declined.lastIndexOf(c.sponsor.name);
  const offer = COMPANIES.filter((c) => c.tier === 'small' && useful(career, c)).sort((a, b) => last(a) - last(b))[0];
  return offer ? { ...career, sponsors: { ...s, offer: offer.sponsor.name } } : career;
}

/** The small deals that end if the driver signs with the company: those in a supplier's area, or the paint a main sponsor decides. */
export const replacedBy = (career: CareerState, c: Company) => partners(career).filter((p) => p.coveredBy === c.sponsor.name || (c.tier === 'main' && p.paint));

/**
 * What the parts of the company's that the car lacks cost less with the deals of `after` than with those of `before`:
 * below zero where a small deal that gave more is replaced.
 */
export function partsGain(before: CareerState, after: CareerState, car: string, c: Company): { missing: number; saved: number } {
  const parts = upgradesFor(car).filter((u) => covers(c, { part: u }) && !levelOf(before, car, u.id));
  const cost = (career: CareerState) => parts.reduce((sum, u) => sum + quote(career, car, { part: u }, u.price).price, 0);
  return { missing: parts.length, saved: cost(before) - cost(after) };
}

/** The career with the deal signed, or null if the company makes no offer now. */
export function signDeal(career: CareerState, name: string): CareerState | null {
  const c = companyOf(name);
  const offers = c?.tier === 'small' ? [smallOffer(career)] : c?.tier === 'main' ? mainOffers(career) : supplierOffers(career);
  if (!c || !offers.includes(c)) return null;
  const s = career.sponsors ?? NONE;
  const gone = replacedBy(career, c).map((p) => p.sponsor.name);
  const now = finishCount(career);
  const deals = [...s.deals.filter((d) => !gone.includes(d.name)), { name, since: now }];
  if (c.tier === 'small') {
    const { offer: _, ...rest } = s;
    return { ...career, sponsors: { ...rest, deals, next: now + DEAL_FINISHES } };
  }
  return { ...career, sponsors: { ...s, deals, ...(gone.length && { next: Math.max(s.next, now + DEAL_FINISHES) }) } };
}

/** The career with the waiting offer turned down: the company goes last, and the next one calls after some finishes. */
export function declineOffer(career: CareerState): CareerState {
  const { offer, ...rest } = career.sponsors ?? NONE;
  if (!offer) return career;
  return { ...career, sponsors: { ...rest, declined: [...(rest.declined ?? []).filter((n) => n !== offer), offer], next: finishCount(career) + DEAL_FINISHES } };
}

/** How many championships are left to finish before the deal can be ended. */
export function finishesLeft(career: CareerState, name: string): number {
  const deal = career.sponsors?.deals.find((d) => d.name === name);
  return deal ? Math.max(0, deal.since + DEAL_FINISHES - finishCount(career)) : 0;
}

/** The career without the deal, or null if there is none or it can't be ended yet. */
export function endDeal(career: CareerState, name: string): CareerState | null {
  const s = career.sponsors;
  if (!s?.deals.some((d) => d.name === name) || finishesLeft(career, name)) return null;
  return { ...career, sponsors: { ...s, deals: s.deals.filter((d) => d.name !== name), next: Math.max(s.next, finishCount(career) + DEAL_FINISHES) } };
}
