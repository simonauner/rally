import type { Node } from 'three/webgpu';
import { abs, attribute, fwidth, length, max, mix, select, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import type { ModelData } from './models/model';

// Filter the moulded prisms as soon as a pixel covers half a pitch.
function prisms(phase: Node<'float'>) {
  const fade = smoothstep(0.13, 0.48, fwidth(phase)).oneMinus();
  return sin(phase.mul(6.283)).add(sin(phase.mul(12.566)).mul(0.38)).mul(fade);
}

// REC12759-1_33 and _39. Project onto the inclined reflector plane so
// that the glass pattern crosses the deep bowls without bending inwards.
export function brennerHeadlamp(data: ModelData, p: Node<'vec3'>) {
  const x = abs(p.x).sub(p.z.sub(1.85).mul(0.22));
  const inner = x.lessThan(0.513);
  const u = x.sub(select(inner, 0.435, 0.61));
  const v = p.y.sub(0.137);
  // quattro-front-detail. The polished inner cup reflects two broad bands.
  // The outer reflector has a flat floor and a broad, nearly rectangular rim.
  const radius = length(vec2(u, v)).div(0.067);
  const box = max(abs(u).div(0.098), abs(v).div(0.067));
  const r = select(inner, radius, box);
  const rim = smoothstep(0.84, 1, r);
  const flash = smoothstep(0.004, 0.026, abs(abs(v).sub(0.029).sub(abs(u).mul(0.2)))).oneMinus();
  const round = flash.mul(1.35).add(0.46).add(rim.mul(0.48));

  // Dense vertical flutes above the step. The lower prisms fan out
  // towards the corners, leaving a clear strip under the bulb shield.
  const lower = smoothstep(0.002, 0.008, v.add(u.mul(0.13))).oneMinus();
  const floor = smoothstep(0.038, 0.056, v.negate());
  const phase = u.mul(v.mul(1.3).add(1));
  const upperRibs = prisms(phase.div(0.0031));
  const lowerRibs = prisms(phase.div(0.0042)).mul(smoothstep(0.014, 0.036, abs(u)));
  const flutes = mix(upperRibs, lowerRibs, lower);
  const highlight = smoothstep(0.003, 0.043, abs(v.sub(u.mul(0.24)).sub(0.019))).oneMinus();
  const silver = highlight.mul(0.87).add(0.37).mul(lower.mul(-0.49).add(1))
    .add(floor.mul(0.61)).add(rim.mul(0.31));
  const reflector = vec3(0.86, 0.98, 1.22).mul(select(inner, round, silver))
    .mul(flutes.mul(select(inner, 0.1, 0.49)).add(1));
  const corner = abs(attribute('mat', 'float').sub(data.materials.indexOf('reverse'))).lessThan(0.5);
  const surround = abs(attribute('mat', 'float').sub(data.materials.indexOf('diffuser'))).lessThan(0.5);
  const gleam = smoothstep(0.004, 0.044, abs(v)).oneMinus().mul(0.16);
  const returnGlass = vec3(0.49, 0.56, 0.61).add(gleam).mul(prisms(v.div(0.003)).mul(0.38).add(1));
  return {
    corner, surround,
    scatter: smoothstep(0.31, 0.55, r).mul(-0.49).add(0.68),
    unlit: select(corner, returnGlass, reflector) as unknown as Node<'color'>,
    glow: rim.mul(-0.34).add(0.68).mul(flutes.mul(select(inner, 0.06, 0.18)).add(1)),
  };
}

// REC12759-1_32 and _40. An amber chamber above a clear reversing
// window, both behind the same smoked, ribbed cover as the stop lamp.
export function brennerTail(data: ModelData, base: Node<'color'>, p: Node<'vec3'>, tail: Node<'float'>) {
  const mat = attribute('mat', 'float');
  const field = (name: string) => abs(mat.sub(data.materials.indexOf(name))).lessThan(0.5);
  const x = abs(p.x);
  const y = p.y;
  const u = x.sub(0.73).add(p.z.add(2.27).mul(0.54));
  const rows = prisms(y.div(0.006));
  const columns = prisms(u.div(0.005));
  const upper = smoothstep(0.298, 0.302, y).mul(smoothstep(0.348, 0.357, y).oneMinus());
  const chamber = smoothstep(0.668, 0.678, x).mul(smoothstep(0.762, 0.786, x).oneMinus());
  const backing = mix(vec3(0.019, 0.012, 0.012), vec3(0.119, 0.044, 0.009), upper.mul(chamber));
  const ribs = rows.mul(0.16).add(columns.mul(0.22)).add(1);
  const red = field('tail');
  const cup = smoothstep(0.16, 1, length(vec2(x.sub(0.731).div(0.056), y.sub(0.201).div(0.047)))).oneMinus();
  const ruby = vec3(0.038, 0.009, 0.009).mul(cup.mul(0.72).add(0.8));
  const divider = smoothstep(0.001, 0.003, abs(y.sub(0.25))).mul(0.63).add(0.37);
  const smoked = select(red, ruby, select(field('smoked_reverse'), vec3(0.085, 0.074, 0.067), backing));
  const glass = smoked.mul(ribs).mul(divider);
  // Only attenuate the daytime running light. The stop and reverse
  // signals retain the game's full intensity.
  const day = red.and(tail.lessThan(1));
  return {
    color: select(field('black'), base, glass) as unknown as Node<'color'>,
    gain: select(day, cup.mul(0.06).add(0.025), 1),
  };
}
