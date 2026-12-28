/** Builds a stage's landscape off the main thread (prepareLandscape.ts), from what the page has loaded: the worker carries no stage data. */

import { loadedGround } from '../physics/ground';
import type { GroundData } from '../physics/real/ground';
import { Stage, type StageDef } from '../physics/stage';
import { farLandOf, type FarLandData } from './farLandData';
import { makeLandscape } from './landscape';
import { packLandscape, type Scenery, type Tile } from './landscapeData';
import { useStands } from './standAt';

export interface LandscapeJob {
  def: StageDef;
  /** The real ground of the stage's parts, by part. */
  ground: [string, GroundData][];
  stands: Record<string, string>;
  farLand: FarLandData | null;
}
/** How far it has come (0–1), then the finished landscape and the time its parts took. */
export type LandscapeMessage = number | { tiles: Tile[]; scenery: Scenery; ms: Record<string, number> };

self.onmessage = ({ data: { def, ground, stands, farLand } }: MessageEvent<LandscapeJob>) => {
  for (const [part, data] of ground) loadedGround.set(part, data);
  useStands(stands);
  const ms: Record<string, number> = {};
  let since = performance.now();
  const lap = (name: string) => {
    const now = performance.now();
    ms[name] = now - since;
    since = now;
  };
  const stage = new Stage(def);
  lap('road');
  const making = makeLandscape(stage, farLand && farLandOf(def, farLand), lap);
  let r;
  while (!(r = making.next()).done) self.postMessage(r.value satisfies LandscapeMessage);
  const { tiles, scenery } = packLandscape(r.value);
  const { index, positions, colors, idx, trees } = scenery.ring;
  const arrays = [index, positions, colors, idx, ...trees, ...[...tiles, ...scenery.lakes].flatMap((tile) => [tile.index, ...Object.values(tile.attributes)])];
  self.postMessage({ tiles, scenery, ms } satisfies LandscapeMessage, { transfer: arrays.map((a) => a.buffer as ArrayBuffer) });
};
