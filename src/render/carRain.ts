import * as THREE from 'three/webgpu';
import { Fn, If, float, abs, attribute, floor, fract, fwidth, max, mix, normalLocal, reflectVector, select, sin, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { WIPE_SCALE, WIPE_X, WIPE_Y, type Wipers } from './wipers';
import { raining } from './weather';

type Scalar = THREE.Node<'float'>;
type Point = THREE.Node<'vec2'>;

/** Distances travelled by runoff in metres. Integrate the wind so braking never rewinds the trails. */
export class CarRain {
  readonly flow = uniform(new THREE.Vector4());
  /** Approximate distance swept in the last second, for gravity and airflow respectively. */
  readonly sweep = uniform(new THREE.Vector2());
  readonly drops = uniform(new THREE.Vector2(1, 1)); // radius and number per unit area
  readonly streakAmount = uniform(1);
  speed = 1;
  wipers!: Wipers;

  readonly screenMidZ: number;

  constructor(readonly nose: number, readonly bonnetLipY: number, screen: readonly [number, number]) {
    this.screenMidZ = (screen[0] + screen[1]) / 2;
  }

  update(dt: number, forwardSpeed: number) {
    // Direction changes earlier than the runoff reaches full speed.
    const wind = THREE.MathUtils.smoothstep(forwardSpeed, 2, 32);
    const flow = this.flow.value;
    const down = this.speed * 0.095;
    const back = this.speed * (0.075 + wind * 0.58);
    flow.x += dt * down;
    flow.y += dt * back;
    // Smooth speed changes so the wake fades instead of snapping shut when runoff stops.
    const blend = 1 - Math.exp(-dt / 0.35);
    const sweep = this.sweep.value;
    sweep.x += (down - sweep.x) * blend;
    sweep.y += (back - sweep.y) * blend;
    flow.z = wind;
    flow.w = THREE.MathUtils.smoothstep(forwardSpeed, 2, 9.5);
  }
}

// Three independent offsets per cell without a noise texture.
function scatter(cell: Point) {
  const p = fract(cell.xyx.mul(vec3(0.1031, 0.103, 0.0973)));
  const q = p.add(p.dot(p.yzx.add(33.33)));
  return fract(q.xxy.add(q.yzz).mul(q.zyx));
}

/** xy is the slope of a rounded drop, z its coverage. Fade features smaller than a pixel. */
function bead(uv: Point, spacing: number, pixel: Scalar, clock: Scalar, drops: Point) {
  const grid = uv.div(spacing);
  const seed = scatter(floor(grid));
  // Reveal more of the same cells as density rises, without moving existing beads.
  const rank = fract(seed.x.mul(17).add(seed.y.mul(23)));
  const present = smoothstep(0, 0.04, drops.y.mul(0.52).sub(rank));
  // A fresh run collects the beads in its path. Stagger the next arrivals by cell
  // so rainfall repopulates the track a few drops at a time.
  const delay = fract(seed.y.mul(13).add(seed.z.mul(7))).mul(0.7);
  const size = seed.z.pow(3).mul(0.19).add(0.062).mul(drops.x).min(0.41);
  const age = fract(clock.mul(seed.y.add(0.3)).add(seed.x));
  const life = smoothstep(0, 0.09, age).mul(smoothstep(0.76, 1, age).oneMinus());
  const d = fract(grid).sub(0.5).sub(seed.xy.sub(0.5).mul(size.max(0.26).negate().add(0.5).mul(2)));
  const aa = pixel.div(spacing).mul(0.42).max(0.012);
  const available = life.mul(present);
  const cover = smoothstep(size.sub(aa), size.add(aa), d.length()).oneMinus()
    .mul(size.div(aa).min(1)).mul(available);
  const shape = vec3(d.div(size).clamp(-1, 1), 1).mul(cover);
  // Sample the same bead before the wake clears it. Spread its contribution over
  // the contact area so a passing thread can pick up drops just off its centre.
  const pickup = smoothstep(size, size.add(0.28), d.length()).oneMinus().mul(available).mul(size);
  const visible = (swept: Scalar) => shape.mul(smoothstep(delay, delay.add(0.3), swept.oneMinus()));
  return { pickup, visible };
}

/** A run measured across a pair of neighbouring lanes, in metres. */
function branch(uv: Point, origin: Scalar, distance: Scalar, sweep: Scalar, seed: THREE.Node<'vec3'>, spacing: Scalar) {
  const phase = seed.y.mul(60);
  const bend = sin(uv.y.mul(35).add(phase)).mul(0.004)
    .add(sin(uv.y.mul(96).add(phase)).mul(0.0016)).add(sin(uv.y.mul(212).add(phase)).mul(0.0007));
  const jitter = spacing.sub(0.03).min(0.033);
  const x = origin.add(seed.x.sub(0.5).mul(jitter)).add(bend);
  const rate = seed.z.mul(0.65).add(0.65);
  const t = fract(distance.mul(rate).sub(uv.y).add(seed.y));
  const length = seed.x.mul(0.4).add(0.28);
  const thread = smoothstep(0, 0.075, t).mul(smoothstep(length.mul(0.52), length, t).oneMinus());
  // Constrictions stay in place as water passes through.
  const width = sin(uv.y.mul(52).add(phase)).mul(0.32).add(sin(uv.y.mul(147).sub(phase)).mul(0.2)).add(0.78);
  const radius = thread.mul(width).mul(seed.z.mul(0.003).add(0.0032));
  const tail = length.mul(0.8);
  const reach = sweep.mul(rate).min(length.oneMinus()).max(0.001);
  const recent = smoothstep(0, 0.045, t).mul(smoothstep(tail, tail.add(reach), t).oneMinus());
  return { x, radius, recent, bend, fullness: smoothstep(0.1, 0.8, t.div(length)).oneMinus() };
}

function rivulet(uv: Point, distance: Scalar, sweep: Scalar, pixel: Scalar, lanes: Scalar, pickup: Scalar, load: Scalar) {
  const pair = uv.x.mul(lanes).mul(0.5);
  const first = floor(pair).mul(2);
  const spacing = lanes.reciprocal();
  const centre = fract(pair).mul(2).sub(1).mul(spacing);
  const seed = scatter(vec2(first, 7.3));
  const other = scatter(vec2(first.add(1), 7.3));
  const a = branch(uv, centre.add(spacing.mul(0.5)), distance, sweep, seed, spacing);
  const b = branch(uv, centre.sub(spacing.mul(0.5)), distance, sweep, other, spacing);

  // The channels meet at fixed places on the panel. Only simultaneous flows
  // combine. Suppress long sideways jumps when the streak slider is very low.
  const junction = fract(uv.y.mul(seed.x.mul(0.4).add(0.65)).add(other.z));
  const join = smoothstep(0.12, 0.36, junction).mul(smoothstep(0.57, 0.83, junction).oneMinus())
    .mul(smoothstep(4, 8, lanes));
  const common = centre.add(a.bend);
  const ax = mix(a.x, common, join);
  const bx = mix(b.x, common, join);

  // The leading section carries more of the collected water than the thinning tail.
  const growth = (fullness: Scalar) => pickup.mul(1.6).add(load.mul(fullness)).min(0.85).add(1);
  const ar = a.radius.mul(growth(a.fullness));
  const br = b.radius.mul(growth(b.fullness));
  // Sum cross-sectional areas where the streams overlap, leaving one reflection.
  const overlap = smoothstep(0, ar.add(br).max(0.0001), abs(ax.sub(bx))).oneMinus();
  const combined = ar.mul(ar).add(br.mul(br)).sqrt();
  const left = abs(ax).sub(ar).lessThan(abs(bx).sub(br));
  const x = select(left, ax, bx);
  const radius = mix(select(left, ar, br), combined, overlap);
  const aa = pixel.mul(0.46).max(0.0003);
  const cover = smoothstep(radius.sub(aa), radius.add(aa), abs(x)).oneMinus().mul(radius.div(aa).min(1));
  const stream = vec3(x.div(radius.max(0.001)).clamp(-1, 1), 0, 1).mul(cover);
  const band = (offset: Scalar, r: Scalar) => smoothstep(r.add(0.003), r.add(0.016), abs(offset)).oneMinus();
  const swept = max(band(ax, ar).mul(a.recent), band(bx, br).mul(b.recent));
  return { stream, swept };
}

/** Project the undeformed body in car axes (+z forward), a loose part's from its place `at` on the car. On the front screen rearward is uphill. */
export function surfaceWater(rain: CarRain, glass: THREE.Node<'bool'>, paint: THREE.Node<'bool'>, windows: boolean, at: readonly [number, number, number] = [0, 0, 0]) {
  const p = attribute('rest', 'vec3').add(vec3(...at));
  const pane = attribute('pane', 'float');
  const n = abs(normalLocal);
  const side = select(glass, pane.greaterThan(2.5), n.x.greaterThan(max(n.y, n.z)));
  const flat = select(glass, pane.lessThan(0.5), n.y.greaterThan(0.83));
  const front = select(glass, pane.lessThan(1.5), normalLocal.z.greaterThan(0));
  const down = select(front, p.z, p.z.negate()).mul(0.72).sub(p.y.mul(0.7));
  const uv = select(side, vec2(p.z, p.y.negate().add(p.x.sign().mul(3))), vec2(p.x, select(flat, p.z.negate(), down)));
  // Keep the windscreen, roof, rear screen and boot on one continuous path.
  // Count height gained at the front and height lost at the rear, blending over the roof.
  const slope = mix(-0.45, 0.45, smoothstep(-0.9, 0.2, p.z));
  const along = p.y.sub(0.8).mul(slope).sub(p.z);
  // Wind carries water straight back over the bumper shelves. The grille and
  // gaps interrupt the paint, and a steep fold ends a run even on a continuous mesh.
  // Offset the channels so the bonnet does not appear to resume the same streams.
  const fascia = paint.and(side.not()).and(p.z.greaterThan(rain.nose - 0.36))
    .and(p.y.lessThan(rain.bonnetLipY).or(normalLocal.z.greaterThan(0.92)));
  const shelf = vec2(p.x.add(2.37), p.z.negate());
  // The cowl drains bonnet runoff. Offset only forward paint, keeping the
  // windscreen on its own channels right down to the actual edge of the glass.
  const bonnet = paint.and(side.not()).and(fascia.not()).and(p.z.greaterThan(rain.screenMidZ));
  const channels = select(bonnet, vec2(-3.17, 0.43), vec2(0));
  const windUV = select(fascia, shelf, select(side, vec2(uv.y.add(p.z.mul(0.14)), p.z.negate()), vec2(p.x, along).add(channels)));

  const flow = rain.flow;
  return Fn(() => {
    const pixel = fwidth(p).length().mul(0.55).toVar();
    const water = vec3(0).toVar();
    If(raining.greaterThan(0).and(glass.or(paint)), () => {
      // Space the longer runs over the car farther apart, keeping the same width.
      const lanes = select(side, 15, 11).mul(rain.streakAmount.max(0.05));
      const enabled = rain.streakAmount.greaterThan(0).toFloat();
      const draining = select(flat, 0, flow.w.oneMinus()).mul(enabled);
      // As paint rolls over a trailing edge its outward normal turns towards -z.
      // At speed water leaves that bend, while the top of the lid still carries the stream.
      const turn = smoothstep(0.45, 0.8, normalLocal.z.negate());
      const shed = select(glass, 0, turn.mul(smoothstep(0.08, 0.55, flow.z)));
      const large = bead(uv, 0.036, pixel, flow.x, rain.drops);
      const fine = bead(uv, 0.016, pixel, flow.x.mul(2), rain.drops);
      const pooled = vec2(uv.x.add(sin(uv.y.mul(94)).mul(0.003)), uv.y.mul(0.52));
      const pool = bead(pooled, 0.078, pixel, flow.x, rain.drops);
      const poolWeight = select(flat, 0.75, 0).mul(shed.oneMinus());
      const retained = mix(1, 0.66, flow.z);
      const pickup = large.pickup.add(fine.pickup.mul(0.45)).mul(retained).add(pool.pickup.mul(poolWeight));
      // Sample the bead field upstream in its own coordinates. Short distances
      // approximate the curved channel by its direction on each panel.
      const gravityDirection = vec2(0, 1);
      const air = select(side, vec2(-1, 0.14),
        vec2(0, select(front.and(flat.not()), -1, 1)));
      const upstream = (metres: number) => {
        const offset = mix(gravityDirection, air, flow.w).mul(metres);
        return bead(uv.sub(offset), 0.036, pixel, flow.x, rain.drops).pickup;
      };
      const load = upstream(0.018).mul(1.6).add(upstream(0.036).mul(1.2))
        .add(rain.drops.x.mul(rain.drops.y).mul(0.12)).mul(retained);
      const gravity = rivulet(uv.add(channels), flow.x, rain.sweep.x, pixel, lanes, pickup, load);
      const wind = rivulet(windUV, flow.y, rain.sweep.y, pixel, lanes, pickup, load);
      const carry = select(fascia, smoothstep(0.58, 0.9, normalLocal.y), 1);
      const blowing = flow.w.mul(shed.oneMinus()).mul(carry).mul(enabled);
      const blown = select(side, wind.stream.yxz, wind.stream);
      const trails = gravity.stream.mul(draining).add(blown.mul(blowing));
      const swept = gravity.swept.mul(draining).add(wind.swept.mul(blowing)).saturate();
      const beads = large.visible(swept).add(fine.visible(swept)).mul(retained);
      const drops = beads.add(pool.visible(swept).mul(poolWeight)).add(trails);
      // Less rain reaches the lower, vertical panels than the bonnet and roof.
      const exposure = select(glass, 0.85, smoothstep(0.08, 0.8, normalLocal.y).mul(0.52).add(0.28));
      water.assign(drops.mul(exposure).mul(smoothstep(0.009, 0.032, pixel).oneMinus()));
      if (!windows) return;
      const { clock, map } = rain.wipers;
      If(glass.and(pane.equal(1)).and(clock.x.greaterThanEqual(0)), () => {
        const xy = vec2(p.x, p.y.sub(p.z).mul(Math.SQRT1_2));
        const uv = xy.mul(WIPE_SCALE).add(vec2(WIPE_X, WIPE_Y)).div(vec2(map.image.width, map.image.height));
        const passes = texture(map, uv).level(float(0)).rg;
        const outward = passes.mul(255).sub(1).div(508).mul(clock.y);
        const back = clock.y.sub(outward);
        // Before the first outward pass, the last wipe was on the previous return.
        const age = (channel: 'x' | 'y') => {
          const last = select(clock.x.greaterThanEqual(back[channel]), back[channel],
            select(clock.x.greaterThanEqual(outward[channel]), outward[channel], outward[channel].add(clock.z).negate()));
          return select(passes[channel].greaterThan(0), clock.x.sub(last), 10);
        };
        const recent = smoothstep(0.065, 0.95, age('x').min(age('y')).mul(rain.drops.y));
        water.mulAssign(select(passes.x.max(passes.y).greaterThan(0), recent, 1));
      });
    });
    return water;
  })();
}

/** Bend the existing environment reflection across the curved surface of the water. */
export function wetReflection(water: THREE.Node<'vec3'>) {
  const across = vec3(reflectVector.z, 0, reflectVector.x.negate());
  return reflectVector.add(across.mul(water.x)).add(vec3(0, water.y, 0)).normalize();
}
