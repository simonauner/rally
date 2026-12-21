/** Rain falling past the camera over a rainy stage's map from the air (mapWeather.ts), after the game's own (Precipitation in render/weather.ts). */

/** The drops lie in a box under the camera (m: east, south, down), and fall away from it while it flies north into them. */
const BOX = [26, 20, 14] as const;
const VEL = [0.8, 6.5, 10] as const;
const COUNT = 4500;
/** A drop is drawn as long as it falls in this many seconds. */
const EXPOSURE = 0.022;
/** The drops by distance: up to where (m), and how much they cover there. A nearer one than the first is a bar across the picture. */
const NEAREST = 1.2;
const LAYERS = [
  [2.4, 0.4],
  [4.5, 0.5],
  [8, 0.42],
  [BOX[2], 0.24],
] as const;

export const canvas = document.createElement('canvas');
canvas.className = 'map-rain';
const drops = Float32Array.from({ length: COUNT * 3 }, (_, i) => Math.random() * BOX[i % 3]!);
let running = false;
let last = 0;

function draw(now: number) {
  // On a page that holds the weather still (menu.ts) this one frame stays.
  running = canvas.checkVisibility() && !canvas.closest('.paused');
  if (running) requestAnimationFrame(draw);
  else if (!canvas.isConnected) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const dpr = Math.min(1.5, devicePixelRatio);
  const [w, h] = [Math.round(innerWidth * dpr), Math.round(innerHeight * dpr)];
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#aab6c4';
  // The box's sides just outside the picture at its far end.
  const f = Math.max((w / BOX[0]) * BOX[2], (h / BOX[1]) * BOX[2]);
  const paths = LAYERS.map(() => new Path2D());
  for (let i = 0; i < drops.length; i += 3) {
    for (let k = 0; k < 3; k++) drops[i + k] = (drops[i + k]! + VEL[k]! * dt) % BOX[k]!;
    const z = drops[i + 2]!;
    if (z < NEAREST) continue;
    const [x, y] = [drops[i]! - BOX[0] / 2, drops[i + 1]! - BOX[1] / 2];
    const path = paths[LAYERS.findIndex(([to]) => z <= to)];
    if (!path) continue;
    const end = z + VEL[2] * EXPOSURE;
    path.moveTo(w / 2 + (x / z) * f, h / 2 + (y / z) * f);
    path.lineTo(w / 2 + ((x + VEL[0] * EXPOSURE) / end) * f, h / 2 + ((y + VEL[1] * EXPOSURE) / end) * f);
  }
  paths.forEach((path, i) => {
    g.globalAlpha = LAYERS[i]![1];
    g.lineWidth = Math.max(1.2 * dpr, (0.005 * f) / LAYERS[i]![0]);
    g.stroke(path);
  });
}

/**
 * Lets it rain over `card`'s map, in its light; `coming`: it starts now, over the `old` weather's map while that fades away.
 * It stops by itself when the map leaves the page.
 */
export function rainOver(card: HTMLElement, coming: boolean, old: Element | null) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // In the map's own element, so that it fades away with it when the weather changes.
  if (old) old.after(canvas);
  else if (canvas.parentElement !== card) card.append(canvas);
  canvas.style.filter = getComputedStyle(card).getPropertyValue('--light');
  if (coming) canvas.animate({ opacity: [0, 1] }, 300);
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(draw);
}
