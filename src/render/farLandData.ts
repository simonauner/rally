/** The real land far beyond the road, as numbers; farLand.ts draws it. */

import { Grid, wellPacked } from '../physics/ground';
import type { GroundPacked } from '../physics/real/ground';
import type { StageDef } from '../physics/stage';

/** A generated file in farland/ (tools/stages/farland.py): both grids `cell` m apart in the part's frame, the trees in metres, -1 on water. */
export interface FarLandData {
  cell: number;
  /** The ground's packed steps per metre. */
  perMetre: number;
  ground: GroundPacked;
  trees: GroundPacked;
}

/** The land beyond a stage's real ground, in the stage's frame, the ground under its lakes SINK m down. NaN outside it. */
export interface FarLand {
  cell: number;
  ground(x: number, z: number): number;
  trees(x: number, z: number): number;
}

/** The stages that have far land, by name: a file for the stage's first part, in whose frame it lies. */
const storJangen = () => import('./farland/storJangen');
const FILES: Record<string, () => Promise<{ FAR_LAND: FarLandData }>> = {
  'Stor-Jangen': storJangen,
  'Stor-Jangen baklänges': storJangen,
  Grinsbol: () => import('./farland/grinsbol'),
  'Önskanäs': () => import('./farland/onskanas'),
  'Ämten': () => import('./farland/amten'),
  'Västerbäck': () => import('./farland/vasterback'),
  Ytterkolksele: () => import('./farland/ytterkolksele'),
};

/** Where the far land takes over from the ring (m from the road), about the end of the real 20 m ground. */
export const FAR_FROM = 260;
/** How far the far land lies under the ring where they overlap (m), and under its lakes' water. */
export const SINK = 3;

/** The file of a stage's far land, or null where it has none or it cannot be read: the hills beyond the real ground are then made up (stage.ts). */
export async function loadFarLandData(def: StageDef): Promise<FarLandData | null> {
  const file = FILES[def.name];
  if (!def.ground?.length || !file) return null;
  try {
    const data = (await file()).FAR_LAND;
    if (!wellPacked(data.ground[2]) || !wellPacked(data.trees[2])) throw new Error('not a packed grid');
    return data;
  } catch (e) {
    console.warn('No far land:', e);
    return null;
  }
}

/** The far land in the frame of the stage. */
export function farLandOf(def: StageDef, { cell, perMetre, ground, trees }: FarLandData): FarLand {
  const part = def.ground![0]!;
  const [g, t] = [new Grid(part, ground, cell, perMetre), new Grid({ ...part, y: 0 }, trees, cell, 1)];
  return { cell, ground: (x, z) => g.at(x, z) - SINK * Math.min(1, Math.max(0, -t.at(x, z))), trees: (x, z) => t.at(x, z) };
}

export async function loadFarLand(def: StageDef): Promise<FarLand | null> {
  const data = await loadFarLandData(def);
  return data && farLandOf(def, data);
}
