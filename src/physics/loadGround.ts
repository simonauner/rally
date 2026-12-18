/**
 * Loading the parts' real ground. Apart from ground.ts, which the sync server bundles with the stages: the server builds
 * no stage, and its bundler would otherwise take in every ground file (over 20 MB).
 */

import { loadedGround, type GroundPart } from './ground';
import { GROUND_FILES } from './real/ground';
import { GROUND_STAGES } from './real/groundFiles';

/** Loads the ground of these parts (each stage's file once), so a Stage built afterwards stands on it. */
export async function loadGround(parts: GroundPart[] | undefined): Promise<void> {
  await Promise.all(
    (parts ?? []).map(async ({ part, data }) => {
      if (!data && !loadedGround.has(part)) loadedGround.set(part, (await GROUND_STAGES[GROUND_FILES[part]!]!()).GROUND[part]!);
    }),
  );
}
