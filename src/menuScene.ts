import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { Sound } from './audio';
import { driveAlongRoad, turnAt } from './physics/autopilot';
import { Car } from './physics/car';
import { CARS } from './physics/params';
import { lightAt } from './physics/lightAt';
import { TREE_TOP } from './physics/world';
import { type Light, START_S, Stage, type StageDef } from './physics/stage';
import { CarMesh, carModelReady, loadCarModel } from './render/carMesh';
import { Dust } from './render/dust';
import { buildStage } from './render/stage';
import { applyLight, graded, Headlights, LIGHTS, sunwardSky } from './render/lighting';
import { toonOutlines } from './render/outline';
import { SPRUCE_REACH } from './render/trees';
import { placeSun, withSun } from './render/sunRays';
import { applyWeather, Precipitation } from './render/weather';
import type { Weather } from './physics/weather';
import { t } from './i18n';
import { settings } from './settings';
import { SHADOW_SIZE } from './quality';

const DT = 1 / 240;
/** The car starts this far before the corner and is swapped this far after it (m). */
const RUN_IN = 150;
const RUN_OUT = 220;
/** Road built beyond what the cars drive, so its ends lie out of view. */
const VIEW = 200;
/** How far the wheel tracks' relief shows (m): the still camera sees the side roads' worn joins far past the game's 70 m. */
const TRACK_REACH = 150;
/** The camera sees the road this far before and after the corner with no tree in front of it (m). */
const CLEAR = 60;
/** A tree hides what lies within this of its trunk, and reaches this high at scale 1: the birches' crowns, the tallest (m). */
const CROWN = 3;
const CROWN_TOP = 1.4 * TREE_TOP;
/** Where the car selector parks the car on a lent stage (m along the road), facing the start gantry. */
export const PICKER_S = START_S - 12;
/** How far from that car its camera circles (m); no crown reaches into the circle, so the camera never has to dodge one. */
export const PICKER_ORBIT = 10;

// Lucide's volume-2 and volume-x (lucide-static 1.81.0, ISC).
const icon = (paths: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const VOLUME_ON = icon(
  '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>',
);
const VOLUME_OFF = icon(
  '<path d="M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z"/><path d="m16.5 14.5 5-5"/><path d="m16.5 9.5 5 5"/>',
);

/**
 * The size and framing of the photos shown while the page loads, with the corner `anchor` heights in from the left.
 * index.html places them by the same numbers. They cover windows up to 2.39:1.
 */
const PHOTO = { width: 3960, height: 1440, anchor: 1.1 };

/** The menu's stage lent to the car selector, which parks its car at the start line instead of the passing cars. */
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
  /** Shows the scene behind the menus and runs the loop, in the given light and weather or the player's clock and clear weather. */
  play(light?: Light, weather?: Weather): void;
  /** Lends the stage, without the passing cars, in the same light and weather as play(); the caller runs the loop until the next play(). */
  lend(light?: Light, weather?: Weather): Backdrop;
  /** Renders one frame without cars at the size of PHOTO, for tools/menuPhotos.html. */
  photo(light: Light): void;
  /** Stops the loop; the scene stays until the next play(). */
  stop(): void;
  dispose(): void;
}

/**
 * The menu background: a fixed camera above the stage's sharpest gravel corner (snow on
 * winter stages), where the autopilot drives past with one car at a time, a new model each lap.
 */
export function menuScene(renderer: THREE.WebGPURenderer, def: StageDef): MenuScene {
  const stage = new Stage(def);
  const surface = def.winter ? 'snow' : 'gravel';
  const scene = new THREE.Scene();
  sunwardSky(scene);
  const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.5, 1500);
  const outlineColor = uniform(new THREE.Color(0x1c1c24));
  const outlinePass = toonOutlines(scene, camera, outlineColor);
  const pipeline = new THREE.RenderPipeline(renderer, outlinePass);
  pipeline.outputNode = graded(withSun(outlinePass.getTextureNode('output'), outlinePass.getTextureNode('depth').r));
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 });
  sun.shadow.bias = -0.0004;
  // The same as in the game (main.ts), or the cars in the garage and car dealer self-shadow in blotches.
  sun.shadow.normalBias = 0.04;
  scene.add(hemi, sun, sun.target);
  const headlights = new Headlights();
  scene.add(headlights.group);

  // Sharpest gravel/snow corner (surfaces has one entry per metre), with the camera high up on its outside so the car comes towards the camera.
  let corner = 0;
  for (let s = START_S + RUN_IN; s < stage.length - RUN_OUT; s += 5) {
    const gravel = stage.surfaces.slice(s - 60, s + 60).every((x) => x === surface);
    if (gravel && Math.abs(turnAt(stage, s)) > Math.abs(turnAt(stage, corner))) corner = s;
  }
  const apex = stage.poseAt(corner);
  const a = stage.poseAt(corner - 30);
  const b = stage.poseAt(corner + 30);
  const out = new THREE.Vector2(apex.x - (a.x + b.x) / 2, apex.z - (a.z + b.z) / 2).normalize();
  const apexY = stage.heightAt(apex.x, apex.z);
  const look = new THREE.Vector3(apex.x, apexY + 1, apex.z);
  camera.position.set(apex.x + out.x * 42, 0, apex.z + out.y * 42);
  camera.position.y = Math.max(apexY, stage.heightAt(camera.position.x, camera.position.z)) + 22;
  // The camera stands in the forest, whose tallest trees reach up past it: none is drawn between it and the corner.
  const eye = camera.position;
  for (let s = corner - CLEAR; s <= corner + CLEAR; s += 2) {
    const p = stage.poseAt(s);
    const [dx, dz, dy] = [p.x - eye.x, p.z - eye.z, stage.heightAt(p.x, p.z) - eye.y];
    for (const t of stage.trunks) {
      // The point on the line of sight nearest the tree, seen from above.
      const k = Math.min(1, Math.max(0, ((t.x - eye.x) * dx + (t.z - eye.z) * dz) / (dx * dx + dz * dz)));
      const beside = Math.hypot(t.x - eye.x - dx * k, t.z - eye.z - dz * k);
      if (beside < CROWN && t.y + CROWN_TOP * (t.tall ?? t.scale) > eye.y + dy * k) t.hidden = true;
    }
  }
  // The car selector's camera circles the parked car: a clearing a crown wider than its circle, so none is in its way.
  const parked = stage.poseAt(PICKER_S);
  for (const t of stage.trunks) if (Math.hypot(t.x - parked.x, t.z - parked.z) < PICKER_ORBIT + SPRUCE_REACH * t.scale + 0.5) t.hidden = true;
  // Only the corner and the start, where the car selector parks: the whole stage takes seconds to build.
  scene.add(buildStage(stage, [[corner - RUN_IN - VIEW, corner + RUN_OUT + VIEW], [0, START_S + VIEW]], TRACK_REACH));
  // The light follows the player's clock unless given otherwise; re-read every time the menu is shown.
  let precipitation: Precipitation | null = null;
  let shownLight: Light = 'day';
  // The lamps stay in the scene in daylight too, only dark (Headlights.off), so a change of light compiles nothing.
  let lampsOn = false;
  const setLight = (time = lightAt(new Date()), weather: Weather = 'clear') => {
    shownLight = time;
    const light = LIGHTS[time];
    applyLight(scene, hemi, sun, light);
    // Faint moonlight at night so the track shows between cars; the stage's night stays pitch black.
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
    outlineColor.value.setHex(light.outline);
    sun.position.set(apex.x + light.sunOffset[0], apexY + light.sunOffset[1], apex.z + light.sunOffset[2]);
    sun.target.position.copy(look);
    lampsOn = light.headlights;
    if (!lampsOn) headlights.off();
  };
  camera.lookAt(look);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const toCar = new THREE.Vector3();

  const holder = new THREE.Group();
  const dust = new Dust();
  scene.add(holder, dust.mesh);
  let car: Car;
  let mesh: CarMesh;
  let lap = 0;
  let lapTime = 0;
  let throttle = 0;
  let braking = false;
  let sound: Sound | null = null;
  // The speaker mutes only the cars; hidden when all sound is already off.
  const mute = document.createElement('button');
  mute.id = 'menu-cars-mute';
  const showMute = () => {
    mute.innerHTML = settings.menuCars ? VOLUME_ON : VOLUME_OFF;
    mute.title = mute.ariaLabel = settings.menuCars ? t('Stäng av bilarnas ljud', "Mute the cars") : t('Sätt på bilarnas ljud', "Unmute the cars");
  };
  mute.onclick = () => {
    settings.menuCars = !settings.menuCars;
    showMute();
  };
  showMute();
  const nextCar = () => {
    const model = CARS[lap % CARS.length]!;
    // The current car keeps driving until the next model is loaded.
    if (!carModelReady(model)) return void loadCarModel(model).catch(() => {});
    lap++;
    void loadCarModel(CARS[lap % CARS.length]!).catch(() => {});
    car = new Car(model.make(), stage);
    const p = stage.poseAt(corner - RUN_IN);
    car.reset(p.x, p.z, p.heading, 20);
    holder.clear();
    // Released, or every lap would keep its car's geometry and shaders for as long as the menu runs.
    mesh?.dispose();
    mesh = new CarMesh(car, model);
    mesh.addTo(holder);
    lapTime = 0;
  };
  nextCar();

  // The corner ends up to the left of the main menu, which sits on the right (as in the car selector).
  const resize = () => {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.setViewOffset(w, h, w > 900 ? w * 0.19 : 0, 0, w, h);
  };
  let acc = 0;
  let last = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    // A showroom car may still be compiling, which leaves its target set between steps (showroom's compile, carSelect.ts).
    renderer.setRenderTarget(null);
    renderer.setMRT(null);
    placeSun(camera, sun);
    // The first car's model is still loading; show the empty track meanwhile.
    if (!car) nextCar();
    if (!car) return void pipeline.render();
    for (acc += dt; acc >= DT; acc -= DT) {
      const input = driveAlongRoad(stage, car);
      throttle = input.throttle;
      braking = input.brake > 0.05;
      car.step(DT, input);
    }
    lapTime += dt;
    // New car once this one has driven out of view, or got stuck somewhere.
    if (stage.project(car.pos.x, car.pos.z).s > corner + RUN_OUT || lapTime > 40) nextCar();
    car.damageEvents.length = 0;
    mesh.update();
    if (lampsOn) headlights.update(car);
    mesh.setLamps(lampsOn, car.lamps, braking);
    dust.update(car, stage, dt, camera.position);
    precipitation?.update(dt, camera.position);
    // The engine sound fades in as the car approaches the camera and follows it from side to side.
    toCar.subVectors(car.pos, camera.position);
    const dist = toCar.length();
    sound?.setVolume(settings.menuCars ? Math.min(1, (30 / dist) ** 2) : 0, toCar.dot(right) / dist);
    mute.hidden = !settings.sound;
    sound?.update(car, throttle);
    pipeline.render();
  };

  return {
    play(light, weather) {
      setLight(light, weather);
      holder.visible = dust.mesh.visible = true;
      resize();
      addEventListener('resize', resize);
      document.body.classList.add('menu-scene');
      last = performance.now();
      sound = new Sound();
      document.body.append(mute);
      renderer.setAnimationLoop(frame);
    },
    lend(light, weather) {
      const center = look.clone();
      const lent: Backdrop = {
        scene,
        stage,
        stageLight: light,
        focus(at) {
          center.copy(at);
          sun.target.position.copy(center);
          sun.position.copy(center).add(new THREE.Vector3(...LIGHTS[shownLight].sunOffset));
        },
        relight(time) {
          setLight(time, weather);
          holder.visible = dust.mesh.visible = lampsOn = false;
          headlights.off();
          lent.focus(center);
        },
        update: (dt, at) => precipitation?.update(dt, at),
      };
      lent.relight(light ?? shownLight);
      return lent;
    },
    photo(light) {
      setLight(light);
      holder.visible = dust.mesh.visible = lampsOn = false;
      headlights.off();
      const { width, height, anchor } = PHOTO;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.setViewOffset(width, height, width / 2 - anchor * height, 0, width, height);
      placeSun(camera, sun);
      pipeline.render();
    },
    stop() {
      // The canvas covers the loading photo while the scene plays; whatever comes next must not show it.
      delete document.documentElement.dataset.photo;
      renderer.setAnimationLoop(null);
      sound?.close();
      sound = null;
      mute.remove();
      removeEventListener('resize', resize);
      document.body.classList.remove('menu-scene');
    },
    dispose() {
      this.stop();
      // The outline pass's render targets and its listeners on the materials go with its own dispose, not the pipeline's.
      pipeline.dispose();
      outlinePass.dispose();
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => m.dispose());
      });
    },
  };
}
