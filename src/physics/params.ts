import type { Lang } from './pacenotes';
import type { DiffParams, EngineParams, GearboxParams } from './drivetrain';
import type { TyreType } from './surfaces';

export interface WheelDef {
  /** Mount in the body's local coordinates (x left, y up, z forward, origin at the centre of mass). */
  mount: [number, number, number];
  front: boolean;
  left: boolean;
}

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
  steer: { maxAngle: number; speedRef: number; rate: number; centerRate: number };
  aero: { cdA: number; rho: number };
  diff: DiffParams;
  /** Fraction of the drive torque sent to the front axle (0 = rear-wheel drive). */
  frontShare: number;
  /** Centre diff for four-wheel drive; without it the torque is split fixed by frontShare. */
  centerDiff?: DiffParams;
  engine: EngineParams;
  gearbox: GearboxParams;
  tyre: TyreType;
  /** Global grip multiplier for tuning. */
  gripScale: number;
  /** The scales on the rev counter and speedometer, as on the car's own instrument panel. */
  gauges: { rpmMax: number; rpmRed: number; speedMin: number; speedMax: number; style?: GaugeStyle };
  /** A light bar on the roof (a career part); it shines while the roof is whole, so a front hit doesn't put it out. */
  lightBar?: boolean;
}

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
 * (blender/kvarn240/): 4.51 × 1.73 × 1.38 m, wheelbase 2.477 m, track 1.41 m front and 1.46 m rear.
 */
export function kvarn240(): CarParams {
  const mass = 1250;
  const R = 0.3;
  const cg = 0.55;
  const wheelbase = 2.477;
  return {
    name: 'Kvarn 240 GL',
    mass,
    inertia: boxInertia(mass, 4.51, 1.73, 1.38, 0.8),
    cgHeight: cg,
    wheelRadius: R,
    wheelInertia: 1.3,
    wheelbase,
    trackFront: 1.41,
    // The wheel centres as in the model: 1.073 m ahead of and 1.404 m behind the centre of gravity.
    wheels: wheelsAt(R - cg + 0.125, 0.705, 0.731, 1.073, -1.404),
    // As the model, bumpers included: 1.96 m forward, 2.55 m back, roof 0.83 m above the centre of gravity.
    body: { halfX: 0.866, halfZ: 2.257, centerZ: -0.297, bottomY: -0.37, topY: 0.828 },
    susp: {
      kFront: 28000,
      kRear: 26000,
      bump: 2200,
      rebound: 3600,
      arbFront: 14000,
      arbRear: 10000,
      freeLen: 0.25,
      minLen: 0,
      maxLen: 0.25,
      bumpStopK: 300000,
    },
    brake: { total: 4600, bias: 0.65, handbrake: 3500, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { maxAngle: 0.52, speedRef: 26, rate: 1.8, centerRate: 3.2 },
    aero: { cdA: 0.8, rho: 1.2 },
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
    name: 'Kvarn 240 Turbo',
    mass: 1310,
    inertia: boxInertia(1310, 4.51, 1.73, 1.38, 0.8),
    engine: {
      ...p.engine,
      curveRpm: [900, 1500, 2500, 3000, 3500, 4500, 5500, 6200, 6800],
      curveNm: [100, 125, 160, 230, 275, 285, 255, 215, 160],
      launchRpm: 4200,
      // About 0.7 bar like the road version of the original with an intercooler.
      turbo: { spool: 0.7, offBoost: 0.6, antilag: 0, bar: 0.7 },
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
  const R = 0.3;
  const cg = 0.5;
  const wheelbase = 2.475;
  return {
    name: 'Ljung 1600 S',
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
      bump: 1700,
      rebound: 2800,
      arbFront: 8000,
      // Stiff rear axle, so the rear helps rotate the car.
      arbRear: 10000,
      freeLen: 0.24,
      minLen: 0,
      maxLen: 0.24,
      bumpStopK: 250000,
    },
    brake: { total: 3400, bias: 0.7, handbrake: 2800, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { maxAngle: 0.55, speedRef: 26, rate: 2.0, centerRate: 3.4 },
    aero: { cdA: 0.7, rho: 1.2 },
    diff: { lock: 0.1, preload: 20 },
    frontShare: 1,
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
    name: 'Corbeau 1.6 GT',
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
      bump: 1700,
      rebound: 2800,
      arbFront: 8000,
      // A stiffer rear axle than the Ljung's: the tail comes round when you lift off.
      arbRear: 12500,
      freeLen: 0.24,
      minLen: 0,
      maxLen: 0.24,
      bumpStopK: 250000,
    },
    brake: { total: 3500, bias: 0.7, handbrake: 2800, capacity: 1, cooling: 1.1, fadeTemp: 420 },
    steer: { maxAngle: 0.55, speedRef: 26, rate: 2.1, centerRate: 3.5 },
    aero: { cdA: 0.62, rho: 1.2 },
    diff: { lock: 0.1, preload: 20 },
    frontShare: 1,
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
 * Class 2: a fictional kit car hatchback with a two-litre 16-valve engine. Light, rev-happy and nervous,
 * with a front limited-slip diff that tugs at the wheel under throttle. Ljung 1600 S in competition trim: the same
 * body and wheelbase, 2 cm lower, with a wider track (1.508 m front, 1.488 m rear) under swollen wings (blender/ljung2000/).
 */
export function ljung2000(): CarParams {
  const p = ljung1600();
  const mass = 1000;
  const R = 0.3;
  const cg = 0.48;
  return {
    ...p,
    name: 'Ljung 2000 16V',
    mass,
    inertia: boxInertia(mass, 4.02, 1.76, 1.4, 0.8),
    cgHeight: cg,
    wheelInertia: 1.05,
    trackFront: 1.508,
    wheels: wheelsAt(R - cg + 0.125, 0.754, 0.744, 0.939, -1.536),
    // 0.88 m out, between the model's flank (0.83 m) and its arches' lips (0.91 m); the roof scoop 0.919 m above the
    // centre of gravity.
    body: { ...p.body, halfX: 0.88, topY: 0.919 },
    susp: {
      kFront: 30000,
      kRear: 23000,
      bump: 2400,
      rebound: 3900,
      arbFront: 9000,
      arbRear: 14000,
      freeLen: 0.25,
      minLen: 0,
      maxLen: 0.25,
      bumpStopK: 280000,
    },
    brake: { total: 4300, bias: 0.68, handbrake: 3200, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { maxAngle: 0.55, speedRef: 26, rate: 2.2, centerRate: 3.6 },
    aero: { cdA: 0.72, rho: 1.2 },
    diff: { lock: 0.45, preload: 60 },
    frontShare: 1,
    engine: {
      idleRpm: 1000,
      limiterRpm: 7800,
      curveRpm: [1000, 2000, 3000, 4000, 5000, 6000, 7000, 7500, 8000],
      curveNm: [110, 140, 170, 195, 215, 225, 215, 200, 170],
      engineBrakeNm: 50,
      inertia: 0.14,
      clutchLockRpm: 2800,
      launchRpm: 5000,
    },
    gearbox: {
      ratios: [3.0, 2.1, 1.6, 1.3, 1.08, 0.92],
      reverse: 3.2,
      final: 4.6,
      efficiency: 0.92,
      upshiftRpm: 7400,
      downshiftRpm: 4200,
      shiftTime: 0.15,
    },
    tyre: 'gravel',
    gripScale: 1,
    gauges: { rpmMax: 9000, rpmRed: 7800, speedMin: 20, speedMax: 220 },
  };
}

/**
 * Class 2: a fictional light two-door saloon from the late 70s in rally trim, with rear-wheel drive and a
 * high-revving four-cylinder set far back in the engine bay. Short wheelbase and lots of power, so it
 * turns easily; for those who like to slide. The dimensions follow the car's model (blender/henry1800/):
 * 4.03 × 1.64 × 1.42 m with the arch extensions, wheelbase 2.398 m, track 1.34 m, tyres 0.60 m tall.
 */
export function henry1800(): CarParams {
  const mass = 1050;
  const R = 0.302;
  // Where the model's tyres stand on the ground.
  const cg = 0.508;
  const wheelbase = 2.398;
  return {
    name: 'Henry 1800 RS',
    mass,
    // Low yaw inertia: heavy parts near the middle and a short body.
    inertia: boxInertia(mass, 4.03, 1.64, 1.42, 0.72),
    cgHeight: cg,
    wheelRadius: R,
    wheelInertia: 1.15,
    wheelbase,
    trackFront: 1.344,
    // The wheel centres as in the model: 1.162 m ahead of and 1.236 m behind the centre of gravity, and 0.206 m
    // below it with the car standing still, where the springs are 0.158 m long.
    wheels: wheelsAt(R - cg + 0.158, 0.672, 0.674, 1.162, -1.236),
    // As the model, bumpers included: 1.86 m forward, 2.17 m back, arches 0.82 m out, roof 0.91 m above the centre
    // of gravity.
    body: { halfX: 0.82, halfZ: 2.013, centerZ: -0.154, bottomY: -0.267, topY: 0.912 },
    susp: {
      kFront: 29000,
      kRear: 27000,
      bump: 2400,
      rebound: 3800,
      arbFront: 13000,
      arbRear: 8000,
      freeLen: 0.25,
      minLen: 0,
      maxLen: 0.25,
      bumpStopK: 300000,
    },
    brake: { total: 4700, bias: 0.62, handbrake: 3600, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { maxAngle: 0.55, speedRef: 26, rate: 2.1, centerRate: 3.5 },
    aero: { cdA: 0.68, rho: 1.2 },
    diff: { lock: 0.55, preload: 70 },
    frontShare: 0,
    engine: {
      idleRpm: 1000,
      limiterRpm: 7600,
      curveRpm: [1000, 2000, 3000, 4000, 5000, 6000, 7000, 7600, 8000],
      curveNm: [120, 155, 185, 210, 230, 240, 232, 215, 180],
      engineBrakeNm: 55,
      inertia: 0.16,
      clutchLockRpm: 2600,
      launchRpm: 4800,
    },
    gearbox: {
      ratios: [3.1, 2.15, 1.6, 1.25, 1.0],
      reverse: 3.3,
      final: 4.4,
      efficiency: 0.91,
      upshiftRpm: 7200,
      downshiftRpm: 4000,
      shiftTime: 0.17,
    },
    tyre: 'gravel',
    gripScale: 1,
    gauges: { rpmMax: 9000, rpmRed: 7600, speedMin: 20, speedMax: 220 },
  };
}

/**
 * Class 2: a fictional four-door saloon from around 1990 with four-wheel drive and a big turbo, a Group A
 * car. Mass distribution and wheelbase 2.608 m follow the original (4.468 × 1.697 × 1.359 m); the body's box, the
 * track (1.43 m) and the wheels (0.30 m) follow the model, which is 4.39 × 1.67 × 1.33 m.
 * Lots of grip and the most power, but heavy and sluggish low down; forgiving but hard to slide.
 */
export function henryTurbo4x4(): CarParams {
  const p = kvarn240();
  const mass = 1230;
  const wheelbase = 2.608;
  const zF = wheelbase * 0.42;
  const zR = -wheelbase * 0.58;
  const R = 0.3;
  const y = R - 0.55 + 0.125;
  return {
    ...p,
    name: 'Henry 2.0 Turbo 4x4',
    mass,
    inertia: boxInertia(mass, 4.468, 1.697, 1.359, 0.8),
    cgHeight: 0.52,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.43,
    // As the model (blender/henryTurbo4x4/): nose 1.857 m forward, tail 2.535 m back, roof 0.75 m above the origin.
    body: { halfX: 0.837, halfZ: 2.196, centerZ: -0.339, bottomY: -0.37, topY: 0.75 },
    wheels: [
      { mount: [0.715, y, zF], front: true, left: true },
      { mount: [-0.715, y, zF], front: true, left: false },
      { mount: [0.715, y, zR], front: false, left: true },
      { mount: [-0.715, y, zR], front: false, left: false },
    ],
    susp: { ...p.susp, kFront: 34000, kRear: 30000, bump: 2700, rebound: 4300, arbFront: 15000, arbRear: 11000 },
    brake: { total: 5600, bias: 0.64, handbrake: 3800, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { ...p.steer, rate: 2.0, centerRate: 3.4 },
    diff: { lock: 0.4, preload: 60 },
    // Rear-biased torque split like a Group A car, and a viscous centre diff.
    frontShare: 0.4,
    centerDiff: { lock: 0.5, preload: 100 },
    engine: {
      idleRpm: 950,
      limiterRpm: 6800,
      curveRpm: [950, 1500, 2500, 3000, 3500, 4000, 5000, 6000, 6800, 7200],
      curveNm: [100, 120, 170, 260, 330, 360, 370, 340, 280, 220],
      engineBrakeNm: 65,
      inertia: 0.2,
      clutchLockRpm: 2600,
      launchRpm: 4500,
      // The Group A cars ran around 1.5 bar before the 1995 restrictors.
      turbo: { spool: 0.6, offBoost: 0.6, antilag: 0, bar: 1.5 },
    },
    gearbox: {
      ratios: [3.2, 2.2, 1.65, 1.3, 1.06, 0.88],
      reverse: 3.3,
      // 4.5 with the 0.32 m wheels the car had before: the same road speed in every gear.
      final: 4.22,
      efficiency: 0.88,
      upshiftRpm: 6500,
      downshiftRpm: 3600,
      shiftTime: 0.18,
    },
    gauges: { rpmMax: 8000, rpmRed: 6750, speedMin: 20, speedMax: 220 },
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
 * Group A car from the mid 90s: 300 hp at 5,600 rpm but 500 Nm already at 3,750, so it pulls
 * hard out of corners but runs out of breath towards the limiter. Long wheelbase and heavy nose: stable at speed
 * but reluctant to turn in; even torque split with a viscous centre diff. The dimensions follow the car's model
 * (blender/hoshi4wd/): 4.35 × 1.78 × 1.30 m, wheelbase 2.535 m, track 1.53 m.
 */
export function hoshi4wd(): CarParams {
  const p = henryTurbo4x4();
  const mass = 1200;
  const R = 0.305;
  const cg = 0.48;
  const wheelbase = 2.535;
  return {
    ...p,
    name: 'Hoshi 2.0 4WD',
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
    susp: { ...p.susp, kFront: 32000, kRear: 29000, arbFront: 13000, arbRear: 12000 },
    // Even 50/50 split with a viscous centre diff, as in the original.
    frontShare: 0.5,
    centerDiff: { lock: 0.4, preload: 80 },
    steer: { ...p.steer, rate: 1.9, centerRate: 3.3 },
    engine: {
      ...p.engine,
      limiterRpm: 7000,
      // As the Group A car: 500 Nm at 3,750 rpm, 300 hp (here 299, so it stays above 4 kg/hp) at 5,600.
      curveRpm: [950, 1500, 2500, 3000, 3500, 3750, 4500, 5000, 5600, 6500, 7000, 7400],
      curveNm: [120, 150, 270, 390, 480, 500, 455, 415, 375, 300, 240, 185],
      launchRpm: 4500,
    },
    // The original's close-ratio six-speed dog box; the final drive keeps the top speed at the rev limit as before.
    // Shift up just after peak power, since torque falls steeply above 5,600 rpm.
    gearbox: { ...p.gearbox, ratios: [3.35, 2.56, 2.0, 1.65, 1.37, 1.19], final: 3.33, upshiftRpm: 6300, downshiftRpm: 3600, shiftTime: 0.16 },
    gauges: { rpmMax: 8000, rpmRed: 7000, speedMin: 20, speedMax: 220 },
  };
}

/**
 * Class 2: a fictional boxy Italian hatchback with four-wheel drive, a short wheelbase and more torque to the rear.
 * Turns in willingly but is nervous over crests; for those who want to slide on four wheels. Dimensions follow its
 * model (blender/volpeTurbo/): 4.06 × 1.68 × 1.35 m (1.45 m over the roof spoiler), wheelbase 2.48 m, track 1.38 m
 * front and 1.40 m rear, so the tyres sit under the flares.
 */
export function volpeTurbo(): CarParams {
  const p = henryTurbo4x4();
  const mass = 1200;
  const R = 0.3;
  const cg = 0.52;
  const wheelbase = 2.48;
  return {
    ...p,
    name: 'Volpe 2.0 Turbo 16V',
    mass,
    inertia: boxInertia(mass, 4.06, 1.68, 1.35, 0.75),
    cgHeight: cg,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.38,
    // The wheel centres as in the model: 1.066 m ahead of and 1.414 m behind the centre of gravity.
    wheels: wheelsAt(R - cg + 0.125, 0.69, 0.7, 1.066, -1.414),
    // As the model, bumpers included: 1.895 m forward, 2.16 m back, body sides 0.84 m out, roof spoiler 0.93 m above
    // the centre of gravity.
    body: { halfX: 0.84, halfZ: 2.028, centerZ: -0.133, bottomY: -0.3, topY: 0.93 },
    susp: { ...p.susp, kFront: 34000, kRear: 32000, arbFront: 12000, arbRear: 14000 },
    steer: { ...p.steer, rate: 2.2, centerRate: 3.6 },
    // 47/53 as in the original: epicyclic centre diff with a viscous coupling.
    frontShare: 0.47,
    centerDiff: { lock: 0.45, preload: 90 },
    engine: {
      ...p.engine,
      curveRpm: [950, 1500, 2500, 3000, 3500, 4000, 5000, 6000, 6800, 7200],
      curveNm: [105, 130, 190, 280, 340, 360, 360, 330, 270, 210],
    },
    // Orange scale on black; the rev counter starts at three o'clock, the speedometer at nine o'clock.
    gauges: {
      rpmMax: 9000,
      rpmRed: 7000,
      speedMin: 0,
      speedMax: 240,
      style: { face: '#0b0b0b', ink: '#f7a21b', needle: '#ffc21a', red: '#e3261b', tachoArc: [0, 270], speedoArc: [180, 450], rpmUnit: 100 },
    },
  };
}

/**
 * Class 2: a fictional German coupé from the early 80s with a five-cylinder turbo far forward and
 * four-wheel drive with a nearly locked centre diff. Masses of power after a big turbo lag, but a heavy nose
 * that understeers; brake early and get on the throttle late. The dimensions follow the car's model
 * (blender/brenner5t/cast_body.py): 4.40 × 1.80 × 1.41 m with the flares, wheelbase 2.465 m, track 1.538 m, wheels 0.636 m across.
 */
export function brenner5t(): CarParams {
  const p = henryTurbo4x4();
  const mass = 1250;
  const R = 0.318;
  const cg = 0.53;
  const wheelbase = 2.465;
  return {
    ...p,
    name: 'Brenner 5T Coupé',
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
    susp: { ...p.susp, kFront: 36000, kRear: 28000, arbFront: 17000, arbRear: 9000 },
    brake: { ...p.brake, bias: 0.66 },
    steer: { ...p.steer, rate: 1.9, centerRate: 3.3 },
    frontShare: 0.5,
    centerDiff: { lock: 0.8, preload: 150 },
    engine: {
      ...p.engine,
      idleRpm: 900,
      limiterRpm: 7000,
      curveRpm: [900, 1500, 2500, 3500, 4000, 4500, 5500, 6500, 7000, 7400],
      curveNm: [100, 115, 140, 200, 310, 360, 370, 330, 275, 210],
      inertia: 0.22,
      launchRpm: 5000,
      // 1.6 bar like the rally version of the original with 230 kW.
      turbo: { spool: 0.8, offBoost: 0.55, antilag: 0, bar: 1.6 },
    },
    gearbox: { ...p.gearbox, ratios: [3.0, 2.0, 1.5, 1.18, 0.95], final: 4.4, shiftTime: 0.2 },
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
export function soraTurbo(): CarParams {
  const p = henryTurbo4x4();
  const mass = 1240;
  const R = 0.3057;
  const cg = 0.47;
  const wheelbase = 2.525;
  return {
    ...p,
    name: 'Sora 2.0 Turbo',
    mass,
    // The boxer sits low and between the axles: lower yaw inertia than the other 4WD saloons.
    inertia: boxInertia(mass, 4.34, 1.69, 1.405, 0.75),
    cgHeight: cg,
    wheelRadius: R,
    wheelbase,
    trackFront: 1.47,
    // The wheel centres: 1.083 m ahead of and 1.442 m behind the centre of gravity, as the model's arches, on the
    // original's track (1.47 m front, 1.46 m rear).
    wheels: wheelsAt(R - cg + 0.125, 0.735, 0.73, 1.083, -1.442),
    // As the model, bumpers included: 1.97 m forward, 2.33 m back, body sides 0.842 m out, roof 0.90 m above the
    // centre of gravity.
    body: { halfX: 0.842, halfZ: 2.149, centerZ: -0.181, bottomY: -0.3, topY: 0.904 },
    // Stiffer rear bar and more rear brake so it turns in on the brakes without the handbrake.
    susp: { ...p.susp, kFront: 30000, kRear: 27000, bump: 2500, rebound: 4000, arbFront: 11000, arbRear: 14000 },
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
      turbo: { ...p.engine.turbo!, bar: 1.07 },
    },
    // The original's five close ratios.
    gearbox: { ...p.gearbox, ratios: [3.083, 2.062, 1.545, 1.151, 0.825], reverse: 3.416, final: 4.444, upshiftRpm: 7300 },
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
 * A fictional modern family SUV, sold in class 2 for fun rather than to win: a two-litre turbo with a broad
 * torque plateau, an eight-speed automatic, front-biased four-wheel drive with open axle diffs, soft springs and big
 * wheels. Fast in a straight line and shrugs off potholes, but heavy, high and rolls into understeer, and the
 * electric parking brake hardly rotates it. Modelled on a mid-size Swedish SUV with a 250 hp mild-hybrid petrol four
 * (published data: 1,850 kg, 360 Nm, the eight-speed's ratios). The dimensions follow its model (blender/kvarnTerra/):
 * 4.78 × 1.92 × 1.71 m, wheelbase 2.865 m, track 1.664 m, wheels 0.385 m in radius.
 * shortcut: the centre of gravity and the final drive are estimated, not published; adjust after test drives.
 */
export function kvarnTerra(): CarParams {
  const mass = 1850;
  const R = 0.385;
  const cg = 0.68;
  const wheelbase = 2.865;
  return {
    name: 'Kvarn Terra 2.0T AWD',
    mass,
    inertia: boxInertia(mass, 4.775, 1.92, 1.71, 0.8),
    cgHeight: cg,
    wheelRadius: R,
    wheelInertia: 1.8,
    wheelbase,
    trackFront: 1.664,
    wheels: wheelsAt(R - cg + 0.16, 0.832, 0.832, 1.347, -1.518),
    // As the model, bumpers included: 2.235 m forward, 2.54 m back, roof rails 1.03 m above the centre of gravity; about
    // 21 cm ground clearance under the lowest parts, a little more than the rally cars.
    body: { halfX: 0.96, halfZ: 2.3875, centerZ: -0.1525, bottomY: -0.47, topY: 1.03 },
    susp: {
      kFront: 36000,
      kRear: 38000,
      bump: 3000,
      rebound: 4600,
      // Stiff front bar and soft rear: safe road-car understeer.
      arbFront: 20000,
      arbRear: 10000,
      freeLen: 0.28,
      minLen: 0,
      maxLen: 0.28,
      bumpStopK: 400000,
    },
    // Big discs, but the electric parking brake only just locks the rear wheels.
    brake: { total: 7400, bias: 0.68, handbrake: 2400, capacity: 1, cooling: 1, fadeTemp: 400 },
    steer: { maxAngle: 0.5, speedRef: 26, rate: 1.6, centerRate: 3.0 },
    aero: { cdA: 0.95, rho: 1.2 },
    diff: { lock: 0.05, preload: 10 },
    frontShare: 0.6,
    centerDiff: { lock: 0.3, preload: 40 },
    engine: {
      idleRpm: 750,
      limiterRpm: 6300,
      curveRpm: [750, 1500, 2000, 3000, 4000, 5000, 5500, 6000, 6500],
      curveNm: [210, 310, 360, 360, 360, 345, 320, 290, 230],
      engineBrakeNm: 70,
      inertia: 0.25,
      clutchLockRpm: 1800,
      launchRpm: 2500,
      turbo: { spool: 0.5, offBoost: 0.7, antilag: 0, bar: 1.3 },
    },
    gearbox: {
      ratios: [5.057, 3.07, 2.05, 1.52, 1.262, 1.0, 0.792, 0.661],
      reverse: 3.992,
      final: 3.3,
      efficiency: 0.88,
      upshiftRpm: 5800,
      downshiftRpm: 2200,
      shiftTime: 0.15,
    },
    tyre: 'gravel',
    gripScale: 1,
    gauges: { rpmMax: 8000, rpmRed: 6300, speedMin: 0, speedMax: 260 },
  };
}

/** A decal on the body: fictional name, text colour and optional background (CSS colours). */
export interface Sponsor {
  name: string;
  fg: string;
  bg?: string;
}

/** A racing livery: a base paint with bands along the sides, stripes over the top and a title sponsor. */
export interface Livery {
  name: string;
  paint: number;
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
  sponsor: Sponsor;
}

export interface CarModel {
  make: () => CarParams;
  /** The car's own body in src/render/bodies/ (same name as the file). */
  body: 'kvarn240' | 'kvarn240Turbo' | 'henryTurbo4x4' | 'soraTurbo' | 'ljung1600' | 'corbeauGt' | 'ljung2000' | 'henry1800' | 'brenner5t' | 'volpeTurbo' | 'hoshi4wd' | 'kvarnTerra';
  /** A one-line description of the car in the car picker. */
  blurb: Record<Lang, string>;
  /** Paint colour. */
  paint: number;
  /** Decals from fitted parts, read when the car is built. Absent outside the career. */
  sponsors?: () => Sponsor[];
  /** The career's livery, read when the car is built; it also sets `paint`. */
  livery?: () => Livery | undefined;
}

/** The cars you can pick before a stage. */
export const CARS: CarModel[] = [
  { make: kvarn240, body: 'kvarn240', paint: 0xc4553a, blurb: { sv: 'Tung och bakhjulsdriven 80-talssedan. Förlåtande, men vill sladda.', en: 'Heavy rear-wheel-drive saloon from the 80s. Forgiving, but likes to slide.' } },
  {
    make: kvarn240Turbo,
    body: 'kvarn240Turbo',
    paint: 0x24365c,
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
  // Class 2: unlocked when the first class 1 championships are won (tierUnlocked).
  {
    make: ljung2000,
    body: 'ljung2000',
    paint: 0xf2f2ee,
    blurb: { sv: 'Kitcar på Ljungens kaross. Varvglad och nervös, och spärren fram drar i ratten när du gasar.', en: "A kit car on the Ljung's body. Rev-happy and nervous, and the front diff tugs at the wheel when you open the throttle." },
  },
  {
    make: henry1800,
    body: 'henry1800',
    paint: 0x2f7d4f,
    blurb: { sv: 'Lätt bakhjulsdriven tvådörrars sedan med kort hjulbas. Mycket gas och vrider sig lätt; för den som vill sladda.', en: 'Light rear-wheel-drive two-door saloon with a short wheelbase. Plenty of power and turns easily; for those who like to slide.' },
  },
  {
    make: henryTurbo4x4,
    body: 'henryTurbo4x4',
    paint: 0x9ca3b4, // blue-tinged silver grey, as the reference car in its usual factory colour
    blurb: { sv: 'Fyrhjulsdriven turbosedan i Grupp A-stil. Mest effekt och grepp, men tung och seg under 3 000 rpm.', en: 'Four-wheel-drive Group A style turbo saloon. The most power and grip, but heavy and sluggish below 3,000 rpm.' },
  },
  {
    make: hoshi4wd,
    body: 'hoshi4wd',
    paint: 0xf2f2ee,
    blurb: { sv: 'Rundad japansk turbocoupé med fyrhjulsdrift. Enormt mellanregister, stabil i fart men trög att vrida in.', en: 'Rounded Japanese turbo coupé with four-wheel drive. Huge mid-range, stable at speed but slow to turn in.' },
  },
  {
    make: volpeTurbo,
    body: 'volpeTurbo',
    paint: 0xc8141c,
    blurb: { sv: 'Kantig italiensk halvkombi med kort hjulbas och mer moment bak. Vrider sig villigt, men nervös på krön.', en: 'Boxy Italian hatchback with a short wheelbase and more torque to the rear. Turns in willingly, but nervous over crests.' },
  },
  {
    make: brenner5t,
    body: 'brenner5t',
    paint: 0xd8d4c8,
    blurb: { sv: 'Femcylindrig turbocoupé med motorn långt fram och låst mittdiff. Stort turbohål och tung nos som understyr.', en: 'Five-cylinder turbo coupé with the engine far forward and a locked centre diff. Big turbo lag and a heavy nose that understeers.' },
  },
  {
    make: soraTurbo,
    body: 'soraTurbo',
    paint: 0x1f4fb4,
    blurb: { sv: 'Tvådörrars boxercoupé med hög vinge och låg tyngdpunkt. Mjuk fjädring, stabil över ojämnheter och drar jämnt ur kurvorna.', en: 'Two-door boxer coupé with a tall wing and a low centre of gravity. Soft suspension, stable over bumps and pulls evenly out of corners.' },
  },
  {
    make: kvarnTerra,
    body: 'kvarnTerra',
    paint: 0x546676, // grey-blue, as the source model
    blurb: { sv: 'Modern familjesuv med automat och fyrhjulsdrift. Snabb rakt fram och tål gropar, men tung, hög och vill rakt fram i kurvorna.', en: 'Modern family SUV with an automatic and four-wheel drive. Fast in a straight line and shrugs off potholes, but heavy, tall and wants to go straight on in corners.' },
  },
];
