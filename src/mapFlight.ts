/** The flight from one stage's map to the next on a page that steps between stages (stageMenu.ts's maps from the air). */

import mistImg from './assets/mist.webp';
import { STAGE_MAPS } from './stageMaps';

/** A point on the ground or the screen, or a turn and scale, as a complex number. */
type C = readonly [number, number];
const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
const sub = (a: C, b: C): C => [a[0] - b[0], a[1] - b[1]];
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const div = (a: C, b: C): C => mul(a, [b[0] / (b[0] ** 2 + b[1] ** 2), -b[1] / (b[0] ** 2 + b[1] ** 2)]);
const lerp = (a: C, b: C, t: number): C => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** What the page shows of the land: a point w (m east and south) is at zoom * w + shift on it (px). */
interface Camera {
  zoom: C;
  shift: C;
}
const between = (a: Camera, b: Camera, t: number): Camera => ({ zoom: lerp(a.zoom, b.zoom, t), shift: lerp(a.shift, b.shift, t) });

const FLIGHT_MS = 1300;
/** The latest flight, to `map`, which a step made during it goes on from, and the place its land is measured from. */
let flight: { map: SVGSVGElement; from: Camera; to: Camera; animation: Animation; home: C } | null = null;

/** A map's place on the land and on the page: the camera that shows it as it lies there, and what to do to it for another. */
function layer(svg: SVGSVGElement, home: C) {
  const [left, top, width, height, lat, lon, ...turn] = STAGE_MAPS[svg.dataset.map!]!;
  // The land's origin is `home` (latitude, longitude); near enough flat for the tens of km of a rally.
  const origin: C = [(lon - home[1]) * 111320 * Math.cos((home[0] * Math.PI) / 180), (home[0] - lat) * 110540];
  const css = getComputedStyle(svg);
  const corner: C = [parseFloat(css.left), parseFloat(css.top)];
  const [w, h] = [parseFloat(css.width), parseFloat(css.height)];
  const view = svg.viewBox.baseVal;
  const scale = Math.min(w / view.width, h / view.height);
  // Where the stage's own origin is on the page.
  const start: C = [corner[0] + w / 2 - scale * (view.x + view.width / 2), corner[1] + h / 2 - scale * (view.y + view.height / 2)];
  const zoom = div([scale, 0], turn as C);
  return {
    /** The middle of the stage on the land. */
    middle: add(origin, mul(turn as C, [view.x + view.width / 2, view.y + view.height / 2])),
    camera: { zoom, shift: sub(start, mul(zoom, origin)) } as Camera,
    transform(c: Camera) {
      const m = div(mul(c.zoom, turn as C), [scale, 0]);
      const move = sub(add(add(mul(c.zoom, origin), c.shift), mul(m, sub(corner, start))), corner);
      return `matrix(${m[0]}, ${m[1]}, ${-m[1]}, ${m[0]}, ${move[0]}, ${move[1]})`;
    },
    /** Whether its picture covers a point on the page under a camera. */
    covers(p: C, c: Camera) {
      const [x, y] = div(sub(div(sub(p, c.shift), c.zoom), origin), turn as C);
      return x > left && x < left + width && y > top && y < top + height;
    },
  };
}

/**
 * Lets `change` put the next stage's page in place of the one shown and flies there over their maps, when both are on the
 * whole page. The new map fades in over the old one, which goes along under it; where neither reaches, a bank of mist passes.
 */
export function flyMap(menu: HTMLElement, change: () => void) {
  const shown = () => {
    const svg = menu.querySelector<SVGSVGElement>('.stagemap.real > .map[data-map]:not(.leaving)');
    return svg && getComputedStyle(svg).position === 'fixed' ? svg : null;
  };
  const old = shown();
  if (!old || matchMedia('(prefers-reduced-motion: reduce)').matches) return change();
  const [, , , , lat, lon] = STAGE_MAPS[old.dataset.map!]!;
  const last = flight?.map === old && flight.animation.playState === 'running' ? flight : null;
  const home = last?.home ?? [lat, lon];
  const before = layer(old, home);
  const from = last ? between(last.from, last.to, last.animation.effect!.getComputedTiming().progress ?? 1) : before.camera;
  change();
  const next = shown();
  if (!next) return;
  for (const a of old.getAnimations()) a.cancel();
  old.classList.add('leaving');
  old.querySelector('.land')?.removeAttribute('data-aerial');
  next.before(old);
  const after = layer(next, home);
  const to = after.camera;
  const timing = { duration: FLIGHT_MS, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' };
  const animation = next.animate({ transform: [after.transform(from), after.transform(to)] }, timing);
  old.animate({ transform: [before.transform(from), before.transform(to)] }, timing);
  next.animate({ opacity: [0, 0, 1, 1], offset: [0, 0.15, 0.65, 1] }, FLIGHT_MS);
  // Seen to the end where the new map has not reached yet; the fade is for a new one that is still being painted.
  old.animate({ opacity: [1, 1, 0], offset: [0, 0.8, 1] }, FLIGHT_MS).onfinish = () => old.remove();
  flight = { map: next, from, to, animation, home };

  // Mist over the flight where it would show land that neither map has: a veil for a corner, a bank for a real gap.
  let bare = 0;
  for (const t of [0.2, 0.35, 0.5, 0.65, 0.8]) {
    const c = between(from, to, t);
    let n = 0;
    for (let i = 0; i < 100; i++) {
      const p: C = [((i % 10) + 0.5) * (innerWidth / 10), (Math.floor(i / 10) + 0.5) * (innerHeight / 10)];
      if (!before.covers(p, c) && !after.covers(p, c)) n++;
    }
    bare = Math.max(bare, n / 100);
  }
  if (!bare) return;
  const thick = Math.min(1, 0.25 + bare * 3);
  const mist = document.createElement('i');
  mist.className = 'flight-mist';
  mist.dataset.bare = String(bare);
  mist.style.backgroundImage = `url('${mistImg}')`;
  next.after(mist);
  // It streams the way the land does, stretched along it as by the speed.
  const way = sub(add(mul(to.zoom, after.middle), to.shift), add(mul(from.zoom, after.middle), from.shift));
  const turn = Math.atan2(way[1], way[0]);
  const at = (x: number) => `rotate(${turn}rad) translateX(${x}%) scaleX(1.6)`;
  mist.animate({ transform: [at(-14), at(14)], opacity: [0, thick, thick, 0] }, timing).onfinish = () => mist.remove();
}
