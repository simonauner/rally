import type { Lang } from './pacenotes';
import type { DiffParams, EngineParams, GearboxParams } from './drivetrain';
import type { TyreType } from './surfaces';

export type LightBarMode = 'off' | 'roof' | 'front';

export interface WheelDef {
  /** Mount in the body's local coordinates (x left, y up, z forward, origin at the centre of mass). */
  mount: [number, number, number];
  front: boolean;
  left: boolean;
}

export type LaunchRpm = Record<'gravel' | 'asphalt' | 'snow', number>;

export interface CarParams {
  name: string;
  mass: number;
  /** Moment of inertia about x (pitch), y (yaw) and z (roll). */
  inertia: [number, number, number];
  cgHeight: number;
  wheelRadius: number;
  wheelInertia: number;
  wheelbase: number;
  trackFront: number;
  wheels: WheelDef[];
  /** Collision box of the body (half sizes) and ground clearance. centerZ moves the box along the car (default 0). */
  body: { halfX: number; halfZ: number; bottomY: number; topY: number; centerZ?: number };

  susp: {
    kFront: number;
    kRear: number;
    bump: number;
    rebound: number;
    arbFront: number;
    arbRear: number;
    freeLen: number;
    minLen: number;
    maxLen: number;
    bumpStopK: number;
  };
  brake: {
    total: number;
    bias: number;
    handbrake: number;
    /** Heat capacity and cooling relative to the factory brakes; the brakes fade once they pass fadeTemp (°C). */
    capacity: number;
    cooling: number;
    fadeTemp: number;
  };
  steer: {
    maxAngle: number;
    speedRef: number;
    rate: number;
    centerRate: number;
    /** 0..1 yaw damping as a steering key returns to centre. Tuned with full-throttle taps on gravel. */
    keyYawDamping?: { grip: number; slide: number };
  };
  /**
   * `cdA` is the drag area (drag coefficient × frontal area, m²): the original's published coefficient times its
   * frontal area. No maker gives the area, so it is 0.83 of the original's width × height where no test has measured
   * it. Every car states its own.
   * `rearClA` is what a wing takes off the rear axle's lift (lift coefficient × area, m²), pressing down over the rear
   * axle; none if missing. A body's own lift is not modelled, so this is the wing's share alone: on most of the
   * originals the rear still lifts a little with the wing on.
   * shortcut: only one original has a published figure (the Kaze's); the others are estimated from the wing on the
   * car's model after the few measured road cars in the literature, within about a half either way: the span times a
   * 0.2 m chord for a tall wing on struts, half of that for a low wing on the boot lid, 0.1 for a lip or a spoiler on
   * the roof's edge. Replace them when a measured figure turns up.
   */
  aero: { cdA: number; rho: number; rearClA?: number };
  diff: DiffParams;
  /** The rear axle's own diff on a four-wheel-drive car (career parts); without it `diff` is both axles'. */
  rearDiff?: DiffParams;
  /** Fraction of the drive torque sent to the front axle (0 = rear-wheel drive). */
  frontShare: number;
  /** Most throttle to ease off when steering a front-driven car on keys, as a fraction. */
  keyCornerLift?: number;
  /** Standing keyboard starts, calibrated with tools/launchRpm.ts. Works cars also have a factory launch kit. */
  keyLaunchRpm?: { stock: LaunchRpm; works?: LaunchRpm };
  /** Centre diff for four-wheel drive; without it the torque is split fixed by frontShare. */
  centerDiff?: DiffParams;
  engine: EngineParams;
  gearbox: GearboxParams;
  tyre: TyreType;
  /** Global grip multiplier for tuning. */
  gripScale: number;
  /** The scales on the rev counter and speedometer, as on the car's own instrument panel. */
  gauges: { rpmMax: number; rpmRed: number; speedMin: number; speedMax: number; style?: GaugeStyle };
  /**
   * How much of an impact's damage the car takes (career parts), 1 if missing: `ground` for hits against the
   * ground (a sump guard), `wheels` for the wheel nearest any hit (reinforced rims).
   */
  protection?: { ground?: number; wheels?: number };
  /** Auxiliary lights powered on. The physical mount stays on the car when switched off. */
  lightBar?: boolean;
  /** A bought wing, over the rear window or on the boot lid (a career part): the car's 'roofwing' part is put on. Its downforce is `aero.rearClA`. */
  roofWing?: boolean;
  /**
   * The career parts fitted (their ids), for sound and visuals: a model's part named '<part>+<id>' takes the plain
   * '<part>''s place on a car with that career part (src/render/variants.ts), such as larger brake discs.
   */
  fitted?: string[];
  /**
   * A freer exhaust (career parts), for the sound and the model only: `loud` adds up over the parts (0 is the
   * factory exhaust, ~1 a full system), and `tip` is the tailpipe a new exhaust system ends in. `antilag` bangs and
   * flames as anti-lag does (works cars) without holding the boost, which `TurboParams.antilag` does.
   */
  exhaust?: { loud: number; tip?: ExhaustTip; antilag?: boolean };
}

export type ExhaustTip = 'sport' | 'steel' | 'race';

/** Colours and scale angles for cars with their own instrument panel; without it the dial is black with white numbers. */
export interface GaugeStyle {
  face: string;
  /** Ticks, numbers and shift pattern. */
  ink: string;
  needle: string;
  red: string;
  /** Start and end angle of the scales in degrees (0 = right, clockwise). */
  tachoArc: [number, number];
  speedoArc: [number, number];
  /** The rev counter's numbers count in hundreds or thousands of rpm. */
  rpmUnit: 100 | 1000;
  /** The red zone as red ticks and numbers instead of an arc. */
  redInk?: boolean;
  /** An 80s LCD panel instead of dials: a bar-graph rev counter and seven-segment speed; face is the glass, ink the lit segments. */
  lcd?: boolean;
}

function boxInertia(m: number, l: number, w: number, h: number, k: number): [number, number, number] {
  return [(m / 12) * (h * h + l * l) * k, (m / 12) * (w * w + l * l) * k, (m / 12) * (w * w + h * h) * k];
}

/**
 * A fictional club rally car: a big, heavy, rear-wheel-drive saloon from the 80s. Dimensions follow its model
 * (blender/kvarn240/): 4.82 × 1.71 × 1.43 m, wheelbase 2.645 m, track 1.436 m front and 1.438 m rear.
 */
export function kvarn240(): CarParams {
  const mass = 1250;
  const R = 0.307;
  const cg = 0.55;
  const wheelbase = 2.645;
  return {
    name: 'Kvarn 240 GL',
    keyLaunchRpm: { stock: { gravel: 4000, asphalt: 4600, snow: 5600 } },
    mass,
    inertia: boxInertia(mass, 4.82, 1.71, 1.43, 0.8),
    cgHeight: cg,
    wheelRadius: R,
    wheelInertia: 1.3,
    wheelbase,
    trackFront: 1.436,
    // The wheel centres as in the model: 1.146 m ahead of and 1.499 m behind the centre of gravity.
    wheels: wheelsAt(R - cg + 0.125, 0.718, 0.719, 1.146, -1.499),
    // As the model, bumpers included: 2.07 m forward, 2.75 m back, roof 0.89 m above the centre of gravity.
    body: { halfX: 0.854, halfZ: 2.411, centerZ: -0.339, bottomY: -0.292, topY: 0.876 },
    susp: {
      kFront: 28000,
      kRear: 26000,
      bump: 2250,
      rebound: 3500,
      arbFront: 10000,
      arbRear: 7000,
      freeLen: 0.25,
      minLen: 0,
      maxLen: 0.25,
      bumpStopK: 300000,
    },
    brake: { total: 4600, bias: 0.65, handbrake: 3500, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { maxAngle: 0.52, speedRef: 26, rate: 1.8, centerRate: 3.2, keyYawDamping: { grip: 0.4, slide: 0.11 } },
    // shortcut: no figure is published for the original, which is quoted at 0.40-0.47 × some 2.05 m²; this is the
    // middle. Set it when a measured figure turns up.
    aero: { cdA: 0.88, rho: 1.2 },
    diff: { lock: 0.35, preload: 40 },
    frontShare: 0,
    engine: {
      idleRpm: 900,
      limiterRpm: 6000,
      curveRpm: [900, 1500, 2500, 3500, 4500, 5500, 6200, 6800],
      curveNm: [110, 150, 185, 200, 205, 195, 175, 140],
      engineBrakeNm: 60,
      inertia: 0.22,
      clutchLockRpm: 2200,
      launchRpm: 3600,
    },
    gearbox: {
      ratios: [3.45, 2.1, 1.45, 1.1, 0.9],
      reverse: 3.3,
      final: 4.3,
      efficiency: 0.9,
      upshiftRpm: 5500,
      downshiftRpm: 2500,
      shiftTime: 0.22,
    },
    tyre: 'gravel',
    gripScale: 1,
    // Rev counter 0–7 with an orange zone from 6,250, speedometer 20–200 km/h.
    gauges: { rpmMax: 7000, rpmRed: 6250, speedMin: 20, speedMax: 200 },
  };
}

/** The same body with a turbo engine: sluggish low down, then everything arrives at once. */
export function kvarn240Turbo(): CarParams {
  const p = kvarn240();
  return {
    ...p,
    susp: { ...p.susp, bump: 2550, rebound: 4000, arbFront: 12500, arbRear: 9000 },
    name: 'Kvarn 240 Turbo',
    keyLaunchRpm: { stock: { gravel: 5900, asphalt: 4000, snow: 5700 } },
    steer: { ...p.steer, keyYawDamping: { grip: 0.6, slide: 0.16 } },
    mass: 1310,
    inertia: boxInertia(1310, 4.82, 1.71, 1.43, 0.8),
    engine: {
      ...p.engine,
      curveRpm: [900, 1500, 2500, 3000, 3500, 4500, 5500, 6200, 6800],
      curveNm: [100, 125, 160, 230, 275, 285, 255, 215, 160],
      launchRpm: 4200,
      // About 0.7 bar like the road version of the original with an intercooler.
      turbo: { spool: 0.7, boostRpm: 3500, offBoost: 0.6, antilag: 0, bar: 0.7 },
    },
    gearbox: { ...p.gearbox, final: 4.1 },
    brake: { ...p.brake, total: 5000 },
  };
}

/**
 * A fictional small front-wheel-drive hatchback from the 80s with a 1.6-litre carburettor engine:
 * cheap, light and nimble. The amateurs' entry car, which understeers into corners and likes to
 * lift the inside rear wheel, but can be rotated with the handbrake or a lift of the throttle. Dimensions follow its
 * model (blender/ljung1600/): 4.02 × 1.66 × 1.38 m, wheelbase 2.475 m, track 1.478 m front and 1.466 m rear.
 */
export function ljung1600(): CarParams {
  const mass = 880;
  const R = 0.289; // 578 mm tyre diameter measured against the 2.475 m wheelbase
  const cg = 0.5;
  const wheelbase = 2.475;
  return {
    name: 'Ljung 1600 S',
    keyLaunchRpm: { stock: { gravel: 4200, asphalt: 4300, snow: 6500 } },
    mass,
    inertia: boxInertia(mass, 4.02, 1.66, 1.38, 0.8),
    cgHeight: cg,
    wheelRadius: R,
    wheelInertia: 1.0,
    wheelbase,
    trackFront: 1.478,
    // The wheel centres as in the model: 0.939 m ahead of and 1.536 m behind the centre of gravity (heavy front: the
    // engine sits transversely ahead of the front axle).
    wheels: wheelsAt(R - cg + 0.125, 0.739, 0.733, 0.939, -1.536),
    // As the model, bumpers included: 1.77 m forward, 2.251 m back, roof 0.877 m above the centre of gravity.
    body: { halfX: 0.83, halfZ: 2.011, centerZ: -0.24, bottomY: -0.3, topY: 0.877 },
    susp: {
      kFront: 22000,
      kRear: 17000,
      bump: 1550,
      rebound: 2550,
      arbFront: 6500,
      // Stiff rear axle, so the rear helps rotate the car.
      arbRear: 8500,
      freeLen: 0.24,
      minLen: 0,
      maxLen: 0.24,
      bumpStopK: 250000,
    },
    brake: { total: 3400, bias: 0.7, handbrake: 2800, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { maxAngle: 0.55, speedRef: 26, rate: 2.0, centerRate: 3.4 },
    aero: { cdA: 0.65, rho: 1.2 }, // the original's 0.34 × 1.89 m²
    diff: { lock: 0.1, preload: 20 },
    frontShare: 1,
    keyCornerLift: 0.06,
    engine: {
      idleRpm: 900,
      limiterRpm: 6600,
      curveRpm: [900, 1500, 2500, 3500, 4500, 5500, 6200, 6900],
      curveNm: [80, 102, 122, 134, 135, 128, 116, 92],
      engineBrakeNm: 45,
      inertia: 0.15,
      clutchLockRpm: 2400,
      launchRpm: 4000,
    },
    gearbox: {
      ratios: [3.45, 1.94, 1.37, 1.03, 0.84],
      reverse: 3.17,
      final: 4.25,
      efficiency: 0.92,
      upshiftRpm: 6100,
      downshiftRpm: 3000,
      shiftTime: 0.18,
    },
    tyre: 'gravel',
    gripScale: 1,
    // The rev counter goes to 8,000, so forged pistons (+500 rpm) fit on the scale.
    gauges: { rpmMax: 8000, rpmRed: 6600, speedMin: 20, speedMax: 200 },
  };
}

/**
 * A fictional small French front-wheel-drive hatchback from the mid 80s with a fuel-injected 1.6 (85 kW at
 * 6,250 rpm, 134 Nm at 4,000): light and eager, with a stiff rear axle that lets the tail step out when you lift
 * off in a corner. Its engine figures, gear ratios (the 1987 five-speed) and final drive follow the real car it is
 * modelled on; its dimensions follow its model (blender/corbeauGt/): 3.63 x 1.66 x 1.35 m, wheelbase 2.42 m, wheels
 * 0.712 m (front) and 0.708 m (rear) from the middle, tyres 185/60 R14.
 * shortcut: the rev limiter, the reverse ratio, the centre of gravity and the torque curve's shape between its two
 * published points are estimated, not published; adjust after test drives.
 */
export function corbeauGt(): CarParams {
  const mass = 850;
  const R = 0.289;
  const cg = 0.48;
  const wheelbase = 2.42;
  return {
    name: 'Corbeau 5 1.6 GTi',
    keyLaunchRpm: { stock: { gravel: 4700, asphalt: 4900, snow: 6800 } },
    mass,
    inertia: boxInertia(mass, 3.63, 1.66, 1.36, 0.8),
    cgHeight: cg,
    wheelRadius: R,
    wheelInertia: 1.0,
    wheelbase,
    trackFront: 1.424,
    // The wheel centres as in the model: 0.927 m ahead of and 1.493 m behind the centre of gravity (heavy front: the
    // engine sits transversely over the front axle).
    wheels: wheelsAt(R - cg + 0.125, 0.712, 0.708, 0.927, -1.493),
    // As the model, bumpers included: 1.582 m forward, 2.049 m back, roof 0.865 m above the centre of gravity.
    body: { halfX: 0.83, halfZ: 1.816, centerZ: -0.234, bottomY: -0.27, topY: 0.865 },
    susp: {
      kFront: 23000,
      kRear: 19000,
      bump: 1600,
      rebound: 2600,
      arbFront: 7000,
      // A stiffer rear axle than the Ljung's: the tail comes round when you lift off.
      arbRear: 11500,
      freeLen: 0.24,
      minLen: 0,
      maxLen: 0.24,
      bumpStopK: 250000,
    },
    brake: { total: 3500, bias: 0.7, handbrake: 2800, capacity: 1, cooling: 1.1, fadeTemp: 420 },
    steer: { maxAngle: 0.55, speedRef: 26, rate: 2.1, centerRate: 3.5 },
    aero: { cdA: 0.6, rho: 1.2 }, // the original's 0.34 × 1.78 m²
    diff: { lock: 0.1, preload: 20 },
    frontShare: 1,
    keyCornerLift: 0.16,
    engine: {
      idleRpm: 900,
      limiterRpm: 6900,
      curveRpm: [900, 1500, 2500, 3500, 4000, 5000, 6250, 7100],
      curveNm: [78, 98, 118, 130, 134, 133, 129, 100],
      engineBrakeNm: 45,
      inertia: 0.13,
      clutchLockRpm: 2500,
      launchRpm: 4200,
    },
    gearbox: {
      ratios: [3.25, 1.85, 1.36, 1.069, 0.865],
      reverse: 3.33,
      final: 4.063,
      efficiency: 0.92,
      upshiftRpm: 6600,
      downshiftRpm: 3300,
      shiftTime: 0.18,
    },
    tyre: 'gravel',
    gripScale: 1,
    gauges: { rpmMax: 8000, rpmRed: 6900, speedMin: 20, speedMax: 220 },
  };
}

/**
 * A fictional small Japanese two-seat roadster from around 1990, here with its hardtop on: a twin-cam 1.6 (85 kW at
 * 6,500 rpm, 136 Nm at 5,500) behind the front axle, rear-wheel drive through an open differential, the weight half
 * on each axle. Light and willing to turn, with little torque to push the tail out and nothing but the driver to
 * catch it when it goes. Its engine figures, gear ratios and final drive follow the real car it is modelled on; its
 * dimensions follow its model (blender/nami16/): 3.95 x 1.63 x 1.23 m, wheelbase 2.355 m, wheels 0.69 m (front) and
 * 0.70 m (rear) from the middle, tyres 185/60 R14.
 * shortcut: the centre of gravity's height, the limiter and the torque curve's shape between its published points
 * are estimated, not published; adjust after test drives.
 */
export function nami16(): CarParams {
  const mass = 975;
  const R = 0.289;
  const cg = 0.47;
  const wheelbase = 2.355;
  return {
    name: 'Nami 1.6 Roadster',
    keyLaunchRpm: { stock: { gravel: 5500, asphalt: 5600, snow: 7100 } },
    mass,
    inertia: boxInertia(mass, 3.95, 1.63, 1.23, 0.8),
    cgHeight: cg,
    wheelRadius: R,
    wheelInertia: 1.0,
    wheelbase,
    trackFront: 1.38,
    // The wheel centres as in the model: 1.178 m ahead of and 1.177 m behind the centre of gravity (the engine sits
    // behind the front axle).
    wheels: wheelsAt(R - cg + 0.125, 0.69, 0.7, 1.178, -1.177),
    // As the model, bumpers included: 1.918 m forward, 2.031 m back, the hardtop 0.763 m above the centre of gravity.
    body: { halfX: 0.81, halfZ: 1.975, centerZ: -0.057, bottomY: -0.27, topY: 0.763 },
    susp: {
      kFront: 22000,
      kRear: 20000,
      bump: 2000,
      rebound: 2750,
      // A thicker bar in front than behind, as the original's: the nose gives way first.
      arbFront: 8500,
      arbRear: 6000,
      freeLen: 0.24,
      minLen: 0,
      maxLen: 0.24,
      bumpStopK: 250000,
    },
    brake: { total: 3800, bias: 0.66, handbrake: 2800, capacity: 1, cooling: 1.1, fadeTemp: 420 },
    steer: { maxAngle: 0.57, speedRef: 26, rate: 2.2, centerRate: 3.6, keyYawDamping: { grip: 0.35, slide: 0.09 } },
    aero: { cdA: 0.62, rho: 1.2 }, // the original's 0.38 × 1.64 m², with the soft top up: none is published with the hardtop
    diff: { lock: 0.1, preload: 20 },
    frontShare: 0,
    engine: {
      idleRpm: 900,
      limiterRpm: 7200,
      curveRpm: [900, 1500, 2500, 3500, 4500, 5500, 6500, 7200],
      curveNm: [90, 104, 120, 125, 128, 136, 125, 108],
      engineBrakeNm: 45,
      inertia: 0.13,
      clutchLockRpm: 2500,
      launchRpm: 4200,
    },
    gearbox: {
      ratios: [3.136, 1.888, 1.33, 1.0, 0.814],
      reverse: 3.758,
      final: 4.3,
      efficiency: 0.9,
      upshiftRpm: 6800,
      downshiftRpm: 3400,
      shiftTime: 0.18,
    },
    tyre: 'gravel',
    gripScale: 1,
    gauges: { rpmMax: 8000, rpmRed: 7000, speedMin: 20, speedMax: 220 },
  };
}

/**
 * Class 2: a fictional Japanese three-door coupé from the mid 90s with a 1.8 that has two cam profiles, with the
 * figures of its road-going original in its 1998 form: 1,080 kg, 147 kW at 8,000 rpm and 186 Nm at 6,200, five close
 * gears (3.230 to 0.787, final drive 4.785), a helical limited-slip diff at the front, wheelbase 2.57 m, track 1.48 m
 * front and 1.475 m rear. Below 5,400 rpm it runs on the mild cam and is tame; there it snaps onto the wild one and
 * pulls hard to the limiter, so it wants to be kept high. Light, rev-happy and nervous, and the diff tugs at the wheel
 * under throttle.
 * The body's box is the car's model's (blender/kaze18r/).
 * shortcut: the weight distribution (62 % front), the centre of gravity's height and the limiter are estimates;
 * replace them when measured figures turn up.
 */
export function kaze18r(): CarParams {
  const p = ljung1600();
  const mass = 1080;
  const R = 0.3;
  const cg = 0.49;
  const wheelbase = 2.57;
  return {
    ...p,
    name: 'Kaze 1.8 R',
    keyLaunchRpm: { stock: { gravel: 8500, asphalt: 6100, snow: 8500 } },
    mass,
    inertia: boxInertia(mass, 4.38, 1.695, 1.33, 0.8),
    cgHeight: cg,
    wheelRadius: R,
    wheelInertia: 1.0,
    wheelbase,
    trackFront: 1.48,
    // 62 % of the weight on the front axle: 0.977 m ahead of and 1.593 m behind the centre of gravity.
    wheels: wheelsAt(R - cg + 0.125, 0.74, 0.7375, 0.977, -1.593),
    // The model's box (blender/kaze18r/): 4.40 m long with overhangs of 0.91 m front and 0.92 m rear, 1.71 m wide,
    // roof 0.81 m above the centre of gravity.
    body: { halfX: 0.856, halfZ: 2.2, centerZ: -0.313, bottomY: -0.305, topY: 0.809 },
    susp: {
      kFront: 30000,
      kRear: 24000,
      bump: 2250,
      rebound: 3400,
      arbFront: 11000,
      arbRear: 15500,
      freeLen: 0.25,
      minLen: 0,
      maxLen: 0.25,
      bumpStopK: 280000,
    },
    brake: { total: 4300, bias: 0.68, handbrake: 3200, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { maxAngle: 0.55, speedRef: 26, rate: 2.2, centerRate: 3.6 },
    // The original's 0.33 × 1.85 m².
    aero: { cdA: 0.6, rho: 1.2, rearClA: 0.05 }, // the original's wing and chin spoiler: 30 % less lift than without, as published
    // A helical diff: locks with the torque, so it pulls harder on the wild cam.
    diff: { lock: 0.4, preload: 30 },
    frontShare: 1,
    keyCornerLift: 0.22,
    engine: {
      idleRpm: 900,
      limiterRpm: 8600,
      // The cam change: the mild profile runs out of breath towards 5,200 rpm and the wild one comes in 200 rpm later,
      // so a shift at the red line lands on it.
      curveRpm: [900, 2000, 3000, 4000, 5000, 5200, 5400, 5600, 7000, 8000, 8600, 9100],
      curveNm: [100, 125, 140, 150, 152, 146, 180, 186, 183, 176, 160, 135],
      engineBrakeNm: 45,
      inertia: 0.12,
      clutchLockRpm: 2800,
      launchRpm: 6500,
    },
    gearbox: {
      ratios: [3.23, 2.105, 1.458, 1.034, 0.787],
      reverse: 3.0,
      final: 4.785,
      efficiency: 0.92,
      upshiftRpm: 8400, // the original's red line
      // Downshifts land on the wild cam.
      downshiftRpm: 5200,
      shiftTime: 0.15,
    },
    tyre: 'gravel',
    gripScale: 1,
    gauges: { rpmMax: 10000, rpmRed: 8400, speedMin: 0, speedMax: 240 },
  };
}

/**
 * Class 2: a fictional German two-door sports saloon from the late 80s in road trim, with rear-wheel drive and a
 * high-revving 2.3-litre sixteen-valve four without a turbo, with the figures of its road-going original: 147 kW at
 * 6,750 rpm and 240 Nm at 4,750, 1,165 kg, five gears with a direct top, a limited-slip diff, 205/55 R15 tyres,
 * wheelbase 2.56 m, track 1.412 m front and 1.424 m rear. As many kilos per horsepower as the Henry Mesa 2.0 Turbo 4x4,
 * but two driven wheels and no boost: balanced and easy to place, slow off the line on gravel. The body's box
 * follows the car's model (blender/bayern3/): 4.44 x 1.75 x 1.42 m, 10 cm longer, 7 cm wider and 5 cm taller than
 * the original; its wheels stand where the original's wheelbase and tracks put them.
 * shortcut: suspension, brakes and steering are those of the rally-trimmed saloon it replaced (the Henry 1800 RS),
 * a little stiffer for the weight, and the gear ratios, the final drive, the diff's lock, the torque curve between
 * its two published points, the rev limiter and the centre of gravity's height are estimates; the weight
 * distribution (52 % front) is the model's axles'. Replace them when measured figures turn up.
 */
function bayern3(): CarParams {
  const mass = 1165;
  const R = 0.303;
  // Where the model's tyres stand on the ground.
  const cg = 0.498;
  return {
    name: 'Bayern 3 Sport',
    keyLaunchRpm: { stock: { gravel: 4200, asphalt: 5100, snow: 7200 } },
    mass,
    inertia: boxInertia(mass, 4.44, 1.75, 1.42, 0.78),
    cgHeight: cg,
    wheelRadius: R,
    wheelInertia: 1.15,
    wheelbase: 2.56,
    trackFront: 1.412,
    // The wheel centres as in the model: 1.231 m ahead of and 1.329 m behind the centre of gravity, with the springs
    // 0.155 m long when the car stands still.
    wheels: wheelsAt(R - cg + 0.155, 0.706, 0.712, 1.231, -1.329),
    // As the model, bumpers included: 2.04 m forward, 2.40 m back, bumpers 0.875 m out, roof 0.925 m above the
    // centre of gravity.
    body: { halfX: 0.875, halfZ: 2.22, centerZ: -0.18, bottomY: -0.29, topY: 0.925 },
    susp: {
      kFront: 31000,
      kRear: 29000,
      bump: 2250,
      rebound: 3450,
      arbFront: 12500,
      arbRear: 8500,
      freeLen: 0.25,
      minLen: 0,
      maxLen: 0.25,
      bumpStopK: 300000,
    },
    brake: { total: 5200, bias: 0.62, handbrake: 3600, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { maxAngle: 0.55, speedRef: 26, rate: 2.1, centerRate: 3.5, keyYawDamping: { grip: 0.95, slide: 0.21 } },
    // The original's 0.33 × 1.89 m².
    aero: { cdA: 0.62, rho: 1.2, rearClA: 0.15 }, // a low wing on the boot lid
    // A 25 % limited-slip diff, as the original's.
    diff: { lock: 0.25, preload: 40 },
    frontShare: 0,
    engine: {
      idleRpm: 900,
      limiterRpm: 7250,
      // 240 Nm at 4,750 rpm and 208 Nm at 6,750 (147 kW) are the original's figures.
      curveRpm: [900, 1500, 2500, 3500, 4000, 4750, 5500, 6000, 6750, 7250, 7600],
      curveNm: [130, 160, 190, 215, 228, 240, 236, 227, 208, 188, 150],
      engineBrakeNm: 55,
      inertia: 0.16,
      clutchLockRpm: 2600,
      launchRpm: 4800,
    },
    gearbox: {
      ratios: [3.72, 2.4, 1.77, 1.26, 1.0],
      reverse: 4.23,
      final: 3.25,
      efficiency: 0.91,
      upshiftRpm: 7000,
      downshiftRpm: 3800,
      shiftTime: 0.17,
    },
    tyre: 'gravel',
    gripScale: 1,
    gauges: { rpmMax: 8000, rpmRed: 7250, speedMin: 20, speedMax: 260 },
  };
}

/**
 * Class 2: a fictional four-door saloon from around 1990 with four-wheel drive and a big turbo, in Group A trim.
 * The engine (300 hp at 6,500 rpm, 408 Nm at 4,500, limiter at 7,600, 1.6 bar), the 34/66 torque split and the top
 * speed (some 217 km/h at 7,500 rpm in top) follow the Group A original; so does the wheelbase, 2.608 m. The body's
 * box, the track (1.43 m) and the wheels (0.30 m) follow the model, which is 4.39 × 1.67 × 1.33 m.
 * So does the weight, 1,150 kg. Revs high and sends most of its torque to the rear; sluggish below 3,000 rpm.
 * shortcut: the weight distribution is not published and stays as the model's axles give it; adjust if a figure turns up.
 */
export function henryGrpA(): CarParams {
  const p = kvarn240();
  const mass = 1150;
  const wheelbase = 2.608;
  const zF = wheelbase * 0.42;
  const zR = -wheelbase * 0.58;
  const R = 0.3;
  const y = R - 0.55 + 0.125;
  return {
    ...p,
    name: 'Henry Mesa 2.0 4x4 Rally',
    keyLaunchRpm: { stock: { gravel: 4300, asphalt: 4400, snow: 6700 }, works: { gravel: 4000, asphalt: 4400, snow: 6500 } },
    // The road-going original's 0.33 × 1.95 m², and a low spoiler on the boot lid.
    // shortcut: nothing is published on what rally trim does to any of the class's cars: each has its road car's air.
    aero: { cdA: 0.65, rho: 1.2, rearClA: 0.1 },
    mass,
    inertia: boxInertia(mass, 4.468, 1.697, 1.359, 0.8),
    cgHeight: 0.52,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.43,
    // As the model (blender/henryTurbo4x4/): nose 1.905 m forward, tail 2.52 m back, roof 0.796 m above the origin.
    body: { halfX: 0.85, halfZ: 2.2125, centerZ: -0.3075, bottomY: -0.37, topY: 0.796 },
    wheels: [
      { mount: [0.715, y, zF], front: true, left: true },
      { mount: [-0.715, y, zF], front: true, left: false },
      { mount: [0.715, y, zR], front: false, left: true },
      { mount: [-0.715, y, zR], front: false, left: false },
    ],
    susp: { ...p.susp, kFront: 34000, kRear: 30000, bump: 2550, rebound: 3900, arbFront: 15500, arbRear: 13000 },
    brake: { total: 5600, bias: 0.64, handbrake: 3800, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { ...p.steer, rate: 2.0, centerRate: 3.4 },
    diff: { lock: 0.4, preload: 60 },
    // 34/66 as in the original: an epicyclic centre diff with a viscous coupling.
    frontShare: 0.34,
    centerDiff: { lock: 0.5, preload: 100 },
    engine: {
      idleRpm: 950,
      limiterRpm: 7600,
      curveRpm: [950, 1500, 2500, 3000, 3500, 4000, 4500, 5000, 6000, 6500, 7000, 7600, 8000],
      curveNm: [100, 125, 200, 290, 360, 400, 408, 400, 345, 323, 290, 245, 200],
      engineBrakeNm: 65,
      inertia: 0.2,
      clutchLockRpm: 2600,
      launchRpm: 4500,
      turbo: { spool: 0.6, boostRpm: 4000, offBoost: 0.6, antilag: 0, bar: 1.6 },
    },
    gearbox: {
      ratios: [3.2, 2.2, 1.65, 1.3, 1.06, 0.88],
      reverse: 3.3,
      final: 4.5,
      efficiency: 0.88,
      upshiftRpm: 7200,
      downshiftRpm: 4000,
      shiftTime: 0.18,
    },
    gauges: { rpmMax: 8000, rpmRed: 7500, speedMin: 20, speedMax: 220 },
  };
}

/**
 * Class 2: the same saloon as it left the factory. Engine (220 hp at 6,000 rpm, 290 Nm at 3,500), weight, the
 * five-speed gearbox and its 3.62 final drive follow the road-going original; fully built in the garage it gets
 * close to the Group A car.
 * shortcut: suspension, brakes and tyres are the Group A car's, the turbo's 0.7 bar is the original engine
 * family's, and the torque curve between its two published points is estimated.
 */
export function henryTurbo4x4(): CarParams {
  const p = henryGrpA();
  const mass = 1290;
  return {
    ...p,
    susp: { ...p.susp, bump: 2450, rebound: 3800, arbFront: 12000, arbRear: 9500 },
    name: 'Henry Mesa 2.0 Turbo 4x4',
    keyLaunchRpm: { stock: { gravel: 4000, asphalt: 4000, snow: 5800 } },
    mass,
    inertia: boxInertia(mass, 4.468, 1.697, 1.359, 0.8),
    engine: {
      ...p.engine,
      limiterRpm: 6500,
      curveRpm: [950, 1500, 2500, 3000, 3500, 4000, 5000, 6000, 6500, 6900],
      curveNm: [100, 125, 200, 265, 290, 288, 278, 258, 235, 200],
      turbo: { ...p.engine.turbo!, boostRpm: 3500, bar: 0.7 },
    },
    gearbox: { ...p.gearbox, ratios: [3.61, 2.08, 1.36, 1.0, 0.83], final: 3.62, upshiftRpm: 6200, downshiftRpm: 3600 },
    gauges: { rpmMax: 8000, rpmRed: 6500, speedMin: 20, speedMax: 240 },
  };
}

/** Four wheels at the same mount height; z is measured from the centre of mass. */
const wheelsAt = (y: number, xF: number, xR: number, zF: number, zR: number): WheelDef[] => [
  { mount: [xF, y, zF], front: true, left: true },
  { mount: [-xF, y, zF], front: true, left: false },
  { mount: [xR, y, zR], front: false, left: true },
  { mount: [-xR, y, zR], front: false, left: false },
];

/**
 * Class 2: a fictional rounded Japanese coupé with four-wheel drive and a two-litre turbo, modelled on a
 * Group A car from the mid 90s: 1,200 kg, 300 hp at 5,600 rpm but 500 Nm already at 3,750, so it pulls
 * hard out of corners but runs out of breath towards the limiter. Long wheelbase and heavy nose: stable at speed
 * but reluctant to turn in; even torque split with a viscous centre diff. The dimensions follow the car's model
 * (blender/hoshi4wd/): 4.35 × 1.78 × 1.30 m, wheelbase 2.535 m, track 1.53 m.
 */
function hoshiGrpA(): CarParams {
  const p = henryGrpA();
  const mass = 1200;
  const R = 0.305;
  const cg = 0.48;
  const wheelbase = 2.535;
  return {
    ...p,
    name: 'Hoshi 2.0 4WD Rally',
    keyLaunchRpm: { stock: { gravel: 3400, asphalt: 3500, snow: 5500 }, works: { gravel: 3300, asphalt: 3500, snow: 4700 } },
    // The original's 0.33 × 1.9 m² (quoted as 0.32-0.34, none from its maker), and a low wing on the hatch.
    aero: { cdA: 0.62, rho: 1.2, rearClA: 0.15 },
    mass,
    // Long body with heavy parts far forward and back: high yaw inertia.
    inertia: boxInertia(mass, 4.35, 1.78, 1.3, 0.86),
    cgHeight: cg,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.53,
    // The wheel centres as in the model: 1.065 m ahead of and 1.47 m behind the centre of gravity.
    wheels: wheelsAt(R - cg + 0.125, 0.765, 0.765, 1.065, -1.47),
    // As the model, bumpers included: 1.99 m forward, 2.36 m back, arches 0.89 m out, roof 0.82 m above the centre
    // of gravity.
    body: { halfX: 0.89, halfZ: 2.177, centerZ: -0.186, bottomY: -0.27, topY: 0.82 },
    susp: { ...p.susp, kFront: 32000, kRear: 29000, bump: 2450, rebound: 4000, arbFront: 14500, arbRear: 13000 },
    // Even 50/50 split with a viscous centre diff, as in the original.
    frontShare: 0.5,
    centerDiff: { lock: 0.4, preload: 80 },
    steer: { ...p.steer, rate: 1.9, centerRate: 3.3 },
    engine: {
      ...p.engine,
      limiterRpm: 7000,
      turbo: { ...p.engine.turbo!, boostRpm: 3750, bar: 1.5 },
      // As the Group A car: 500 Nm at 3,750 rpm, 300 hp at 5,600.
      curveRpm: [950, 1500, 2500, 3000, 3500, 3750, 4500, 5000, 5600, 6500, 7000, 7400],
      curveNm: [120, 150, 270, 390, 480, 500, 455, 415, 376, 300, 240, 185],
      launchRpm: 4500,
    },
    // The original's close-ratio six-speed dog box; the final drive keeps the top speed at the rev limit as before.
    // Shift up just after peak power, since torque falls steeply above 5,600 rpm.
    gearbox: { ...p.gearbox, ratios: [3.35, 2.56, 2.0, 1.65, 1.37, 1.19], final: 3.33, upshiftRpm: 6300, downshiftRpm: 3600, shiftTime: 0.16 },
    gauges: { rpmMax: 8000, rpmRed: 7000, speedMin: 20, speedMax: 220 },
  };
}

/**
 * Class 2: the same coupé as it left the factory. Engine (242 hp at 6,000 rpm, 305 Nm at 4,000, 0.9 bar), weight,
 * the five-speed gearbox and its 4.29 final drive follow the road-going original, which does some 239 km/h.
 * shortcut: suspension, brakes and tyres are the Group A car's, and the torque curve between its two published
 * points is estimated.
 */
function hoshi4wd(): CarParams {
  const p = hoshiGrpA();
  const mass = 1390;
  return {
    ...p,
    susp: { ...p.susp, bump: 2650, rebound: 4100, arbFront: 11500, arbRear: 9500 },
    name: 'Hoshi 2.0 4WD',
    keyLaunchRpm: { stock: { gravel: 4500, asphalt: 4600, snow: 4600 } },
    mass,
    inertia: boxInertia(mass, 4.35, 1.78, 1.3, 0.86),
    engine: {
      ...p.engine,
      curveRpm: [950, 1500, 2500, 3000, 3500, 4000, 5000, 6000, 6500, 7000, 7400],
      curveNm: [110, 140, 215, 275, 298, 305, 300, 283, 255, 225, 190],
      turbo: { ...p.engine.turbo!, boostRpm: 3500, bar: 0.9 },
    },
    gearbox: { ...p.gearbox, ratios: [3.38, 1.91, 1.26, 0.92, 0.73], final: 4.29, upshiftRpm: 6600 },
    gauges: { rpmMax: 8000, rpmRed: 7000, speedMin: 20, speedMax: 260 },
  };
}

/**
 * Class 2: a fictional boxy Italian hatchback with four-wheel drive, a short wheelbase and more torque to the rear,
 * in Group A trim. Weight (1,100 kg), engine (300 hp at 7,000 rpm, 420 Nm at 4,500, 1.8 bar), the six ratios and the
 * 45/55 torque split follow the sixteen-valve Group A original. The lightest car in the class: turns in willingly
 * and revs high, but is nervous over crests.
 * shortcut: the rev limiter and the final drive are estimated; adjust if figures turn up. Dimensions follow its
 * model (blender/volpeTurbo/): 3.91 × 1.77 × 1.35 m over the flares and the roof, wheelbase 2.48 m, track 1.38 m
 * front and 1.40 m rear, so the tyres sit under the flares.
 */
function volpeTurbo(): CarParams {
  const p = henryGrpA();
  const mass = 1100;
  const R = 0.3;
  const cg = 0.52;
  const wheelbase = 2.48;
  return {
    ...p,
    name: 'Volpe 2.0 Turbo 16V Rally',
    keyLaunchRpm: { stock: { gravel: 3900, asphalt: 4300, snow: 7400 }, works: { gravel: 3700, asphalt: 4300, snow: 7400 } },
    // The original's 0.41 × 1.92 m², the bluntest of the class, and a spoiler on the roof's rear edge.
    aero: { cdA: 0.79, rho: 1.2, rearClA: 0.1 },
    mass,
    inertia: boxInertia(mass, 3.91, 1.77, 1.35, 0.75),
    cgHeight: cg,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.38,
    // The wheel centres as in the model: 1.066 m ahead of and 1.414 m behind the centre of gravity.
    wheels: wheelsAt(R - cg + 0.125, 0.69, 0.7, 1.066, -1.414),
    // As the model, bumpers included: 1.821 m forward, 2.092 m back, the front flares 0.886 m out, the roof 0.827 m
    // above the centre of gravity (the roof spoiler stays under it).
    body: { halfX: 0.886, halfZ: 1.957, centerZ: -0.136, bottomY: -0.3, topY: 0.827 },
    susp: { ...p.susp, kFront: 34000, kRear: 32000, bump: 2350, rebound: 3700, arbFront: 12500, arbRear: 13500 },
    steer: { ...p.steer, rate: 2.2, centerRate: 3.6 },
    // 45/55, one of the original's three splits: epicyclic centre diff with a viscous coupling.
    frontShare: 0.45,
    centerDiff: { lock: 0.45, preload: 90 },
    engine: {
      ...p.engine,
      limiterRpm: 7500,
      curveRpm: [950, 1500, 2500, 3000, 3500, 4000, 4500, 5000, 6000, 6500, 7000, 7500, 7800],
      curveNm: [105, 130, 200, 290, 370, 410, 420, 410, 345, 322, 300, 262, 220],
      turbo: { ...p.engine.turbo!, bar: 1.8 },
    },
    // The original's six-speed set.
    gearbox: { ...p.gearbox, ratios: [3.182, 2.286, 1.706, 1.35, 1.13, 0.96], final: 4.272, upshiftRpm: 7100, downshiftRpm: 3600 },
    // Orange scale on black; the rev counter starts at three o'clock, the speedometer at nine o'clock.
    gauges: {
      rpmMax: 9000,
      rpmRed: 7500,
      speedMin: 0,
      speedMax: 240,
      style: { face: '#0b0b0b', ink: '#f7a21b', needle: '#ffc21a', red: '#e3261b', tachoArc: [0, 270], speedoArc: [180, 450], rpmUnit: 100 },
    },
  };
}

/**
 * Class 2: a fictional German coupé from the early 80s with a five-cylinder turbo far forward and
 * four-wheel drive with a nearly locked centre diff. Masses of power after a big turbo lag, but a heavy nose
 * that understeers; brake early and get on the throttle late. Weighs 1,190 kg, as the original in its first rally
 * trim. The dimensions follow the car's model
 * (blender/brenner5t/cast_body.py): 4.40 × 1.80 × 1.41 m with the flares, wheelbase 2.465 m, track 1.538 m, wheels 0.636 m across.
 */
function brenner5t(): CarParams {
  const p = henryGrpA();
  const mass = 1190;
  const R = 0.318;
  const cg = 0.53;
  const wheelbase = 2.465;
  return {
    ...p,
    name: 'Brenner 5T Coupé Rally',
    keyLaunchRpm: { stock: { gravel: 3700, asphalt: 3700, snow: 6900 }, works: { gravel: 3800, asphalt: 3800, snow: 6700 } },
    aero: { cdA: 0.83, rho: 1.2 }, // the original's 0.43 × 1.93 m²; no wing
    mass,
    inertia: boxInertia(mass, 4.4, 1.8, 1.41, 0.85),
    cgHeight: cg,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.538,
    // The engine hangs ahead of the front axle: 58 % of the weight at the front. The wheel centres as in the model.
    wheels: wheelsAt(R - cg + 0.125, 0.769, 0.769, 1.035, -1.43),
    // As the model, bumpers included: 1.998 m forward, 2.406 m back, flares 0.902 m out, roof 0.881 m above the
    // centre of gravity.
    body: { halfX: 0.902, halfZ: 2.202, centerZ: -0.204, bottomY: -0.3, topY: 0.881 },
    susp: { ...p.susp, kFront: 36000, kRear: 28000, bump: 2750, rebound: 3700, arbFront: 15500, arbRear: 8500 },
    brake: { ...p.brake, bias: 0.66 },
    steer: { ...p.steer, rate: 1.9, centerRate: 3.3 },
    frontShare: 0.5,
    centerDiff: { lock: 0.8, preload: 150 },
    engine: {
      ...p.engine,
      idleRpm: 900,
      limiterRpm: 7000,
      // 412 Nm at 3,500 rpm and some 305 hp at 6,500, as the original in its first rally trim.
      curveRpm: [900, 1500, 2500, 3500, 4000, 4500, 5500, 6500, 7000, 7400],
      curveNm: [100, 120, 190, 412, 405, 390, 355, 328, 275, 210],
      inertia: 0.22,
      launchRpm: 5000,
      // 1.6 bar like the rally version of the original with 230 kW.
      turbo: { spool: 0.8, boostRpm: 3500, offBoost: 0.55, antilag: 0, bar: 1.6 },
    },
    gearbox: { ...p.gearbox, ratios: [3.0, 2.0, 1.5, 1.18, 0.95], final: 4.4, upshiftRpm: 6500, downshiftRpm: 3600, shiftTime: 0.2 },
    // The original's digital panel: a bar-graph rev counter to 7000 and the speed in seven-segment digits.
    gauges: {
      rpmMax: 7000,
      rpmRed: 7000,
      speedMin: 0,
      speedMax: 240,
      style: { face: '#140806', ink: '#ff4d1f', needle: '#ff4d1f', red: '#ff2a1a', tachoArc: [180, 270], speedoArc: [180, 270], rpmUnit: 1000, lcd: true },
    },
  };
}

/**
 * Class 2: a fictional Japanese two-door coupé with a boxer engine, low centre of mass and soft suspension. Stable
 * and forgiving over bumps, and pulls evenly out of corners. Weight, track, tyres, engine and gearing follow the
 * original two-door from 1997: 1,240 kg, 205/50 R16 tyres on a 1.47 m track, 206 kW at 6,500 rpm and 343 Nm at
 * 4,000 rpm through five close gears and a 4.444 final drive, 35 % of the torque to the front. Its length, width
 * and height (4.34 × 1.69 × 1.405 m) are within 4 cm of the car's model (blender/soraTurbo/), which gives the
 * wheelbase (2.525 m, the original's 2.52), the axles' places and the body's box.
 */
function soraTurbo(): CarParams {
  const p = henryGrpA();
  const mass = 1240;
  const R = 0.3057;
  const cg = 0.47;
  const wheelbase = 2.525;
  return {
    ...p,
    name: 'Sora 2.0 Turbo',
    keyLaunchRpm: { stock: { gravel: 4500, asphalt: 4600, snow: 6600 } },
    // The original's two-door with a low spoiler is 0.35 × 1.97 m²; the tall wing on struts, 1.43 m wide, costs about
    // a quarter of what it presses down.
    aero: { cdA: 0.74, rho: 1.2, rearClA: 0.3 },
    mass,
    // The boxer sits low and between the axles: lower yaw inertia than the other 4WD saloons.
    inertia: boxInertia(mass, 4.34, 1.69, 1.405, 0.75),
    cgHeight: cg,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.505,
    // The wheel centres: 1.083 m ahead of and 1.442 m behind the centre of gravity, as the model's arches, on the
    // track its wide body's wheels have (1.505 m front and rear).
    wheels: wheelsAt(R - cg + 0.125, 0.7525, 0.7525, 1.083, -1.442),
    // As the model, bumpers included: 2.01 m forward, 2.37 m back, body sides 0.90 m out, roof 0.89 m above the
    // centre of gravity.
    body: { halfX: 0.9, halfZ: 2.187, centerZ: -0.181, bottomY: -0.3, topY: 0.886 },
    // Stiffer rear bar and more rear brake so it turns in on the brakes without the handbrake.
    susp: { ...p.susp, kFront: 30000, kRear: 27000, bump: 2350, rebound: 3700, arbFront: 9500, arbRear: 11500 },
    brake: { ...p.brake, bias: 0.6 },
    // Quicker, wider steering and looser axle diffs: it rotates on a lift instead of pulling straight on. The
    // centre diff sends 35 % forwards, as the original's does left alone.
    steer: { ...p.steer, maxAngle: 0.55, rate: 2.2, centerRate: 3.6 },
    diff: { lock: 0.25, preload: 40 },
    frontShare: 0.35,
    centerDiff: { lock: 0.4, preload: 70 },
    // The wide tyres: without them the heavier car corners at a lower g than the small Ljungs.
    gripScale: 1.04,
    engine: {
      ...p.engine,
      limiterRpm: 7800,
      // 343 Nm at 4,000 rpm and 303 Nm at 6,500 (206 kW) are the original's figures; the rest is drawn through them.
      curveRpm: [950, 1500, 2500, 3000, 3500, 4000, 5000, 6000, 6500, 7000, 7800, 8200],
      curveNm: [115, 150, 225, 300, 332, 343, 338, 318, 303, 280, 235, 190],
      // The road version of the original: 1.07 bar from 3,000 rpm.
      turbo: { ...p.engine.turbo!, boostRpm: 3500, bar: 1.07 },
    },
    // The original's five close ratios.
    gearbox: { ...p.gearbox, ratios: [3.083, 2.062, 1.545, 1.151, 0.825], reverse: 3.416, final: 4.444, upshiftRpm: 7300, downshiftRpm: 3600 },
    // White dial with black numbers and an orange needle; red zone from 8000 as on the original.
    gauges: {
      rpmMax: 10000,
      rpmRed: 8000,
      speedMin: 0,
      speedMax: 280,
      style: { face: '#f2f2ee', ink: '#151515', needle: '#ff5a1f', red: '#e0201b', tachoArc: [125, 415], speedoArc: [120, 390], rpmUnit: 1000, redInk: true },
    },
  };
}

/**
 * Class 4: a fictional Japanese four-door saloon from 2001, built for rallying from the shell up: a two-litre boxer
 * with a restricted turbo, 300 hp at 5,500 rpm and 520 Nm at 4,000, six gears (2.923 to 0.893, final drive 3.9), an
 * even torque split through an active centre diff and 1,230 kg, the figures of its original. A wall of torque from
 * 3,500 rpm and done by 6,500. The wheelbase (2.524 m), the track (1.585 m), the wheels (0.65 m across) and the
 * body's box follow the car's model (blender/soraRally/): 4.44 x 1.82 x 1.425 m, 3.5 cm longer and 5 cm wider than
 * the original.
 * shortcut: the weight distribution (55 % front), the centre of gravity's height, the limiter, the boost and the
 * torque curve between its two published points are estimates; replace them when measured figures turn up.
 */
function soraRally(): CarParams {
  const p = henryGrpA();
  const mass = 1230;
  const R = 0.325;
  const cg = 0.46;
  const wheelbase = 2.524;
  return {
    ...p,
    name: 'Sora II 2.0 Rally',
    keyLaunchRpm: { stock: { gravel: 3500, asphalt: 3600, snow: 5900 }, works: { gravel: 3300, asphalt: 3700, snow: 5500 } },
    // shortcut: no figure was found for the original in rally trim: the road saloon's 0.35 x 2.05 m2, and a wing on
    // tall end plates that presses down as the other Sora's does.
    aero: { cdA: 0.72, rho: 1.2, rearClA: 0.3 },
    mass,
    // The boxer sits low and between the axles, as in the other Sora.
    inertia: boxInertia(mass, 4.405, 1.77, 1.44, 0.75),
    cgHeight: cg,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.585,
    // The wheel centres as in the model: 1.137 m ahead of and 1.387 m behind the centre of gravity.
    wheels: wheelsAt(R - cg + 0.125, 0.7925, 0.7925, 1.137, -1.387),
    // As the model, bumpers included: 2.04 m forward, 2.39 m back, the arches 0.92 m out, the roof 0.965 m above the
    // centre of gravity (its scoop and the wing stay under it).
    body: { halfX: 0.92, halfZ: 2.215, centerZ: -0.175, bottomY: -0.3, topY: 0.965 },
    susp: { ...p.susp, kFront: 34000, kRear: 31000, bump: 2750, rebound: 4050, arbFront: 15500, arbRear: 16000 },
    steer: { ...p.steer, maxAngle: 0.55, rate: 2.2, centerRate: 3.6 },
    // An even split through an active centre diff, which locks as the car needs it.
    frontShare: 0.5,
    centerDiff: { lock: 0.5, preload: 100 },
    engine: {
      ...p.engine,
      limiterRpm: 7000,
      // 520 Nm at 4,000 rpm and 384 Nm at 5,500 (221 kW) are the original's figures. Between them the air restrictor
      // holds the power level (218 to 221 kW), so the torque falls as the revs rise; the rest is drawn through them.
      curveRpm: [950, 1500, 2500, 3000, 3500, 4000, 4500, 5000, 5500, 6000, 6500, 7000, 7400],
      curveNm: [120, 170, 290, 400, 485, 520, 466, 421, 384, 335, 290, 245, 200],
      turbo: { ...p.engine.turbo!, boostRpm: 3200, bar: 2.0 },
    },
    // Six close ratios, as found for the original, with a short final drive for gravel: 210 km/h at the limiter in
    // sixth, where the other rally cars top out. (With the 3.9 found for it the car ran 245 km/h, a tarmac gearing.)
    // shortcut: the final drive is chosen for that top speed, not a figure of the original; replace it if one turns up.
    gearbox: { ...p.gearbox, ratios: [2.923, 2.125, 1.667, 1.333, 1.087, 0.893], final: 4.55, upshiftRpm: 6000, downshiftRpm: 3400 },
    gauges: { rpmMax: 8000, rpmRed: 7000, speedMin: 0, speedMax: 240 },
  };
}

/**
 * Class 4: a fictional three-door hatchback from 2001, built for rallying from the shell up: a two-litre four across
 * the car with a restricted turbo, 300 hp at 6,500 rpm, six gears, an even torque split through active diffs and
 * 1,230 kg with 52 % of it on the front wheels, the figures of its original. It pulls from 3,500 rpm and holds its
 * power from 4,000 to 6,500, where the Sora II is done. The wheelbase (2.616 m), the tracks (1.54 and 1.57 m), the
 * wheels (0.65 m across) and the body's box follow the car's model (blender/henryHatch/), which is drawn in to the
 * original's size: 4.152 x 1.77 x 1.42 m.
 * shortcut: the centre of gravity's height, the limiter, the boost, the gear ratios and the torque curve are
 * estimates (the original's 550 Nm is given at 4,000 rpm, which is 313 hp: the peak is put at 3,750 here, so that
 * the power stays at the 300 published); replace them when measured figures turn up.
 * shortcut: suspension, steering and brakes are the Sora II's; tune them when the car has been driven.
 */
function henryHatch(): CarParams {
  const p = henryGrpA();
  const mass = 1230;
  const R = 0.325;
  const cg = 0.46;
  const wheelbase = 2.616;
  return {
    ...p,
    name: 'Henry Lens 2.0 Rally',
    keyLaunchRpm: { stock: { gravel: 3800, asphalt: 3500, snow: 7000 }, works: { gravel: 3500, asphalt: 3500, snow: 6400 } },
    // The original's 0.36 x 2.1 m2, and a spoiler on the roof's rear edge that presses down less than a wing on end plates.
    aero: { cdA: 0.76, rho: 1.2, rearClA: 0.2 },
    mass,
    inertia: boxInertia(mass, 4.152, 1.77, 1.42, 0.75),
    cgHeight: cg,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.544,
    // The wheel centres as in the model: 1.257 m ahead of and 1.359 m behind the centre of gravity.
    wheels: wheelsAt(R - cg + 0.125, 0.772, 0.785, 1.257, -1.359),
    // As the model, bumpers included: 2.063 m forward, 2.089 m back, the rear arches 0.885 m out, the roof 0.96 m
    // above the centre of gravity (its scoop stands 1 cm over it).
    body: { halfX: 0.885, halfZ: 2.076, centerZ: -0.013, bottomY: -0.271, topY: 0.96 },
    // Firmer roll support with a slight rear bias. Ease rebound so the wheels follow crests.
    susp: { ...p.susp, kFront: 34000, kRear: 31000, bump: 2800, rebound: 4100, arbFront: 16500, arbRear: 17500 },
    steer: { ...p.steer, maxAngle: 0.55, rate: 2.2, centerRate: 3.6 },
    // An even split through an active centre diff, which locks as the car needs it.
    frontShare: 0.5,
    centerDiff: { lock: 0.5, preload: 100 },
    engine: {
      ...p.engine,
      limiterRpm: 7300,
      // 325 Nm at 6,500 rpm (221 kW) is the original's power. From 4,000 rpm the air restrictor holds that level, so
      // the torque falls as the revs rise; the rest is drawn through those points.
      curveRpm: [950, 1500, 2500, 3000, 3500, 3750, 4000, 4500, 5000, 5500, 6000, 6500, 7000, 7300, 7700],
      curveNm: [120, 170, 300, 420, 520, 550, 527, 469, 422, 384, 352, 325, 285, 255, 200],
      turbo: { ...p.engine.turbo!, boostRpm: 3000, bar: 2.0 },
    },
    // Six close ratios with a short final drive for gravel: 210 km/h at the limiter in sixth, where the other rally
    // cars top out.
    gearbox: { ...p.gearbox, ratios: [3.08, 2.23, 1.72, 1.38, 1.14, 0.95], final: 4.48, upshiftRpm: 6700, downshiftRpm: 3900 },
    gauges: { rpmMax: 8000, rpmRed: 7300, speedMin: 0, speedMax: 240 },
  };
}

/**
 * Class 4: a fictional short, wide French three-door hatchback from 2001, built for rallying from the shell up: a
 * transverse two-litre four with a restricted turbo, 300 hp at 5,250 rpm and 535 Nm at 3,500, five gears, an even
 * torque split through an active centre diff and 1,230 kg, the figures of its original. The shortest wheelbase of
 * the rally cars (2.467 m): it turns in at once and needs a steady hand at speed. The wheelbase, the track
 * (1.56 m), the wheels (0.65 m across) and the body's box follow the car's model (blender/corbeauRally/):
 * 3.975 x 1.83 x 1.40 m, as its source, which is 3 cm shorter, 6 cm wider and 10 cm taller than the original.
 * shortcut: the weight distribution (57 % front, as the model's wheels lie), the centre of gravity's height, the
 * limiter, the boost, the gear ratios, the final drive and the torque curve between its two published points are
 * estimates; replace them when measured figures turn up.
 */
function corbeauRally(): CarParams {
  const p = henryGrpA();
  const mass = 1230;
  const R = 0.326;
  const cg = 0.44;
  const wheelbase = 2.467;
  return {
    ...p,
    name: 'Corbeau 6 2.0 Rally',
    keyLaunchRpm: { stock: { gravel: 3500, asphalt: 3300, snow: 6600 }, works: { gravel: 3300, asphalt: 3400, snow: 6000 } },
    // shortcut: no figure was found for the original in rally trim: a small hatchback's 0.33 x 1.95 m2 plus its
    // arches, scoop and wing, which presses down as the Sora II's does.
    aero: { cdA: 0.7, rho: 1.2, rearClA: 0.3 },
    mass,
    // The engine lies across the nose, ahead of the front axle.
    inertia: boxInertia(mass, 3.975, 1.83, 1.4, 0.8),
    cgHeight: cg,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.56,
    // The wheel centres as in the model: 1.062 m ahead of and 1.405 m behind the centre of gravity.
    wheels: wheelsAt(R - cg + 0.125, 0.78, 0.793, 1.062, -1.405),
    // As the model, bumpers included: 1.87 m forward, 2.11 m back, the arches 0.91 m out, the roof 0.95 m above the
    // centre of gravity (its scoop and the wing stay under it).
    body: { halfX: 0.91, halfZ: 1.988, centerZ: -0.12, bottomY: -0.3, topY: 0.95 },
    susp: { ...p.susp, kFront: 34000, kRear: 31000, bump: 2750, rebound: 3950, arbFront: 16000, arbRear: 17000 },
    steer: { ...p.steer, maxAngle: 0.55, rate: 2.2, centerRate: 3.6 },
    // An even split through an active centre diff, which locks as the car needs it.
    frontShare: 0.5,
    centerDiff: { lock: 0.5, preload: 100 },
    engine: {
      ...p.engine,
      limiterRpm: 7000,
      // 535 Nm at 3,500 rpm and 402 Nm at 5,250 (221 kW) are the original's figures. Between them the air restrictor
      // holds the power level (221 kW from 4,000 rpm), so the torque falls as the revs rise; the rest is drawn
      // through them.
      curveRpm: [950, 1500, 2500, 3000, 3500, 4000, 4500, 5000, 5500, 6000, 6500, 7000, 7400],
      curveNm: [125, 180, 330, 460, 535, 527, 468, 421, 383, 335, 290, 245, 200],
      turbo: { ...p.engine.turbo!, boostRpm: 2900, bar: 2.0 },
    },
    // Five gears, as the original had; the ratios are spaced for 210 km/h at the limiter in fifth, where the other
    // rally cars top out.
    gearbox: { ...p.gearbox, ratios: [3.08, 2.06, 1.52, 1.16, 0.9], final: 4.55, upshiftRpm: 6000, downshiftRpm: 3300 },
    gauges: { rpmMax: 8000, rpmRed: 7000, speedMin: 0, speedMax: 240 },
  };
}

/**
 * Class 2: a fictional boxy Japanese four-door saloon from the mid 90s with a transverse two-litre turbo and
 * four-wheel drive, with the figures of its road-going original: 1,260 kg, 199 kW at 6,250 rpm and 309 Nm already at
 * 3,000, five gears (2.750 to 0.617, final drive 5.358), 205/60 R15 tyres, wheelbase 2.51 m, track 1.465 m front and
 * 1.47 m rear, an even torque split through a viscous centre diff. Boost comes early and the steering is quick, but
 * the engine hangs ahead of the front axle: sharp on turn-in, pushes wide on the throttle. The body's box follows
 * the car's model (blender/arashiTurbo/): 4.29 x 1.755 x 1.395 m, within 3 cm of the original's length and height
 * and 6 cm wider; its wheels stand where the original's wheelbase and tracks put them, within 1 cm of the model's.
 * shortcut: the weight distribution (60 % front), the centre of gravity's height, the rev limiter and the boost
 * (0.9 bar) are estimates; replace them when measured figures turn up.
 */
export function arashiTurbo(): CarParams {
  const p = henryGrpA();
  const mass = 1260;
  const R = 0.3135;
  const cg = 0.52;
  const wheelbase = 2.51;
  return {
    ...p,
    name: 'Arashi III 2.0 Turbo',
    keyLaunchRpm: { stock: { gravel: 4900, asphalt: 5100, snow: 5600 } },
    // shortcut: no figure is published for the original; 0.36 × 2.0 m² is what later cars of its line are quoted at.
    // A tall wing on struts, 1.35 m wide.
    aero: { cdA: 0.72, rho: 1.2, rearClA: 0.25 },
    mass,
    // The engine sits across the car ahead of the front axle: high yaw inertia for its length.
    inertia: boxInertia(mass, 4.29, 1.755, 1.395, 0.85),
    cgHeight: cg,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.465,
    // 60 % of the weight on the front axle: 1.004 m ahead of and 1.506 m behind the centre of gravity.
    wheels: wheelsAt(R - cg + 0.125, 0.7325, 0.735, 1.004, -1.506),
    // As the model, bumpers included: 1.84 m forward, 2.45 m back, body sides 0.878 m out, roof 0.875 m above the
    // centre of gravity.
    body: { halfX: 0.878, halfZ: 2.145, centerZ: -0.302, bottomY: -0.3, topY: 0.875 },
    // Stiffer than the Sora, most at the front, and more front brake for the heavy nose.
    susp: { ...p.susp, kFront: 34000, kRear: 28000, bump: 2550, rebound: 3900, arbFront: 13500, arbRear: 13000 },
    brake: { ...p.brake, bias: 0.64 },
    // The quickest steering in the class.
    steer: { ...p.steer, maxAngle: 0.55, rate: 2.4, centerRate: 3.8 },
    // Even 50/50 split with a viscous centre diff, as in the original.
    frontShare: 0.5,
    centerDiff: { lock: 0.4, preload: 80 },
    // The same tyre width as the Sora's.
    gripScale: 1.04,
    engine: {
      ...p.engine,
      limiterRpm: 7500,
      // 309 Nm at 3,000 rpm and 304 Nm at 6,250 (199 kW) are the original's figures: a flat curve between them.
      curveRpm: [950, 1500, 2500, 3000, 3500, 4000, 5000, 6000, 6250, 7000, 7500, 7900],
      curveNm: [115, 150, 235, 309, 309, 308, 307, 305, 304, 265, 235, 190],
      // A small turbo that is on boost from 3,000 rpm.
      turbo: { ...p.engine.turbo!, spool: 0.5, boostRpm: 3000, bar: 0.9 },
    },
    // The original's five ratios: a short first and a long fifth.
    gearbox: { ...p.gearbox, ratios: [2.75, 1.684, 1.16, 0.862, 0.617], reverse: 3.166, final: 5.358, upshiftRpm: 6900, downshiftRpm: 3600 },
    // Black dials with white numbers and a red needle; red zone from 7000 as on the original.
    gauges: {
      rpmMax: 9000,
      rpmRed: 7000,
      speedMin: 0,
      speedMax: 260,
      style: { face: '#0c0c0c', ink: '#f0f0ec', needle: '#e3261b', red: '#e3261b', tachoArc: [125, 415], speedoArc: [120, 390], rpmUnit: 1000 },
    },
  };
}

/** A decal on the body: fictional name, text colour and optional background (CSS colours). */
export interface Sponsor {
  name: string;
  fg: string;
  bg?: string;
}

/**
 * A free shape in a livery. `at` are its corners: how far from the nose (0) to the tail (1), and on the sides how far
 * from the belt line (0) to the sill (1), on the hood, roof and boot lid how far from the centre line to the car's
 * left (1) or right (-1) edge. Corners outside the car carry the shape past its edge. The edge is straight, `flowing`
 * (rounded through the corners, like a liquid) or `torn` (ragged, with flecks beside it, like ripped paint).
 */
export interface LiveryShape {
  color: string;
  at: [number, number][];
  edge?: 'flowing' | 'torn';
}

/** A works livery: a base paint with bands along the sides, stripes over the top and a title sponsor. */
export interface Livery {
  paint: number;
  /** Contrasting boot and lower C-pillars on the Brenner works car. */
  rearWrap?: number;
  /**
   * Bands along the sides, from `from` to `to` (fractions of the length from the nose, default the whole car). `top` and
   * `bottom` are fractions of the side from the belt line (0) to the sill (1) at the start; at the end the band sits
   * `rise` higher and its top another `flare` higher, and `bend` sags the middle (negative arches it up).
   */
  bands: { color: string; top: number; bottom: number; from?: number; to?: number; rise?: number; flare?: number; bend?: number }[];
  /**
   * Crescents on the sides, drawn over the bands: the circle round (z, y) with radius r (car coordinates, m) less the
   * circle `cut` = [z, y, r], e.g. a moon hugging a wheel arch.
   */
  moons?: { color: string; z: number; y: number; r: number; cut: readonly [number, number, number] }[];
  /** Stripes from nose to tail over the hood, roof and boot lid: offset from the centre line (m, left positive) and width (m). */
  stripes?: { color: string; x: number; w: number; hoodOnly?: boolean }[];
  /** Free shapes over the bands and stripes, in the order drawn: on the sides, and on the hood, roof and boot lid. */
  sides?: LiveryShape[];
  tops?: LiveryShape[];
  sponsor: Sponsor;
  /** The sponsor's name large along the sides under the start number, in place of the small fields there. */
  large?: boolean;
}

/** A panel that can be carbon fibre (docs/garage/09b.md). */
export type CarbonPanel = 'bonnet' | 'roof' | 'lid';

/** One of the crew on the rear side windows: the name, and the country's code (render/flags.ts). */
export interface CrewMember {
  name?: string;
  flag?: string;
}

/** What the player has put on the car's outside besides paint, rims and panels (docs/garage/10.md). Only looks: nothing here reaches the physics. */
export interface Decor {
  /** As written, with its leading zeros; without it the car has its model's own number. */
  number?: string;
  crew?: { driver: CrewMember; codriver: CrewMember };
  /** Without it the paint is glossy. */
  finish?: 'matte' | 'metallic';
  /** The historic ones have colours of their own. */
  stripes?: { kind: 'single' | 'double' | 'side' | 'classic' | 'historic'; color: number };
  /** What the doors' number plates say over the number instead of RALLY, and that band's colour. */
  plate?: { text: string; color: number };
  /** The colour of the mud flaps. */
  mudflaps?: number;
  /** The colour of the strip along the windscreen's top. */
  windscreen?: number;
  /** What the strip says after the car's make. */
  windscreenText?: string;
  /** The rims' colour (CarModel.rims) shines like bare metal. */
  rimMetal?: boolean;
  towHooks?: boolean;
  bonnetPins?: boolean;
  headTape?: boolean;
}

export interface CarModel {
  make: () => CarParams;
  /** The car's own body in src/render/bodies/ (same name as the file). */
  body: 'kvarn240' | 'kvarn240Turbo' | 'henryTurbo4x4' | 'soraTurbo' | 'ljung1600' | 'corbeauGt' | 'nami16' | 'kaze18r' | 'brenner5t' | 'volpeTurbo' | 'hoshi4wd' | 'arashiTurbo' | 'bayern3' | 'soraRally' | 'henryHatch' | 'corbeauRally';
  /** Optional model-specific set of visual parts on a shared body. */
  trim?: string;
  /** A one-line description of the car in the car picker. */
  blurb: Record<Lang, string>;
  /** Paint colour. */
  paint: number;
  /** The car whose rims it wears, drawn in its own rims' size; absent = its own. */
  rim?: CarModel['body'];
  /** The rims' colour (0xRRGGBB) in place of the model's own; absent = factory rims. */
  rims?: number;
  /** Decals from fitted parts, read when the car is built. Absent outside the career. */
  sponsors?: () => Sponsor[];
  /** The panels that show their carbon fibre, read when the car is built. */
  carbon?: () => readonly CarbonPanel[];
  /** The player's own decor, read when the car is built. */
  decor?: () => Decor;
  /**
   * The works livery of a rally-built car, which also sets `paint`. The career does not repaint such a car, and it
   * comes with its competition parts fitted (BUILT_IN in src/career/career.ts).
   */
  livery?: () => Livery;
}

/** The works liveries of the rally-built cars. */
const HENRY_WORKS: Livery = {
  paint: 0xf2f2ee,
  bands: [{ color: '#1d5fa8', top: 0.35, bottom: 0.65, rise: 0.35 }, { color: '#d0141c', top: 0.69, bottom: 0.77, rise: 0.35 }],
  sponsor: { name: 'SKOGSGAS', fg: '#ffffff', bg: '#1d5fa8' },
};
const HOSHI_WORKS: Livery = {
  paint: 0xf2f2ee,
  // A green sweep from the headlamp to the windscreen's base, a red crescent under the headlamp, red and green
  // crescents hugging the front arch, and from the door's rear a red sweep with a green one inside it rising over the
  // rear arch to the tail lamps.
  bands: [
    { color: '#1f9a48', top: 0.3, bottom: 0.55, from: 0.02, to: 0.33, rise: 0.49, flare: -0.17, bend: 0.04 },
    { color: '#e0202a', top: 0.66, bottom: 0.74, from: 0.6, rise: 0.44, flare: 0.3, bend: -0.15 },
    { color: '#1f9a48', top: 0.85, bottom: 0.92, from: 0.68, rise: 0.47, flare: 0.18, bend: -0.2 },
  ],
  moons: [
    { color: '#e0202a', z: 1.7, y: 0.1, r: 0.17, cut: [1.76, 0.16, 0.14] },
    { color: '#e0202a', z: 0.765, y: -0.18, r: 0.52, cut: [1.065, -0.178, 0.4] },
    { color: '#1f9a48', z: 0.935, y: -0.18, r: 0.45, cut: [1.065, -0.178, 0.4] },
  ],
  sponsor: { name: 'HOSHI OIL', fg: '#1f7a3a', bg: '#ffffff' },
};
const VOLPE_WORKS: Livery = {
  paint: 0xf2f2ee,
  // Red along the top of the sides and over the rear corner; navy and sky blue stripes under it that bend down to the rear wheel arch.
  bands: [
    { color: '#d8262f', top: 0, bottom: 0.28 },
    { color: '#d8262f', top: 0, bottom: 0.6, from: 0.8 },
    { color: '#14234f', top: 0.32, bottom: 0.37, to: 0.5 },
    { color: '#14234f', top: 0.32, bottom: 0.37, from: 0.5, to: 0.8, rise: -0.4, bend: -0.1 },
    { color: '#3fa6dc', top: 0.39, bottom: 0.44, to: 0.5 },
    { color: '#3fa6dc', top: 0.39, bottom: 0.44, from: 0.5, to: 0.8, rise: -0.4, bend: -0.1 },
    { color: '#14234f', top: 0.46, bottom: 0.51, to: 0.5 },
    { color: '#14234f', top: 0.46, bottom: 0.51, from: 0.5, to: 0.8, rise: -0.4, bend: -0.1 },
    { color: '#3fa6dc', top: 0.53, bottom: 0.58, to: 0.5 },
    { color: '#3fa6dc', top: 0.53, bottom: 0.58, from: 0.5, to: 0.8, rise: -0.4, bend: -0.1 },
  ],
  // Only the hood: the roof stays white.
  stripes: [
    { color: '#d8262f', x: 0, w: 0.5, hoodOnly: true },
    { color: '#14234f', x: 0.3, w: 0.05, hoodOnly: true },
    { color: '#3fa6dc', x: 0.37, w: 0.05, hoodOnly: true },
    { color: '#14234f', x: -0.3, w: 0.05, hoodOnly: true },
    { color: '#3fa6dc', x: -0.37, w: 0.05, hoodOnly: true },
  ],
  sponsor: { name: 'ROSSETTO', fg: '#14234f', bg: '#ffffff' },
};
const BRENNER_WORKS: Livery = {
  rearWrap: 0x191b20,
  paint: 0xf2f2ee,
  bands: [{ color: '#d0141c', top: 0.52, bottom: 0.85, rise: 0.25 }, { color: '#d9a520', top: 0.44, bottom: 0.49, rise: 0.25 }],
  stripes: [{ color: '#d0141c', x: 0.22, w: 0.1 }, { color: '#d0141c', x: -0.22, w: 0.1 }],
  sponsor: { name: 'Bergwerk', fg: '#ffffff', bg: '#d0141c' },
};

const SORA_WORKS: Livery = {
  paint: 0x1b4a9a,
  // Yellow crescents hugging both arches and a thin yellow line along the sill.
  bands: [{ color: '#f0c419', top: 0.9, bottom: 0.96 }],
  moons: [
    { color: '#f0c419', z: 0.84, y: -0.135, r: 0.5, cut: [1.137, -0.135, 0.42] },
    { color: '#f0c419', z: -1.09, y: -0.135, r: 0.5, cut: [-1.387, -0.135, 0.42] },
  ],
  sponsor: { name: 'STJÄRNAN', fg: '#1a3e9a', bg: '#f0c419' },
};

const CORBEAU_WORKS: Livery = {
  paint: 0xc4c8cc,
  // Silver, with red along the sill from the door's front edge, climbing over the rear arch.
  bands: [{ color: '#d8262f', top: 0.62, bottom: 1, from: 0.3, rise: 0.25 }],
  sponsor: { name: 'CARBONNE', fg: '#ffffff', bg: '#d8262f' },
};

/**
 * A works car's exhaust and turbo as if fully built: as loud as every class 2 exhaust part together (competition
 * system, cat, headers and downpipe), the competition system's big tailpipe, a blow-off valve venting to the air, and
 * anti-lag's bangs and flames, but on the Brenner, whose original is older than that.
 * Sound and looks only, so the power stays the car's own.
 */
const worksExhaust = (make: () => CarParams, antilag = true) => (): CarParams => {
  const p = make();
  return { ...p, exhaust: { loud: 1.2, tip: 'race', antilag }, engine: { ...p.engine, turbo: { ...p.engine.turbo!, vents: true } } };
};

/**
 * False in a build of the game: the cars that are not released yet are left out of it. The dev server, the tests and
 * the sync server have them. Typed without Vite's `import.meta.env`, since the sync server compiles this file too.
 */
const env = (import.meta as { env?: { PROD?: boolean } }).env;
const UNRELEASED = env?.PROD !== true;

/** The cars you can pick before a stage. */
export const CARS: CarModel[] = [
  // The two Kvarn 240s wear factory paints that were everyday sights on Swedish roads: red 211 and silver 130.
  { make: kvarn240, body: 'kvarn240', paint: 0x761911, blurb: { sv: 'Tung och bakhjulsdriven 80-talssedan. Förlåtande, men vill sladda.', en: 'Heavy rear-wheel-drive saloon from the 80s. Forgiving, but likes to slide.' } },
  {
    make: kvarn240Turbo,
    body: 'kvarn240Turbo',
    paint: 0xc4cdd4,
    blurb: { sv: 'Bakhjulsdriven 80-talssedan med turbo. Seg under 3 000 rpm, sedan kommer allt på en gång.', en: 'Rear-wheel-drive 80s saloon with a turbo. Sluggish below 3,000 rpm, then it all arrives at once.' },
  },
  {
    make: ljung1600,
    body: 'ljung1600',
    paint: 0xd9b22e,
    blurb: { sv: 'Liten och lätt framhjulsdriven halvkombi. Billig, kvick och understyr, men vrids runt med handbromsen.', en: 'Small, light front-wheel-drive hatchback. Cheap, nimble and understeers, but swings round with the handbrake.' },
  },
  {
    make: corbeauGt,
    body: 'corbeauGt',
    paint: 0xb9bcc0,
    blurb: { sv: 'Fransk framhjulsdriven halvkombi med insprutad 1,6. Varvglad och lätt, och bakvagnen kliver ut när du släpper gasen i kurvan.', en: 'French front-wheel-drive hatchback with a fuel-injected 1.6. Rev-happy and light, and the tail steps out when you lift off in a corner.' },
  },
  {
    make: nami16,
    body: 'nami16',
    paint: 0xc4161c,
    blurb: { sv: 'Liten japansk bakhjulsdriven roadster med hardtop. Lätt och svängvillig med jämn viktfördelning, men öppen diff och lite vrid.', en: 'Small Japanese rear-wheel-drive roadster with a hardtop. Light and eager to turn with even weight distribution, but an open diff and little torque.' },
  },
  // Class 2: unlocked when the first class 1 championships are won (tierUnlocked).
  {
    make: kaze18r,
    body: 'kaze18r',
    paint: 0xf2f2ee,
    blurb: {
      sv: 'Lätt japansk coupé med två kamprofiler. Tam under 5 400 rpm, sedan slår den vilda kammen in; håll varvet uppe.',
      en: 'Light Japanese coupé with two cam profiles. Tame below 5,400 rpm, then the wild cam kicks in; keep the revs up.',
    },
  },
  {
    make: bayern3,
    body: 'bayern3',
    paint: 0x3a3d42,
    blurb: { sv: 'Bakhjulsdriven tvådörrars sportsedan i gatutförande, med breddade skärmar och en varvvillig sugfyra. Balanserad och lättplacerad, men lång utväxling och inget tryck i botten.', en: 'Rear-wheel-drive two-door sports saloon in road trim, with flared arches and a rev-happy naturally aspirated four. Balanced and easy to place, but long gearing and little shove low down.' },
  },
  {
    make: henryTurbo4x4,
    body: 'henryTurbo4x4',
    paint: 0x9ca3b4, // blue-tinged silver grey, as the reference car in its usual factory colour
    blurb: { sv: 'Fyrhjulsdriven turbosedan i gatutförande. Mest moment bak och lång utväxling; tung, men svarar bra på trimning.', en: 'Four-wheel-drive turbo saloon in road trim. Most of its torque to the rear and long gearing; heavy, but takes well to tuning.' },
  },
  {
    make: hoshi4wd,
    body: 'hoshi4wd',
    trim: 'road',
    paint: 0xf2f2ee,
    blurb: { sv: 'Rundad japansk turbocoupé med fyrhjulsdrift, i gatutförande. Stabil i fart och snabbast på raksträckan, men tyngst och trög att vrida in.', en: 'Rounded Japanese turbo coupé with four-wheel drive, in road trim. Stable at speed and the fastest down a straight, but the heaviest and slow to turn in.' },
  },
  {
    make: soraTurbo,
    body: 'soraTurbo',
    paint: 0x1f4fb4,
    blurb: { sv: 'Tvådörrars boxercoupé med hög vinge och låg tyngdpunkt. Mjuk fjädring, stabil över ojämnheter och drar jämnt ur kurvorna.', en: 'Two-door boxer coupé with a tall wing and a low centre of gravity. Soft suspension, stable over bumps and pulls evenly out of corners.' },
  },
  {
    make: arashiTurbo,
    body: 'arashiTurbo',
    paint: 0xb81d24,
    blurb: { sv: 'Kantig fyrdörrars turbosedan med stor vinge och tvärställd motor. Tidigt laddtryck och snabb styrning, men tung nos som trycker utåt på gas.', en: 'Boxy four-door turbo saloon with a big wing and a transverse engine. Early boost and quick steering, but a heavy nose that pushes wide on the throttle.' },
  },
  {
    make: worksExhaust(henryGrpA),
    body: 'henryTurbo4x4',
    paint: HENRY_WORKS.paint,
    livery: () => HENRY_WORKS,
    blurb: { sv: 'Turbosedanen i Grupp A-utförande. Varvar till 7 600 och skickar två tredjedelar av momentet bak, men seg under 3 000 rpm.', en: 'The turbo saloon in Group A trim. Revs to 7,600 and sends two thirds of its torque to the rear, but sluggish below 3,000 rpm.' },
  },
  {
    make: worksExhaust(hoshiGrpA),
    body: 'hoshi4wd',
    trim: 'rally',
    paint: HOSHI_WORKS.paint,
    livery: () => HOSHI_WORKS,
    blurb: { sv: 'Turbocoupén i Grupp A-utförande. Enormt mellanregister och tätstegad sexväxlad låda, stabil i fart men trög att vrida in.', en: 'The turbo coupé in Group A trim. Huge mid-range and a close-ratio six-speed, stable at speed but slow to turn in.' },
  },
  {
    make: worksExhaust(volpeTurbo),
    body: 'volpeTurbo',
    paint: VOLPE_WORKS.paint,
    livery: () => VOLPE_WORKS,
    blurb: { sv: 'Kantig italiensk halvkombi i Grupp A-utförande, med kort hjulbas och mer moment bak. Varvvillig och vrider sig villigt, men nervös på krön.', en: 'Boxy Italian hatchback in Group A trim, with a short wheelbase and more torque to the rear. Rev-happy and turns in willingly, but nervous over crests.' },
  },
  {
    make: worksExhaust(brenner5t, false),
    body: 'brenner5t',
    paint: BRENNER_WORKS.paint,
    livery: () => BRENNER_WORKS,
    blurb: { sv: 'Femcylindrig turbocoupé med motorn långt fram och låst mittdiff. Stort turbohål och tung nos som understyr.', en: 'Five-cylinder turbo coupé with the engine far forward and a locked centre diff. Big turbo lag and a heavy nose that understeers.' },
  },
  // Not released (the user, 2026-12-20: not shown to players until more models are in). To release one, take it out
  // of this condition and give it its week in JOINED (src/career/weekly.ts).
  ...(UNRELEASED
    ? [
        {
          make: worksExhaust(soraRally),
          body: 'soraRally',
          paint: SORA_WORKS.paint,
          livery: () => SORA_WORKS,
          blurb: { sv: 'Fyrdörrars boxersedan byggd för rally från skalet. Enormt moment redan från 3 500 rpm, jämn fördelning och stor vinge, men slut vid 6 500.', en: 'Four-door boxer saloon built for rallying from the shell up. Huge torque from 3,500 rpm, an even split and a big wing, but all done by 6,500.' },
        },
        {
          make: worksExhaust(henryHatch),
          body: 'henryHatch',
          paint: HENRY_WORKS.paint,
          livery: () => HENRY_WORKS,
          blurb: { sv: 'Tredörrars halvkombi byggd för rally från skalet. Tvärställd turbofyra som drar från 3 500 rpm och håller effekten till 6 500, med jämn fördelning.', en: 'Three-door hatchback built for rallying from the shell up. A transverse turbo four that pulls from 3,500 rpm and holds its power to 6,500, with an even split.' },
        },
        {
          make: worksExhaust(corbeauRally),
          body: 'corbeauRally',
          paint: CORBEAU_WORKS.paint,
          livery: () => CORBEAU_WORKS,
          blurb: { sv: 'Kort och bred halvkombi byggd för rally från skalet. Störst moment av rallybilarna och kortast hjulbas: svänger in direkt men kräver en stadig hand i fart.', en: 'Short, wide hatchback built for rallying from the shell up. The most torque of the rally cars and the shortest wheelbase: it turns in at once but needs a steady hand at speed.' },
        },
      ] satisfies CarModel[]
    : []),
];
