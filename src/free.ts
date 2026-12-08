/**
 * Free roaming (free.html): pick a place on the map and drive freely on the real roads around it, among the
 * buildings from their OpenStreetMap footprints and the forest from the land cover. No stage, no clock.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as THREE from 'three/webgpu';
import { toonOutlinePass } from 'three/tsl';
import { Sound } from './audio';
import { lang, t } from './i18n';
import { Controls } from './input';
import { Busy, outerRings, overpass, surfaceOf, terrainTiles, terrarium, tilePixel, type LatLon } from './mapData';
import { Car } from './physics/car';
import { FreeWorld, type FreeBuilding, type FreeMap, type FreeRoad, type Pt } from './physics/freeWorld';
import { CARS } from './physics/params';
import { CarMesh, loadCarModel } from './render/carMesh';
import { Dust } from './render/dust';
import { buildFreeWorld } from './render/freeWorld';
import { applyLight, LIGHTS } from './render/lighting';
import { fetchCover } from './worldCover';
import { watchResolution } from './resolution';
import { SHADOW_SIZE } from './quality';

// Caches the hashed build assets across deploys (public/sw.js). Not in dev, where files have no hashes.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

/** Half the side of the square (m). */
const HALF = 1000;
/** The elevation and land cover grid (m); the elevation tiles have about 10 m pixels in Sweden. */
const STEP = 10;
const KY = 110540;
const kx = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180);
/** Road width (m) per OSM highway type. */
const WIDTH: Record<string, number> = { trunk: 8, primary: 7, secondary: 6.5, tertiary: 6, unclassified: 5, road: 5, residential: 5, living_street: 4.5, service: 3.5, track: 3.5 };
const HIGHWAY = /^(trunk|primary|secondary|tertiary)(_link)?$|^(unclassified|road|residential|living_street|service|track)$/;
const BARN = /^(barn|farm_auxiliary|shed|stable|cowshed|sty|greenhouse|hut|cabin)$/;
const HOUSE = /^(house|detached|residential|farm|semidetached_house|terrace|bungalow|villa|apartments)$/;
const CREDIT = t(
  'Kartdata © OpenStreetMap contributors (ODbL) · höjd Terrain Tiles (Mapzen, AWS) · marktäcke © ESA WorldCover 2021 (CC BY 4.0)',
  'Map data © OpenStreetMap contributors (ODbL) · elevation Terrain Tiles (Mapzen, AWS) · land cover © ESA WorldCover 2021 (CC BY 4.0)',
);

/** Lucide's locate-fixed (lucide-static, ISC). */
const LOCATE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/></svg>';

/** Centres the map on the player's position; says in `where` why not when it can't. */
function locate(map: L.Map, where: HTMLElement) {
  if (!navigator.geolocation) return void (where.textContent = t('Webbläsaren kan inte ge din position.', "The browser can't give your position."));
  where.textContent = '';
  navigator.geolocation.getCurrentPosition(
    (pos) => map.setView([pos.coords.latitude, pos.coords.longitude], 13),
    (err) =>
      (where.textContent =
        err.code === err.PERMISSION_DENIED
          ? t('Du har inte tillåtit att visa din position.', "You haven't allowed your position to be shown.")
          : t('Kunde inte hämta din position.', "Couldn't get your position.")),
    { timeout: 15_000 },
  );
}

/** Lets the player click a place; resolves with its position. */
function pickPlace(status: string): Promise<LatLon> {
  const root = document.createElement('div');
  root.innerHTML = `<style>
    #free-map { position: fixed; inset: 0; z-index: 10; }
    #free-panel { position: fixed; z-index: 1000; right: 16px; top: 16px; width: min(360px, calc(100vw - 32px)); box-sizing: border-box; background: #fffe; border-radius: 12px; padding: 20px 24px; box-shadow: 0 8px 32px #0003; color: #1b1b1b; }
    #free-panel .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
    #free-panel h1 { margin: 0; font-size: 24px; }
    #free-panel .head button { width: auto; display: grid; place-items: center; padding: 6px; }
    #free-panel .head svg { width: 22px; height: 22px; }
    #free-panel .where:empty { display: none; }
    #free-panel .where { margin-top: 8px; color: #c62828; }
    #free-panel .status { min-height: 1.5em; margin: 8px 0 12px; }
    #free-panel button { width: 100%; font: inherit; font-size: 17px; padding: 10px 14px; border: 2px solid #1b1b1b; border-radius: 8px; background: #fff; cursor: pointer; }
    #free-panel button:disabled { opacity: 0.4; cursor: default; }
  </style>
  <div id="free-map"></div>
  <div id="free-panel">
    <div class="head"><h1>${t('Fri körning', 'Free drive')}</h1><button class="locate" title="${t('Visa min position', 'Show my position')}" aria-label="${t('Visa min position', 'Show my position')}">${LOCATE_ICON}</button></div>
    <div>${t('Klicka på kartan där du vill köra. Du får vägarna, husen och skogen i en ruta på 2 × 2 km runt punkten.', 'Click on the map where you want to drive. You get the roads, houses and forest in a 2 × 2 km square around the point.')}</div>
    <div class="where" role="status"></div>
    <div class="status" role="status"></div>
    <button class="go" disabled>${t('Kör här', 'Drive here')}</button>
  </div>`;
  document.body.append(root);
  root.querySelector('.status')!.textContent = status;
  const map = L.map(root.querySelector<HTMLElement>('#free-map')!).setView([59.75, 13.2], 10);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  root.querySelector('.locate')!.addEventListener('click', () => locate(map, root.querySelector<HTMLElement>('.where')!));
  const go = root.querySelector<HTMLButtonElement>('.go')!;
  let at: L.LatLng | null = null;
  const box = L.rectangle([[0, 0], [0, 0]], { color: '#e53935', weight: 2 });
  map.on('click', (e) => {
    at = e.latlng;
    const dLat = HALF / KY, dLon = HALF / kx(at.lat);
    box.setBounds([[at.lat - dLat, at.lng - dLon], [at.lat + dLat, at.lng + dLon]]).addTo(map);
    go.disabled = false;
  });
  return new Promise((resolve) => {
    go.onclick = () => {
      root.remove();
      resolve({ lat: at!.lat, lon: at!.lng });
    };
  });
}

/** Fetches the area around a place and turns it into local metres. */
async function fetchArea(c: LatLon, say: (s: string) => void): Promise<FreeMap> {
  const K = kx(c.lat);
  const local = (p: LatLon): Pt => ({ x: -(p.lon - c.lon) * K, z: (p.lat - c.lat) * KY });
  const ll = (x: number, z: number): LatLon => ({ lat: c.lat + z / KY, lon: c.lon - x / K });
  const S = c.lat - HALF / KY, N = c.lat + HALF / KY, W = c.lon - HALF / K, E = c.lon + HALF / K;
  const bbox = [S, W, N, E].map((v) => v.toFixed(5)).join(',');
  say(t('Hämtar vägar, hus, höjd och marktäcke…', 'Fetching roads, houses, elevation and land cover…'));
  const n = (2 * HALF) / STEP + 1;
  const grid = Array.from({ length: n * n }, (_, k) => ll(-HALF + (k % n) * STEP, -HALF + Math.floor(k / n) * STEP));
  const [osm, heights, cover] = await Promise.all([
    overpass(`[out:json][timeout:90];(way["highway"](${bbox});way["building"](${bbox});relation["building"](${bbox}););out geom;`),
    fetchHeights(grid),
    fetchCover([{ lat: S, lon: W }, { lat: N, lon: E }], 0).catch((e: unknown) => {
      console.warn('Fri körning: marktäcke', e);
      return null;
    }),
  ]);

  const roads: FreeRoad[] = [];
  const buildings: FreeBuilding[] = [];
  for (const e of osm.elements) {
    const t = e.tags ?? {};
    if (e.type === 'way' && t.highway && HIGHWAY.test(t.highway) && e.geometry) {
      roads.push({ pts: e.geometry.map(local), width: WIDTH[t.highway.replace('_link', '')] ?? 5, surface: surfaceOf(t) });
    } else if (t.building) {
      const rings = e.type === 'relation' ? outerRings(e.members ?? []) : e.geometry ? [e.geometry] : [];
      for (const r of rings) {
        const ring = r.map(local);
        if (ring.length > 3 && ring[0]!.x === ring.at(-1)!.x && ring[0]!.z === ring.at(-1)!.z) ring.pop();
        if (ring.length < 3) continue;
        const area = Math.abs(ring.reduce((a, p, k) => a + p.x * ring[(k + 1) % ring.length]!.z - ring[(k + 1) % ring.length]!.x * p.z, 0)) / 2;
        const kind = BARN.test(t.building) ? 'barn' : HOUSE.test(t.building) || (t.building === 'yes' && area < 250) ? 'house' : 'other';
        const levels = Number(t['building:levels']);
        const height = parseFloat(t.height ?? '');
        const walls = Number.isFinite(height) ? height * (kind === 'other' ? 1 : 0.7) : Number.isFinite(levels) && levels > 0 ? levels * 2.8 + 0.6 : kind === 'barn' ? 4.5 : kind === 'house' ? 3.6 : 5;
        buildings.push({ ring, walls, kind, id: e.id });
      }
    }
  }
  return { half: HALF, step: STEP, heights: Float32Array.from(heights), cover: Uint8Array.from(grid, (p) => cover?.(p) ?? 0), roads, buildings };
}

/** The ground height at each point, interpolated between the terrain tiles' pixels. */
async function fetchHeights(points: LatLon[]): Promise<number[]> {
  const tile = terrainTiles();
  const at = async (gx: number, gy: number) => terrarium(await tile(Math.floor(gx / 256), Math.floor(gy / 256)), ((gy % 256) * 256 + (gx % 256)) * 4);
  return Promise.all(
    points.map(async (p) => {
      const { tx, ty, px, py } = tilePixel(p);
      // Pixel centres sit at +0.5.
      const fx = tx * 256 + px - 0.5, fy = ty * 256 + py - 0.5;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), u = fx - x0, v = fy - y0;
      const [a, b, c, d] = await Promise.all([at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]);
      return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    }),
  );
}

async function main() {
  document.documentElement.lang = lang;
  document.title = t('Fri körning', 'Free drive');
  document.getElementById('keys')!.textContent = t('WASD/pilar kör · mellanslag handbroms · R tillbaka till vägen · Esc ny plats', 'WASD/arrows drive · space handbrake · R back to the road · Esc new place');
  const query = new URLSearchParams(location.search);
  const forceWebGL = query.has('webgl');
  let status = '';
  let world: FreeWorld | null = null;
  // ?plats=lat,lon skips the map, e.g. to share a place or come back to it.
  const [qLat, qLon] = (query.get('plats') ?? '').split(',').map(Number);
  let given: LatLon | null = Number.isFinite(qLat) && Number.isFinite(qLon) && query.has('plats') ? { lat: qLat!, lon: qLon! } : null;
  while (!world) {
    const place = given ?? (await pickPlace(status));
    given = null;
    const note = document.createElement('div');
    note.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;font-size:20px;background:#cfe3ee';
    document.body.append(note);
    try {
      const map = await fetchArea(place, (s) => (note.textContent = s));
      if (!map.roads.length) throw new Error(t('det finns inga vägar i rutan', 'there are no roads in the square'));
      note.textContent = t(`Bygger ${map.roads.length} vägar och ${map.buildings.length} hus…`, `Building ${map.roads.length} roads and ${map.buildings.length} houses…`);
      await new Promise((r) => setTimeout(r, 30));
      world = new FreeWorld(map);
      console.info(`Fri körning: ${place.lat.toFixed(5)},${place.lon.toFixed(5)}, ${map.roads.length} vägar, ${map.buildings.length} hus, ${world.trees.length} träd`);
    } catch (e) {
      console.warn(e);
      status = `${t('Det gick inte', "That didn't work")}: ${e instanceof Busy ? t('Overpass är upptaget, vänta en stund', 'Overpass is busy, wait a while') : e instanceof Error ? e.message : String(e)}. ${t('Välj igen.', 'Choose again.')}`;
    }
    note.remove();
  }
  document.getElementById('credit')!.textContent = CREDIT;
  document.getElementById('keys')!.hidden = false;

  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL, trackTimestamp: true, powerPreference: 'high-performance' });
  await renderer.init();
  watchResolution(renderer, null);
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 900);
  const pipeline = new THREE.RenderPipeline(renderer, toonOutlinePass(scene, camera, undefined, 0.003));
  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 });
  // The same as in the game (main.ts), or the cars self-shadow in blotches.
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(hemi, sun, sun.target);
  const light = LIGHTS.day;
  applyLight(scene, hemi, sun, light);
  // Further than on a stage: the point here is to see the landscape.
  scene.fog = new THREE.Fog(light.sky, 200, 850);
  scene.add(buildFreeWorld(world));


  const model = CARS[Math.min(CARS.length - 1, Number(query.get('bil') ?? 0))]!;
  await loadCarModel(model);
  const car = new Car(model.make(), world);
  const carMesh = new CarMesh(car, model);
  carMesh.addTo(scene);
  const dust = new Dust();
  scene.add(dust.mesh);
  const controls = new Controls();
  const sound = new Sound();

  const toRoad = () => {
    const p = world.spawnNear(car.pos.x, car.pos.z);
    car.reset(p.x, p.z, p.heading, 0, true);
    world.near(p.x, p.z);
  };
  const p0 = world.spawnNear(0, 0);
  car.reset(p0.x, p0.z, p0.heading, 0);
  world.near(p0.x, p0.z);

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape') location.reload();
  });

  const DT = 1 / 240;
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), fwd = new THREE.Vector3(), tmp = new THREE.Vector3();
  let acc = 0, last = performance.now(), sinceNear = 0, camInit = false;
  const speedEl = document.getElementById('speed')!;
  renderer.setAnimationLoop((now: number) => {
    const frameDt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (controls.wasAction('recover')) toRoad();
    const input = controls.sample(frameDt);
    acc += frameDt;
    while (acc >= DT) {
      car.step(DT, input);
      acc -= DT;
    }
    sinceNear += frameDt;
    if (sinceNear > 0.25) {
      sinceNear = 0;
      world.near(car.pos.x, car.pos.z);
    }
    controls.endFrame();
    if (car.damageEvents.length) {
      carMesh.applyDamage(car.damageEvents);
      sound.impact(car.damageEvents);
      car.damageEvents.length = 0;
    }
    if (!Number.isFinite(car.pos.y) || car.pos.y < world.heightAt(car.pos.x, car.pos.z) - 20) toRoad();
    sound.update(car, input.throttle);
    carMesh.update();
    dust.update(car, world, frameDt, carMesh);

    // A chase camera behind the car, along its heading (or its travel when sliding fast).
    fwd.set(0, 0, 1).applyQuaternion(car.quat);
    fwd.y = 0;
    fwd.normalize();
    const want = tmp.copy(car.pos).addScaledVector(fwd, -5.5);
    want.y = Math.max(car.pos.y + 2, world.heightAt(want.x, want.z) + 0.9);
    if (!camInit) camPos.copy(want), camLook.copy(car.pos), (camInit = true);
    camPos.lerp(want, 1 - Math.exp(-frameDt * 5));
    camLook.lerp(tmp.set(car.pos.x + fwd.x * 5, car.pos.y + 0.5, car.pos.z + fwd.z * 5), 1 - Math.exp(-frameDt * 9));
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    sun.position.set(car.pos.x + light.sunOffset[0], car.pos.y + light.sunOffset[1], car.pos.z + light.sunOffset[2]);
    sun.target.position.copy(car.pos);
    speedEl.textContent = `${Math.round(car.speed * 3.6)} km/h`;
    pipeline.render();
  });
}

main();
