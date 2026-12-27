/** Engine, clutch, gearbox and differential. */

export interface EngineParams {
  idleRpm: number;
  limiterRpm: number;
  /** Rpm and torque (Nm), linearly interpolated. */
  curveRpm: number[];
  curveNm: number[];
  /** Engine braking off throttle (Nm at the limiter rpm). */
  engineBrakeNm: number;
  /** Rotational inertia of engine + flywheel (kg m²). */
  inertia: number;
  /** Rpm at which the clutch is fully engaged. */
  clutchLockRpm: number;
  /** Rpm when applying throttle from a standstill. */
  launchRpm: number;
  /** Turbo: the curve is the steady full-throttle torque, whose boost builds up with a delay. Absent for naturally aspirated engines. */
  turbo?: TurboParams;
}

export interface TurboParams {
  /** Time constant (s) for boost to build after applying throttle at `boostRpm`; shorter above it, longer below. */
  spool: number;
  /** Rpm where full boost arrives at full throttle; boost starts at 60 % of it. */
  boostRpm: number;
  /** Fraction of the curve's torque without boost (0..1). */
  offBoost: number;
  /** Boost that anti-lag keeps off throttle from 3,000 rpm (0..1), less below it and none under 2,000; 0 without anti-lag. */
  antilag: number;
  /** Full boost in bar, for the gauge; does not affect torque. */
  bar: number;
  /** A blow-off valve that vents to the air instead of recirculating; only changes the sound. */
  vents?: boolean;
}

export interface GearboxParams {
  /** Ratio per gear 1..n. */
  ratios: number[];
  reverse: number;
  final: number;
  efficiency: number;
  upshiftRpm: number;
  downshiftRpm: number;
  shiftTime: number;
}

/** How far a shift must land from the rpm that would shift straight back, so the gearbox doesn't hunt between gears. */
const HUNT_MARGIN_RPM = 700;

export function interp(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]!) return ys[0]!;
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]!) {
      const t = (x - xs[i - 1]!) / (xs[i]! - xs[i - 1]!);
      return ys[i - 1]! + t * (ys[i]! - ys[i - 1]!);
    }
  }
  return ys[ys.length - 1]!;
}

/** How far the revs fall in neutral before the limiter lets the fuel back (rpm): some 8 cuts a second, each over 33 ms so the sound, updated once a frame, hears them all. */
const LIMITER_BOUNCE = 300;

export class Drivetrain {
  gear = 1; // -1 reverse, 0 neutral, 1..n
  rpm = 1000;
  autoShift = true;
  shiftTimer = 0;
  /** Time for wheel speed to settle after an automatic upshift under power. */
  private upshiftGrace = 0;
  /** Throttle after assists, for the HUD. */
  limiterCut = false;
  /** Torque at the drive shaft (Nm), for HUD/debugging. */
  shaftTorque = 0;
  /** Signed ratio including the final drive. */
  ratio = 0;
  /** Clutch engagement 0..1. */
  engage = 0;
  /** Damage factor for power (1 = intact). */
  powerFactor = 1;
  /** Boost 0..1, for turbo engines. */
  boost = 0;
  /** Kickdown requires the driver to have lifted since the last upshift, otherwise the gearbox hunts when wheelspin stops. */
  kickdownArmed = false;

  constructor(
    public engine: EngineParams,
    public gearbox: GearboxParams,
  ) {}

  totalRatio(gear: number): number {
    if (gear === 0) return 0;
    if (gear < 0) return -this.gearbox.reverse * this.gearbox.final;
    return this.gearbox.ratios[gear - 1]! * this.gearbox.final;
  }

  reset() {
    this.gear = 1;
    this.rpm = this.engine.idleRpm;
    this.shiftTimer = 0;
    this.upshiftGrace = 0;
    this.boost = 0;
    this.kickdownArmed = false;
  }

  /**
   * Rpm under which the gearbox shifts down from `gear`: never above where an upshift into that gear lands, less a
   * margin, or a long gap between gears (the Henry Mesa 2.0 Turbo's first to second) makes a car that is short of power
   * fall back to the gear below during the shift and hunt.
   */
  downshiftRpm(gear: number): number {
    const { ratios, upshiftRpm, downshiftRpm } = this.gearbox;
    return gear < 2 ? downshiftRpm : Math.min(downshiftRpm, (upshiftRpm * ratios[gear - 1]!) / ratios[gear - 2]! - HUNT_MARGIN_RPM);
  }

  shiftUp() {
    if (this.gear < this.gearbox.ratios.length && this.shiftTimer <= 0) {
      this.gear = this.gear <= 0 ? 1 : this.gear + 1;
      this.shiftTimer = this.gearbox.shiftTime;
      this.upshiftGrace = this.autoShift ? this.shiftTimer + 0.4 : 0;
      this.kickdownArmed = false;
    }
  }

  shiftDown() {
    if (this.gear > 1 && this.shiftTimer <= 0) {
      this.upshiftGrace = 0;
      this.gear -= 1;
      this.shiftTimer = this.gearbox.shiftTime * 0.6;
    }
  }

  /**
   * Computes the torque at the drive shaft.
   * @param throttle throttle pedal 0..1 (after assists)
   * @param shaftOmega angular velocity of the drive shaft (rad/s), average of the driven wheels
   * @param pedal the driver's throttle pedal 0..1 before assists, for kickdown
   * @param declutch clutch disengaged (handbrake on a rear-wheel-drive car), the gear stays in
   * @param groundOmega angular velocity the driven wheels would have rolling at the car's speed (rad/s), differs from shaftOmega under wheelspin
   * @param airborne no driven wheel on the ground: the automatic holds its gear, since the revs then say nothing about the speed and an upshift would land the car a gear too high
   * @param options A spin cut may reduce torque without reducing clutch launch rpm. During a handbrake
   * turn the automatic can also hold second and let the clutch slip as it would in first.
   */
  update(dt: number, throttle: number, shaftOmega: number, pedal: number, declutch = false, groundOmega = shaftOmega, airborne = false, options: { launchThrottle?: number; holdSecond?: boolean; higherLaunch?: boolean; extraSecondRpm?: number; clutchFactor?: number; launchRpm?: number; preSpool?: boolean } = {}): number {
    const { launchThrottle = throttle, holdSecond = false } = options;
    const { engine, gearbox } = this;

    this.ratio = this.totalRatio(this.gear);
    const shaftRpmIn = Math.abs(shaftOmega * this.ratio) * (60 / (2 * Math.PI));

    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    if (pedal < 0.5) this.kickdownArmed = true;
    if (this.upshiftGrace > 0) {
      this.upshiftGrace = this.autoShift && pedal > 0.8 && !declutch ? this.upshiftGrace - dt : 0;
    }

    if (this.autoShift && !holdSecond && !declutch && !airborne && this.gear >= 1 && this.shiftTimer <= 0) {
      // Wheelspin can disappear as the clutch opens in a turn. Allow a small
      // dip below the usual threshold, but still downshift if the engine bogs.
      const downshiftAt = this.downshiftRpm(this.gear) - (this.upshiftGrace > 0 ? 250 : 0);
      // Upshift only if the car's speed is enough for the next gear; rpm from wheelspin would otherwise trigger an
      // upshift that the downshift below takes straight back, and the gearbox hunts 1-2 when launching on snow.
      if (
        this.rpm > gearbox.upshiftRpm &&
        throttle > 0.1 &&
        this.gear < gearbox.ratios.length &&
        Math.abs(groundOmega * this.totalRatio(this.gear + 1)) * (60 / (2 * Math.PI)) > this.downshiftRpm(this.gear + 1)
      )
        this.shiftUp();
      // Downshift even when the clutch slips and holds the revs up while the wheels have nearly stopped,
      // e.g. after wheelspin on a steep snowy hill; otherwise the car gets stuck in a high gear.
      else if (Math.min(this.rpm, shaftRpmIn) < downshiftAt && this.gear > 1) this.shiftDown();
      // Kickdown: when the driver floors the throttle the gearbox shifts down if the rpm in the gear below lands well
      // under the upshift rpm, so it doesn't immediately shift up again.
      else if (
        this.kickdownArmed &&
        pedal > 0.8 &&
        this.gear > 1 &&
        (Math.max(this.rpm, shaftRpmIn) * gearbox.ratios[this.gear - 2]!) / gearbox.ratios[this.gear - 1]! < gearbox.upshiftRpm - HUNT_MARGIN_RPM
      )
        this.shiftDown();
    }
    this.ratio = this.totalRatio(this.gear);

    // Engine rpm: follows the shaft, or clutch slip when pulling away in first or reverse; rolling in a higher gear the
    // clutch is in, so the engine bogs at low revs.
    // Let revs build with wheel speed as the clutch takes up, up to 85% of the limiter.
    const launchRpm = options.launchRpm ?? engine.launchRpm;
    const headroom = Math.max(0, 0.85 * engine.limiterRpm - launchRpm);
    const secondHeadroom = holdSecond ? Math.min(headroom, options.extraSecondRpm ?? 0) : 0;
    const extra = (options.higherLaunch ? headroom : secondHeadroom) * clamp01(shaftRpmIn / launchRpm);
    const launch = this.gear === 1 || this.gear < 0 || holdSecond ? engine.idleRpm + (launchRpm + extra - engine.idleRpm) * launchThrottle : engine.idleRpm;
    const free = this.gear === 0 || declutch;
    // With nothing to drive, full throttle runs the engine into the limiter and it bounces there.
    const bouncing = free && this.limiterCut;
    const target = bouncing ? engine.idleRpm : free ? engine.idleRpm + throttle * (engine.limiterRpm * 1.02 - engine.idleRpm) : Math.max(shaftRpmIn, launch, engine.idleRpm);
    // Dropping the clutch above the launch rpm (revved at the start), the flywheel lets the revs sink over half a second instead of at once.
    const follow = !free && shaftRpmIn >= launch ? 1 : Math.min(1, dt * (bouncing ? 1 : !free && this.rpm > target ? 3 : 18));
    this.rpm += (target - this.rpm) * follow;
    this.rpm = Math.min(this.rpm, engine.limiterRpm * 1.02);

    // The clutch engages with speed. At launch it slips and transfers a limited torque.
    const speedEngage = clamp01((shaftRpmIn - engine.idleRpm * 0.7) / (engine.clutchLockRpm - engine.idleRpm * 0.7));
    const slipEngage = 0.75 * Math.min(1, throttle * 4);
    this.engage = free ? 0 : speedEngage + (1 - speedEngage) * slipEngage;
    this.engage *= options.clutchFactor ?? 1;
    if (this.shiftTimer > 0) this.engage *= 0.1;

    this.limiterCut = this.rpm >= engine.limiterRpm - (bouncing ? LIMITER_BOUNCE : 0);
    const thr = this.limiterCut ? 0 : throttle;
    let full = interp(engine.curveRpm, engine.curveNm, this.rpm) * this.powerFactor;
    const turbo = engine.turbo;
    if (turbo) {
      const rpm = Math.max(this.rpm, engine.idleRpm);
      // The throttle closes for a shift, so the boost goes unless anti-lag holds it; a quicker box loses less.
      // The limiter's short cuts in neutral leave the throttle open, so the boost stays for the launch.
      // Launch control builds boost faster on the line, still limited by throttle and engine speed.
      const spoolDt = options.preSpool && free ? dt * 2 : dt;
      this.boost = spoolBoost(this.boost, turbo, rpm, this.shiftTimer > 0 ? 0 : free ? throttle : thr, spoolDt);
      // The curve already holds the boost reached at each rpm; scale it by the boost there is now.
      const share = (b: number) => turbo.offBoost + (1 - turbo.offBoost) * b;
      full *= share(this.boost) / share(boostReach(turbo, rpm));
    }
    const drive = full * thr;
    // Against the way the shaft turns: wheels turning backwards in a forward gear (in the air, rolling back) are held too.
    // In the air nothing else slows the engine, so the limiter's cut has to, or it hangs there without fuel instead of bouncing.
    const engineBrake = -Math.sign(shaftOmega * this.ratio || 1) * engine.engineBrakeNm * (this.rpm / engine.limiterRpm) * (1 - (airborne ? thr : throttle));
    const tEng = drive + engineBrake;

    const torque = tEng * this.engage * this.ratio * gearbox.efficiency;
    this.shaftTorque = torque;
    return torque;
  }
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** The boost (0..1) a turbo holds at full throttle at this rpm: none below 60 % of the boost rpm, all of it there. */
const boostReach = (turbo: TurboParams, rpm: number) => clamp01((rpm / turbo.boostRpm - 0.6) / 0.4);

/**
 * Boost after `dt` s. The exhaust drives the turbine: below the boost rpm it can hold only part of the boost and spools
 * slowly, so the revs and the boost lift each other once it comes. It drops quickly when lifting off, unless anti-lag
 * holds it; anti-lag needs the revs, so a car idling on the start line has no boost. Shared by the physics and the turbo sound.
 */
export function spoolBoost(boost: number, turbo: TurboParams, rpm: number, thr: number, dt: number): number {
  const want = Math.max(thr * boostReach(turbo, rpm), turbo.antilag * clamp01((rpm - 2000) / 1000));
  const spool = (turbo.spool * turbo.boostRpm) / rpm;
  return boost + (want - boost) * Math.min(1, dt / (want > boost ? spool : 0.15));
}

export interface DiffParams {
  /** 0 = open, 1 = locked. */
  lock: number;
  /** Preload (Nm). */
  preload: number;
}

/**
 * Splits torque between two outputs: the wheels on an axle, or (as a centre diff) the front and rear axles.
 * `share` is the base share to the first. Returns [first, second].
 */
export function splitDiff(torque: number, wA: number, wB: number, d: DiffParams, share = 0.5): [number, number] {
  const a = torque * share;
  const b = torque - a;
  const dw = wA - wB;
  const ramp = Math.min(1, Math.abs(dw) / 3);
  const bias = (d.lock * Math.min(Math.abs(a), Math.abs(b)) + d.preload) * ramp * Math.sign(dw);
  // The faster output gets less torque, the slower more.
  return [a - bias, b + bias];
}
