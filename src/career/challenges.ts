import type { Challenge, ChallengeId, Terms } from '../account/challenge';
import { MAX_MONEY, type CareerState } from '../account/protocol';
import { CARS } from '../physics/params';
import { entryTiers, raceSpec } from './carClass';
import { fittedLevels } from './career';
import { classOf } from './classChoice';
import { CHAMPIONSHIPS, championshipById, type ChampionshipDef } from './championship';
import { cupById, cupSpecs, LJUNG } from './cupDefs';
import { cupBuilds } from './cups';
import { finishCount } from './deals';
import type { finishFacts } from './logbook';
import { rivalId, rivalName } from './rivals';
import { mainSponsor } from './sponsors';

export const WINTER_BONUS = 25000;
const catalogue = new Set(CARS.map(m => m.make().name));
const WINTER = ['vinterrallyt', 'israllyt'];
type Finish = Pick<ReturnType<typeof finishFacts>, 'tier' | 'car' | 'times' | 'rivals' | 'repairs'>;

export function challengePrize(id: ChallengeId) {
  switch (id) {
    case 'nordvolt': return WINTER_BONUS;
    case 'sponsor': return 15000;
    case 'awd': return 10000;
    case 'rival': case 'comeback': return 7500;
    case 'podium': return 5000;
    default: return 0; // Cups settle through their own prize table.
  }
}

export function canStart(c: CareerState, def: ChampionshipDef, car?: string, tier?: number) {
  const open = entryTiers(c, def);
  return Object.keys(c.garage).some(name => {
    if (!catalogue.has(name) || (car && car !== name)) return false;
    const k = classOf(c, name).tier;
    return (!tier || k === tier) && open.includes(k);
  });
}
export const winterEvents = (c: CareerState) => WINTER.map(id => championshipById(id)!).filter(def => canStart(c, def));

function eligibleCar(c: CareerState, id: ChallengeId) {
  const cup = cupById(id);
  return cup && Object.keys(c.garage).find(car => cupBuilds(c, cup, car).some(b => !b.reason));
}

export function currentChallenge(c: CareerState) {
  const v = c.challenge;
  return v && (v.state === 'offered' || v.state === 'opened' || v.state === 'accepted') ? v : undefined;
}

export const remaining = (c: CareerState, v: Challenge) => Math.max(0, Math.min(3, v.issued + 3 - finishCount(c)));

export function setChallenge(c: CareerState, id: ChallengeId, state: Challenge['state']): CareerState {
  const v = currentChallenge(c);
  if (!v || v.id !== id || v.state === state) return c;
  return { ...c, challenge: { ...v, state } };
}

function validOffer(c: CareerState, v: Challenge) {
  if (v.id === 'nordvolt') return mainSponsor(c)?.sponsor.name === 'NORDVOLT';
  if (!('event' in v)) return !!eligibleCar(c, v.id);
  const event = CHAMPIONSHIPS.find(d => d.id === v.event);
  if (!event) return false;
  if (v.id === 'sponsor') return mainSponsor(c)?.sponsor.name === v.sponsor;
  if (v.id === 'rival') return !!rivalName(v.rival) && !!event.legs[v.leg];
  return !('car' in v) || (catalogue.has(v.car) && !!c.garage[v.car]);
}

export function refreshChallenge(c: CareerState): CareerState {
  const v = currentChallenge(c);
  if (!v) return c;
  if (c.specialClaims?.includes(v.id)) return setChallenge(c, v.id, 'won');
  return !remaining(c, v) || !validOffer(c, v) ? setChallenge(c, v.id, 'expired') : c;
}

/** Find a stage narrowly lost in a close rally. Keep the actual time even if the next field changes. */
function rematch(c: CareerState, event: string, f: Finish): Terms | undefined {
  let closest = 5;
  let result: Terms | undefined;
  for (const opponent of f.rivals) {
    const rival = rivalId(opponent);
    if (!rival || !rivalName(rival) || Math.abs(c.rivalHistory?.[rival]?.gap ?? Infinity) > 15) continue;
    opponent.times.forEach((time, leg) => {
      const target = Math.round(time * 100) / 100;
      const gap = Math.round(f.times[leg]! * 100) / 100 - target;
      if (target > 0 && gap > 0 && gap <= closest) {
        closest = gap;
        result = { id: 'rival', event, leg, tier: f.tier, target, rival };
      }
    });
  }
  return result;
}

/** Use the least recently offered eligible story. Vary the route without rerolling on a reload. */
export function offerChallenge(c: CareerState, finish?: Finish & { event: string }): CareerState {
  const issued = finishCount(c);
  if (currentChallenge(c) || issued < (c.challenge?.issued ?? 0) + 4 || !Object.keys(c.garage).length) return c;
  const recent = c.challenge ? [...c.challenge.previous, c.challenge.id] : [];
  const races = (c.history ?? []).filter(e => e.kind === 'championship' || e.kind === 'stage').reverse();
  const cars = Object.keys(c.garage).filter(car => catalogue.has(car));
  const events = CHAMPIONSHIPS.filter(d => canStart(c, d));
  const choose = (list: ChampionshipDef[]) => list[Math.floor(issued / 4) % list.length];
  const options: Terms[] = [];
  const sponsor = mainSponsor(c)?.sponsor.name;
  if (sponsor === 'NORDVOLT' && winterEvents(c).length && !c.specialClaims?.includes('nordvolt') && !recent.includes('nordvolt'))
    options.push({ id: 'nordvolt' });
  else if (sponsor && events.length) options.push({ id: 'sponsor', sponsor, event: choose(events)!.id });

  if (finish && events.some(d => d.id === finish.event && canStart(c, d, undefined, finish.tier))) {
    const rival = rematch(c, finish.event, finish);
    if (rival) options.push(rival);
  }
  const last = (car: string) => {
    const index = races.findIndex(r => r.car === car);
    return index < 0 && c.cars?.[car]?.m ? races.length : index;
  };
  const rested = cars.filter(car => last(car) >= 3).sort((a,b) => last(b) - last(a))[0];
  const comeback = rested && choose(events.filter(d => canStart(c, d, rested)));
  if (rested && comeback) options.push({ id: 'comeback', car: rested, event: comeback.id });

  if (!c.specialClaims?.includes('ljung-cup') && (c.cars?.[LJUNG]?.m || c.logbooks?.[LJUNG]?.firstEvent) && eligibleCar(c, 'ljung-cup'))
    options.push({ id: 'ljung-cup' });
  const four = cars.filter(car => cupSpecs(raceSpec(car, fittedLevels(c, car))).drive === 'awd');
  const habitual = races.slice(0, 5).filter(e => e.car && four.includes(e.car)).length;
  const preferred = four.find(car => car === races[0]?.car) ?? four[0];
  const course = preferred && choose(events.filter(d => canStart(c, d, preferred)));
  const awd = preferred && course ? { id: 'awd' as const, car: preferred, event: course.id } : undefined;
  if (awd && (habitual >= 3 || four.length === cars.length)) options.push(awd);
  if (!c.specialClaims?.includes('midnight-cup') && Object.values(c.finished ?? {}).some(f => f.won) && eligibleCar(c, 'midnight-cup'))
    options.push({ id: 'midnight-cup' });
  if (awd && !options.includes(awd)) options.push(awd);
  if (events.length) options.push({ id: 'podium', event: choose(events)!.id });
  const next = options.sort((a,b) => recent.indexOf(a.id) - recent.indexOf(b.id))[0];
  if (!next) return c;
  return { ...c, challenge: { ...next, previous: recent.filter(id => id !== next.id), issued, state: 'offered' } };
}

function met(v: Challenge, event: string, place: number, f?: Finish) {
  if (v.id === 'nordvolt') return WINTER.includes(event) && place <= 3;
  if (!('event' in v) || v.event !== event) return false;
  switch (v.id) {
    case 'rival': return f?.tier === v.tier && Math.round(f.times[v.leg]! * 100) < Math.round(v.target * 100);
    case 'awd': return f?.car === v.car && f.repairs === 0 && place === 1;
    case 'comeback': return f?.car === v.car && place <= 3;
    default: return place <= 3;
  }
}

/** Save the payout and terminal state together. Recurring offers never consume one-time cosmetic claim slots. */
export function challengeFinish(c: CareerState, event: string, place: number, f?: Finish): CareerState {
  const v = currentChallenge(c);
  if (v?.state === 'accepted' && validOffer(c, v) && place >= 1 && finishCount(c) > v.issued &&
      finishCount(c) <= v.issued + 3 && met(v, event, place, f)) {
    const money = c.money + challengePrize(v.id);
    if (money <= MAX_MONEY) return { ...setChallenge(c, v.id, 'won'), money };
  }
  return offerChallenge(refreshChallenge(c), f && { ...f, event });
}
