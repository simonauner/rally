import type { CarParams, ExhaustTip } from './physics/params';

/** Injected turbo engines that meter the air: a valve venting it to the air leaves them rich for a moment. The other turbos go by pressure. */
const AIR_METER = new Set(['Kvarn 240 GL', 'Kvarn 240 Turbo', 'Sora 2.0 Turbo', 'Arashi III 2.0 Turbo']);

/** By exhaust system: pops per lift or shift, and the chance that one of them flames, naturally aspirated and turbocharged. */
const SYSTEM: Record<ExhaustTip, [pops: number, na: number, turbo: number]> = {
  sport: [0.5, 0, 0],
  steel: [0.75, 0.01, 0.04],
  race: [1, 0.02, 0.075],
};

/**
 * How many times the exhaust pops on average when the fuel is cut at high revs, and the chance of a flame then.
 * Which build pops and flames more than another follows what owners and tuners describe: flames are rare, and come mostly
 * from turbo engines without their catalyst. The numbers are estimates, as no source counts them.
 */
export function popsPerCut(car: CarParams): { pops: number; flame: number } {
  const tip = car.exhaust?.tip;
  if (!tip) return { pops: 0, flame: 0 };
  const has = (id: string) => !!car.fitted?.includes(id);
  const turbo = car.engine.turbo;
  let [pops, na, blown] = SYSTEM[tip];
  // The Brenner is a works car, whose exhaust came whole rather than as parts.
  if (has('racecat') || has('racecat2') || car.name === 'Brenner 5T Coupé Rally') {
    pops += 0.5;
    na += 0.03;
    blown += 0.075;
  }
  // Carburettors run lean on a closed throttle, and the charge that misfires burns in the exhaust, unless a sports system's silencers damp it.
  if (!turbo && tip !== 'sport' && (car.name === 'Ljung 1600 S' || has('twincarbs'))) pops += 1;
  if (turbo?.vents && AIR_METER.has(car.name)) {
    pops += 1;
    blown *= 5 / 3;
  }
  return { pops, flame: turbo ? blown : na };
}

export interface ExhaustBurst {
  kind: 'bang' | 'pop';
  /** Strength, about 0–1. */
  size: number;
  /** When it sounds (s). */
  at: number;
  /** The size (0–1) of the flame it spits; 0 for none. */
  flame: number;
}

/** When the exhaust bangs (anti-lag) or pops (a freer system), and which of those spit a flame. */
export class ExhaustPops {
  private nextBang = 0;
  private offSince?: number;
  private nextPop = 0;
  /** Whether the fuel was off at the last update, and the pops left of this cut. */
  private cut = false;
  private left = 0;
  private flame = 0;

  /** `thr` is the fuel (0 while the limiter or a shift cuts it), `boost` the physics' (0–1), `t` in seconds. */
  update(car: CarParams, rpm: number, thr: number, boost: number, shifted: boolean, t: number): ExhaustBurst | undefined {
    const off = thr < 0.2;
    if (!off) this.offSince = undefined;
    else if (shifted || this.offSince === undefined) this.offSince = t;
    // A works car's anti-lag is sound and flames only, so its bangs follow the boost the career part would hold.
    const pressure = car.exhaust?.antilag ? Math.max(boost, 0.8 * Math.min(1, Math.max(0, (rpm - 2000) / 1000))) : boost;
    // The spacing holds across the limiter's cuts (wheelspin in first, where the auto box waits for speed), so it crackles
    // rather than buzzes; a shift is short, so it bangs at once even if the limiter just did.
    if (shifted) {
      this.nextBang = t + 0.02;
      this.nextPop = t;
    }
    if (car.exhaust?.antilag || car.engine.turbo?.antilag) {
      // Anti-lag burns fuel to hold the boost, so the bangs follow that pressure and take the pops' place. Not at idle: it
      // needs the revs up, and a driver switches it off when the car stands, e.g. after the finish.
      if (!off || pressure <= 0.3 || rpm <= 2500) {
        this.nextBang = Math.max(this.nextBang, t + 0.02);
        return;
      }
      if (t < this.nextBang) return;
      // The works Corbeau's sharp initial report gives way to much quieter
      // sputtering on a sustained lift. A new shift starts a fresh burst.
      const tail = car.name === 'Corbeau 6 2.0 Rally' ? Math.exp(-Math.max(0, t - (this.offSince ?? t) - 0.1) / 0.42) : 1;
      const size = pressure * (0.4 + Math.random() * 0.6);
      const at = Math.max(t, this.nextBang);
      // A recording of a car with anti-lag has its strong bangs ~150 ms apart; the game plays 30% fewer (~215 ms), as
      // that many sounded too often.
      this.nextBang = at + (0.1 - Math.log(1 - Math.random()) * 0.05) / 0.7;
      // The fuel burns in the manifold and turbo and only sometimes reaches the outlet: a flame on about every third lift
      // or shift, the big bangs most.
      return { kind: 'bang', size: size * tail, at, flame: Math.random() < 0.28 * size ? 0.2 + 0.5 * size : 0 };
    }
    if (off && (!this.cut || shifted)) {
      const { pops, flame } = popsPerCut(car);
      this.left = rpm > 3500 ? Math.floor(pops + Math.random()) : 0;
      // Per pop, so that the cut as a whole flames as often as it should.
      this.flame = pops && flame / pops;
    }
    this.cut = off;
    if (!off || !this.left || rpm <= 3500 || t < this.nextPop) return;
    this.left--;
    // ~220 ms apart on the recording, 113–668 ms.
    this.nextPop = t + 0.1 - Math.log(1 - Math.random()) * 0.12;
    const size = 0.8 + Math.random() * 0.3;
    return { kind: 'pop', size, at: t, flame: Math.random() < this.flame ? 0.5 * size : 0 };
  }
}
