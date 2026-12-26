import type { Node } from 'three/webgpu';
import { abs, attribute, fwidth, length, max, select, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import type { CarModel } from '../physics/params';
import type { ModelData } from './models/model';

// The pressed ribs disappear before their pitch falls below two pixels.
function ribs(distance: Node<'float'>, pitch: number) {
  const phase = distance.div(pitch);
  return sin(phase.mul(2 * Math.PI)).mul(smoothstep(0.18, 0.5, fwidth(phase)).oneMinus());
}

/** Fluted lower inserts on the Lens. The right unit has a clear lower field. */
export function hatchBumperLens(data: ModelData, base: Node<'color'>, p: Node<'vec3'>) {
  const mat = attribute('mat', 'float');
  const clear = abs(mat.sub(data.materials.indexOf('reverse'))).lessThan(0.5);
  const seal = abs(mat.sub(data.materials.indexOf('black'))).lessThan(0.5);
  const u = abs(p.x).add(p.z.mul(0.45));
  const prism = ribs(u, 0.007).mul(0.32).add(ribs(p.y, 0.009).mul(0.13)).add(1);
  const ring = length(vec2(u.add(0.19).div(0.078), p.y.add(0.11).div(0.031)));
  const cup = smoothstep(0.16, 0.7, ring).mul(smoothstep(0.72, 1.2, ring).oneMinus()).mul(0.56).add(0.65);
  const tint = select(clear, vec3(0.64, 0.86, 1.24), vec3(1.4, 0.64, 0.72));
  return select(seal, base, vec3(base.r, base.g, base.b).mul(tint).mul(prism).mul(cup)) as Node<'color'>;
}

/** Reflector centres measured in the assembled car's rest frame. The light
 * sources are wired separately by rearCircuits below. */
export function rearOptics(body: CarModel['body'], trim: string | undefined, data: ModelData, base: Node<'color'>, p: Node<'vec3'>) {
  const x = abs(p.x);
  const y = p.y;
  const field = (name: string) => abs(attribute('mat', 'float').sub(data.materials.indexOf(name))).lessThan(0.5);
  const cup = (u: number, v: number, w: number, h: number) =>
    smoothstep(0.1, 1.15, length(vec2(x.sub(u).div(w), y.sub(v).div(h)))).oneMinus();
  let gain: Node<'float'>;
  switch (body) {
    case 'kvarn240':
    case 'kvarn240Turbo': {
      // The clear centre and the amber corner sit above the chrome strip.
      const centre = select(x.lessThan(0.475), 0.41, select(x.lessThan(0.605), 0.54, 0.682));
      const row = select(y.lessThan(0.12), 0.073, 0.166);
      const bowl = length(vec2(x.sub(centre).div(0.079), y.sub(row).div(0.052)));
      gain = smoothstep(0.12, 1.18, bowl).oneMinus().mul(0.96).add(0.34).mul(ribs(y, 0.007).mul(0.22).add(1));
      break;
    }
    case 'henryTurbo4x4': {
      // The clear reversing chamber and the red fog lamp sit between the
      // smoked inner panel and the main reflector, behind a separate cover.
      const tail = cup(0.667, 0.129, 0.063, 0.064);
      const fog = cup(0.581, 0.128, 0.032, 0.065);
      const clear = cup(0.517, 0.112, 0.041, 0.052);
      const inner = cup(0.412, 0.111, 0.069, 0.049);
      const outer = cup(0.742, 0.108, 0.031, 0.047);
      const smoked = max(inner, outer).mul(1.7).add(0.42);
      const red = max(tail, fog.mul(0.64)).mul(1.14).add(0.33);
      const rgb = vec3(base.r, base.g, base.b);
      const silver = rgb.mul(vec3(0.94, 1.18, 1.32)).mul(clear.mul(4.4).add(0.37));
      const dark = rgb.mul(vec3(0.8, 1.15, 1.26)).mul(smoked);
      const ruby = rgb.mul(vec3(1, 0.36, 0.5)).mul(red);
      const backing = select(field('smoked_reverse'), silver, select(field('smoked'), dark, ruby));
      return select(field('black').or(field('lens')), base, backing) as Node<'color'>;
    }
    case 'bayern3': {
      // REC14995-11_23. Two lower cups flank the stippled centre
      // reflector. The amber wraps around the side, the white stays flat.
      const lower = max(cup(0.436, 0.217, 0.061, 0.045), cup(0.643, 0.217, 0.051, 0.044));
      const end = max(cup(0.342, 0.223, 0.043, 0.064), cup(0.728, 0.217, 0.058, 0.055));
      const vertical = ribs(x.sub(p.z.mul(0.42)), 0.004);
      const rows = ribs(y, 0.005);
      const stipple = ribs(x, 0.006).mul(rows);
      const red = lower.mul(1.75).add(0.96).mul(vertical.mul(0.13).add(rows.mul(0.08)).add(1));
      const centre = stipple.mul(0.44).add(1.12);
      const clear = end.mul(1.32).add(0.82).mul(vertical.mul(0.19).add(rows.mul(0.21)).add(1));
      const panel = select(field('tail'), centre, select(field('reflector'), red, clear));
      const seam = smoothstep(0.0004, 0.0016, abs(y.sub(0.2465).add(x.sub(0.303).mul(0.0066)))).oneMinus();
      gain = panel.mul(seam.mul(0.26).add(1));
      break;
    }
    case 'ljung1600': {
      const upper = max(cup(0.659, 0.355, 0.083, 0.054), cup(0.571, 0.354, 0.05, 0.062));
      const lower = max(cup(0.522, 0.251, 0.041, 0.052), cup(0.679, 0.245, 0.069, 0.055));
      gain = max(upper, lower).mul(0.93).add(0.39).mul(ribs(y, 0.008).mul(0.21).add(1));
      break;
    }
    case 'corbeauGt': {
      const red = cup(0.609, 0.151, 0.062, 0.038);
      const amber = cup(0.716, 0.116, 0.067, 0.054);
      const clear = cup(0.58, 0.09, 0.034, 0.048);
      gain = max(max(red, amber), clear).mul(1.18).add(0.29).mul(ribs(y, 0.009).mul(0.14).add(1));
      break;
    }
    case 'hoshi4wd': {
      const red = max(cup(0.377, 0.283, 0.052, 0.073), cup(0.537, 0.282, 0.065, 0.073));
      const corner = cup(0.707, 0.28, 0.125, 0.086);
      const pattern = ribs(x.add(p.z.mul(0.7)), 0.007).mul(0.29).add(ribs(y, 0.006).mul(0.15));
      gain = max(red, corner).mul(1.25).add(0.33).mul(pattern.add(1));
      if (trim === 'rally') gain = select(field('tinted'), gain.mul(0.28), gain);
      break;
    }
    case 'henryHatch': {
      // Bend the prism rows around the pillar. The red lens has a fine
      // reflector above the main bowl, the indicator has vertical fluting.
      const amber = field('amber');
      const u = x.sub(0.59).add(y.sub(0.659).mul(0.32)).add(p.z.add(1.74).mul(0.095));
      const v = y.add(p.z.add(1.748).mul(0.16));
      const centre = select(amber, 0.602, 0.716);
      const radius = length(vec2(u.div(0.063), v.sub(centre).div(0.062)));
      const bowl = smoothstep(0.04, 0.63, radius).mul(smoothstep(0.66, 1.09, radius).oneMinus());
      const rows = ribs(v, 0.008);
      const columns = ribs(u, 0.006);
      const facets = select(amber, columns.mul(0.4).add(rows.mul(0.12)),
        rows.mul(0.27).add(columns.mul(0.27).mul(smoothstep(0.741, 0.77, v))));
      const seam = smoothstep(0.002, 0.006, abs(v.sub(0.766))).mul(0.45).add(0.55);
      gain = bowl.mul(1.03).add(0.56).mul(facets.add(1)).mul(seam);
      break;
    }
    case 'corbeauRally': {
      const upper = cup(0.655, 0.396, 0.109, 0.05);
      const lower = cup(0.69, 0.336, 0.095, 0.045);
      gain = max(upper, lower).mul(1.27).add(0.41).mul(ribs(y, 0.007).mul(0.24).add(1));
      break;
    }
    default:
      return base;
  }
  const tint = select(field('reverse'), vec3(0.86, 0.99, 1.2), select(field('amber'), vec3(0.84, 0.59, 0.36), vec3(1, 0.66, 0.72)));
  const glass = vec3(base.r, base.g, base.b).mul(tint).mul(gain);
  return select(field('black').or(field('chrome')), base, glass) as Node<'color'>;
}

/** Project the curved lens onto the same axis for the cups and their light. */
export function soraRallyLensU(p: Node<'vec3'>) {
  return abs(p.x).sub(0.583).mul(0.8).add(p.z.add(2.142).mul(0.6));
}

/** Which parts of the lens are wired to each circuit. A combined lamp belongs
 * to both. Use the same undeformed car coordinates as the moulded optics. */
export function rearCircuits(body: CarModel['body'], p: Node<'vec3'>, field: (name: string) => Node<'bool'>) {
  const x = abs(p.x);
  const y = p.y;
  const tail = field('tail');
  const parking = field('parking');
  const reflector = field('reflector');
  const radius = (u: Node<'float'>, cx: number, cy: number, w: number, h: number) =>
    length(vec2(u.sub(cx).div(w), y.sub(cy).div(h)));
  switch (body) {
    case 'kvarn240':
      return { running: parking.or(tail), brake: tail };
    case 'kvarn240Turbo':
      // Earlier six-panel circuit. The lower centre is a passive reflector.
      return { running: parking.or(tail), brake: reflector.and(y.greaterThan(0.12)), radius: radius(x, 0.41, 0.167, 0.063, 0.044) };
    case 'ljung1600':
      return { running: parking, brake: tail };
    case 'bayern3':
      return { running: tail, brake: reflector.and(x.lessThan(0.494)), radius: radius(x, 0.436, 0.229, 0.057, 0.068) };
    case 'volpeTurbo':
      // The indicator separates the upper stop lamp from the lower tail and fog lamps.
      return { running: tail, brake: reflector.and(y.greaterThan(0.264)), radius: radius(x, 0.65, 0.298, 0.079, 0.034) };
    case 'arashiTurbo': {
      // The textured circle above the reversing light is a passive reflector.
      const combined = tail.and(x.greaterThan(0.545));
      return { running: combined, brake: combined, radius: radius(x, 0.618, 0.264, 0.083, 0.075) };
    }
    case 'soraRally': {
      // Two inner running chambers and one outer stop lamp. The lens
      // continues around the flank beyond the last illuminated bowl.
      const u = soraRallyLensU(p);
      const lower = tail.and(y.lessThan(0.334));
      return {
        running: lower.and(u.lessThan(0.012)),
        brake: lower.and(u.greaterThanEqual(0.012)).and(u.lessThan(0.13)),
        radius: radius(u, 0.069, 0.274, 0.065, 0.058),
      };
    }
    default:
      // Includes Corbeau 6. Only the lower band lights up on the rally car.
      return { running: tail, brake: tail };
  }
}
