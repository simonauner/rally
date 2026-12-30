import { slushGripFactor, slushTyre, type SlushKeyboard } from './slush';
import { Quaternion, Vector3 } from 'three';
import { collide, type DamageEvent } from './collision';
import { Drivetrain, splitDiff } from './drivetrain';
import type { CarParams, LaunchRpm, LightBarMode } from './params';
import { TYRE_SURFACES, type SurfaceId } from './surfaces';
import { cornerLift, slideThrottleFloor } from './fwdKeys';
import { gripOf } from './weather';
import { tyreForce, type TyreOut } from './tires';
import type { World } from './world';

export interface Input {
  throttle: number;
  brake: number;
  /** -1..1, left positive. */
  steer: number;
  /** Last steering input came from a key, including while it unwinds. */
  keySteer?: boolean;
  handbrake: number;
  /** Clutch down (manual) or neutral (automatic), e.g. revving on the start line; leaving it puts an automatic in drive. */
  neutral?: boolean;
}

/**
 * The caster for keys, a gamepad stick and touch, where a centred input is the driver's loose hands. 0.8 felt right in
 * slides on a keyboard: at 1 the wheels line up with the direction of travel, the front has no side grip left and the car
 * straightens; at 0.6 a slide with the keys let go grows into a spin.
 */
export const LOOSE_CASTER = 0.8;
/** The slide angle (rad, 5°) where the caster starts to turn loose front wheels; it does so fully from twice that. */
const CASTER_SLIDE_FROM = 0.087;
/**
 * The yaw rate (rad/s) at which the caster has let go of a slide that is closing. Held until the slide was over, the
 * countersteer left the car rotating, and the nose swung past the direction of travel and out of the corner.
 */
const CASTER_RELEASE_YAW = 0.6;
/**
 * The share of the caster, and of a countersteer's reach in a slide, that a front-driven car loses on full throttle. Its
 * driven front wheels pull the nose where they point: turned all the way to the direction of travel they pulled a
 * handbrake turn straight again, or threw the car into a slide the other way. A four-wheel-drive car spins without the
 * full caster, so it keeps it. A steering wheel (no caster) turns the front wheels as far as the driver does.
 */
const FWD_GAS_CUT = 0.65;
/**
 * How far (rad per rad/s of yaw) loose hands turn a front-driven car's wheels against the nose as it swings back out of a
 * slide. Its rear tyres pull it straight faster than a four-wheel-drive car's, and with the wheels straight ahead the
 * nose swung on past the direction of travel, which the next taps on the keys built into new slides.
 */
const FWD_RETURN_DAMPING = 0.2;

// Allow more front wheelspin to pull through a turn. Driven rear wheels need side grip to catch a slide.
export const keySpinLimit = (frontShare: number) => frontShare === 1 ? 2 : 1.25;
/** Below this share of its static load a wheel's spin doesn't count for the spin limit. */
const LIGHT_WHEEL = 0.35;
/** How fast the traction control gives the throttle back (per second), close to the ABS's. */
const TC_RELEASE = 10;

interface Assists {
  abs: boolean;
  tc: boolean;
  /** 0..1 counter-steer assist. */
  steerAssist: number;
  /**
   * 0..1: how far the caster turns the front wheels towards where the front axle is going when the steering input is
   * centred, as with a driver's loose hands. A steering wheel held in the centre means held straight, so 0 there.
   */
  caster: number;
  /**
   * Holds the driven wheels' spin to a multiple of their peak slip ratio (0 = off), as a driver eases a pedal that a
   * throttle key can't: the tail may still slide, but the wheels don't spin away the side grip it needs to be caught.
   */
  spinLimit: number;
  /** RWD winter keyboard preset. Steering and throttle sources are checked separately. */
  schoolSpin?: 'late';
}

class WheelState {
  omega = 0;
  spin = 0;
  steer = 0;
  /** Spring length (mount to wheel centre). */
  length = 0.13;
  previousStroke: number | undefined;
  contact = false;
  fz = 0;
  fx = 0;
  fy = 0;
  kappa = 0;
  tanAlpha = 0;
  usage = 0;
  surface: SurfaceId = 'gravel';
  /** The drag (N) from ploughing into a snowbank this step, for the snow spray. */
  plough = 0;
  /** Impulse (Ns) the hard outer half of a snowbank has taken from this wheel's current push into it, for the damage. */
  bankHit = 0;
  absFactor = 1;
  damage = 0;
  mountW = new Vector3();
  centerW = new Vector3();
  contactW = new Vector3();
  tyreForceW = new Vector3();
}

export interface DamageState {
  front: number;
  rear: number;
  left: number;
  right: number;
  roof: number;
}

const G = 9.81;

/**
 * The front axle usually carries more of the weight and sinks further on its springs, so with the same mount height
 * front and rear the car stands nose-down: its rear wheels hang low in their arches (a few centimetres, measured on
 * the Kaze 1.8 R against a side photo of its original), and the springs, which push along the body's up, then
 * shove it forward like a slight downhill. Moves the rear mounts so both axles' wheel centres sit at the same height
 * in the body at rest: the car stands level, also after upgrades that change its springs or weight.
 */
function levelled(p: CarParams): CarParams {
  const f = p.wheels.find((w) => w.front)!;
  const r = p.wheels.find((w) => !w.front)!;
  const wheelbase = f.mount[2] - r.mount[2];
  // How far each axle's springs are compressed at rest; z is measured from the centre of mass.
  const sag = (k: number, lever: number) => (p.mass * G * lever) / wheelbase / 2 / k;
  const dy = f.mount[1] + sag(p.susp.kFront, -r.mount[2]) - r.mount[1] - sag(p.susp.kRear, f.mount[2]);
  return { ...p, wheels: p.wheels.map((w) => (w.front ? w : { ...w, mount: [w.mount[0], w.mount[1] + dy, w.mount[2]] })) };
}
/** Body slip angle (rad) a car has when it corners on grip; the countersteer assist ignores it. */
const BETA_GRIP = 0.09;
export const BRAKE_AMBIENT = 20;
/** J/K per Nm of brake torque: a stop from 100 km/h warms the factory brakes about 85 °C. */
const BRAKE_HEAT_CAPACITY = 0.9;
/** Share of the brake torque left at a temperature; down to 30 % at 140 °C past fadeTemp. */
const brakeFade = (temp: number, fadeTemp: number) => Math.min(1, Math.max(0.3, 1 - (temp - fadeTemp) / 200));
const V_MIN = 1.5;
/** Torque (Nm) a wheel loses to its bearings: all that is left of rolling resistance in the wheel itself. */
const BEARING_FRICTION = 2;
const packedStuds = { ...TYRE_SURFACES.studded.snow, peakTanSlipAngle: 0.175 };
/**
 * The ploughed banks beside a winter road: a spring and damper per wheel that push the car back towards the road, up to a
 * strength (N per wheel). A glancing hit stays under it and the car slides along the bank like a fence; a harder one asks for
 * more than the bank can give and goes through it. Sliding along it costs speed (BANK_FRICTION of the push).
 */
const BANK_STIFFNESS = 4000;
const BANK_DAMPING = 250;
const BANK_STRENGTH = 500;
const BANK_FRICTION = 0.25;
/**
 * From about the middle of the bank (BANK_HARD_AT m in) and out, packed snow, full from BANK_HARD_RAMP m further: a damper
 * (Ns/m) against a wheel moving further in, up to BANK_HARD_STRENGTH N. Only a damper: it stops a car, never pushes one that
 * stands still in it back out. A tail sliding into it is stopped like by a fence, while a straight hit carries through.
 * Every BANK_HIT Ns of its push dents the car.
 */
const BANK_SOFT_LIP = 0.3;
const BANK_HARD_AT = 1.2;
const BANK_HARD_RAMP = 0.5;
const BANK_HARD_DAMPING = 8000;
const BANK_HARD_STRENGTH = 9000;
const BANK_HIT = 1000;
const BANK_HIT_SHARE = 0.3;
/** Ploughing: the deeper a wheel is in the bank (up to BANK_PLOUGH_DEPTH m), the more it holds the car back, per N of wheel load. */
const BANK_PLOUGH_DEPTH = 1.5;
const BANK_PLOUGH_C = 0.2;
const BANK_PLOUGH_V = 0.02;
/** The snow in front has to be accelerated to the car's speed: a term in the square of the speed, as in snowplough models. */
const BANK_PLOUGH_Q = 0.002;
const _bn = new Vector3();
const _bf = new Vector3();
const _bp = new Vector3();

const _fwd = new Vector3();
const _up = new Vector3();
const _left = new Vector3();
const _n = new Vector3();
const _fw = new Vector3();
const _lw = new Vector3();
const _vP = new Vector3();
const _r = new Vector3();
const _tmp = new Vector3();
const _tmp2 = new Vector3();
const _local = new Vector3();
const _force = new Vector3();
const _qInv = new Quaternion();

/** From this damage level a headlight is fully out. */
export const LAMP_BROKEN = 0.5;
/** From this glass damage a window is smashed (before it, cracked). */
export const GLASS_BROKEN = 0.5;
/** A hit slower than this (m/s taken out of the car in one step) never reaches the glass; a bump does not crack a window. */
const GLASS_FLOOR = 1;
/** The speed taken out of the car above GLASS_FLOOR that smashes a side window and (with the scuttle's help) a screen. */
const GLASS_SIDE = 6;
const GLASS_SCREEN = 10;
/** The front crumples to spare the engine: only front damage past this reaches it, all of the power loss by a full 1. */
const ENGINE_SAFE = 0.5;
const pastCrumple = (front: number) => Math.max(0, front - ENGINE_SAFE) / (1 - ENGINE_SAFE);

export class Car {
  pos = new Vector3(0, 1, 0);
  quat = new Quaternion();
  quatInv = new Quaternion();
  vel = new Vector3();
  angVel = new Vector3();
  wheels: WheelState[];
  drivetrain: Drivetrain;
  assists: Assists = { abs: true, tc: true, steerAssist: 1, caster: LOOSE_CASTER, spinLimit: 0 };
  damage: DamageState = { front: 0, rear: 0, left: 0, right: 0, roof: 0 };
  /** Headlight damage [left, right], 0..1. From LAMP_BROKEN the lamp is fully out. */
  lamps = [0, 0];
  /** Window damage [front screen, rear screen, left side, right side], 0..1. From GLASS_BROKEN the pane is smashed. */
  glass = [0, 0, 0, 0];
  /** The wing has come off (the drawn car knows which parts have): no downforce from it then. */
  wingLost = false;
  damageEvents: DamageEvent[] = [];
  collisionPoints: Vector3[] = [];

  // Read-out values for the HUD and tests.
  forwardSpeed = 0;
  lateralSpeed = 0;
  speed = 0;
  gLong = 0;
  gLat = 0;
  steerAngle = 0;
  tcActive = false;
  /** The share of the throttle the traction control lets through. */
  tcFactor = 1;
  slush?: SlushKeyboard;
  private handbrakeTime = 0;
  appliedHandbrake = 0;
  assistedThrottle = 0;
  private lastSlip = 0;
  private slipGrowth = 0;
  private spinCut = 0;
  private holdSecondTime = 0;
  private keyLift = 0;
  private readonly keyLaunchTune?: Partial<LaunchRpm>;
  private keyLaunchRpm?: number;
  private readonly launchControl: boolean;
  private launchTime = 0;
  absActive = false;
  /** Brake disc temperature (°C), shared by all four; hard braking heats them, speed cools them. */
  brakeTemp = BRAKE_AMBIENT;
  time = 0;
  /** Accumulated force and torque during a step. */
  private force = new Vector3();
  private torque = new Vector3();
  private lastVel = new Vector3();

  /** The mount stays put when the driver switches the lamps off. One kit, regardless of mount. */
  lightMount: LightBarMode;
  /** 0 intact, LAMP_BROKEN dark, 1 detached and awaiting replacement. */
  lightBarDamage = 0;

  get auxiliaryIntensity() {
    return this.params.lightBar && this.lightMount !== 'off' && this.lightBarDamage < LAMP_BROKEN ? 1 - 0.6 * this.lightBarDamage : 0;
  }

  params: CarParams;

  constructor(
    params: CarParams,
    public world: World,
    launchTune?: Partial<LaunchRpm>,
  ) {
    this.params = params = levelled(params);
    this.launchControl = !!(params.factoryLaunch || params.fitted?.includes('launch'));
    this.keyLaunchTune = launchTune;
    this.lightMount = params.lightBar ? 'roof' : 'off';
    this.wheels = params.wheels.map(() => new WheelState());
    this.drivetrain = new Drivetrain(params.engine, params.gearbox);
    const b = params.body;
    const cz = b.centerZ ?? 0;
    for (const x of [-b.halfX, 0, b.halfX])
      for (const y of [b.bottomY, (b.bottomY + b.topY) / 2, b.topY])
        for (const z of [-b.halfZ, -b.halfZ / 2, 0, b.halfZ / 2, b.halfZ]) {
          const interior = Math.abs(x) < 1e-6 && y > b.bottomY && y < b.topY && Math.abs(z) < b.halfZ - 1e-6;
          if (!interior) this.collisionPoints.push(new Vector3(x, y, z + cz));
        }
    this.reset(0, 0, 0, 0);
  }

  /** Places the car on the ground. Heading in radians (0 = +Z, positive towards the left). */
  reset(x: number, z: number, heading: number, speed: number, keepDamage = false) {
    const p = this.params;
    this.quat.setFromAxisAngle(_tmp.set(0, 1, 0), heading);
    this.quatInv.copy(this.quat).invert();
    const h = this.world.heightAt(x, z);
    this.pos.set(x, h + p.cgHeight + 0.02, z);
    this.vel.set(0, 0, speed).applyQuaternion(this.quat);
    this.angVel.set(0, 0, 0);
    this.lastVel.copy(this.vel);
    for (const w of this.wheels) {
      w.omega = speed / p.wheelRadius;
      w.steer = 0;
      w.absFactor = 1;
      w.bankHit = 0;
      w.previousStroke = undefined;
    }
    this.slush?.reset();
    this.handbrakeTime = this.appliedHandbrake = 0;
    this.steerAngle = 0;
    this.lastSlip = this.slipGrowth = this.spinCut = 0;
    this.tcFactor = 1;
    this.holdSecondTime = 0;
    this.keyLift = 0;
    this.keyLaunchRpm = undefined;
    this.drivetrain.reset();
    // Pick a gear that suits the speed, so a teleport at speed doesn't start in first.
    const gb = p.gearbox;
    let gear = 1;
    while (gear < gb.ratios.length) {
      const rpm = ((speed / p.wheelRadius) * gb.ratios[gear - 1]! * gb.final * 60) / (2 * Math.PI);
      if (rpm < 5200) break;
      gear++;
    }
    this.drivetrain.gear = gear;
    this.drivetrain.rpm = Math.max(p.engine.idleRpm, ((speed / p.wheelRadius) * gb.ratios[gear - 1]! * gb.final * 60) / (2 * Math.PI));
    if (!keepDamage) {
      this.damage = { front: 0, rear: 0, left: 0, right: 0, roof: 0 };
      for (const w of this.wheels) w.damage = 0;
      this.drivetrain.powerFactor = 1;
      this.lamps = [0, 0];
      this.lightBarDamage = 0;
      this.glass = [0, 0, 0, 0];
    }
    this.updateWheelGeometry();
  }

  invInertiaWorld(v: Vector3, out: Vector3): Vector3 {
    const [ix, iy, iz] = this.params.inertia;
    _qInv.copy(this.quat).invert();
    out.copy(v).applyQuaternion(_qInv);
    out.set(out.x / ix, out.y / iy, out.z / iz);
    return out.applyQuaternion(this.quat);
  }

  pointVelocity(r: Vector3, out: Vector3): Vector3 {
    return out.crossVectors(this.angVel, r).add(this.vel);
  }

  applyImpulse(J: Vector3, r: Vector3) {
    this.vel.addScaledVector(J, 1 / this.params.mass);
    _tmp2.crossVectors(r, J);
    this.invInertiaWorld(_tmp2, _tmp);
    this.angVel.add(_tmp);
  }

  private addForceAt(F: Vector3, point: Vector3) {
    this.force.add(F);
    _r.copy(point).sub(this.pos);
    this.torque.add(_tmp.crossVectors(_r, F));
  }

  /** `engine` false: a light object (a barrier) dents the front but cannot reach the engine. */
  registerDamage(local: Vector3, impulse: number, kind: 'object' | 'ground', engine = true) {
    const guard = this.params.protection;
    const scale = (kind === 'ground' ? 0.35 * (guard?.ground ?? 1) : 1) * impulse / (this.params.mass * 14);
    const d = this.damage;
    const b = this.params.body;
    const lz = local.z - (b.centerZ ?? 0);
    const front0 = d.front;
    const frontHit = lz > b.halfZ * 0.6;
    const roofHit = Math.abs(lz) <= b.halfZ * 0.6 && local.y > b.topY * 0.8;
    if ((frontHit && this.lightMount === 'front') || (roofHit && this.lightMount === 'roof')) {
      this.lightBarDamage = Math.min(1, this.lightBarDamage + scale);
    }
    if (frontHit) d.front = Math.min(1, d.front + scale);
    else if (lz < -b.halfZ * 0.6) d.rear = Math.min(1, d.rear + scale);
    else if (roofHit) d.roof = Math.min(1, d.roof + scale);
    else if (local.x > 0) d.left = Math.min(1, d.left + scale);
    else d.right = Math.min(1, d.right + scale);
    // Corner damage that affects the wheels: the nearest wheel takes damage.
    let best = 0;
    let bd = Infinity;
    this.params.wheels.forEach((w, i) => {
      const dd = Math.hypot(w.mount[0] - local.x, w.mount[2] - local.z);
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    });
    const wheel = this.wheels[best]!;
    wheel.damage = Math.min(1, wheel.damage + scale * 0.8 * (guard?.wheels ?? 1));
    // Hits from the front take out the headlight on that side, and a little of the other.
    if (lz > b.halfZ * 0.6) {
      const side = local.x > 0 ? 0 : 1;
      this.lamps[side] = Math.min(1, this.lamps[side]! + scale * 3);
      this.lamps[1 - side] = Math.min(1, this.lamps[1 - side]! + scale * 0.8);
    }
    // Glass: only hard hits above the beltline reach it (a rear-end or nose hit through the scuttle and deck, a side hit
    // straight in; low on the door the sill passes some on). Ground hits and the roof leave it alone.
    if (kind === 'object') {
      const end = Math.abs(lz) > b.halfZ * 0.6;
      const reach = (impulse / this.params.mass - GLASS_FLOOR) / (end ? GLASS_SCREEN : GLASS_SIDE);
      const pane = end ? (lz > 0 ? 0 : 1) : local.y > b.topY * 0.8 ? -1 : local.x > 0 ? 2 : 3;
      if (pane >= 0 && reach > 0) {
        const transfer = end ? 0.87 : local.y > b.topY * 0.4 ? 1 : 0.4;
        this.glass[pane] = Math.min(1, this.glass[pane]! + reach * transfer);
      }
    }
    if (engine) this.drivetrain.powerFactor = Math.max(0.6, this.drivetrain.powerFactor - 0.4 * (pastCrumple(d.front) - pastCrumple(front0)));
  }

  private updateWheelGeometry() {
    this.quatInv.copy(this.quat).invert();
    _up.set(0, 1, 0).applyQuaternion(this.quat);
    const p = this.params;
    this.params.wheels.forEach((def, i) => {
      const w = this.wheels[i]!;
      _local.set(...def.mount).applyQuaternion(this.quat);
      w.mountW.copy(this.pos).add(_local);
      w.centerW.copy(w.mountW).addScaledVector(_up, -w.length);
      w.contactW.copy(w.centerW).addScaledVector(_up, -p.wheelRadius);
      if (w.previousStroke !== undefined && _up.y > 0.5) {
        const error = (w.contactW.y - this.world.groundAt(w.contactW.x, w.contactW.z)) / _up.y;
        // Do not let the old wheel position penetrate a rising surface
        // after body integration. Keep the force sample for the next damper step.
        const shift = Math.min(w.length - p.susp.minLen, Math.max(0, -error));
        w.length -= shift;
        w.centerW.addScaledVector(_up, shift);
        w.contactW.addScaledVector(_up, shift);
      }
    });
  }

  get slushPhysics() {
    return this.params.tyre === 'snow' && this.world.weather === 'thaw';
  }

  private packedRoad(surface: SurfaceId) {
    const tyre = this.params.tyre;
    return surface === 'snow' && (this.slushPhysics || (this.world.packedSnow && (tyre === 'snow' || tyre === 'studded')));
  }

  private tyreSurface(surface: SurfaceId) {
    const tyre = this.params.tyre;
    if (this.packedRoad(surface)) return tyre === 'studded' ? packedStuds : slushTyre;
    return TYRE_SURFACES[tyre][surface];
  }

  surfaceGrip(surface: SurfaceId) {
    const { tyre, gripScale } = this.params;
    const mu = gripOf(tyre, surface, this.world.weather);
    if (!this.packedRoad(surface)) return mu * gripScale;
    // Slush already includes the packed base. Apply it only once.
    return mu * (gripScale * 1.25) * (this.slushPhysics ? slushGripFactor : 1);
  }

  step(dt: number, input: Input) {
    const driverThrottle = input.throttle;
    const slush = this.slush?.active(this);
    if (this.slush) input = this.slush.pedal(this, input, dt);
    const p = this.params;
    const R = p.wheelRadius;
    const wheels = this.wheels;
    this.time += dt;
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
    this.quatInv.copy(this.quat).invert();

    _fwd.set(0, 0, 1).applyQuaternion(this.quat);
    _up.set(0, 1, 0).applyQuaternion(this.quat);
    _left.set(1, 0, 0).applyQuaternion(this.quat);
    this.forwardSpeed = this.vel.dot(_fwd);
    this.lateralSpeed = this.vel.dot(_left);
    this.speed = this.vel.length();

    const dtn = this.drivetrain;

    // --- Reverse and pedals ----------------------------------------------------
    if (input.neutral) {
      if (dtn.autoShift) dtn.gear = 0;
    } else if (dtn.autoShift && dtn.gear === 0) dtn.gear = 1;
    // The brake key reverses a standing car, but not one with no wheel on the ground (on its roof, mid-roll).
    else if (dtn.autoShift && Math.abs(this.forwardSpeed) < 1.2 && this.wheels.some((w) => w.contact)) {
      if (input.brake > 0.2 && input.throttle < 0.05 && dtn.gear >= 0) dtn.gear = -1;
      else if (input.throttle > 0.2 && input.brake < 0.05 && dtn.gear <= 0) dtn.gear = 1;
    }
    const reversing = dtn.gear < 0;
    let gas = reversing ? input.brake : input.throttle;
    const brakePedal = reversing ? input.throttle : input.brake;

    // --- Steering --------------------------------------------------------------
    const v = Math.abs(this.forwardSpeed);
    const maxAngle = p.steer.maxAngle / (1 + (v / p.steer.speedRef) ** 2);
    const beta = v > 4 ? Math.atan2(this.lateralSpeed, Math.abs(this.forwardSpeed)) * (this.forwardSpeed >= 0 ? 1 : -1) : 0;
    // With the hands loose the caster turns the front wheels towards where the front axle is going, which in a slide is
    // the countersteer; a held steering input overrides it in proportion. Below a slide the wheels stay centred: the
    // tyres' own self-aligning holds them there, and their grip keeps the heading a tap on the keys gave.
    const frontTravel =
      this.forwardSpeed > 4
        ? clamp(Math.atan2(this.lateralSpeed + this.angVel.dot(_up) * p.wheels[0]!.mount[2], this.forwardSpeed), p.steer.maxAngle)
        : 0;
    // Full caster while the slide grows or holds; it eases off as the nose swings back, as a driver unwinds the wheel early.
    const yaw = this.angVel.dot(_up);
    const closing = beta * yaw > 0 ? Math.min(1, Math.abs(yaw) / CASTER_RELEASE_YAW) : 0;
    // Steering towards the direction of travel reaches at least that far, past the speed's lock limit, whatever the caster.
    // That reach lets go as the slide closes, like the caster: a stick held on full countersteer threw the nose out.
    const slideShare = Math.min(1, Math.max(0, (Math.abs(beta) - CASTER_SLIDE_FROM) / CASTER_SLIDE_FROM));
    const fwdGasCut = p.frontShare === 1 && this.assists.caster > 0 ? FWD_GAS_CUT * input.throttle : 0;
    const lock =
      input.steer * frontTravel > 0 ? Math.max(maxAngle, Math.abs(frontTravel) * (1 - closing)) * (1 - fwdGasCut * slideShare) : maxAngle;
    const returnDamping = p.frontShare === 1 && this.assists.caster > 0 && closing > 0 ? FWD_RETURN_DAMPING * yaw : 0;
    const caster = this.assists.caster * (1 - fwdGasCut) * (1 - closing);
    const slushKeys = slush && input.keySteer && this.forwardSpeed > 4;
    const snowKeys = slushKeys && input.handbrake <= 0.1;
    const precision = snowKeys ? 0.35 * Math.min(1, Math.max(0, (v - 11) / 17)) * (1 - slideShare) : 0;
    const steer = input.steer * (1 - precision * (1 - input.steer ** 2));
    const driverAngle = steer * lock + (frontTravel * caster * slideShare - returnDamping) * (1 - Math.abs(input.steer));
    let target = driverAngle;
    // A short tap can leave a rear-driven car rotating under power. Dampen only
    // excess yaw, yielding to deliberate lock and handbrake turns.
    const damping = p.steer.keyYawDamping;
    let keyDamping = 0;
    if (damping && input.keySteer && p.frontShare === 0 && this.forwardSpeed > 4 && input.handbrake <= 0.1) {
      // Keep short taps precise. Ease off smoothly from 7° to 13° of body slip
      // so the yaw damper and caster together don't snap a drift straight.
      const t = Math.min(1, Math.max(0, (Math.abs(beta) * 180 / Math.PI - 7) / 6));
      const slide = t * t * (3 - 2 * t);
      keyDamping = (damping.grip + (damping.slide - damping.grip) * slide) * (1 - input.steer ** 2);
    }
    const rearKeys = this.assists.schoolSpin === 'late' && input.keySteer && p.frontShare === 0 && this.forwardSpeed > 4;
    if (snowKeys) {
      // Fade the short-tap damper out as caster takes over.
      keyDamping = Math.max(keyDamping, 0.55 * (1 - input.steer ** 2)) * (1 - slideShare);
    }
    // Keep the normal RWD tap response. Only help catch deep slides (15–25°),
    // yielding to held steering and leaving handbrake initiation alone.
    if (rearKeys && input.handbrake <= 0.1) {
      const deepSlide = Math.min(1, Math.max(0, (Math.abs(beta) * 180 / Math.PI - 15) / 10));
      keyDamping = Math.max(keyDamping, 0.30 * deepSlide * (1 - input.steer ** 2));
    }
    const yawDamping = Math.max(this.assists.steerAssist, keyDamping);
    if (this.assists.steerAssist > 0 && v > 4) {
      // Point the front wheels in the direction of travel while the driver steers: helps in a slide. With the hands
      // loose the caster already does.
      // Only the slide beyond normal cornering slip (~5° at the grip limit), or it steers out of every corner.
      const slide = Math.sign(beta) * Math.max(0, Math.abs(beta) - BETA_GRIP);
      target += clamp(slide, 0.3) * Math.abs(input.steer) * this.assists.steerAssist;
    }
    if (yawDamping > 0 && v > 4) {
      // Yaw damper: counter-steers when the car rotates faster than the driver steers (or grip allows), but fades out as
      // the tail swings past straight behind (±0.03 rad). Without that it kept counter-steering a slide that was already
      // over and threw the car into one the other way.
      const mu = this.surfaceGrip(wheels[0]!.surface);
      const wanted = clamp((this.forwardSpeed * Math.tan(driverAngle)) / p.wheelbase, (mu * G) / v);
      const excess = yaw - wanted;
      const tailOut = -beta * Math.sign(yaw);
      const fade = Math.max(0, Math.min(1, (tailOut + 0.03) / 0.06));
      if (excess * yaw > 0) target -= clamp(excess * 0.3, 0.35) * fade * yawDamping;
    }
    if (rearKeys) target = clamp(target, p.steer.maxAngle);
    // Towards the direction of travel the caster pulls the wheels along, so they turn at the centring rate: back to
    // straight on a straight, and all the way into a countersteer in a slide.
    const rateBase = (target - this.steerAngle) * (beta - this.steerAngle) > 0 ? p.steer.centerRate : p.steer.rate;
    const rate = rateBase / (1 + v / 30);
    const dS = target - this.steerAngle;
    this.steerAngle += Math.max(-rate * dt, Math.min(rate * dt, dS));

    // Ackermann
    const tanD = Math.tan(this.steerAngle);
    const L = p.wheelbase;
    const T = p.trackFront;
    const innerOffset = L - (T / 2) * Math.abs(tanD);
    const outerOffset = L + (T / 2) * Math.abs(tanD);
    for (let i = 0; i < wheels.length; i++) {
      const def = p.wheels[i]!;
      const w = wheels[i]!;
      if (!def.front) {
        w.steer = 0;
        continue;
      }
      const inner = def.left === this.steerAngle > 0;
      const ang = Math.atan2(L * Math.abs(tanD), inner ? innerOffset : outerOffset) * Math.sign(this.steerAngle);
      w.steer = ang + (def.left ? 1 : -1) * w.damage * 0.1;
    }

    // --- Suspension: geometry and forces ---------------------------------------
    const s = p.susp;
    const comp: number[] = [];
    const vComp: number[] = [];
    for (let i = 0; i < wheels.length; i++) {
      const def = p.wheels[i]!;
      const w = wheels[i]!;
      _local.set(...def.mount).applyQuaternion(this.quat);
      w.mountW.copy(this.pos).add(_local);

      let t = w.mountW.y - this.world.groundAt(w.mountW.x, w.mountW.z);
      if (_up.y > 0.15) {
        // Along the car's down axis to the ground, by secant steps from the vertical gap at t = 0: they follow the
        // ground's slope. Steps that took the ground as level fell short where a tilted car leans over a bank, so a
        // wheel hanging half a metre above it read as compressed half a metre into it and threw the car.
        let t0 = 0;
        let f0 = t;
        t = f0 / Math.max(0.5, _up.y);
        for (let k = 0; k < 4; k++) {
          _tmp.copy(w.mountW).addScaledVector(_up, -t);
          const f = _tmp.y - this.world.groundAt(_tmp.x, _tmp.z);
          if (Math.abs(f) < 1e-4) break;
          const df = f - f0;
          const next = Math.abs(df) > 1e-6 ? t - (f * (t - t0)) / df : t + f / Math.max(0.5, _up.y);
          t0 = t;
          f0 = f;
          t = Math.min(t + 1, Math.max(t - 1, next));
        }
      } else {
        t = 99;
      }
      const len = t - R;
      let reach = s.maxLen;
      if (w.previousStroke !== undefined) {
        // With no road support, the spring extends against rebound damping.
        // Solve k*x + rebound*(x - previous)/dt = 0 for the remaining compression.
        const k = def.front ? s.kFront : s.kRear;
        const freeStroke = w.previousStroke / (1 + dt * k / s.rebound);
        reach = Math.min(reach, s.freeLen - freeStroke);
      }
      w.contact = len <= reach;
      const length = Math.min(len, reach);
      const stroke = s.freeLen - length;
      w.length = Math.max(s.minLen, length);
      comp.push(stroke);
      // Measure damper motion from the previous wheel position, even on touchdown.
      const rate = (stroke - (w.previousStroke ?? stroke)) / dt;
      w.previousStroke = stroke;
      vComp.push(Math.max(-3, Math.min(5, rate)));
    }

    const normalForce: number[] = [];
    for (let i = 0; i < wheels.length; i++) {
      const def = p.wheels[i]!;
      const w = wheels[i]!;
      if (!w.contact) {
        normalForce.push(0);
        continue;
      }
      const k = def.front ? s.kFront : s.kRear;
      const travel = s.freeLen - s.minLen;
      const x = comp[i]!;
      let F = k * Math.min(x, travel) + s.bumpStopK * Math.max(0, x - travel);
      const vc = vComp[i]!;
      F += (vc > 0 ? s.bump : s.rebound) * vc;
      // Progressive stop over the last part of the travel. Add compression
      // damping before bottoming so less energy is stored for the rebound.
      const zone = 0.09;
      const stop = Math.max(0, Math.min(1, (x - travel + zone) / zone));
      F += 0.5 * (s.bumpStopK - k) * zone * stop * stop;
      // Above 1 m/s, blend in extra resistance over the first 12 cm.
      // Scale the high-speed slope with mass and cap the extra force at sharp edges.
      const extra = Math.max(0, 5 * p.mass - s.bump) * Math.max(0, vc - 1);
      F += Math.min(9 * p.mass, extra) * Math.min(1, x / 0.12);
      // Anti-roll bar between left and right on the same axle
      const other = i ^ 1;
      const arb = def.front ? s.arbFront : s.arbRear;
      F += arb * (x - comp[other]!);
      F = Math.max(0, F);
      normalForce.push(F);
      this.addForceAt(_force.copy(_up).multiplyScalar(F), w.mountW);
    }

    // --- Drivetrain ------------------------------------------------------------
    const driven: number[] = [];
    p.wheels.forEach((def, i) => {
      if (p.frontShare > 0 && def.front) driven.push(i);
      if (p.frontShare < 1 && !def.front) driven.push(i);
    });
    let shaftOmega = 0;
    for (const i of driven) shaftOmega += wheels[i]!.omega;
    shaftOmega /= Math.max(1, driven.length);

    const frontKeys = p.frontShare === 1 && this.assists.spinLimit > 0 && !this.assists.tc && !reversing;
    const handbraking = input.handbrake > 0.1;
    this.handbrakeTime = handbraking ? this.handbrakeTime + dt : 0;
    const softPull = slushKeys || (this.world.packedSnow && input.keySteer && this.forwardSpeed > 4);
    const pull = softPull ? 0.4 + 0.6 * Math.min(1, Math.max(0, (this.handbrakeTime - 0.25) / 0.25)) : 1;
    this.appliedHandbrake = input.handbrake * pull;
    // Keep second through a handbrake turn, including the gap between the brake and handbrake.
    if (!frontKeys || !dtn.autoShift || dtn.gear !== 2) this.holdSecondTime = 0;
    else if (handbraking) this.holdSecondTime = 2.4;
    else this.holdSecondTime = Math.max(brakePedal > 0.1 ? 0.45 : 0, this.holdSecondTime - dt);

    const cornerKeys = frontKeys && input.keySteer && !handbraking && !input.neutral && this.holdSecondTime === 0;
    if (!cornerKeys) this.keyLift = 0;

    // Traction control: limit the throttle when the driven wheels' combined slip (longitudinal + lateral) reaches peak grip,
    // otherwise wheelspin eats up the lateral grip and the rear steps out. The cut comes at once and lets go over a tenth of
    // a second, as the ABS's does: let go at once, a strong rear-driven car's full torque spins the wheels within one step
    // at walking pace, the next step cuts it, and the car stands still with its first gear pulsing.
    const late = this.assists.schoolSpin === 'late' && p.frontShare === 0 && this.assists.spinLimit > 0 && !this.assists.tc;
    // Sample the road under the car once, so crossing a surface boundary cannot change the launch.
    const roadRpm = this.speed / p.wheelRadius * dtn.totalRatio(1) * 60 / (2 * Math.PI);
    const canLaunch = this.assists.spinLimit > 0 && !this.assists.tc && dtn.gear === 1 &&
      !input.neutral && !handbraking && brakePedal === 0 && gas > 0;
    if (!canLaunch) this.keyLaunchRpm = undefined;
    else if (this.keyLaunchRpm === undefined && this.speed < 0.25) {
      this.launchTime = 0;
      this.keyLaunchRpm = p.engine.launchRpm;
      if (this.launchControl && this.keyLaunchTune) {
        const surface = this.world.surfaceAt(this.pos.x, this.pos.z);
        const road = surface === 'snowbank' ? 'snow' : surface === 'mud' || surface === 'water' ? 'gravel' : surface;
        this.keyLaunchRpm = this.keyLaunchTune[road] ?? p.engine.launchRpm;
      }
    }
    // Use road speed so spinning wheels cannot end the launch early.
    if (this.keyLaunchRpm !== undefined && roadRpm >= Math.max(this.keyLaunchRpm, p.engine.launchRpm)) {
      this.keyLaunchRpm = undefined;
    }
    const launchRpm = this.keyLaunchRpm;
    let clutchFactor = 1;
    if (!late) this.lastSlip = this.slipGrowth = this.spinCut = 0;
    if (this.assists.tc && v > 1) {
      let worst = 0;
      for (const i of driven) {
        const w = wheels[i]!;
        const sp = this.tyreSurface(w.surface);
        const sx = w.kappa / sp.peakSlipRatio;
        if (sx > 0.3) worst = Math.max(worst, Math.hypot(sx, w.tanAlpha / sp.peakTanSlipAngle) - 0.95);
      }
      this.tcFactor = Math.min(Math.max(0.1, 1 - worst * 2), this.tcFactor + dt * TC_RELEASE);
      gas *= this.tcFactor;
    } else {
      this.tcFactor = 1;
      if (late) {
        // A sideways car can have almost zero forward speed. Use both
        // components here, independently of the low-speed steering cutoff.
        const groundSpeed = Math.hypot(this.forwardSpeed, this.lateralSpeed);
        const angle = Math.atan2(Math.abs(this.lateralSpeed), Math.abs(this.forwardSpeed)) * 180 / Math.PI;
        if (groundSpeed <= 4 || reversing || handbraking || input.neutral) {
          this.lastSlip = this.slipGrowth = this.spinCut = 0;
        } else {
          const growth = this.lastSlip > 0 && dt > 0 ? (angle - this.lastSlip) / dt : 0;
          this.slipGrowth += (growth - this.slipGrowth) * Math.min(1, dt / 0.05);
          this.lastSlip = angle;
          const predicted = angle + 0.5 * Math.max(0, this.slipGrowth);
          const risk = Math.max(0, Math.min(1, (predicted - 40) / 10, (angle - 25) / 5));
          // Return power more slowly while the car is still rotating.
          // Fade the cap out completely by 25° or walking speed.
          const release = 0.18 + 0.22 * Math.min(1, Math.abs(yaw));
          const target = this.slipGrowth < -5 ? 0 : 0.85 * risk;
          this.spinCut += (target - this.spinCut) * Math.min(1, dt / (target > this.spinCut ? 0.04 : release));
          const fade = Math.max(0, Math.min(1, (angle - 25) / 10, (groundSpeed - 4) / 3));
          this.spinCut = Math.min(this.spinCut, 0.85 * fade);
        }
        gas = Math.min(gas, 1 - this.spinCut);
      }
      if (this.assists.spinLimit > 0 && (!late || launchRpm !== undefined)) {
        // Also standing still: stuck on soft ground, a key's full throttle spins the wheels and digs nothing. A wheel that
        // carries little, hanging over a ditch, is left out: its spin would take the throttle the loaded wheels climb with.
        const spins = driven
          .filter((i) => wheels[i]!.fz >= (LIGHT_WHEEL * p.mass * G) / 4)
          .map((i) => {
            const w = wheels[i]!;
            return w.kappa / TYRE_SURFACES[p.tyre][w.surface].peakSlipRatio;
          });
        // In a hairpin a front-driven car's inner wheel slips past the limit while the outer one, which carries the weight,
        // barely does. Going by the inner wheel left a tenth of the throttle, so there the wheel that spins least decides.
        const spin = !spins.length ? 0 : p.frontShare === 1 ? Math.min(...spins) : Math.max(...spins);
        if (cornerKeys) {
          // Smooth the response to tyre slip. Keep the driver's pedal for the automatic.
          const lift = spins.length === 2 ? cornerLift(input.steer, v, beta, spin) * (p.keyCornerLift ?? 0) : 0;
          this.keyLift += (lift - this.keyLift) * Math.min(1, dt / 0.05);
        }
        let factor = 1 - this.keyLift;
        if (spin > this.assists.spinLimit) {
          const floor = frontKeys && !handbraking && !input.neutral
            ? slideThrottleFloor(beta, p.tyre, this.world.weather, wheels[0]!.surface, wheels[1]!.surface)
            : 0;
          factor = Math.min(factor, Math.max(0.1, floor, 1 - (spin - this.assists.spinLimit)));
        }
        if (launchRpm !== undefined) {
          const requested = Math.min(driverThrottle * (1 - this.keyLift), 1 - this.spinCut);
          const limited = gas * factor;
          const normal = late ? gas : limited;
          if (this.launchControl) {
            // Meter wheel torque with the clutch, then hand the spin cut back to the pedal.
            const blend = Math.min(1, Math.max(0, (roadRpm - p.engine.clutchLockRpm) / Math.max(1, launchRpm - p.engine.clutchLockRpm)));
            gas = requested + blend * (normal - requested);
            const target = limited + blend * (normal - limited);
            clutchFactor = gas > 0 ? target / gas : 1;
          } else {
            // Release over 0.4 s regardless of slip. After 0.6 s ease the usual key assist back in.
            this.launchTime += dt;
            clutchFactor = Math.min(1, this.launchTime / 0.4);
            const blend = Math.min(1, Math.max(0, (this.launchTime - 0.6) / 0.3));
            gas = requested + blend * (normal - requested);
          }
        } else gas *= factor;
      }
    }
    this.tcActive = this.tcFactor < 1;
    this.assistedThrottle = gas;

    // The handbrake locks the rear wheels; with driven rear wheels the driver declutches, otherwise the engine drags the speed down and the gearbox shifts down to first.
    const declutch = !!input.neutral || (p.frontShare < 1 && handbraking);
    const airborne = driven.every((i) => !wheels[i]!.contact);
    // A tight turn often starts with braking below the box's normal downshift speed.
    // Bridge the move from brake to handbrake, but give first back at walking pace.
    const holdSecond = this.holdSecondTime > 0 && this.speed > 3;
    const launchThrottle = frontKeys ? input.throttle : gas;
    const higherLaunch = frontKeys && dtn.gear === 1 && !input.neutral;
    // Fade the added clutch slip before the automatic returns to normal shifting.
    const extraSecondRpm = holdSecond
      ? 1000 * Math.min(1, this.holdSecondTime / 0.6)
      : 0;
    const shaftTorque = dtn.update(dt, gas, shaftOmega, input.throttle, declutch, this.forwardSpeed / p.wheelRadius, airborne, {
      launchThrottle, holdSecond, higherLaunch, extraSecondRpm, clutchFactor,
      launchRpm,
      preSpool: this.launchControl && this.assists.spinLimit > 0 && !!input.neutral && this.speed < 1,
    });
    const iRef = p.engine.inertia * dtn.ratio * dtn.ratio * dtn.engage * dtn.engage;

    const axleTorque = [0, 0, 0, 0];
    // Four-wheel drive: the centre diff locks against the spinning axle, so a wheel in the air doesn't take everything.
    const [frontT, rearT] = p.centerDiff
      ? splitDiff(shaftTorque, (wheels[0]!.omega + wheels[1]!.omega) / 2, (wheels[2]!.omega + wheels[3]!.omega) / 2, p.centerDiff, p.frontShare)
      : [shaftTorque * p.frontShare, shaftTorque * (1 - p.frontShare)];
    if (p.frontShare > 0) {
      const [l, r] = splitDiff(frontT, wheels[0]!.omega, wheels[1]!.omega, p.diff);
      axleTorque[0] = l;
      axleTorque[1] = r;
    }
    if (p.frontShare < 1) {
      const [l, r] = splitDiff(rearT, wheels[2]!.omega, wheels[3]!.omega, p.rearDiff ?? p.diff);
      axleTorque[2] = l;
      axleTorque[3] = r;
    }

    // --- Tyres and wheels ------------------------------------------------------
    const out: TyreOut = { fx: 0, fy: 0, usage: 0 };
    this.absActive = false;
    const fade = brakeFade(this.brakeTemp, p.brake.fadeTemp);
    let brakeHeat = 0;
    for (let i = 0; i < wheels.length; i++) {
      const def = p.wheels[i]!;
      const w = wheels[i]!;
      const fz = normalForce[i]!;
      const isDriven = driven.includes(i);
      let Iw = p.wheelInertia + (isDriven ? iRef / driven.length : 0);

      const foot = brakePedal * p.brake.total * fade * (def.front ? p.brake.bias / 2 : (1 - p.brake.bias) / 2);
      let brake = foot;
      if (!def.front) brake += this.appliedHandbrake * p.brake.handbrake / 2;
      // The handbrake is meant to lock the rear wheels, so it turns the ABS off there but not on the front: braking into a
      // handbrake turn would otherwise lock the front wheels, which then steer nothing, and an automatic gearbox would
      // read them as standing still and shift down to first, where the engine holds them sliding for a second more.
      if (this.assists.abs && brakePedal > 0 && v > 3 && (input.handbrake < 0.1 || def.front)) {
        const peak = TYRE_SURFACES[p.tyre][w.surface].peakSlipRatio;
        if (w.kappa < -peak * 1.25) {
          w.absFactor = Math.max(0.05, w.absFactor - dt * 25);
          this.absActive = true;
        } else {
          w.absFactor = Math.min(1, w.absFactor + dt * 12);
        }
        brake *= w.absFactor;
      } else {
        w.absFactor = 1;
      }
      // The power the foot brake turns into heat; the handbrake has its own drums.
      brakeHeat += foot * w.absFactor * Math.abs(w.omega);

      if (!w.contact) {
        // Wheel in the air: only drive, brake and a little bearing friction.
        const resist = brake + BEARING_FRICTION;
        let om = w.omega + (dt * axleTorque[i]!) / Iw;
        const dec = (dt * resist) / Iw;
        om = Math.abs(om) <= dec ? 0 : om - Math.sign(om) * dec;
        w.omega = om;
        w.spin += om * dt;
        w.fz = 0;
        w.plough = 0;
        w.fx = 0;
        w.fy = 0;
        w.kappa = 0;
        w.tanAlpha = 0;
        w.usage = 0;
        w.tyreForceW.set(0, 0, 0);
        continue;
      }

      // Contact point and ground plane
      w.contactW.copy(w.mountW).addScaledVector(_up, -(w.length + R));
      const surf = this.world.surfaceAt(w.contactW.x, w.contactW.z);
      w.surface = surf;
      this.world.normalAt(w.contactW.x, w.contactW.z, _n);
      // The wheel's direction projected onto the ground plane
      const sa = w.steer;
      _fw.copy(_fwd).multiplyScalar(Math.cos(sa)).addScaledVector(_left, Math.sin(sa));
      _fw.addScaledVector(_n, -_fw.dot(_n)).normalize();
      _lw.crossVectors(_n, _fw);

      _r.copy(w.contactW).sub(this.pos);
      this.pointVelocity(_r, _vP);
      const vx = _vP.dot(_fw);
      const vy = _vP.dot(_lw);
      const den = Math.max(Math.abs(vx), V_MIN);
      const roadSlush = surf === 'snow' && this.slushPhysics;
      const packed = this.packedRoad(surf);
      const sp = this.tyreSurface(surf);
      const mu = this.surfaceGrip(surf) * (1 - 0.15 * w.damage);
      const tanA = vy / den;

      // Apply the same longitudinal forces to the wheel and the body.
      const brakeGrip = packed && input.handbrake < 0.1 && !reversing && vx > 0
        ? (1 + 0.12 * brakePedal) * (roadSlush ? 1 + 0.20 * brakePedal : 1) : 1;
      const driveGrip = roadSlush && isDriven && !reversing && brakePedal === 0 && !handbraking ? 1.10 : 1;
      const fxAt = (om: number) => {
        const kappa = (om * R - vx) / den;
        const fx = tyreForce(kappa, tanA, fz, sp, mu, den, out).fx;
        return fx < 0 ? fx * brakeGrip : fx * driveGrip;
      };
      const om0 = w.omega;
      const fx0 = fxAt(om0);
      // The step must be short: over 0.5 rad/s a stiff tyre at low speed reaches its peak, the slope comes out too small, and a free wheel flips back and forth every step.
      const kSlope = Math.max(0, (fxAt(om0 + 0.02) - fx0) / 0.02);
      let om = om0 + (dt * (axleTorque[i]! - R * fx0)) / (Iw + dt * R * kSlope);
      // Rolling resistance is a force on the car (below), not a brake on the wheel: a brake holds a free-rolling front wheel
      // locked at low speed on soft ground, and the locked tyre then drags more than the driven wheels can pull.
      const resist = brake + BEARING_FRICTION;
      const dec = (dt * resist) / Iw;
      om = Math.abs(om) <= dec ? 0 : om - Math.sign(om) * dec;
      w.omega = om;
      w.spin += om * dt;

      const kappa = (om * R - vx) / den;
      tyreForce(kappa, tanA, fz, sp, mu, den, out);
      out.fx *= out.fx < 0 ? brakeGrip : driveGrip;
      let fy = out.fy;
      if (packed && def.front) fy *= 1.05;
      if (roadSlush && !def.front) fy *= 1.075;
      const maxFy = ((fz / G) * Math.abs(vy)) / dt * 0.5;
      if (Math.abs(fy) > maxFy) fy = Math.sign(fy) * maxFy;
      w.fx = out.fx;
      w.fy = fy;
      w.fz = fz;
      w.kappa = kappa;
      w.tanAlpha = tanA;
      w.usage = out.usage;

      w.tyreForceW.copy(_fw).multiplyScalar(out.fx).addScaledVector(_lw, fy);
      this.addForceAt(w.tyreForceW, w.contactW);
      // Fades out below 1 m/s so the force doesn't flip sign at a standstill.
      _fw.multiplyScalar(-sp.rolling * fz * clamp(vx, 1));
      this.addForceAt(_fw, w.contactW);
      const pen = this.world.bankWall(w.contactW.x, w.contactW.z, _bn);
      w.plough = 0;
      let hard = 0;
      // The soft lip gives way to the tyre up to 10 cm beyond the road edge.
      // Keep the hard core and the outer boundary at their original positions.
      const softDepth = Math.max(0, this.world.packedSnow ? pen - BANK_SOFT_LIP : pen);
      if (softDepth > 0) {
        const vIn = Math.max(0, -_vP.dot(_bn));
        hard = Math.min(1, Math.max(0, (pen - BANK_HARD_AT) / BANK_HARD_RAMP)) * Math.min(BANK_HARD_STRENGTH, BANK_HARD_DAMPING * vIn);
        // Absorb inward motion without storing much energy to kick the car back across the road.
        const soft = this.world.packedSnow
          ? Math.min(3000, 2400 * vIn) * Math.min(1, softDepth / 0.25) + Math.min(150, 500 * softDepth)
          : Math.min(BANK_STRENGTH, BANK_STIFFNESS * pen + BANK_DAMPING * vIn);
        const f = soft + hard;
        // At the height of the centre of mass: the bank meets the body's side, and a push at ground level would trip the car over it.
        this.addForceAt(_bf.copy(_bn).multiplyScalar(f), _bp.copy(w.contactW).setY(this.pos.y));
        _vP.addScaledVector(_bn, -_vP.dot(_bn));
        _vP.y = 0;
        const vt = _vP.length();
        if (vt > 1e-3) this.force.addScaledVector(_vP, (-BANK_FRICTION * f * Math.min(1, vt)) / vt);
        // From the car's own speed along the ground, at its centre of mass, so it slows the car without turning it.
        _vP.copy(this.vel).y = 0;
        const v = _vP.length();
        if (v > 1e-3) {
          // Loose powder offers little drag. Reach the original 1.5 multiplier
          // smoothly at the hard core, without changing lateral support or damage.
          const t = Math.min(1, softDepth / (BANK_HARD_AT - BANK_SOFT_LIP));
          const bite = 0.2 + 1.3 * t * t * (3 - 2 * t);
          const ploughDepth = Math.min(this.world.packedSnow ? softDepth * bite : pen, BANK_PLOUGH_DEPTH);
          w.plough = ploughDepth * fz * (BANK_PLOUGH_Q * v * v + BANK_PLOUGH_V * v + BANK_PLOUGH_C * Math.min(1, v));
          this.force.addScaledVector(_vP, -w.plough / v);
        }
      }
      // Damage in even portions of the hard snow's push, at the body's side where the bank meets it; packed snow gives, so
      // only BANK_HIT_SHARE of it dents. A wheel back out of the hard half forgets what was left.
      w.bankHit = hard ? w.bankHit + hard * dt : 0;
      if (w.bankHit >= BANK_HIT) {
        const local = _bp.copy(w.contactW).setY(this.pos.y).sub(this.pos).applyQuaternion(this.quatInv).clone();
        const impulse = w.bankHit * BANK_HIT_SHARE;
        this.damageEvents.push({ local, normal: _bn.clone().applyQuaternion(this.quatInv), impulse, kind: 'object' });
        this.registerDamage(local, impulse, 'object');
        w.bankHit = 0;
      }
      if (sp.sink) {
        // The wheel ploughs through snow: resistance to the car's speed along the ground. It acts on the centre of mass, not
        // at the wheel: a hard ploughed bank slows the car without turning it, so a car that clips one slides along it.
        _vP.copy(this.vel).addScaledVector(_n, -this.vel.dot(_n)).multiplyScalar(-sp.sink * fz);
        this.force.add(_vP);
      }
    }

    // --- Brake heat -------------------------------------------------------------
    // Heat capacity follows the brakes' size (and so the car's weight); airflow cools them, so they keep their heat at standstill.
    const cool = p.brake.cooling * (0.004 + 0.0012 * v) * (this.brakeTemp - BRAKE_AMBIENT);
    this.brakeTemp += dt * (brakeHeat / (p.brake.total * BRAKE_HEAT_CAPACITY * p.brake.capacity) - cool);

    // --- Aerodynamic drag, gravity, integration --------------------------------
    const vl = this.speed;
    if (vl > 0.01) this.force.addScaledVector(this.vel, -0.5 * p.aero.rho * p.aero.cdA * vl);
    // A wing's downforce: from the air along the car, down in the car's own frame, over the rear axle.
    if (p.aero.rearClA && !this.wingLost && this.forwardSpeed > 0) {
      _local.set(0, 0, 0);
      let rear = 0;
      p.wheels.forEach((def, i) => {
        if (def.front) return;
        _local.add(wheels[i]!.mountW);
        rear++;
      });
      this.addForceAt(_force.copy(_up).multiplyScalar(-0.5 * p.aero.rho * p.aero.rearClA * this.forwardSpeed ** 2), _local.divideScalar(rear));
    }
    this.force.y -= p.mass * G;

    // Gyroscopic contribution
    _tmp.copy(this.angVel).applyQuaternion(this.quatInv);
    const [ix, iy, iz] = p.inertia;
    _tmp2.set(ix * _tmp.x, iy * _tmp.y, iz * _tmp.z);
    _tmp.cross(_tmp2).applyQuaternion(this.quat);
    this.torque.sub(_tmp);

    this.vel.addScaledVector(this.force, dt / p.mass);
    this.invInertiaWorld(this.torque, _tmp);
    this.angVel.addScaledVector(_tmp, dt);
    // Angular velocity damping against numerical noise
    this.angVel.multiplyScalar(1 - 0.02 * dt);

    this.pos.addScaledVector(this.vel, dt);
    const wq = new Quaternion(this.angVel.x * dt * 0.5, this.angVel.y * dt * 0.5, this.angVel.z * dt * 0.5, 0);
    wq.multiply(this.quat);
    this.quat.set(this.quat.x + wq.x, this.quat.y + wq.y, this.quat.z + wq.z, this.quat.w + wq.w).normalize();
    this.quatInv.copy(this.quat).invert();

    collide(this, this.world, dt);

    // g-forces (low-pass)
    _tmp.copy(this.vel).sub(this.lastVel).multiplyScalar(1 / (dt * G));
    this.lastVel.copy(this.vel);
    _fwd.set(0, 0, 1).applyQuaternion(this.quat);
    _left.set(1, 0, 0).applyQuaternion(this.quat);
    const a = Math.min(1, dt * 8);
    this.gLong += (_tmp.dot(_fwd) - this.gLong) * a;
    this.gLat += (_tmp.dot(_left) - this.gLat) * a;

    this.updateWheelGeometry();
  }
}

function clamp(x: number, limit: number) {
  return Math.max(-limit, Math.min(limit, x));
}
