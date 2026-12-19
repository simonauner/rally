import * as THREE from 'three/webgpu';
import { lightAt } from './physics/lightAt';
import { type Light, START_S, Stage, type StageDef } from './physics/stage';
import { buildStage } from './render/stage';
import { applyLight, LIGHTS, sunwardSky } from './render/lighting';
import { SPRUCE_REACH } from './render/trees';
import { applyWeather, Precipitation } from './render/weather';
import type { Weather } from './physics/weather';
import { SHADOW_SIZE } from './quality';

/** Road built beyond the start, so its end lies out of view (m). */
const VIEW = 200;
/** Where the car selector parks the car on a lent stage (m along the road), facing the start gantry. */
export const PICKER_S = START_S - 12;
/** How far from that car its camera circles (m); no crown reaches into the circle, so the camera never has to dodge one. */
export const PICKER_ORBIT = 10;

/** The stage lent to the car selector, which parks its car at the start line. */
export interface Backdrop {
  scene: THREE.Scene;
  stage: Stage;
  /** The coming stage's time of day, if lent for one. */
  stageLight?: Light;
  /** Moves the sun's shadow over the parked car. */
  focus(center: THREE.Vector3): void;
  /** Changes the time of day, keeping the weather. */
  relight(light: Light): void;
  /** Moves the rain or snowfall along with the camera. */
  update(dt: number, camera: THREE.Vector3, time: number): void;
}

export interface MenuScene {
  /** Lends the stage in the given light and weather, or the player's clock and clear weather; the caller runs the loop. */
  lend(light?: Light, weather?: Weather): Backdrop;
  dispose(): void;
}

/** The start of a stage behind the car screens, built once and lent to each of them in the coming stage's theme. */
export function menuScene(def: StageDef): MenuScene {
  const stage = new Stage(def);
  const scene = new THREE.Scene();
  sunwardSky(scene);
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 });
  sun.shadow.bias = -0.0004;
  // The same as in the game (main.ts), or the cars in the garage and car dealer self-shadow in blotches.
  sun.shadow.normalBias = 0.04;
  scene.add(hemi, sun, sun.target);

  // The car selector's camera circles the parked car: a clearing a crown wider than its circle, so none is in its way.
  const parked = stage.poseAt(PICKER_S);
  for (const t of stage.trunks) if (Math.hypot(t.x - parked.x, t.z - parked.z) < PICKER_ORBIT + SPRUCE_REACH * t.scale + 0.5) t.hidden = true;
  // Only the start, where the car selector parks: the whole stage takes seconds to build.
  scene.add(buildStage(stage, [[0, START_S + VIEW]]));
  let precipitation: Precipitation | null = null;
  let shownLight: Light = 'day';
  const center = new THREE.Vector3(parked.x, stage.heightAt(parked.x, parked.z), parked.z);
  const focus = (at: THREE.Vector3) => {
    center.copy(at);
    sun.target.position.copy(center);
    sun.position.copy(center).add(new THREE.Vector3(...LIGHTS[shownLight].sunOffset));
  };
  const setLight = (time = lightAt(new Date()), weather: Weather = 'clear') => {
    shownLight = time;
    const light = LIGHTS[time];
    applyLight(scene, hemi, sun, light);
    // Faint moonlight at night, so the car shows; the stage's night stays pitch black.
    if (time === 'night') {
      hemi.intensity = 0.08;
      sun.intensity = 0.12;
    }
    applyWeather(scene, hemi, sun, weather);
    if (precipitation) {
      scene.remove(precipitation.mesh);
      precipitation.mesh.geometry.dispose();
      (precipitation.mesh.material as THREE.Material).dispose();
    }
    precipitation = weather === 'rain' || weather === 'snowfall' ? new Precipitation(weather, light.headlights) : null;
    if (precipitation) scene.add(precipitation.mesh);
    focus(center);
  };

  return {
    lend(light, weather) {
      const lent: Backdrop = {
        scene,
        stage,
        stageLight: light,
        focus,
        relight: (time) => setLight(time, weather),
        update: (dt, at) => precipitation?.update(dt, at),
      };
      setLight(light, weather);
      return lent;
    },
    dispose() {
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => m.dispose());
      });
    },
  };
}
