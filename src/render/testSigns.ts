/**
 * Boards with a text beside the road: the test track's, for which way is which at the start and how far it is to the bend at
 * each straight's end, and those for how far a car jumps at a crest. Graphics only, no collision.
 */

import * as THREE from 'three/webgpu';
import { t } from '../i18n';
import { isGrinsbol, TEST_STRAIGHT_ENDS, type Stage } from '../physics/stage';

const PX_PER_M = 160;
/** Where the direction sign stands: this far past the start and to the left of the start's line (m), between the two roads and before the trees. */
const FORK = { ahead: 32, left: 3.3 };
/** Clear space from the road edge to a distance sign (m). */
const CLEAR = 0.5;

/**
 * The jump boards at a crest: how far (m) past its top, and clear space from the road's edge, just in front of the crowd's
 * tape. The rally's start at 30 m; a first car lands after about 6 m here and a fast one after 28 m, so they start sooner.
 */
const JUMPS = [10, 20, 30, 40, 50];
const JUMP_CLEAR = 2.6;

/** Puts signs into `group`. */
function signs(stage: Stage, group: THREE.Group) {
  const legMat = new THREE.MeshToonMaterial({ color: 0x2b2b2b });
  /** Boards above each other on two legs, `left` m left of the road's line at s, facing back along it. */
  return (s: number, ahead: number, left: number, boards: string[], w: number, h: number, bg: string, fg: string) => {
    const p = stage.poseAt(s);
    const [sin, cos] = [Math.sin(p.heading), Math.cos(p.heading)];
    const [x, z] = [p.x + sin * ahead + cos * left, p.z + cos * ahead - sin * left];
    const g = new THREE.Group();
    g.position.set(x, stage.heightAt(x, z), z);
    g.rotation.y = p.heading + Math.PI;
    const plain = new THREE.MeshToonMaterial({ color: bg });
    boards.forEach((text, i) => {
      const map = textTexture(text, w, h, bg, fg);
      // Readable in the trees' shade, as a reflective sign is.
      const front = new THREE.MeshToonMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.35 });
      const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), [plain, plain, plain, plain, front, plain]);
      board.position.y = 0.9 + h / 2 + (boards.length - 1 - i) * (h + 0.08);
      g.add(board);
    });
    const top = 0.9 + boards.length * h;
    for (const k of [-1, 1]) {
      // Into the ground, so a sign on a slope never floats.
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, top + 0.6, 0.08), legMat);
      leg.position.set(k * (w / 2 - 0.2), (top - 0.6) / 2, -0.07);
      g.add(leg);
    }
    group.add(g);
  };
}

/** Boards at each crest with a crowd that show how far a car flies: every 10 m from the top, on both sides. */
export function buildCrestSigns(stage: Stage, keep: (s: number) => boolean): THREE.Group {
  const group = new THREE.Group();
  const sign = signs(stage, group);
  if (isGrinsbol(stage.def) && keep(160)) {
    // Inside the fork, facing approaching traffic on the paved road.
    sign(130, 33, 8, ['❮ 4 Högen'], 2.5, 0.78, '#ffcb36', '#69160e');
  }
  for (const lm of stage.landmarks)
    if (lm.kind === 'crest')
      for (const m of JUMPS) {
        const s = lm.from + m;
        if (s > stage.finish || !keep(s)) continue;
        for (const side of [1, -1]) sign(s, 0, side * (stage.widths[Math.round(s)]! / 2 + JUMP_CLEAR), [`${m} m`], 1.3, 0.65, '#f4c21c', '#111111');
      }
  group.traverse((o) => (o.castShadow = true));
  return group;
}

export function buildTestSigns(stage: Stage): THREE.Group {
  const group = new THREE.Group();
  const sign = signs(stage, group);
  sign(0, FORK.ahead, FORK.left, [`← ${t('RAKSTRÄCKA', 'STRAIGHT')}`, `${t('SLINGA', 'LOOP')} →`], 4, 1, '#0b4ea2', '#ffffff');
  for (const end of TEST_STRAIGHT_ENDS)
    for (const m of [100, 50, 25]) {
      const s = stage.length - end - m;
      const p = stage.poseAt(s);
      const off = stage.project(p.x, p.z).width / 2 + CLEAR + 1;
      for (const side of [1, -1]) sign(s, 0, side * off, [`${m} m`], 2, 1, '#f4c21c', '#111111');
    }
  group.traverse((o) => (o.castShadow = true));
  return group;
}

function textTexture(text: string, w: number, h: number, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w * PX_PER_M, h * PX_PER_M];
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = ctx.fillStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  ctx.font = `bold ${canvas.height * 0.72}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height * 0.53, canvas.width - 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
