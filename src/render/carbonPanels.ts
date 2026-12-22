/**
 * Prototype (docs/garage/09a.md), only used by carbon.html: which panels of a car can be carbon fibre, and the weave.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, color, floor, fract, fwidth, max, mix, mod, normalLocal, select, smoothstep, vec2 } from 'three/tsl';
import { partGeometry, type ModelData } from './models/model';

export type CarbonPanel = 'bonnet' | 'roof' | 'lid';
export const CARBON_PANELS: readonly CarbonPanel[] = ['bonnet', 'roof', 'lid'];

/** The model part each panel is; the first the model has. */
const PARTS: Record<CarbonPanel, readonly string[]> = {
  bonnet: ['body_bonnet'],
  roof: ['body_roof'],
  lid: ['body_bootlid', 'body_hatch', 'body_tailgate'],
};
/** A roof part taller than this (m) runs on down the windows' pillars, where the weave would have no seam to end at. */
const ROOF_HEIGHT = 0.2;

/** The model part that is this panel; undefined where the car can't have it in carbon fibre. */
export function carbonPart(data: ModelData, panel: CarbonPanel): ModelData['parts'][number] | undefined {
  const part = PARTS[panel].map((name) => data.parts.find((p) => p.name === name)).find((p) => p);
  if (!part || panel !== 'roof') return part;
  const ys = partGeometry(part).getAttribute('position').array.filter((_, i) => i % 3 === 1);
  return Math.max(...ys) - Math.min(...ys) < ROOF_HEIGHT ? part : undefined;
}

/** The attribute 'carbon' of the part: 1 on its painted vertices, 0 on its glass, lamps, trim and plate. No triangle has two materials, so the edge is sharp. */
export function carbonMask(data: ModelData, mat: ArrayLike<number>): Float32Array {
  const paint = data.materials.indexOf('paint');
  return Float32Array.from(mat, (m) => (m === paint ? 1 : 0));
}

/**
 * The 'paint' to draw a carbon panel's decals for (decalTexture, bodyDecals, roofDecals). They take whatever has the
 * paint's colour as bare paint, so a white car's number plate would let the weave through. Dark, so that logos without
 * a plate are lettered in white, but no colour that a decal has.
 */
export const DECAL_KEY = new THREE.Color(0x3a2a4a);

/** Width of a tow (m): some eight times a real one, so the weave shows from the menu's camera. */
const TOW = 0.018;

/** 2×2 twill at the rest position `p`, laid from above, or from behind on a face that stands up. It evens out where a tow is under a couple of pixels. */
export function carbonWeave(p: THREE.Node<'vec3'>): THREE.Node<'color'> {
  const upright = abs(normalLocal.z).greaterThan(abs(normalLocal.y));
  const at = vec2(p.x, select(upright, p.y, p.z)).div(TOW);
  const cell = floor(at);
  const over = mod(cell.x.add(cell.y), 4).lessThan(2);
  // Across the tow on top: lighter along its middle, dark where it dips under the next.
  const across = select(over, fract(at.x), fract(at.y)).sub(0.5).mul(2);
  const round = across.mul(across).oneMinus().mul(0.6).add(0.4);
  const tone = select(over, 1, 0.3).mul(round);
  const blur = smoothstep(0.35, 1, max(fwidth(at.x), fwidth(at.y)));
  return color(mix(color(0x050506), color(0x4e5256), mix(tone, 0.5, blur)));
}

/** Where the car is carbon fibre; every panel sharing the material needs the attribute. */
export const isCarbon = () => attribute('carbon', 'float').greaterThan(0.5);
