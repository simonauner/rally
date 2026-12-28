import * as THREE from 'three/webgpu';

/** Where on the picture the plain sides take their colour: in its left margin, which must be all background. */
const PLAIN = [0.02, 0.5] as const;

/**
 * A box with a picture on its front (+z) or back (-z) and the picture's background colour on the other sides. All in one
 * material, so one draw call: with a material a side it takes six, in every shadow map too.
 */
export function pictureBox(w: number, h: number, d: number, side: 'front' | 'back'): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.clearGroups();
  // Four vertices a side, the front's and the back's last.
  const first = side === 'front' ? 16 : 20;
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) if (i < first || i >= first + 4) uv.setXY(i, ...PLAIN);
  return g;
}
