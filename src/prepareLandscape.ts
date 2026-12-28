/**
 * Has a worker build a stage's landscape from the moment the stage is chosen, while the player picks a car and tyres, so
 * the loading screen has less to wait for and the page never stops for it. One stage at a time: choosing another drops the last.
 */

import { loadedGround } from './physics/ground';
import { loadGround } from './physics/loadGround';
import type { StageDef } from './physics/stage';
import { loadFarLandData } from './render/farLandData';
import { standsOf } from './render/forestStand';
import type { groundCache } from './render/groundCache';
import { restoreLandscape, type Landscape } from './render/landscapeData';
import type { LandscapeJob, LandscapeMessage } from './render/landscapeWorker';

type Built = { landscape: Landscape; ms: Record<string, number> };
interface Job {
  def: StageDef;
  progress: number;
  onProgress?: (progress: number) => void;
  worker?: Worker;
  dropped?: boolean;
  built: Promise<Built | null>;
}

let job: Job | undefined;
let cache: ReturnType<typeof groundCache> | null = null;
let withFarLand = true;

/** Where finished landscapes are kept between visits, if anywhere, and whether stages get their real far land (main.ts). */
export function landscapesFrom(kept: typeof cache, farLand: boolean) {
  cache = kept;
  withFarLand = farLand;
}

/** Whether a job builds this stage: the same road, whatever light it is driven in. */
const builds = (def: StageDef) => job?.def.points === def.points;

/** Starts on the landscape of a chosen stage, unless it is under way or kept from an earlier visit. */
export function prepareLandscape(def: StageDef) {
  if (!builds(def)) start(def, true);
}

/** The landscape of a stage that isn't kept, from the job under way or a new one; null if no worker can build it, and the page has to. */
export async function builtLandscape(def: StageDef, onProgress: (progress: number) => void): Promise<Built | null> {
  if (!builds(def)) start(def, false);
  const mine = job!;
  mine.onProgress = onProgress;
  onProgress(mine.progress);
  const built = await mine.built;
  // The scene has it now.
  if (job === mine) job = undefined;
  return built;
}

function start(def: StageDef, unlessKept: boolean) {
  if (job) {
    job.dropped = true;
    job.worker?.terminate();
  }
  const mine: Job = (job = { def, progress: 0, built: Promise.resolve(null) });
  mine.built = (async () => {
    if (unlessKept && (await cache?.has(def))) {
      // Should it be gone when the stage loads, builtLandscape starts anew.
      if (job === mine) job = undefined;
      return null;
    }
    return build(mine);
  })().catch((e: unknown) => {
    if (!mine.dropped) console.warn('The landscape is built on the page:', e);
    return null;
  });
}

async function build(mine: Job): Promise<Built | null> {
  if (typeof Worker === 'undefined') return null;
  const { def } = mine;
  const [{ default: LandscapeWorker }, farLand] = await Promise.all([import('./render/landscapeWorker?worker&inline'), withFarLand ? loadFarLandData(def) : null, loadGround(def.ground)]);
  if (mine.dropped) return null;
  const worker = (mine.worker = new LandscapeWorker());
  try {
    return await new Promise<Built | null>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<LandscapeMessage>) => {
        if (typeof data === 'number') {
          mine.progress = data;
          mine.onProgress?.(data);
          return;
        }
        try {
          const landscape = restoreLandscape(data.tiles, data.scenery, !!farLand);
          resolve(landscape ? { landscape, ms: data.ms } : null);
        } catch (e) {
          reject(e);
        }
      };
      worker.onerror = (e) => reject(e.message);
      worker.onmessageerror = reject;
      const ground = (def.ground ?? []).flatMap(({ part, data }): LandscapeJob['ground'] => (!data && loadedGround.has(part) ? [[part, loadedGround.get(part)!]] : []));
      worker.postMessage({ def, ground, stands: standsOf(def), farLand } satisfies LandscapeJob);
    });
  } finally {
    worker.terminate();
  }
}
