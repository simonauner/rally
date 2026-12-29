// Dev-only page (dust.html): a car driven along a flat road at a set speed, slide angle, steering and wheelspin, with the
// game's own dust, to see the spray from any angle without driving. The car isn't simulated: it slides along +z as set,
// and its wheels turn at the speed of the road under them (plus the spin on the driven ones), which is all Dust reads.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Car } from './physics/car';
import { CARS } from './physics/params';
import { FlatWorld } from './physics/specs';
import { SURFACES, type SurfaceId } from './physics/surfaces';
import type { Weather } from './physics/weather';
import { CarMesh, loadCarModel } from './render/carMesh';
import { Dust, POOL, stylesFor, type DustStyle } from './render/dust';
import { LOOSE_BODY, LOOSE_RIDGE, type RoadUnder } from './render/roadShape';
import { TyreMarks } from './render/tyreMarks';
import { raining } from './render/weather';
import { applyLight, LIGHTS } from './render/lighting';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
// Every control takes its value from the address (`?surface=mud&kmh=80&slide=25&steer=-15&spin=4&slow=0.25`), and a change
// goes back into it. `&cam=x,y,z,fov` places the camera behind the car's start and hides the panel, and `&t=1.5` runs that
// many seconds before the first picture: for headless Chrome's --screenshot with `?webgl`.
const params = new URLSearchParams(location.search);
const [camX = -3, camY = 1.4, camZ = -6, fov = 40] = params.get('cam')?.split(',').map(Number) ?? [];
if (params.has('cam')) $('panel').style.display = $('tune').style.display = 'none';
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: params.has('webgl') });
await renderer.init();
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 200);
camera.position.set(camX, camY, camZ);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.4, 0);
const hemi = new THREE.HemisphereLight();
const sun = new THREE.DirectionalLight();
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.04; // as in the game (main.ts)
const holder = new THREE.Group();
scene.add(hemi, sun, sun.target, holder);
applyLight(scene, hemi, sun, LIGHTS.day);
scene.fog = null;

// Specks on a tile, so the ground's movement shows; the tile is tinted per surface.
const TILE = 4;
const speck = document.createElement('canvas');
speck.width = speck.height = 256;
const g = speck.getContext('2d')!;
g.fillStyle = '#fff';
g.fillRect(0, 0, 256, 256);
for (let i = 0; i < 900; i++) {
  g.fillStyle = `rgba(0,0,0,${Math.random() * 0.25})`;
  g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 4, 2 + Math.random() * 4);
}
const texture = new THREE.CanvasTexture(speck);
texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
texture.colorSpace = THREE.SRGBColorSpace;
const SIZE = 160;
texture.repeat.set(SIZE / TILE, SIZE / TILE);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), new THREE.MeshToonMaterial({ map: texture }));
floor.receiveShadow = true;
scene.add(floor);
const GROUND: Record<SurfaceId, number> = { gravel: 0xb8a98c, mud: 0x5e4a38, snow: 0xeef2f6, snowbank: 0xeef2f6, water: 0x6d8794, asphalt: 0x57595e };

const resize = () => {
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
resize();
addEventListener('resize', resize);

const rainInputs = ['dropSize', 'dropAmount', 'streakAmount', 'flowSpeed'] as const;
const UNITS: Record<string, string> = { kmh: 'km/h', slide: '°', steer: '°', spin: 'm/s', slow: '×', dropSize: '×', dropAmount: '×', streakAmount: '×', flowSpeed: '×' };
const inputs = ['car', 'surface', 'road', 'weather', 'kmh', 'slide', 'steer', 'spin', 'slow', ...rainInputs] as const;
const value = (id: (typeof inputs)[number]) => $<HTMLInputElement>(id).value;
const carSelect = $<HTMLSelectElement>('car');
carSelect.innerHTML = CARS.map((m) => `<option>${m.make().name}</option>`).join('');
for (const id of inputs) {
  const el = $<HTMLInputElement>(id);
  const wanted = params.get(id);
  if (wanted !== null) el.value = id === 'car' ? (CARS.map((m) => m.make().name).find((n) => n.toLowerCase().includes(wanted.toLowerCase())) ?? el.value) : wanted;
  const out = el.parentElement!.querySelector('output');
  const show = () => out && (out.textContent = `${el.value} ${UNITS[id]}`);
  show();
  el.addEventListener('input', () => {
    show();
    params.set(id, el.value);
    history.replaceState(null, '', `?${params}`.replace(/=(?=&|$)/g, '').replaceAll('%2C', ','));
  });
}

// The right panel edits the styles Dust reads in place, so a change shows on the next particles. It lists what was changed,
// with the scene it was set at, to paste back as the values to put in dust.ts.
type Field = Exclude<{ [K in keyof DustStyle]-?: DustStyle[K] extends number | undefined ? K : never }[keyof DustStyle], undefined>;
const FIELDS: [Field, number, number, number][] = [
  ['perSpeed', 0, 2, 0.05],
  ['speedMin', 0, 30, 0.5],
  ['perSlip', 0, 25, 0.5],
  ['slipMin', 0, 5, 0.1],
  ['mixShare', 0, 1, 0.01],
  ['life', 0.05, 3, 0.05],
  ['size', 0.01, 0.5, 0.01],
  ['grow', 0, 1.5, 0.01],
  ['gravity', -2, 12, 0.5],
  ['drag', 0, 5, 0.1],
  ['lift', 0, 6, 0.1],
  ['carry', 0, 1, 0.05],
  ['side', 0, 1, 0.05],
  ['tread', 0, 45, 1],
  ['stretch', 0, 0.3, 0.01],
  ['grains', 0, 0.05, 0.001],
  ['streak', 0, 3, 0.1],
];
const DEFAULTS: Partial<Record<Field, number>> = { carry: 0.3, mixShare: 0.5, stretch: 0, slipDelay: 0, speedMin: 0 };
const hex = (n: number) => `0x${n.toString(16).padStart(6, '0')}`;
/** Each edited style's values as they were, and the name it is listed under. */
const original = new Map<DustStyle, { name: string; values: DustStyle }>();
const scene_ = () => `${value('surface')}, ${value('weather')}, ${value('kmh')} km/h, sladd ${value('slide')}°, hjul ${value('steer')}°, spinn ${value('spin')} m/s`;
const listChanges = () => {
  const lines = [...original].flatMap(([st, { name, values }]) => {
    const changed = (Object.keys(st) as (keyof DustStyle)[]).filter((k) => typeof st[k] === 'number' && st[k] !== (values[k] ?? DEFAULTS[k as Field]));
    const show = (k: keyof DustStyle, v: unknown) => (k === 'color' ? hex(v as number) : String(v ?? DEFAULTS[k as Field]));
    return changed.length ? [`${name}: ${changed.map((k) => `${k} ${show(k, values[k])} → ${show(k, st[k])}`).join(', ')}`] : [];
  });
  const rain = rainInputs.filter((id) => +value(id) !== 1);
  if (rain.length) lines.push('Regn på bilen: ' + rain.map((id) => id + '=' + value(id)).join(', '));
  $<HTMLTextAreaElement>('changes').value = lines.length ? [scene_(), ...lines].join('\n') : '';
};
const onRoad = () => value('surface') === 'gravel' || value('surface') === 'asphalt';
/** The road under the wheels as `Väg` says; pools a metre long, seven metres apart, or one the car never leaves. */
const under = (z: number): RoadUnder => {
  const road = value('road');
  const pool = road === 'pöl' || (road === 'spår med pölar' && ((z % 7) + 7) % 7 < 1);
  return { loose: road === 'löst grus' ? LOOSE_RIDGE : road === 'bredvid spåren' ? LOOSE_BODY : 0, pool };
};
const tuneFields = () => {
  $('roadRow').hidden = !onRoad();
  $('rainControls').hidden = value('weather') !== 'rain';
  const wet = value('weather') !== 'clear';
  const main = stylesFor(wet)[value('surface') as SurfaceId];
  const pools = wet && onRoad() ? ([[POOL, 'pöl'], [POOL.mix!, 'pöl: droppar']] as [DustStyle, string][]) : [];
  const box = $('fields');
  box.replaceChildren();
  for (const [st, name] of [[main, value('surface')], ...(main.mix ? [[main.mix, `${value('surface')} mix`]] : []), ...(main.mix?.mix ? [[main.mix.mix, `${value('surface')} droppar`]] : []), ...pools] as [DustStyle, string][]) {
    if (!original.has(st)) original.set(st, { name, values: { ...st } });
    const head = document.createElement('h3');
    head.textContent = name;
    const color = document.createElement('label');
    color.innerHTML = `color <input type="color" value="#${st.color.toString(16).padStart(6, '0')}" /><span></span>`;
    color.querySelector('input')!.oninput = (e) => {
      st.color = parseInt((e.target as HTMLInputElement).value.slice(1), 16);
      listChanges();
    };
    box.append(head, color);
    for (const [key, min, max, step] of FIELDS) {
      if (key === 'mixShare' && !st.mix) continue;
      const label = document.createElement('label');
      label.innerHTML = `${key} <input type="range" min="${min}" max="${max}" step="${step}" /><output></output>`;
      const input = label.querySelector('input')!;
      const out = label.querySelector('output')!;
      input.value = String(st[key] ?? DEFAULTS[key] ?? 0);
      out.textContent = input.value;
      input.oninput = () => {
        st[key] = +input.value;
        out.textContent = input.value;
        listChanges();
      };
      box.append(label);
    }
  }
};
for (const id of ['surface', 'weather']) $(id).addEventListener('input', tuneFields);
for (const id of ['kmh', 'slide', 'steer', 'spin', ...rainInputs, 'weather', 'surface']) $(id).addEventListener('input', listChanges);
tuneFields();
listChanges();
$('copy').onclick = () => {
  listChanges();
  void navigator.clipboard.writeText($<HTMLTextAreaElement>('changes').value);
};
$('reset').onclick = () => {
  for (const id of rainInputs) {
    const input = $<HTMLInputElement>(id);
    input.value = input.defaultValue;
    input.dispatchEvent(new Event('input'));
  }
  for (const [st, { values }] of original) {
    for (const k of Object.keys(st) as (keyof DustStyle)[]) if (!(k in values)) delete st[k];
    Object.assign(st, values);
  }
  tuneFields();
  listChanges();
};

const dust = new Dust();
scene.add(dust.mesh);
const marks = new TyreMarks();
scene.add(marks.mesh);
let car: Car | null = null;
let mesh: CarMesh | null = null;
// FlatWorld keeps the surface it was made with: one per surface.
const worlds = Object.fromEntries(Object.keys(SURFACES).map((s) => [s, new FlatWorld(s as SurfaceId)])) as Record<SurfaceId, FlatWorld>;
const show = async () => {
  const model = CARS.find((m) => m.make().name === carSelect.value)!;
  await loadCarModel(model);
  if (model.make().name !== carSelect.value) return; // another car was picked while this one loaded
  const next = new Car(model.make(), new FlatWorld('asphalt'));
  // Settle on the suspension so the body sits at its height and the springs at their length.
  for (let i = 0; i < 480; i++) next.step(1 / 240, { throttle: 0, brake: 0, steer: 0, handbrake: 1 });
  if (car) next.pos.set(car.pos.x, next.pos.y, car.pos.z);
  car = next;
  holder.clear();
  mesh = new CarMesh(car, params.has('flaps') ? { ...model, decor: () => ({ ...model.decor?.(), mudflaps: 0xc8141c }) } : model);
  mesh.addTo(holder);
};
carSelect.addEventListener('change', () => void show());
await show();

const up = new THREE.Vector3();
const local = new THREE.Vector3();
const last = new THREE.Vector3();
/** Moves the car `dt` along the road as the controls say, and sets what Dust reads off it. */
const drive = (car: Car, dt: number) => {
  car.world = worlds[value('surface') as SurfaceId];
  car.world.weather = value('weather') as Weather;
  const v = +value('kmh') / 3.6;
  const slide = THREE.MathUtils.degToRad(+value('slide'));
  const steer = THREE.MathUtils.degToRad(+value('steer'));
  const spin = +value('spin');
  const p = car.params;
  car.quat.setFromAxisAngle(up.set(0, 1, 0), slide);
  car.vel.set(0, 0, v);
  // shortcut: the car drives off along +z for good; past ~100 km float precision would show, not in a session's minutes.
  car.pos.addScaledVector(car.vel, dt);
  car.speed = v;
  car.forwardSpeed = v * Math.cos(slide);
  up.set(0, 1, 0).applyQuaternion(car.quat);
  car.wheels.forEach((w, i) => {
    const def = p.wheels[i]!;
    w.steer = def.front ? steer : 0;
    // The road's speed along the wheel's own heading, as a free wheel rolls; the driven ones spin on top of it.
    const heading = slide + w.steer;
    const driven = def.front ? p.frontShare > 0 : p.frontShare < 1;
    w.omega = (v * Math.cos(heading) + (driven ? spin : 0)) / p.wheelRadius;
    w.spin += w.omega * dt;
    w.tanAlpha = Math.tan(heading);
    w.contact = true;
    w.surface = value('surface') as SurfaceId;
    w.plough = 0;
    w.mountW.copy(car.pos).add(local.set(...def.mount).applyQuaternion(car.quat));
    w.centerW.copy(w.mountW).addScaledVector(up, -w.length);
    w.contactW.copy(w.centerW).addScaledVector(up, -p.wheelRadius);
  });
};

/** One frame of `dt` seconds of game time; the camera and the floor keep up with the car. */
const tick = (dt: number) => {
  if (!car || !mesh) return;
  last.copy(car.pos);
  drive(car, dt);
  // Keep the test lighting fixed while switching rain on the bodywork.
  raining.value = car.world.weather === 'rain' ? 1 : 0;
  mesh.rain.drops.value.set(+value('dropSize'), +value('dropAmount'));
  mesh.rain.streakAmount.value = +value('streakAmount');
  mesh.rain.speed = +value('flowSpeed');
  mesh.update(dt);
  dust.under = onRoad() ? under(car.pos.z) : null;
  dust.update(car, car.world, dt, camera.position, mesh);
  marks.update(car, dt);
  last.subVectors(car.pos, last);
  camera.position.add(last);
  controls.target.add(last);
  floor.position.set(Math.round(car.pos.x / TILE) * TILE, 0, Math.round(car.pos.z / TILE) * TILE);
  sun.position.set(car.pos.x + 5, 10, car.pos.z - 6);
  sun.target.position.copy(car.pos);
  (floor.material as THREE.MeshToonMaterial).color.setHex(GROUND[value('surface') as SurfaceId]);
};

for (let t = +(params.get('t') ?? 0); t > 0; t -= 1 / 60) tick(1 / 60);
let then = performance.now();
renderer.setAnimationLoop((now) => {
  // As in the game: a slow frame is capped, so the dust runs in slow motion rather than in jumps.
  tick(Math.min(0.05, (now - then) / 1000) * +value('slow'));
  then = now;
  controls.update();
  renderer.render(scene, camera);
});
