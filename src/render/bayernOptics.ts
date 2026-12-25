import type { Node } from 'three/webgpu';
import { abs, fwidth, length, mix, select, sin, smoothstep, vec2, vec3 } from 'three/tsl';

// REC14995-11_11 and _12. Work in each reflector's plane, including
// the rake of the two axes. The separate glass supplies the reflections.
export function bayernHeadlamp(p: Node<'vec3'>) {
  const x = abs(p.x);
  const outer = x.greaterThan(0.512);
  const depth = p.z.sub(select(outer, 1.875, 1.908));
  const u = x.sub(select(outer, 0.600, 0.424)).sub(depth.mul(select(outer, 0.137, 0.099)));
  const v = p.y.sub(select(outer, 0.121, 0.123)).add(depth.mul(0.078));
  const r = length(vec2(u, v)).div(select(outer, 0.071, 0.075));
  const rim = smoothstep(0.72, 0.93, r);
  const silver = mix(vec3(0.95, 1.04, 1.24), vec3(0.47, 0.53, 0.66), smoothstep(-0.02, 0.031, v));
  const projector = mix(vec3(0.075, 0.085, 0.13), vec3(0.31, 0.35, 0.46), smoothstep(0.1, 0.44, r).oneMinus());
  const centre = select(outer, projector, silver.mul(0.52));
  const bowl = mix(centre, silver, smoothstep(0.37, 0.46, r)).mul(rim.mul(-0.32).add(1));

  // Fine vertical prisms cross the projector. The driving light has
  // wider ribs above and below a fan-shaped clear band.
  const band = smoothstep(0.016, 0.021, abs(v).sub(abs(u).mul(0.32)));
  const phase = u.div(select(outer, 0.0065, 0.008));
  const relief = sin(phase.mul(6.283)).mul(0.21).add(sin(phase.mul(12.566)).mul(0.085));
  const fade = smoothstep(0.13, 0.45, fwidth(phase)).oneMinus();
  const glass = relief.mul(fade).mul(select(outer, 1, band)).add(1);
  // Light through the projector is concentrated inside its dark collar.
  const spread = select(outer, smoothstep(0.44, 0.53, r).mul(-0.74).add(1), 1);
  return { unlit: bowl.mul(glass) as unknown as Node<'color'>, glow: spread.mul(glass) };
}
