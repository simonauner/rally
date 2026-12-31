// Dev-only page (crash.html): click a car to hit it there from the camera's direction, to see how it dents and
// what falls off without driving into something. Only the drawn damage: the car's damage numbers are untouched.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { upgradesFor } from './career/career';
import { Car } from './physics/car';
import type { DamageEvent } from './physics/collision';
import { companyOf } from './career/sponsors';
import { CARS, type CarbonPanel, type CarModel, type Decor } from './physics/params';
import { FlatWorld } from './physics/specs';
import type { SurfaceId } from './physics/surfaces';
import { CarMesh, loadCarModel } from './render/carMesh';
import { hasFogLights } from './render/frontOptics';
import { applyLight, LIGHTS } from './render/lighting';
import { Sparks } from './render/sparks';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
// `?car=Sora&cam=-4,1.6,-5,28` picks the car by part of its name and places the camera (x, y, z and its angle of view), and
// hides the panel: for before/after pictures of a model, which headless Chrome takes with `?webgl` (--screenshot).
// `&panel` keeps it, to switch cars at the fixed camera; the car picked goes into the address, so a reload keeps it.
const params = new URLSearchParams(location.search);
if (params.has('paint')) for (const m of CARS) Object.assign(m, { paint: parseInt(params.get('paint')!, 16), metallic: params.has('metallic') }); // `&paint=c8141c` paints it, `&metallic` as a metallic
const [camX = -4, camY = 1.6, camZ = -5, fov = 40] = params.get('cam')?.split(',').map(Number) ?? [];
if (params.has('cam') && !params.has('panel')) $('panel').style.display = 'none';
// `&rim=Kaze` puts that car's rims on it. `&pose=1,0` turns the front wheels to full left lock (-1 = right) and sets how far
// down every wheel hangs (m; 0 = the suspension all the way in, 0.25 about all the way out), to see what a rim meets.
const [poseSteer, poseLength] = params.get('pose')?.split(',').map(Number) ?? [];
// `&leak` shows where the world shows through the car: no floor and a magenta sky, so magenta inside the car's outline is a
// line of sight straight through it. `&leak=lined` draws every face from both sides too: what is still magenta then is a
// hole in the model, and what closed is seen through the back of a panel. `&hit=x,y,z,dx,dy,dz,Ns;…` hits the car first
// (car coordinates: where, which way and how hard), for pictures of a crashed car; what comes off is gone in a leak picture.
// `&t=0.1` stops the sparks of those hits that many seconds after them, for a picture of them.
const leak = params.get('leak');
// Keep the studio lighting fixed while comparing the lamp circuits. Bare &lamps still selects high beam.
const lamps = $<HTMLSelectElement>('lamps');
const fog = $<HTMLInputElement>('fog');
lamps.value = params.get('lamps') ?? 'off';
if (!lamps.value) lamps.value = 'high';
fog.checked = params.has('fog');
// `&dirt=1.5` covers the car in dry gravel dust as after that much driving (1 is about 2.5 km), `&dirt=1.5,mud,wet` in
// another surface's dirt.
const [dirtDepth, dirtSurface = 'gravel', dirtWet] = params.get('dirt')?.split(',') ?? [];
// `&decals` puts the sponsors of every part the car can be fitted with on it, as a career car with all of them;
// `&decals=pads,turbo` only those parts' (their ids in src/career/career.ts), as a career car fitted with just those.
// The model also wears the parts made for those career parts ('<part>+<id>', src/render/variants.ts), such as `&decals=calipers`.
// `&carbon=bonnet,lid` makes those panels carbon fibre, where the model can have it (bonnet, roof, lid).
// `&decor={"number":"007","stripes":{"kind":"double","color":0}}` puts the player's own decor on (Decor in src/physics/params.ts), as JSON.
// `&main=Nordolja` puts the car in that main sponsor's livery and rims (src/career/sponsors.ts), as in the career.
const main = companyOf(params.get('main') ?? '');
// &sponsors=STOPPA,Kolvex,STOPPA shows signed deals, repeating a name for an extension.
const sponsors = params.get('sponsors')?.split(',').flatMap((name) => companyOf(name)?.sponsor ?? []);
let decals = params.has('decals');
let fitted = params.get('decals')?.split(',').filter(Boolean) ?? [];
const hits = (params.get('hit') ?? '').split(';').filter(Boolean).map((hit) => hit.split(',').map(Number));
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: params.has('webgl') });
await renderer.init();
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 100);
camera.position.set(camX, camY, camZ);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.4, 0);
const hemi = new THREE.HemisphereLight();
const sun = new THREE.DirectionalLight();
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.04; // as in the game (main.ts)
sun.position.set(5, 10, -6);
const floor = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 0.1, 64), new THREE.MeshToonMaterial({ color: 0x8f9396 }));
floor.position.y = -0.05;
floor.receiveShadow = true;
const holder = new THREE.Group();
const sparks = new Sparks();
scene.add(hemi, sun, floor, holder, sparks.mesh);
applyLight(scene, hemi, sun, LIGHTS.day);
scene.fog = null;
if (leak !== null) {
  scene.background = new THREE.Color(0xff00ff);
  floor.visible = false;
}

const resize = () => {
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
resize();
addEventListener('resize', resize);

const carSelect = $<HTMLSelectElement>('car');
carSelect.innerHTML = CARS.map((m, i) => `<option value="${i}">${m.make().name}</option>`).join('');
/** The index in CARS of the car whose name has this in it, -1 if none. The whole name first: one car's name can be part of another's. */
const carNamed = (part: string | null) => {
  const wanted = part?.toLowerCase() || '\0';
  const exact = CARS.findIndex((m) => m.make().name.toLowerCase() === wanted);
  return exact >= 0 ? exact : CARS.findIndex((m) => m.make().name.toLowerCase().includes(wanted));
};
carSelect.value = String(Math.max(0, carNamed(params.get('car'))));
const rimSelect = $<HTMLSelectElement>('rim');
// One choice per rim: cars that share a body have the same.
const rimCars = CARS.filter((m, i) => CARS.findIndex((other) => other.body === m.body) === i);
rimSelect.innerHTML = `<option value="">Bilens egna</option>${rimCars.map((m) => `<option value="${m.body}">${m.make().name}</option>`).join('')}`;
rimSelect.value = CARS[carNamed(params.get('rim'))]?.body ?? '';
let car: Car;
// In the game only the road and a bridge's rail strike sparks: here every hit does, as one against the tarmac floor.
const onTarmac = (e: DamageEvent): DamageEvent => ({ ...e, kind: 'ground' });
let mesh: CarMesh | null = null;
let braking = false;
function showLamps() {
  const mode = lamps.value;
  mesh?.setLamps(mode === 'position' || mode === 'dipped' ? mode : mode === 'high', car.lamps, braking, false, fog.checked);
}
lamps.onchange = fog.onchange = () => {
  params.set('lamps', lamps.value);
  if (fog.checked) params.set('fog', '');
  else params.delete('fog');
  history.replaceState(null, '', `?${params}`.replace(/=(?=&|$)/g, '').replaceAll('%2C', ','));
  showLamps();
};
const show = async () => {
  const picked = `${carSelect.value} ${rimSelect.value}`;
  const model: CarModel = { ...CARS[+carSelect.value]!, rim: (rimSelect.value || undefined) as CarModel['rim'], carbon: () => (params.get('carbon')?.split(',') ?? []) as CarbonPanel[], decor: () => JSON.parse(params.get('decor') ?? '{}') as Decor };
  await loadCarModel(model);
  if (picked !== `${carSelect.value} ${rimSelect.value}`) return; // another car or rim was picked while this one loaded
  car = new Car({ ...model.make(), fitted }, new FlatWorld('asphalt'));
  // Settle on the suspension so the wheels end up right; handbrake only, as in the showroom (carSelect.ts).
  for (let i = 0; i < 480; i++) car.step(1 / 240, { throttle: 0, brake: 0, steer: 0, handbrake: 1 });
  car.wheels.forEach((w, i) => {
    if (poseSteer && car.params.wheels[i]!.front) w.steer = poseSteer * car.params.steer.maxAngle;
    if (poseLength !== undefined) w.centerW.copy(w.mountW).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(car.quat), -poseLength);
  });
  holder.clear();
  const dressed = main ? { ...model, paint: main.livery!.paint, rims: main.rims, livery: () => main.livery! } : model;
  mesh = new CarMesh(car, sponsors || decals ? { ...dressed, sponsors: () => sponsors ?? upgradesFor(car.params.name).filter((u) => !fitted.length || fitted.includes(u.id)).map((u) => u.sponsor) } : dressed);
  mesh.addTo(holder);
  $('fogRow').style.display = hasFogLights(model.body) ? '' : 'none';
  if (dirtDepth) mesh.soil(+dirtDepth, dirtSurface as SurfaceId, dirtWet === 'wet');
  const events = hits.map(([x, y, z, dx, dy, dz, impulse]) => ({ local: new THREE.Vector3(x, y, z), normal: new THREE.Vector3(dx, dy, dz).normalize(), impulse: impulse!, kind: 'object' as const }));
  mesh.applyDamage(events, leak === null);
  for (const e of events) car.registerDamage(e.local, e.impulse, e.kind);
  showLamps();
  sparks.emit(car, events.map(onTarmac));
  sparks.update(+(params.get('t') ?? 0));
  if (leak === 'lined') holder.traverse((part) => [(part as THREE.Mesh).material ?? []].flat().forEach((material) => (material.side = THREE.DoubleSide)));
};
carSelect.onchange = rimSelect.onchange = () => {
  params.set('car', CARS[+carSelect.value]!.make().name);
  const rim = rimCars.find((m) => m.body === rimSelect.value);
  if (rim) params.set('rim', rim.make().name);
  else params.delete('rim');
  // Readable: bare flags and plain commas, as typed.
  history.replaceState(null, '', `?${params}`.replace(/=(?=&|$)/g, '').replaceAll('%2C', ','));
  void show();
};
await show();
const decalsButton = $('decals');
decalsButton.setAttribute('aria-pressed', String(decals));
decalsButton.onclick = () => {
  decals = !decals;
  fitted = [];
  decalsButton.setAttribute('aria-pressed', String(decals));
  if (decals) params.set('decals', '');
  else params.delete('decals');
  history.replaceState(null, '', `?${params}`.replace(/=(?=&|$)/g, '').replaceAll('%2C', ','));
  void show();
};
$('repair').onclick = () => {
  mesh?.repair();
  car.glass = [0, 0, 0, 0];
  car.lamps = [0, 0];
  showLamps();
};
// Lights the brake lights until clicked again.
$('brake').onclick = () => {
  braking = !braking;
  $('brake').setAttribute('aria-pressed', String(braking));
  $('brake').textContent = braking ? 'Släpp bromsen' : 'Bromsa';
  showLamps();
};

const force = $<HTMLInputElement>('force');
const showForce = () => ($('forceOut').textContent = `${force.value} Ns`);
force.oninput = showForce;
showForce();

const ray = new THREE.Raycaster();
ray.params.Line.threshold = 0; // the panels' shut lines must not catch the click
let down = { x: 0, y: 0 };
canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
canvas.addEventListener('pointerup', (e) => {
  if (!mesh || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return; // a drag turns the camera
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  const hit = ray.intersectObject(holder)[0];
  if (!hit) return;
  const toLocal = car.quat.clone().invert();
  const events = [{ local: hit.point.sub(car.pos).applyQuaternion(toLocal), normal: ray.ray.direction.clone().applyQuaternion(toLocal), impulse: +force.value, kind: 'object' as const }];
  mesh.applyDamage(events);
  for (const e of events) car.registerDamage(e.local, e.impulse, e.kind);
  showLamps();
  sparks.emit(car, events.map(onTarmac));
});

let then = performance.now();
renderer.setAnimationLoop((now) => {
  if (!params.has('t')) sparks.update((now - then) / 1000);
  then = now;
  controls.update();
  mesh?.update();
  renderer.render(scene, camera);
});
