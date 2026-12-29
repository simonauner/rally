import { renderGroup, uniform } from 'three/tsl';

/** Seconds in the stage, independent of the camera and the renderer's wall clock. */
export const sceneTime = uniform(0).setGroup(renderGroup);
export const previousSceneTime = uniform(0).setGroup(renderGroup);

export function advanceSceneTime(dt: number) {
  // Update even at rest so temporal anti-aliasing sees zero motion in the vegetation.
  previousSceneTime.value = sceneTime.value;
  sceneTime.value += dt;
}
