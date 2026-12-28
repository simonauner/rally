import * as THREE from 'three/webgpu';
import { closeUpCamera } from '../carSelect';
import { Car } from '../physics/car';
import type { CarModel } from '../physics/params';
import { FlatWorld } from '../physics/specs';
import { CarMesh, GlazedMaterial, carModelKey, loadCarModel } from './carMesh';
import { contactShadowSheet, updateContactShadow } from './contactShadow';

const width = 384;
const height = 192;

// Draw only while the career menu owns the screen. Restore the renderer before yielding to the showroom.
async function photograph(renderer: THREE.WebGPURenderer, model: CarModel): Promise<Blob> {
  const car = new Car(model.make(), new FlatWorld('asphalt'));
  for (let i = 0; i < 240; i++) car.step(1 / 240, { throttle: 0, brake: 0, steer: 0, handbrake: 1 });
  const scene = new THREE.Scene();
  const light = new THREE.DirectionalLight(0xfff3dd, 3.25);
  light.position.set(-4, 7, 5);
  scene.add(light, new THREE.HemisphereLight(0xe4eeff, 0xaaa19b, 1.8));
  // Seen as when it was just bought. The frame is moved, not the camera, so the whole car fits with its name below it.
  const camera = new THREE.PerspectiveCamera(30, 2, 0.5, 20);
  closeUpCamera(camera, car.pos, car.params);
  camera.setViewOffset(width, height, -0.08 * width, 0.17 * height, width, height);
  const mesh = new CarMesh(car, model, false);
  const shadow = contactShadowSheet();
  scene.add(shadow);
  const target = new THREE.RenderTarget(width, height, { samples: 4, colorSpace: THREE.SRGBColorSpace });
  const previous = renderer.getRenderTarget();
  const mrt = renderer.getMRT();
  const clear = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  try {
    try {
      mesh.addTo(scene);
      mesh.update();
      // Again: the first update leaves the dark holes behind the lamps showing, for a first frame that compiles them.
      mesh.update();
      mesh.group.traverse((object) => {
        if (object instanceof THREE.Light) object.visible = false;
      });
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh && object.material instanceof GlazedMaterial) object.material.forPortrait();
      });
      // The showroom sets it back to its own car before its next frame (carSelect.ts).
      updateContactShadow(car);
      renderer.setMRT(null);
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(previous);
      renderer.setMRT(mrt);
      renderer.setClearColor(clear, alpha);
    }
    const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(width, height);
    image.data.set(pixels);
    ctx.putImageData(image, 0, 0);
    if (renderer.coordinateSystem === THREE.WebGLCoordinateSystem) {
      ctx.globalCompositeOperation = 'copy';
      ctx.scale(1, -1);
      ctx.drawImage(canvas, 0, -height);
    }
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(), 'image/webp', 0.9));
  } finally {
    mesh.dispose();
    shadow.geometry.dispose();
    shadow.material.dispose();
    target.dispose();
  }
}

interface Photo { key: string; blob: Blob }

// One replaceable photo per model. Raise the version when the photos themselves change: the old ones are then dropped.
// Missing or disabled storage only costs a redraw.
function openCache(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('rally-garage-photos', 4);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion) request.result.deleteObjectStore('photos');
      request.result.createObjectStore('photos');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        cache = undefined;
      };
      resolve(request.result);
    };
  });
}

function cached(db: IDBDatabase): Promise<Map<string, Photo>> {
  return new Promise((resolve, reject) => {
    const photos = new Map<string, Photo>();
    const request = db.transaction('photos').objectStore('photos').openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve(photos);
      photos.set(String(cursor.key), cursor.value);
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

function display(card: HTMLElement, blob: Blob) {
  const img = card.querySelector('img')!;
  const url = URL.createObjectURL(blob);
  img.onload = img.onerror = () => URL.revokeObjectURL(url);
  img.loading = 'eager';
  img.src = url;
  card.classList.add('photographed');
}

let cache: Promise<IDBDatabase | undefined> | undefined;

export function garagePhotos(renderer: THREE.WebGPURenderer) {
  return async (cards: HTMLElement, models: Map<string, CarModel>) => {
    const active = () => cards.isConnected && !cards.closest('.gone, .out-fwd, .out-back');
    const db = await (cache ??= openCache().catch(() => undefined));
    const saved = db && await cached(db).catch(() => undefined);
    if (!active()) return;

    // Show every cache hit before spending time on the first new car.
    const missing = [];
    for (const card of cards.querySelectorAll<HTMLElement>('[data-garage-car]')) {
      const name = card.dataset.garageCar!;
      const model = models.get(name);
      if (!model) continue;
      const key = carModelKey(model);
      const photo = saved?.get(name);
      if (photo?.key === key) display(card, photo.blob);
      else missing.push({ card, name, model, key });
    }
    // A quick pass over the tab shouldn't build a car. Yield between cars and stop on leaving.
    if (missing.length) await new Promise((resolve) => setTimeout(resolve, 180));
    for (const { card, name, model, key } of missing) {
      try {
        await new Promise(requestAnimationFrame);
        if (!active()) return;
        await loadCarModel(model);
        if (!active()) return;
        const blob = await photograph(renderer, model);
        if (active()) display(card, blob);
        db?.transaction('photos', 'readwrite').objectStore('photos').put({ key, blob }, name);
      } catch (error) {
        console.warn('Could not generate or cache garage photo for', name, error);
      }
    }
  };
}
