/** The weather over a stage's map from the air (stageMenu.ts): its change, and clouds clear of the stage, dark ones in rain and light ones in fog. */

import cloudImg from './assets/raincloud.webp';
import { canvas as rain, rainOver } from './mapRain';

/** How much of the picture the clouds cover: around the stage in rain, and under the facts and the choices at its sides. */
const COVER = 0.12;
const SIDES = 0.4;
/** The largest cloud's part of the whole picture. */
const LARGEST = 0.055;
/** A cloud's height to its width. */
const FLAT = 0.72;

/** The same number in 0-1 for the same stage and place, so that its clouds lie the same on every page. */
function chance(name: string, k: number) {
  let h = k * 374761393;
  for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
}

/** The part of the land on screen, in the map's own metres: the whole window, or the card that cuts the map. */
function inView(svg: SVGSVGElement, fixed: boolean) {
  const card = svg.parentElement!;
  const view = svg.viewBox.baseVal;
  let box: DOMRect, cut: DOMRect;
  if (fixed) {
    // Its place by the style: a panel sliding in takes the map along for a moment. The menu is zoomed, and the style is in its own pixels.
    const css = getComputedStyle(svg);
    const zoom = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-zoom')) || 1;
    box = new DOMRect(parseFloat(css.left), parseFloat(css.top), parseFloat(css.width), parseFloat(css.height));
    cut = new DOMRect(0, 0, innerWidth / zoom, innerHeight / zoom);
  } else {
    box = svg.getBoundingClientRect();
    cut = (getComputedStyle(card).overflow === 'hidden' ? card : card.closest('.body')!).getBoundingClientRect();
  }
  const scale = Math.min(box.width / view.width, box.height / view.height);
  return {
    w: cut.width / scale,
    h: cut.height / scale,
    left: view.x + view.width / 2 - (box.x + box.width / 2 - cut.x) / scale,
    /** Where the map's own column stands between the facts and the choices, when it is behind the whole page. */
    column: fixed ? [view.x + (view.width - box.width / scale) / 2, view.x + (view.width + box.width / scale) / 2] : null,
    top: view.y + view.height / 2 - (box.y + box.height / 2 - cut.y) / scale,
  };
}

/** The map on the page now, so that a change of weather over it fades, and its clouds come in only once. */
let shown: { name: string; card: HTMLElement; weather?: string } | null = null;

/** Lays the weather over the page's map: the change from the weather it had on the page before, and its clouds and rain. */
export function mapWeather(el: HTMLElement) {
  const svg = el.querySelector<SVGSVGElement>('.stagemap.real > .map[data-map]:not(.leaving)');
  if (!svg) return void (shown = null);
  const card = svg.parentElement!;
  const now = { name: svg.dataset.map!, card, weather: card.dataset.weather };
  const last = shown;
  const raining = last?.weather === 'rain';
  const before = last?.name === now.name ? last : null;
  shown = now;
  // The clouds drift by the page's clock, so on the next page about a stage they go on, or stand still, where they were.
  if (last?.card !== card) for (const a of card.getAnimations({ subtree: true })) if ((a as CSSAnimation).animationName?.startsWith('clouds')) a.currentTime = document.timeline.currentTime;
  const fixed = getComputedStyle(svg).position === 'fixed';
  if (before && before.card !== card && before.weather !== now.weather && fixed && !card.classList.contains('misty')) {
    // The old map, weather and all, fades away over the new one.
    const old = before.card;
    old.querySelector('.credit')?.remove();
    for (const banks of old.querySelectorAll('.banks')) banks.classList.remove('coming');
    old.classList.add('fading');
    if (raining) old.append(rain);
    card.after(old);
    old.animate({ opacity: [1, 0] }, { duration: 1200, easing: 'ease-in-out' }).onfinish = () => {
      old.remove();
      if (rain.parentElement === card.parentElement) card.append(rain);
    };
  }
  if (now.weather !== 'rain' && now.weather !== 'fog') return;
  clouds(svg, now.name, inView(svg, fixed), now.weather === 'rain' ? COVER : 0, before?.weather !== now.weather);
  // Not over a card in the page, only a map behind the whole of it or half.
  if (getComputedStyle(svg).position !== 'relative' && now.weather === 'rain') rainOver(card, !raining, card.parentElement!.querySelector(':scope > .fading'));
}

/** The clouds, `middle` of the part around the stage under them, `coming` in from the sides or there already; the window's shape decides where there is room. */
function clouds(svg: SVGSVGElement, name: string, { w, h, left, top, column }: ReturnType<typeof inView>, middle: number, coming: boolean) {
  const place = [w, h, left, top].map(Math.round).join();
  const had = svg.querySelector<SVGGElement>('.banks');
  if (had?.dataset.place === place || !(w > 0 && h > 0 && w < Infinity)) return;
  for (const banks of svg.querySelectorAll('.banks')) banks.remove();

  const road = Array.from(svg.querySelector('polyline')!.points);
  const largest = Math.sqrt((LARGEST * w * h) / (Math.PI * FLAT));
  // The room for a cloud at places over the picture and a little outside it.
  const places: { x: number; y: number; room: number }[] = [];
  for (let i = 0; i < 24; i++)
    for (let j = 0; j < 14; j++) {
      const x = left + ((i + chance(name, i * 14 + j)) / 24) * w * 1.1 - w * 0.05;
      const y = top + ((j + chance(name, i * 14 + j + 999)) / 14) * h * 1.1 - h * 0.05;
      const clear = Math.min(...road.map((p) => Math.hypot(p.x - x, p.y - y))) - Math.min(w, h) * 0.04;
      places.push({ x, y, room: Math.min(clear, largest * (0.75 + 0.25 * chance(name, i * 14 + j + 1998))) });
    }
  const banks: typeof places = [];
  const covered = (from: number, to: number) => {
    let n = 0;
    for (let i = 0; i < 24; i++)
      for (let j = 0; j < 24; j++) {
        const [x, y] = [from + ((i + 0.5) / 24) * (to - from), top + ((j + 0.5) / 24) * h];
        if (banks.some((c) => Math.hypot(x - c.x, (y - c.y) / FLAT) < c.room)) n++;
      }
    return n / 576;
  };
  const right = left + w;
  const parts = column ? [[left, column[0]!, SIDES], [column[1]!, right, SIDES], [column[0]!, column[1]!, middle]] : [[left, right, middle]];
  for (const [from, to, cover] of parts as [number, number, number][]) {
    // The places a little outside the picture go with the part beside them.
    const here = places.filter((p) => (p.x >= from || from === left) && (p.x < to || to === right) && p.room > Math.min(w, h) * 0.06);
    while (covered(from, to) < cover) {
      const free = here.filter((p) => banks.every((c) => Math.hypot(p.x - c.x, (p.y - c.y) / FLAT) > (p.room + c.room) * 0.8));
      if (!free.length) break;
      banks.push(free.reduce((a, b) => (b.room > a.room ? b : a)));
    }
  }

  // Each comes in from the side of the picture it lies on.
  const [midX, midY] = [left + w / 2, top + h / 2];
  const layer = (list: typeof places, kind: string, seed: number) =>
    `<g class="banks${kind}${coming ? ' coming' : ''}" data-place="${place}">${list
      .map(({ x, y, room }, i) => {
        const away = (w * 0.35) / (Math.hypot(x - midX, y - midY) || 1);
        const flip = chance(name, i + seed) < 0.5 ? -1 : 1;
        return `<g style="--x: ${((x - midX) * away).toFixed(0)}px; --y: ${((y - midY) * away).toFixed(0)}px; animation-delay: ${i * 0.15}s"><image href="${cloudImg}" x="-1" y="${-FLAT}" width="2" height="${2 * FLAT}" preserveAspectRatio="none" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${(room * flip).toFixed(0)} ${(room * (i % 2 ? -1 : 1)).toFixed(0)})"/></g>`;
      })
      .join('')}</g>`;
  svg.insertAdjacentHTML('beforeend', layer(banks, '', 5000));
  if (middle) return;
  // Fog has larger, thinner ones nearer the ground too, spread over all of the picture, under the stage's line.
  const low = Array.from({ length: 8 }, (_, i) => ({
    x: left + (((i % 4) + 0.15 + 0.7 * chance(name, i + 6000)) / 4) * w,
    y: top + ((Math.floor(i / 4) + 0.15 + 0.7 * chance(name, i + 7000)) / 2) * h,
    room: largest * (1.7 + 0.6 * chance(name, i + 8000)),
  }));
  svg.querySelector('polyline')!.insertAdjacentHTML('beforebegin', layer(low, ' low', 9000));
}
