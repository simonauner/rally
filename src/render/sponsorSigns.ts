/**
 * Sponsor boards beside the road at a start or finish line: low boards on legs, angled towards the arriving car,
 * and a tall L-shaped sign on each side. Graphics only, no collision, like the gantry.
 */

import * as THREE from 'three/webgpu';
import type { Sponsor } from '../physics/params';
import type { Stage } from '../physics/stage';

/** The fictional sponsors on the boards; four of them are also the works liveries' title sponsors. */
export const SPONSORS: Sponsor[] = [
  { name: 'Kvarn Motorsport', fg: '#ffffff', bg: '#1d3f7a' },
  { name: 'TURBOLAGET', fg: '#ffffff', bg: '#d0141c' },
  { name: 'Ljungby Bil', fg: '#b8141a', bg: '#f2f2ee' },
  { name: 'Corbeau Sport', fg: '#ffffff', bg: '#1d3f7a' },
  { name: 'NORDVOLT', fg: '#ffffff', bg: '#1d3f7a' },
  { name: 'Nordolja', fg: '#ffffff', bg: '#1b2f6e' },
  { name: 'SKOGSGAS', fg: '#ffffff', bg: '#1d5fa8' },
  { name: 'HOSHI OIL', fg: '#1f7a3a', bg: '#ffffff' },
  { name: 'ROSSETTO', fg: '#14234f', bg: '#ffffff' },
  { name: 'Bergwerk', fg: '#ffffff', bg: '#d0141c' },
  { name: 'STJÄRNAN', fg: '#1a3e9a', bg: '#f0c419' },
];

/** Where the low boards stand along the road, in metres from the finish line. */
export const FINISH_BOARDS = [-22, -16, -10, -4, 5, 11];
/** At the start they stand before the line, from the road's beginning (20 m back) past the waiting car (8 m back). */
export const START_BOARDS = [-18, -12, -6];
const BOARD = { w: 3.2, h: 1, y: 0.3 };
const TALL_AT = 2.5;
/** Clear space from the road edge to a sign's nearest end (m). The trees start 7 m out. */
const CLEAR = 2;
/** How far a low board is turned from facing straight back along the road, towards the road (rad). */
const TURN = 0.6;
const PX_PER_M = 160;

/** The signs around the line at `line` m along the road, low boards at `boards` m from it; the tall ones if `tall`. */
export function buildSponsorSigns(stage: Stage, line: number, boards: number[], tall: boolean): THREE.Group {
  const group = new THREE.Group();
  const sponsors = SPONSORS;
  const faces = new Map<string, THREE.Material[]>();
  const legMat = new THREE.MeshToonMaterial({ color: 0x2b2b2b });
  const legGeo = new THREE.BoxGeometry(0.08, 1, 0.08);

  /** A thin box with the sponsor's name on its front (+z); the other sides are in its background colour. */
  const panel = (sp: Sponsor, w: number, h: number) => {
    const key = `${sp.name} ${w}x${h}`;
    let mats = faces.get(key);
    if (!mats) {
      const plain = new THREE.MeshToonMaterial({ color: sp.bg ?? '#ffffff' });
      const front = new THREE.MeshToonMaterial({ map: nameTexture(sp, w, h) });
      mats = [plain, plain, plain, plain, front, plain];
      faces.set(key, mats);
    }
    return new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), mats);
  };

  /** A group standing on the ground `off` m to the left (negative = right) of the road at s, or null on a crossing road or in water. */
  const stand = (s: number, off: number) => {
    const p = stage.poseAt(s);
    const x = p.x + Math.cos(p.heading) * off;
    const z = p.z - Math.sin(p.heading) * off;
    const near = stage.roadAt(x, z);
    if (near.d < near.width / 2 + CLEAR || stage.waterAt(x, z) !== null || stage.inStream(x, z) || stage.project(p.x, p.z).surface === 'water') return null;
    const g = new THREE.Group();
    g.position.set(x, stage.heightAt(x, z), z);
    g.rotation.y = p.heading + Math.PI + Math.sign(off) * TURN;
    group.add(g);
    return g;
  };

  let n = 0;
  for (const side of [1, -1]) {
    for (const at of boards) {
      const s = line + at;
      const hw = stage.project(stage.poseAt(s).x, stage.poseAt(s).z).width / 2;
      const g = stand(s, side * (hw + CLEAR + (BOARD.w / 2) * Math.cos(TURN)));
      if (!g) continue;
      const board = panel(sponsors[n++ % sponsors.length]!, BOARD.w, BOARD.h);
      board.position.y = BOARD.y + BOARD.h / 2;
      g.add(board);
      for (const k of [-1, 1]) {
        // The legs reach below the ground, so a board on a slope never floats.
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(k * (BOARD.w / 2 - 0.2), BOARD.y - 0.4, -0.04);
        g.add(leg);
      }
    }
    if (!tall) continue;
    // The tall sign: an upright with a head reaching in towards the road, one sponsor per side.
    const sp = sponsors[n++ % sponsors.length]!;
    const hw = stage.project(stage.poseAt(line + TALL_AT).x, stage.poseAt(line + TALL_AT).z).width / 2;
    const g = stand(line + TALL_AT, side * (hw + CLEAR + 2));
    if (!g) continue;
    g.rotation.y = stage.poseAt(line + TALL_AT).heading + Math.PI;
    // The group faces back along the road, so its +x is the road's right: `side` points in towards the road.
    const upright = panel({ ...sp, name: '' }, 0.9, 4.2);
    upright.position.y = 2.1 - 0.3;
    const head = panel(sp, 2.6, 1.1);
    head.position.set(side * 0.85, 4.4, 0);
    g.add(upright, head);
  }
  group.traverse((o) => (o.castShadow = true));
  return group;
}

/** The sponsor's name centred on its colour, shrunk to fit the panel. */
export function nameTexture(sp: Sponsor, w: number, h: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * PX_PER_M);
  canvas.height = Math.round(h * PX_PER_M);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = sp.bg ?? '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = sp.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const size = canvas.height * 0.55;
  ctx.font = `italic bold ${size}px sans-serif`;
  const fit = Math.min(1, (canvas.width * 0.9) / ctx.measureText(sp.name).width);
  ctx.font = `italic bold ${size * fit}px sans-serif`;
  ctx.fillText(sp.name, canvas.width / 2, canvas.height / 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
