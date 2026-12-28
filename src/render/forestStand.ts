/** The forest's strips (standAt.ts) with every stage's data in place. */

import type { StageDef } from '../physics/stage';
import { useStands } from './standAt';
import { stands } from './standData';

useStands(stands);

/** The strips a stage's forest is read from, by part. */
export const standsOf = ({ name, forestParts }: StageDef) =>
  Object.fromEntries((forestParts?.map(({ part }) => part) ?? [name]).flatMap((part) => (Object.hasOwn(stands, part) ? [[part, stands[part]!]] : [])));

export { forestStand, hasStands } from './standAt';
