/**
 * The picture's effects by name, each with what sets its size as a share of its ordinary one, for the timing of them
 * (effectTimes.ts). Next to nothing is as good as off: the pass is still there, but has no pixels to work on.
 */
export type Effects = Map<string, (share: number) => void>;
