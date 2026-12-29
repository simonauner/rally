import { MathUtils, type Vector3 } from 'three';
import type { Ball } from './rollCage';

export type PanelDent = (out: Vector3, x: number, y: number, z: number, panel: string) => Vector3;

/** Two rigid rails and the travel available to the bumper cover in front of its beam.
 * The rails use the roll cage's sphere spacing. Either end can face forward. */
export function impactSupport(railX: number, railY: number, from: number, to: number, beamY: number, travel: number) {
  const { lerp, smoothstep } = MathUtils;
  const supports: Ball[] = [];
  const steps = Math.ceil(Math.abs(to - from) / 0.025);
  for (const side of [-1, 1]) {
    for (let i = 0; i <= steps; i++) {
      supports.push({ x: side * railX, y: railY, z: lerp(from, to, i / steps), r: 0.042 });
    }
  }

  function beamTravel(x: number, y: number, max: number) {
    const away = Math.max(smoothstep(Math.abs(x), railX - 0.22, railX + 0.04), smoothstep(Math.abs(y - beamY), 0.08, 0.2));
    return lerp(travel, max, away);
  }
  return { supports, beamTravel };
}
