import { slushGripFactor } from './physics/slush';
import type { Car, Input } from './physics/car';

/**
 * `?log` on the dev server (npm run dev): a test drive's inputs and what the car and its tyres did, 40 times a second,
 * written by the dev server to drive-logs/<start time>.ndjson. The first line says which car, parts, tyres, stage and
 * weather and names the columns; every line after it is a batch of rows. For reading back how a change drives.
 */
const COLUMNS = [
  't', // s since the log started
  'steer', // -1..1, positive = left
  'throttle',
  'brake',
  'handbrake',
  'steerAngle', // the front wheels' angle, rad
  'beta', // slide angle, rad: the velocity's angle from the nose, positive = moving to the left of it
  'yawRate', // rad/s, positive = turning left
  'speed', // forward, m/s
  'gear',
  'rpm',
  'x',
  'z',
  's', // distance along the stage, m
  'caster', // the loose-hands caster in use (0 with a pad or wheel)
  'spinLimit', // the throttle key's spin limit (0 with a pedal or trigger)
  // Per wheel, front left, front right, rear left, rear right:
  'tanAlpha', // tan(slip angle)
  'kappa', // slip ratio
  'fz', // load, N
  'surface',
  'assistedThrottle',
] as const;

const PER_WHEEL = new Set(['tanAlpha', 'kappa', 'fz', 'surface']);
const STEPS_PER_ROW = 6;
const ROWS_PER_POST = 40;

interface DriveLogHeader {
  car: string;
  tyre: string;
  frontShare: number;
  mass: number;
  upgrades: Record<string, number> | null;
  stage: string;
  weather: string;
  keyboardPreset?: 'rwd-snow-v1' | 'rwd-dry-gravel-light' | 'rwd-wet-gravel-A';
  slushVariant?: 'common-F';
}

class DriveLog {
  private step = 0;
  private rows: (number | string)[][] = [];
  private readonly file = `${new Date().toISOString().replace(/[:.]/g, '-')}.ndjson`;

  private readonly logSlush: boolean;
  private readonly logPreset: boolean;

  constructor(header: DriveLogHeader) {
    this.logSlush = !!header.slushVariant;
    this.logPreset = !!header.keyboardPreset;
    const columns = COLUMNS.flatMap((c) => (PER_WHEEL.has(c) ? ['FL', 'FR', 'RL', 'RR'].map((w) => `${c}${w}`) : [c]));
    if (this.logPreset) columns.push('steeringProfile', 'steerKey', 'softKeyThrottle', 'schoolSpin');
    if (this.logSlush) columns.push('slushGripFactor', 'slushThrottleCap', 'throttleBeforeSen2');
    this.post({ ...header, started: new Date().toISOString(), commit: import.meta.env.VITE_COMMIT, stepsPerRow: STEPS_PER_ROW, columns });
    addEventListener('pagehide', () => this.flush(true));
  }

  /** After each physics step. */
  record(dt: number, car: Car, input: Input, s: number, steerKey?: number, softThrottle = false, profile = 'stock') {
    if (++this.step % STEPS_PER_ROW !== 0) return;
    const w = car.wheels;
    this.rows.push([
      this.step * dt, input.steer, input.throttle, input.brake, input.handbrake ?? 0, car.steerAngle,
      Math.atan2(car.lateralSpeed, Math.abs(car.forwardSpeed)), car.angVel.y, car.forwardSpeed, car.drivetrain.gear,
      car.drivetrain.rpm, car.pos.x, car.pos.z, s, car.assists.caster, car.assists.spinLimit,
      ...w.map((x) => x.tanAlpha), ...w.map((x) => x.kappa), ...w.map((x) => x.fz), ...w.map((x) => x.surface),
      car.assistedThrottle,
      ...(this.logPreset ? [profile, steerKey ?? 0, Number(softThrottle),
        car.assists.spinLimit > 0 && !car.assists.tc ? 'late-v2' : 'off'] : []),
      ...(this.logSlush ? [slushGripFactor, car.slush?.cap ?? 1, Math.min(input.throttle, car.slush?.cap ?? 1)] : []),
    ].map((v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)));
    if (this.rows.length >= ROWS_PER_POST) this.flush(false);
  }

  private flush(leaving: boolean) {
    if (!this.rows.length) return;
    const rows = this.rows;
    this.rows = [];
    if (leaving) navigator.sendBeacon(this.url, JSON.stringify(rows) + '\n');
    else this.post(rows);
  }

  private get url() {
    return `/__drive-log?file=${this.file}`;
  }

  private post(line: unknown) {
    void fetch(this.url, { method: 'POST', body: JSON.stringify(line) + '\n' }).catch(() => {});
  }
}

/** The log for this page, or null outside the dev server or when the tab never had `?log`. */
export function driveLog(header: DriveLogHeader): DriveLog | null {
  return import.meta.env.DEV && sessionStorage.getItem('driveLog') ? new DriveLog(header) : null;
}

// The menus' links drop the query, so a tab that had `?log` keeps logging until it is closed.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('log')) sessionStorage.setItem('driveLog', '1');
