/**
 * What is stuck on the car's glass: the crew's names and flags on the rear side windows and a strip with the maker's name
 * along the windscreen's top. On a small canvas of its own, only made for a car that has them (docs/garage/10.md).
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, fwidth, select, vec2 } from 'three/tsl';
import type { CarModel, CrewMember, Decor } from '../physics/params';
import { windscreenLogo } from './logos';
import { team } from './sponsorSigns';
import { FLAGS } from './flags';
import type { Mounts } from './mounts';
import { detailTexture } from './detailTexture';

/** The canvas (px): the names in its upper half and the windscreen's strip in its lower. */
const W = 1024;
const ROW = 256;
/** The strip's width on the canvas (m); the glass is narrower. */
const STRIP = 1.5;
/** How the strip arches: `ARCH` × x² lower (m) x m out from the middle. A level one looks like a smile, as the glass bulges forwards. */
const ARCH = 0.16;
const FONT = '"Helvetica Neue", Arial, sans-serif';

/** The letters' size on the glass (m): as large as there is room for, and never so small that they can't be read. */
const LARGEST = 0.054;
const SMALLEST = 0.034;
/** The flag's size, and the gap between it and the name (m). */
const FLAG = [0.066, 0.044] as const;
const GAP = 0.014;

/** Width of a text whose letters are 1 high. */
export type Measure = (text: string) => number;

/** The size of a name's letters (m) in a field `width` m wide with room for a flag; 0 if it would have to be too small. */
export function nameSize(name: string, width: number, measure: Measure): number {
  const size = Math.min(LARGEST, (width - FLAG[0] - GAP) / measure(name));
  return size >= SMALLEST ? size : 0;
}

let probe: CanvasRenderingContext2D | undefined;
export const measureName: Measure = (text) => {
  probe ??= document.createElement('canvas').getContext('2d')!;
  probe.font = `700 100px ${FONT}`;
  return probe.measureText(text).width / 100;
};

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
/** Black or white, whichever shows on the colour. */
const ink = (color: number) => (0.299 * (color >> 16) + 0.587 * ((color >> 8) & 255) + 0.114 * (color & 255) > 140 ? '#141414' : '#ffffff');

const shown = (m?: CrewMember) => !!(m?.name || m?.flag);

export interface GlassDecals {
  tex: THREE.CanvasTexture;
  mounts: Mounts;
  /** Which of the two there are. */
  crew: boolean;
  strip: boolean;
  plaqueY?: number;
}

/** Gold stars for individual titles, then one star and the total. The ten-win crest shares the row. */
function honours(c: CanvasRenderingContext2D, d: Decor, height: number) {
  const centre = ROW - height / 2;
  const r = height * 0.41;
  c.save();
  c.translate(W / 2, centre);
  c.fillStyle = '#ffdb69';
  c.strokeStyle = '#412307';
  c.lineWidth = 3;
  const wins = d.victories ?? 0;
  const stars = wins > 5 ? 1 : wins;
  const span = (stars + (wins > 5 ? 2 : 0) + (d.jubilee ? 2 : 0)) * r * 2.45;
  c.translate(-span / 2, 0);
  c.textAlign = 'center';
  c.font = `900 ${r * 1.65}px ${FONT}`;
  if (d.jubilee) {
    c.save();
    c.translate(2.45 * r, 0);
    c.scale(1.3, 1);
    c.beginPath();
    c.moveTo(-1.5 * r, -r);
    c.lineTo(1.5 * r, -r);
    c.lineTo(r, r * 0.5);
    c.lineTo(0, r);
    c.lineTo(-r, r * 0.5);
    c.closePath();
    c.stroke();
    c.fill();
    c.fillStyle = '#142545';
    c.fillText('10', 0, -0.07 * r);
    c.restore();
    c.translate(4.9 * r, 0);
  }
  for (let i = 0; i < stars; i++) {
    c.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = k * Math.PI / 5;
      const radius = k % 2 ? r * 0.45 : r;
      c.lineTo(1.22 * r + radius * Math.sin(a), -radius * Math.cos(a));
    }
    c.closePath();
    c.stroke();
    c.fill();
    c.translate(2.45 * r, 0);
  }
  if (wins > 5) {
    c.strokeText(String(wins), 2.3 * r, 0, 4.5 * r);
    c.fillText(String(wins), 2.3 * r, 0, 4.5 * r);
  }
  c.restore();
}

/** A small brass plate at the foot of the passenger side of the windscreen. */
function cockpitPlate(c: CanvasRenderingContext2D) {
  c.save();
  c.translate(0, ROW * 2);
  const gold = c.createLinearGradient(0, 0, W, ROW);
  gold.addColorStop(0, '#9d6821');
  gold.addColorStop(0.45, '#ffe4a0');
  gold.addColorStop(1, '#b47c32');
  c.fillStyle = gold;
  c.fillRect(0, 0, W, ROW);
  c.fillStyle = '#141516';
  c.fillRect(12, 12, W - 24, ROW - 24);
  c.fillStyle = gold;
  for (const x of [54, W - 54]) {
    c.beginPath();
    c.arc(x, ROW / 2, 15, 0, 2 * Math.PI);
    c.fill();
  }
  c.font = `italic 900 142px ${FONT}`;
  c.textAlign = 'center';
  c.fillText('V  ★  V', W / 2, ROW * 0.54);
  c.restore();
}

/** The car's glass decals, or null if it has none. Whoever asks disposes of the texture. */
export function glassDecals(decor: Decor, mounts: Mounts, body: CarModel['body'], belt: number): GlassDecals | null {
  const awards = !!(decor.victories || decor.jubilee);
  const crew = !!mounts.crew && (awards || shown(decor.crew?.driver) || shown(decor.crew?.codriver));
  const strip = !!mounts.windscreen && decor.windscreen !== undefined;
  if (!crew && !strip && !decor.cockpitPlaque) return null;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = (decor.cockpitPlaque ? 3 : 2) * ROW;
  const c = canvas.getContext('2d')!;
  c.textBaseline = 'middle';
  if (crew) {
    const { z, y } = mounts.crew!;
    // Drawn in metres, stretched over the whole of its half.
    const [w, h] = [z[1] - z[0], y[1] - y[0]];
    const lines = decor.crew ? [decor.crew.driver, decor.crew.codriver].filter(shown) : [];
    const reserve = awards ? (lines.length > 1 ? 0.22 : 0.4) : 0;
    if (awards) honours(c, decor, ROW * reserve);
    c.save();
    c.scale(W / w, ROW / h);
    // Keep the full crew lettering width with two lines on the smallest windows.
    if (reserve) c.scale(1, 1 - reserve);
    lines.forEach((m, i) => {
      const mid = (h * (i + 0.5)) / lines.length;
      const flag = m.flag !== undefined && Object.hasOwn(FLAGS, m.flag) ? FLAGS[m.flag] : undefined;
      if (flag) {
        c.save();
        c.translate(0, mid - FLAG[1] / 2);
        c.beginPath();
        c.rect(0, 0, ...FLAG);
        c.clip();
        flag.draw(c, ...FLAG);
        c.restore();
      }
      if (!m.name) return;
      // A name let in with another device's font is made to fit all the same.
      const size = nameSize(m.name, w, measureName) || (w - FLAG[0] - GAP) / measureName(m.name);
      c.save();
      c.translate(FLAG[0] + GAP, mid);
      // Fonts are not drawn at sizes below a pixel, so the letters are large and scaled down.
      c.scale(size / 100, size / 100);
      c.font = `700 100px ${FONT}`;
      c.fillStyle = '#ffffff';
      c.fillText(m.name, 0, 5);
      c.restore();
    });
    c.restore();
  }
  if (strip) {
    c.fillStyle = css(decor.windscreen!);
    c.fillRect(0, ROW, W, ROW);
    const [y0, y1] = mounts.windscreen!;
    // The glass leans back some 30°: what is `y1 - y0` high is about twice as long along it.
    c.save();
    c.translate(W / 2, ROW * 1.5);
    c.scale(W / STRIP, ROW / (2 * (y1 - y0)));
    c.scale(0.001, 0.001);
    windscreenLogo(c, team(body), ink(decor.windscreen!), css(decor.windscreen!), decor.windscreenText?.toUpperCase());
    c.restore();
  }
  if (decor.cockpitPlaque) cockpitPlate(c);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 8;
  // The edges are blended with what is under them, not with the canvas' own black.
  tex.premultiplyAlpha = true;
  return { tex, mounts, crew, strip, plaqueY: decor.cockpitPlaque ? belt + 0.085 : undefined };
}

/** The decals' colour (times how much they cover) and how much they cover, at the rest position `p` of a panel labelled with its panes (labelPanes in carMesh.ts). */
export function onGlass({ tex, mounts, crew, strip, plaqueY }: GlassDecals, p: THREE.Node<'vec3'>): THREE.Node<'vec4'> {
  const pane = attribute('pane', 'float');
  const is = (i: number) => abs(pane.sub(i)).lessThan(0.5);
  let uv = vec2(0, 0) as THREE.Node<'vec2'>;
  let cover = select(is(-1), 1, 0) as THREE.Node<'float'>;
  if (crew) {
    const { z, y } = mounts.crew!;
    // The nose is to the left on the car's left side and to the right on its right, so each side is read from left to right.
    const along = p.z.sub(z[0]).div(z[1] - z[0]);
    const u = select(p.x.greaterThan(0), along.oneMinus(), along);
    const v = p.y.sub(y[0]).div(y[1] - y[0]).oneMinus();
    uv = vec2(u, v.mul(0.5));
    cover = select(is(3).or(is(4)).and(u.greaterThan(0)).and(u.lessThan(1)).and(v.greaterThan(0)).and(v.lessThan(1)), 1, 0) as THREE.Node<'float'>;
  }
  if (strip) {
    const [y0, y1] = mounts.windscreen!;
    const y = p.y.add(p.x.mul(p.x).mul(ARCH));
    // Seen from in front the car's left is to the right.
    const at = vec2(p.x.div(STRIP).add(0.5), y.sub(y0).div(y1 - y0).oneMinus().clamp(0.02, 0.98).mul(0.5).add(0.5));
    uv = select(is(1), at, uv) as THREE.Node<'vec2'>;
    // The foot fades over a pixel, or it is jagged. Multiplied, as WGSL allows no fwidth inside a branch.
    cover = cover.add(select(is(1), 1, 0).mul(y.sub(y0).div(fwidth(y)).add(0.5).clamp(0, 1)));
  }
  if (plaqueY !== undefined) {
    const u = p.x.add(0.4).div(0.16);
    const v = p.y.sub(plaqueY).div(0.03).oneMinus();
    const plate = is(1).and(u.greaterThan(0)).and(u.lessThan(1)).and(v.greaterThan(0)).and(v.lessThan(1));
    uv = select(plate, vec2(u, v.add(2).div(3)), vec2(uv.x, uv.y.mul(2 / 3)));
    cover = select(plate, 1, cover);
  }
  return detailTexture(tex, uv).mul(cover) as THREE.Node<'vec4'>;
}

/** `glass` with the decals over it. */
export const stuckOn = (glass: THREE.Node<'color'>, d: THREE.Node<'vec4'>) => glass.rgb.mul(d.a.oneMinus()).add(d.rgb) as unknown as THREE.Node<'color'>;
