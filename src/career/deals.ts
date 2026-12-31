/**
 * Sponsor deals: which the driver's wins open, and signing, declining and ending them. Pure logic without DOM.
 * The rules are in docs/sponsors.md; what a deal takes off a price is in career.ts (quote).
 */

import type { CareerState } from '../account/protocol';
import { carriesDeals, ownsPart, quote, offeredParts } from './career';
import { COMPANIES, companyOf, covers, mainSponsor, MAX_EXTENDED, partners, type Company } from './sponsors';

/** The wins that bring the first sponsor's offer, and the main sponsors'. */
export const DEAL_WINS = { first: 1, main: 15 };
/** How likely a win is to bring an offer while there are sponsors that have never called, and after that. */
const OFFER_CHANCE = { new: 0.75, again: 0.5 };
/** After this many wins in a row without an offer, the next one brings one. */
const MAX_DRY = 2;
/** Championship finishes before a deal can be ended. */
export const DEAL_FINISHES = 3;

type Sponsors = NonNullable<CareerState['sponsors']>;
const NONE: Sponsors = { deals: [] };

/** The championships won, once per class whatever the difficulty. */
export const winCount = (career: CareerState) => new Set([
  ...Object.keys(career.wonOn ?? {}).filter(key => career.wonOn![key]!.length),
  ...(career.eliteWins ?? []),
]).size;
/** The wins that are drawn for: each championship in each class and on each difficulty. */
const drawCount = (career: CareerState) => Object.values(career.wonOn ?? {}).reduce((sum, on) => sum + on.length, career.eliteWins?.length ?? 0);
/** The championships finished, every time counted. */
export const finishCount = (career: CareerState) => Object.values(career.finished ?? {}).reduce((sum, f) => sum + f.driven, 0);

/** The main sponsors to choose between now; none once there is a deal with one. */
export const mainOffers = (career: CareerState): Company[] => (winCount(career) >= DEAL_WINS.main && !mainSponsor(career) ? COMPANIES.filter((c) => c.tier === 'main') : []);

export const dealLevel = (career: CareerState, c: Company) => career.sponsors?.deals.find((d) => d.name === c.sponsor.name)?.level ?? 0;

/** Whether a sponsor has anything to give, a new deal or an extension of the one there is: a product no bigger one covers, for a car that carries its name. A main sponsor decides the paint. */
function useful(career: CareerState, c: Company): boolean {
  const own = partners(career);
  if (own.includes(c) && (!c.step || dealLevel(career, c) >= MAX_EXTENDED)) return false;
  if (own.some((s) => s.sponsor.name === c.coveredBy) || (c.paint && mainSponsor(career))) return false;
  const cars = Object.keys(career.garage).filter((car) => carriesDeals(career, car));
  return c.parts ? cars.some((car) => offeredParts(career, car).some((u) => covers(c, { part: u }) && !ownsPart(career, car, u.id))) : cars.length > 0;
}

/** The sponsors whose offers wait for an answer; from one the driver has a deal with, to extend it. */
export const sponsorOffers = (career: CareerState): Company[] =>
  (career.sponsors?.offers ?? []).map(companyOf).filter((c): c is Company => !!c && useful(career, c));

/**
 * The career with the offers its wins since the last time bring; the same career if there is nothing new. Each win is
 * drawn for once, and waits while no car can carry a name. First the small sponsors call, then the bigger ones, in any
 * order. After that any of them may be drawn, and one with nothing to give is a win without an offer.
 */
export function withOffers(career: CareerState, random = Math.random): CareerState {
  const s = career.sponsors ?? NONE;
  const wins = drawCount(career);
  if ((s.wins ?? 0) >= wins || !Object.keys(career.garage).some((car) => carriesDeals(career, car))) return career;
  const offers = sponsorOffers(career);
  const called = new Set([...(s.called ?? []), ...(s.offers ?? []), ...s.deals.map((d) => d.name)]);
  const all = COMPANIES.filter((c) => c.tier === 'sponsor');
  let dry = s.dry ?? 0;
  for (let win = s.wins ?? 0; win < wins; win++) {
    const able = all.filter((c) => !offers.includes(c) && useful(career, c));
    const fresh = able.filter((c) => !called.has(c.sponsor.name));
    const small = fresh.filter((c) => !c.groups);
    const sure = win + 1 === DEAL_WINS.first || dry >= MAX_DRY;
    const drawn = sure || random() < (fresh.length ? OFFER_CHANCE.new : OFFER_CHANCE.again);
    const pool = small.length ? small : fresh.length ? fresh : sure ? able : all;
    const c = drawn ? pool[Math.floor(random() * pool.length)] : undefined;
    if (c && able.includes(c)) {
      offers.push(c);
      called.add(c.sponsor.name);
      dry = 0;
    } else dry++;
  }
  return { ...career, sponsors: { ...s, offers: offers.map((c) => c.sponsor.name), called: [...called], dry, wins } };
}

/** The deals that end if the driver signs with the company: smaller ones in its area, or the paint a main sponsor decides. */
export const replacedBy = (career: CareerState, c: Company) => partners(career).filter((p) => p.coveredBy === c.sponsor.name || (c.tier === 'main' && p.paint));

/**
 * What the parts of the company's that the car lacks cost less with the deals of `after` than with those of `before`:
 * below zero where a small deal that gave more is replaced.
 */
export function partsGain(before: CareerState, after: CareerState, car: string, c: Company): { missing: number; saved: number } {
  const parts = offeredParts(before, car).filter((u) => covers(c, { part: u }) && !ownsPart(before, car, u.id));
  const cost = (career: CareerState) => parts.reduce((sum, u) => sum + quote(career, car, { part: u }, u.price).price, 0);
  return { missing: parts.length, saved: cost(before) - cost(after) };
}

/** The career with the deal signed, or extended if there is one, or null if the company makes no offer now. */
export function signDeal(career: CareerState, name: string): CareerState | null {
  const c = companyOf(name);
  if (!c || ![...sponsorOffers(career), ...mainOffers(career)].includes(c)) return null;
  const s = career.sponsors ?? NONE;
  const gone = replacedBy(career, c).map((p) => p.sponsor.name);
  const deals = partners(career).includes(c)
    ? s.deals.map((d) => (d.name === name ? { ...d, level: (d.level ?? 0) + 1 } : d))
    : [...s.deals.filter((d) => !gone.includes(d.name)), { name, since: finishCount(career) }];
  return { ...career, sponsors: { ...s, deals, ...(s.offers && { offers: s.offers.filter((n) => n !== name) }) } };
}

/** The career with the company's offer turned down. */
export function declineOffer(career: CareerState, name: string): CareerState {
  const s = career.sponsors;
  return s?.offers?.includes(name) ? { ...career, sponsors: { ...s, offers: s.offers.filter((n) => n !== name) } } : career;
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
  return { ...career, sponsors: { ...s, deals: s.deals.filter((d) => d.name !== name), ...(s.offers && { offers: s.offers.filter((n) => n !== name) }) } };
}
