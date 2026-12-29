/** Draws the sponsor boards beside the road at the start and finish; where they stand is in physics/signs.ts. */

import * as THREE from 'three/webgpu';
import type { CarModel, Sponsor } from '../physics/params';
import { FORMATS, TALL } from '../physics/signs';
import type { Stage } from '../physics/stage';
import { drawLogo } from './logos';
import { pictureBox } from './pictureBox';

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

/** The works teams by the maker their cars' bodies are named after; Kvarn's, Ljungby's and Corbeau's are also on the boards. */
const TEAMS: Record<string, Sponsor | undefined> = {
  kvarn: SPONSORS[0],
  ljung: SPONSORS[2],
  corbeau: SPONSORS[3],
  henry: { name: 'Henry Motorsport', fg: '#ffffff', bg: '#1d3f7a' },
  sora: { name: 'Sora World Rally Team', fg: '#f2d22e', bg: '#1b4a9a' },
  hoshi: { name: 'Hoshi Team Europe', fg: '#ffffff', bg: '#d0141c' },
  volpe: { name: 'Volpe Squadra Corse', fg: '#ffffff', bg: '#14234f' },
  brenner: { name: 'Brenner Rennsport', fg: '#1b1b1b', bg: '#c9cbcd' },
  arashi: { name: 'Arashi Rally Team', fg: '#e8202a', bg: '#1b1b1b' },
  kaze: { name: 'Kaze Racing', fg: '#d0141c', bg: '#ffffff' },
  bayern: { name: 'Bayern Motorsport', fg: '#1b2f6e', bg: '#f2f2ee' },
  nami: { name: 'Nami Rally Team', fg: '#ffffff', bg: '#2a7bbf' },
};

/** The maker's works team, by the maker the body is named after; a maker without a team has its name in plain letters. */
export function team(body: CarModel['body']): Sponsor {
  const maker = body.match(/^[a-z]+/)![0];
  return TEAMS[maker] ?? { name: `${maker[0]!.toUpperCase()}${maker.slice(1)} Motorsport`, fg: '#ffffff', bg: '#1d3f7a' };
}

const PX_PER_M = 160;

/** The signs of `stage` that `keep` (by their line's place along the road) lets through; Barriers moves each by its `signId`. */
export function buildSponsorSigns(stage: Stage, keep: (s: number) => boolean): THREE.Group {
  const group = new THREE.Group();
  const panels = new Map<string, { box: THREE.BufferGeometry; face: THREE.Material }>();
  const legMat = new THREE.MeshToonMaterial({ color: 0x2b2b2b });
  const legGeo = new THREE.BoxGeometry(1, 1, 1);

  /** A thin box with the sponsor's name on its front (+z); the other sides are in its background colour. */
  const panel = (sp: Sponsor, w: number, h: number) => {
    const key = `${sp.name} ${w}x${h}`;
    let p = panels.get(key);
    if (!p) panels.set(key, (p = { box: pictureBox(w, h, 0.06, 'front'), face: new THREE.MeshToonMaterial({ map: logoTexture(sp, w, h) }) }));
    return new THREE.Mesh(p.box, p.face);
  };

  stage.signs.forEach((sign, i) => {
    if (!keep(sign.line)) return;
    const sp = SPONSORS[sign.sponsor % SPONSORS.length]!;
    const g = new THREE.Group();
    g.position.set(sign.x, sign.y, sign.z);
    g.rotation.y = sign.yaw;
    g.userData.signId = i;
    group.add(g);
    if (sign.format === 'tall') {
      // An upright with a head reaching in towards the road. The group faces back along the road, so its +x is the
      // road's right: `side` points in towards the road.
      const upright = panel({ ...sp, name: '' }, TALL.w, TALL.h);
      upright.position.y = TALL.y + TALL.h / 2;
      const head = panel(sp, TALL.head.w, TALL.head.h);
      head.position.set(sign.side * TALL.head.x, TALL.head.y, 0);
      g.add(upright, head);
      return;
    }
    const f = FORMATS[sign.format];
    const board = panel(sp, f.w, f.h);
    board.position.y = f.y + f.h / 2;
    g.add(board);
    for (const k of f.w > 4 ? [-1, 0, 1] : [-1, 1]) {
      // The legs reach 0.6 m below the ground, so a board on a slope never floats, and 0.1 m up its back.
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.scale.set(f.leg, f.y + 0.7, f.leg);
      leg.position.set(k * (f.w / 2 - 0.2), (f.y - 0.5) / 2, -0.03 - f.leg / 2);
      g.add(leg);
    }
  });
  group.traverse((o) => (o.castShadow = true));
  return group;
}

/** The sponsor's logo centred on its colour, shrunk to fit the panel; stacked on a panel too tall for it in a row. */
export function logoTexture(sp: Sponsor, w: number, h: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * PX_PER_M);
  canvas.height = Math.round(h * PX_PER_M);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = sp.bg ?? '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (sp.name) drawLogo(ctx, sp, canvas.width * 0.9, canvas.height * 0.8, true);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
