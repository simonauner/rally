import type { Stage, StageDef } from './stage';
import { smooth } from './world';
import { stands } from './real/standData';

export function hasStands(def: StageDef) {
  if (def.id || !def.forest) return false;
  return def.forestParts?.some(({ part }) => Object.hasOwn(stands, part)) ?? Object.hasOwn(stands, def.name);
}

// The same side convention as Stage.forestRows. Each 20 m row holds four cells
// on the left, then four on the right, at 10/30/50/70 m from the centre line.
// Missing cells and the outer edge blend back into the original side average.
export function forestStand(stage: Stage, x: number, z: number, s: number) {
  const def = stage.def;
  if (def.id || !def.forest) return;
  let part = def.name, along = s, reverse = false;
  if (def.forestParts) {
    // At a join, switch at the road builder's actual splice, not the timed finish.
    let index = 0;
    while (index + 1 < def.forestParts.length && def.forestParts[index + 1]!.from <= s) index++;
    const strip = def.forestParts[index]!;
    part = strip.part;
    reverse = strip.reverseEnd !== undefined;
    along = strip.reverseEnd !== undefined ? strip.reverseEnd - s : s - strip.from;
  }
  const data = stands[part];
  if (!data) return;
  const i = Math.max(0, Math.min(stage.xs.length - 2, Math.round(s)));
  const dx = x - stage.xs[i]!, dz = z - stage.zs[i]!;
  const d = Math.hypot(dx, dz);
  if (d >= 90) return;
  const left = dx * (stage.zs[i + 1]! - stage.zs[i]!) >= dz * (stage.xs[i + 1]! - stage.xs[i]!);
  const side = left !== reverse ? 0 : 4;
  const row = Math.min(data.length / 32 - 1, Math.max(0, along / 20));
  const col = Math.min(3, Math.max(0, (d - 10) / 20));
  const r = Math.floor(row), c = Math.floor(col);
  // Keep the transition close to the boundary between two surveyed rows.
  const alongWeight = smooth(0, 1, row - r);
  let weight = 0, cover = 0, height = 0, birch = 0, pine = 0;
  for (let j = 0; j < 2; j++) {
    for (let k = 0; k < 2; k++) {
      const w = (j ? alongWeight : 1 - alongWeight) * (k ? col - c : 1 - (col - c));
      const p = (r + j) * 32 + (side + c + k) * 4;
      if (!w || data[p] === '-') continue;
      weight += w;
      cover += w * (data.charCodeAt(p) - 97);
      height += w * (data.charCodeAt(p + 1) - 97);
      birch += w * (data.charCodeAt(p + 2) - 97);
      pine += w * (data.charCodeAt(p + 3) - 97);
    }
  }
  if (!weight) return;
  const unit = 1 / (25 * weight);
  const local = weight * smooth(90, 70, d);
  const blend = (base: number, value: number) => base + local * (value - base);
  const leaf = local === 1 ? birch * unit : blend(stage.broadleafAt(x, z, s)!, birch * unit);
  const conifer = local === 1 ? pine * unit : blend(stage.pineAt(x, z, s)!, pine * unit);
  const pineShare = Math.min(1 - leaf, conifer);
  const metres = local === 1 ? height * unit * 30 : blend(stage.treeHeightAt(x, z, s)!, height * unit * 30);
  const closure = local === 1 ? cover * unit : blend(stage.forestAt(x, z, s, d), cover * unit);
  return {
    birch: leaf, pine: pineShare, height: metres, cover: closure, local,
    // Crown cover alone cannot distinguish small crowded stems from tall, open pines.
    young: local * smooth(12, 6, metres) * smooth(1, 3, metres),
    maturePine: local * smooth(0.25, 0.7, pineShare) * smooth(8, 15, metres),
    competition: local * (smooth(0.35, 0.85, closure) - 0.5),
  };
}
