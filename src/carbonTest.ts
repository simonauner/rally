// Dev-only page (carbon.html, docs/garage/09a.md): crash.html with carbon fibre panels on the car. `&carbon=bonnet,lid`
// picks them (all without it, none when empty); everything else in the address works as there (src/crashTest.ts).
import * as THREE from 'three/webgpu';
import { abs, attribute, color, mix, select } from 'three/tsl';
import { t } from './i18n';
import { CARS, type Livery, type Sponsor } from './physics/params';
import type { BodyShape, Range } from './render/bodies/shape';
import { CARBON_PANELS, DECAL_KEY, carbonMask, carbonPart, carbonWeave, isCarbon, type CarbonPanel } from './render/carbonPanels';
import { CarMesh } from './render/carMesh';
import { bodyDecals, decalTexture, roofDecals } from './render/decals';
import { partGeometry, type ModelData } from './render/models/model';

const MODELS = Object.assign({}, ...Object.values(import.meta.glob('./render/models/*.ts', { eager: true }))) as Record<string, ModelData>;
const NAMES: Record<CarbonPanel, string> = { bonnet: t('Motorhuv', 'Bonnet'), roof: t('Tak', 'Roof'), lid: t('Baklucka', 'Boot lid') };

const params = new URLSearchParams(location.search);
const chosen = new Set(params.get('carbon')?.split(',') ?? CARBON_PANELS);
const boxes = new Map(
  CARBON_PANELS.map((panel) => {
    const label = document.createElement('label');
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: chosen.has(panel) });
    box.onchange = () => {
      const now = new URLSearchParams(location.search); // crashTest.ts has put the car picked in the address
      now.set('carbon', CARBON_PANELS.filter((p) => boxes.get(p)!.querySelector('input')!.checked).join(','));
      location.search = now.toString();
    };
    label.append(box, NAMES[panel]);
    document.getElementById('carbon')!.append(label);
    return [panel, label];
  }),
);

// shortcut: reaches into CarMesh and patches its finished material, as shared files are not to be touched here; the
// integration in docs/garage/09a.md lays the weave under the decals and the dirt in buildModel instead.
function fitCarbon(mesh: CarMesh) {
  const { body } = CARS.find((m) => m.make().name === mesh['car'].params.name)!;
  const data = MODELS[body === 'kvarn240Turbo' ? 'kvarn240' : body]!;
  const [b, wheelZ, , number, sponsors, livery] = JSON.parse(mesh['decals']!.userData.key as string) as [BodyShape, Range, number, number, Sponsor[], Livery?];
  const wanted = CARBON_PANELS.flatMap((panel) => {
    const part = carbonPart(data, panel);
    boxes.get(panel)!.hidden = !part;
    return part && chosen.has(panel) ? [partGeometry(part).getAttribute('rest').array] : [];
  });
  const panels = mesh['parts'].map((p) => p.mesh).filter((m) => m.geometry.hasAttribute('pane'));
  for (const { geometry } of panels) {
    const rest = geometry.getAttribute('rest').array;
    const mat = geometry.getAttribute('mat').array;
    const carbon = wanted.some((at) => at.length === rest.length && at.every((v, i) => v === rest[i]));
    geometry.setAttribute('carbon', new THREE.BufferAttribute(carbon ? carbonMask(data, mat) : new Float32Array(mat.length), 1));
  }
  const decals = decalTexture(b, wheelZ, DECAL_KEY, number, sponsors, livery ?? undefined); // never released: a dev page
  const material = panels[0]!.material as THREE.MeshToonNodeMaterial & { coat: THREE.Node<'float'> };
  const p = attribute('rest', 'vec3');
  const side = abs(p.x).greaterThan(0.7).and(p.y.lessThan(b.belt));
  const roof = p.y.greaterThan(b.roof - 0.08);
  const dressed = roofDecals(bodyDecals(carbonWeave(p), p, side, b, decals, DECAL_KEY), p.x, p.z, roof, b, decals, DECAL_KEY);
  // How thick the dirt is, read back from what it has taken of the gloss; near enough to see it lie on the weave.
  const { level, color: dirt } = mesh['dirt'];
  const thick = material.coat.div(level.mul(0.7).oneMinus()).oneMinus().clamp(0, 1);
  material.colorNode = select(isCarbon(), color(mix(dressed, dirt, thick.mul(0.8))), material.colorNode as THREE.Node<'color'>);
}

const addTo = CarMesh.prototype.addTo;
CarMesh.prototype.addTo = function (scene) {
  fitCarbon(this);
  addTo.call(this, scene);
};
await import('./crashTest');
