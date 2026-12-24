import type { Node } from 'three/webgpu';
import { abs, attribute, color, fwidth, length, max, mix, select, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import type { ModelData } from './models/model';

/** Colour of the moulded prisms behind Kaze's continuous glossy cover.
 * Rest coordinates keep the pattern attached when the lamp is damaged. */
export function kazeLens(data: ModelData, base: Node<'color'>, point: Node<'vec3'>) {
  const mat = attribute('mat', 'float');
  const field = (name: string) => abs(mat.sub(data.materials.indexOf(name))).lessThan(0.5);
  const clear = field('reverse').or(field('tinted'));
  const amber = field('amber');
  const insert = field('tail');
  const x = abs(point.x);
  const y = point.y;
  // Follow the turn of the lens around the quarter panel.
  const u = x.add(smoothstep(0.54, 0.74, x).mul(point.z.add(2.39)).mul(0.42));
  const footprint = max(fwidth(u), fwidth(y));
  const fine = smoothstep(0.00055, 0.0024, footprint).oneMinus();
  const coarse = smoothstep(0.001, 0.0038, footprint).oneMinus();
  const ribs = sin(u.mul(1120)).mul(0.23).mul(coarse);
  const rows = sin(y.mul(1740)).mul(0.16).mul(fine);
  const facets = sin(u.add(y).mul(1520)).mul(sin(u.sub(y).mul(1520))).mul(0.52).mul(fine);
  const grid = select(clear, ribs.mul(0.4).add(rows.mul(0.5)), ribs.add(rows));
  const red = x.sub(0.44).abs().div(0.113).pow(4).add(y.sub(0.265).abs().div(0.037).pow(4));
  const chamber = smoothstep(0.8, 1.06, red).oneMinus();
  const rim = smoothstep(0.5, 0.94, red).mul(smoothstep(0.94, 1.6, red).oneMinus());
  const flutes = rows.add(ribs.mul(0.32));
  const texture = mix(grid.mul(0.63), flutes, chamber);
  const pattern = select(insert.or(x.greaterThan(0.714)), facets, select(clear.or(amber), grid, texture)).add(1);

  const centre = select(clear, 0.251, select(amber, 0.649, 0.405));
  const width = select(clear, 0.057, select(amber, 0.079, 0.097));
  const radius = length(vec2(x.sub(centre).div(width), y.sub(0.257).div(0.043)));
  const bowl = smoothstep(0.05, 1.15, radius).oneMinus();
  // A rounded patch of retroreflective facets occupies the outer end of the red chamber.
  const patch = x.sub(0.494).abs().div(0.043).pow(4).add(y.sub(0.265).abs().div(0.026).pow(4));
  const returnLight = smoothstep(0.74, 1.15, patch).oneMinus().mul(0.42).add(0.24);
  const redGain = bowl.mul(1.1).add(0.73).sub(chamber.mul(0.31)).add(rim.mul(0.48));
  const gain = select(insert, returnLight, select(clear.or(amber), bowl.mul(0.82).add(0.34), redGain));
  const tint = select(clear, vec3(0.65, 0.73, 0.92), select(amber, vec3(1, 0.69, 0.48), vec3(1, 0.55, 0.68)));
  const lens = color(vec3(base.r, base.g, base.b).mul(tint).mul(pattern).mul(gain));
  return select(field('black'), base, lens) as Node<'color'>;
}

/** Twin bright reflector pockets under the red cover of the unlit rear fog lamp. */
export function kazeFogLens(data: ModelData, base: Node<'color'>, point: Node<'vec3'>) {
  const x = point.x.add(0.516);
  const y = point.y.add(0.044);
  const radius = length(vec2(abs(x).sub(0.042).div(0.023), y.div(0.025)));
  const pockets = smoothstep(0.04, 1.15, radius).oneMinus();
  const detail = smoothstep(0.0007, 0.003, max(fwidth(x), fwidth(y))).oneMinus();
  const facets = sin(x.mul(1180)).mul(0.22).add(sin(y.mul(1500)).mul(0.15));
  const lens = base.mul(pockets.mul(1.7).add(0.74)).mul(facets.mul(detail).add(1));
  const red = abs(attribute('mat', 'float').sub(data.materials.indexOf('fog'))).lessThan(0.5);
  return select(red, lens, base) as Node<'color'>;
}

/** Silvered bowls under the moving glass reflection. Only the inner pair
 * has vertical flutes. Fade them before they alias at driving distance. */
export function kazeHeadlamp(point: Node<'vec3'>) {
  const x = abs(point.x);
  const outer = x.greaterThan(0.525);
  const u = x.sub(select(outer, 0.609, 0.442));
  const v = point.y.sub(select(outer, 0.108, 0.103));
  const r = length(vec2(u.div(select(outer, 0.070, 0.067)), v.div(select(outer, 0.055, 0.053))));
  const silver = mix(vec3(1.25, 1.33, 1.42), vec3(0.36, 0.43, 0.56), smoothstep(-0.02, 0.015, v));
  const phase = u.mul(1180);
  const ribs = sin(phase).mul(0.32).add(sin(phase.mul(2)).mul(0.12));
  const fine = smoothstep(0.001, 0.0026, fwidth(u)).oneMinus();
  const reflector = silver.mul(select(outer, 1, ribs.mul(fine).add(1)));
  const glass = mix(vec3(0.09, 0.14, 0.22), vec3(0.54, 0.69, 0.85), smoothstep(0.12, 0.47, r));
  const spot = length(vec2(u.add(0.009), v.sub(0.009).mul(1.7)));
  const glint = smoothstep(0.001, 0.012, spot).oneMinus();
  return color(select(outer.and(r.lessThan(0.48)), glass.add(glint.mul(0.65)), reflector));
}

/** Clear front indicator. Project along the corner so the prism spacing
 * stays readable around the side. The amber bulb sits in the inner bay. */
export function kazeIndicator(data: ModelData, base: Node<'color'>, point: Node<'vec3'>) {
  const clear = abs(attribute('mat', 'float').sub(data.materials.indexOf('reverse'))).lessThan(0.5);
  const u = abs(point.x).sub(point.z).add(1.08).mul(0.73);
  const v = point.y.add(0.098);
  const bulb = smoothstep(0.009, 0.057, length(vec2(u, v.mul(1.8)))).oneMinus();
  const ribs = sin(u.mul(1430)).mul(smoothstep(0.001, 0.003, fwidth(u)).oneMinus());
  const rows = sin(v.mul(650)).mul(smoothstep(0.002, 0.005, fwidth(v)).oneMinus());
  const silver = mix(vec3(0.49, 0.57, 0.69), vec3(0.81, 0.26, 0.033), bulb);
  const shade = smoothstep(0.016, 0.03, abs(v)).mul(0.55).oneMinus();
  const light = rows.mul(0.53).add(ribs.mul(0.18)).add(1).mul(shade);
  return select(clear, color(silver.mul(light)), base);
}

/** The two clear auxiliary lights are part of the front bumper. */
export function kazeDrivingLens(data: ModelData, base: Node<'color'>, point: Node<'vec3'>) {
  const clear = abs(attribute('mat', 'float').sub(data.materials.indexOf('reverse'))).lessThan(0.5);
  const u = abs(point.x).sub(0.366);
  const v = point.y.add(0.118);
  const r = length(vec2(u, v));
  const fine = smoothstep(0.001, 0.004, fwidth(u)).oneMinus();
  const facets = sin(u.mul(1190)).mul(0.32).add(sin(v.mul(920)).mul(0.15));
  const bowl = smoothstep(0.012, 0.032, r).mul(0.45).oneMinus();
  const lens = vec3(1.12, 1.21, 1.35).mul(bowl).mul(facets.mul(fine).add(1));
  return select(clear.and(point.z.greaterThan(1.7)).and(r.lessThan(0.034)), color(lens), base);
}
