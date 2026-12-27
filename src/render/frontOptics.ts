import type { Node } from 'three/webgpu';
import { abs, fwidth, length, max, mix, select, smoothstep, uniform, vec2 } from 'three/tsl';
import { LAMP_BROKEN } from '../physics/car';
import type { CarModel } from '../physics/params';

type Body = CarModel['body'];
type Layout = {
  // Centre and spread of the small position lamp, in the assembled body's rest frame (m).
  position: [number, number, number, number];
  // Compensate for the cover and deeply recessed position bulbs.
  gain?: number;
  positionInBumper?: boolean;
  // H4 changes filament in the same bowl. Separate dipped lamps stay on at high beam.
  h4?: [centreY: number, halfHeight: number];
  // Boundary between bowls in x (z on the swept hatch lamps).
  split?: number;
};

const kvarn: Layout = { position: [0.735, 0.194, 0.066, 0.068], h4: [0.145, 0.101] };
const layouts: Record<Body, Layout> = {
  kvarn240: kvarn,
  kvarn240Turbo: kvarn,
  ljung1600: { position: [0.617, 0.061, 0.057, 0.042], h4: [0.106, 0.087], split: 0.49 },
  corbeauGt: { position: [0.634, 0.108, 0.065, 0.047], h4: [0.119, 0.05] },
  nami16: { position: [0.408, 0.083, 0.052, 0.033], positionInBumper: true, h4: [0.284, 0.075] },
  kaze18r: { position: [0.735, -0.098, 0.054, 0.031], positionInBumper: true, split: 0.525 },
  bayern3: { position: [0.6, 0.167, 0.042, 0.032], split: 0.512 },
  henryTurbo4x4: { position: [0.578, 0.022, 0.059, 0.041], gain: 2.8, h4: [0.04, 0.053], split: 0.415 },
  hoshi4wd: { position: [0.611, 0.128, 0.046, 0.038], split: 0.53 },
  soraTurbo: { position: [0.744, 0.138, 0.062, 0.061], h4: [0.14, 0.053] },
  arashiTurbo: { position: [0.593, 0.112, 0.059, 0.046], h4: [0.127, 0.052] },
  volpeTurbo: { position: [0.46, 0.096, 0.047, 0.035], split: 0.538 },
  brenner5t: { position: [0.646, 0.113, 0.06, 0.045], h4: [0.137, 0.067], split: 0.502 },
  // Sora II has outboard dipped beams. The position bulb location is provisional.
  soraRally: { position: [0.672, 0.103, 0.032, 0.025], split: 0.607 },
  henryHatch: { position: [0.62, 0.19, 0.041, 0.032], gain: 2.2, split: 1.775 },
  corbeauRally: { position: [0.661, 0.222, 0.047, 0.036], gain: 3, split: 0.58 },
};

export function frontFeeds() {
  return { position: uniform(0), dipped: uniform(0), high: uniform(0), bumper: uniform(0) };
}
type Feeds = ReturnType<typeof frontFeeds>;

export function headlampGlow(body: Body, point: Node<'vec3'>, { dipped, high }: Feeds) {
  const { h4, split } = layouts[body];
  let main: Node<'float'> = dipped;
  if (h4) {
    // The dipped filament's shield cuts the light reaching the lower half of the reflector.
    const height = point.y.sub(h4[0]).div(h4[1]);
    const shield = mix(0.29, 1, smoothstep(-0.68, 0.2, height));
    main = select(high.greaterThan(0), high, dipped.mul(shield));
  }
  if (!split) return main;
  // The two bowls on the swept-back hatch lamp overlap in x but are separate in depth.
  const outer = body === 'henryHatch' ? point.z.lessThan(split) : abs(point.x).greaterThan(split);
  return select(outer, main, high);
}

export function positionPart(body: Body) {
  return layouts[body].positionInBumper ? 'blinker' : 'headlight';
}

/** Off, parking lights, dipped beam, or high beam (true). The tail lights are on with all but off. */
export type LampMode = boolean | 'position' | 'dipped';

export function hasFogLights(body: Body) {
  return body === 'henryTurbo4x4' || body === 'bayern3';
}

export function setFrontFeeds(feed: Feeds, body: Body, mode: LampMode, fog: boolean, damage: number,
  tag: string, fallen: (name: string) => boolean) {
  const high = mode === true;
  const strength = damage >= LAMP_BROKEN ? 0 : 1 - 0.6 * damage;
  const head = fallen('headlight' + tag) ? 0 : strength;
  const position = layouts[body].positionInBumper ? (fallen('blinker' + tag) ? 0 : 1) : head;
  feed.position.value = mode ? position : 0;
  feed.dipped.value = mode === 'dipped' || (high && !layouts[body].h4) ? head * 0.72 : 0;
  feed.high.value = high ? head : 0;
  // The GTi's bumper pair is wired to high beam. Fog lamps have their own switch.
  const bumper = body === 'corbeauGt' ? high : hasFogLights(body) && fog && mode !== false;
  feed.bumper.value = bumper && !fallen('foglight' + tag) ? strength : 0;
}

// A small incandescent source and its wider reflection. Keep the centre visible
// through the flutes without turning the whole lens into a second dipped beam.
export function positionGlow(body: Body, point: Node<'vec3'>, feed: Node<'float'>) {
  const [x, y, w, h] = layouts[body].position;
  const r = length(vec2(abs(point.x).sub(x).div(w), point.y.sub(y).div(h)));
  const width = max(fwidth(r), 0.24);
  const bulb = smoothstep(0, width, r).oneMinus().mul(width.reciprocal().mul(0.24).min(1));
  const surround = smoothstep(0.06, 1, r).oneMinus();
  return bulb.mul(1.25).add(surround.mul(0.65)).mul(feed).mul(layouts[body].gain ?? 1);
}
