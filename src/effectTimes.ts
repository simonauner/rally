import * as THREE from 'three/webgpu';
import type { Effects } from './render/effects';
import { t } from './i18n';

/** Frames left to settle after a switch, and frames timed: three rounds of the shadows' four-frame cycle. */
const SETTLE = 8;
const TIMED = 12;
const ROUNDS = 4;

/** Each case shrinks one effect to a share of its side, 0.02 being as good as off. The first changes nothing: what it shows is the noise. */
const cases = (): [label: string, effect: string, share: number][] => [
  [t('ingen ändring (brus)', 'no change (noise)'), '', 1],
  [t('scenen, halva sidan', 'the scene, half the side'), 'scene', 0.5],
  [t('ljussken, halva sidan', 'glare, half the side'), 'glare', 0.5],
  [t('ljussken av', 'glare off'), 'glare', 0.02],
  [t('fartoskärpa, halva sidan', 'speed blur, half the side'), 'speedBlur', 0.5],
  [t('fartoskärpa av', 'speed blur off'), 'speedBlur', 0.02],
  [t('solstrålar av', 'sun rays off'), 'sunRays', 0.02],
  [t('skuggning i vrår av', 'occlusion off'), 'occlusion', 0.02],
  [t('strålar i luften av', 'shafts off'), 'shafts', 0.02],
];

/**
 * `?at=1500&taau&effekter` (dev server only): what each of the picture's effects costs. The car stands still but the
 * picture is drawn as at speed, and each effect is shrunk in turn, with frames as they are before every one. A frame's
 * time is from its first submit until the GPU is done, and the next waits for that: three's times per pass are wrong
 * on Apple's chips (docs/rendering/README.md). A click copies the table.
 */
export function effectTimes(renderer: THREE.WebGPURenderer, effects: Effects) {
  const { queue } = (renderer.backend as unknown as { device: GPUDevice }).device;
  const submit = queue.submit.bind(queue);
  let first = 0;
  queue.submit = (buffers) => {
    first ||= performance.now();
    submit(buffers);
  };
  const all = cases().filter(([, effect]) => !effect || effects.has(effect));
  const saved = all.map(() => [] as number[]);
  const ordinary: number[] = [];

  const el = document.createElement('pre');
  el.style.cssText = 'position:fixed;top:0;left:0;z-index:2001;margin:0;padding:8px 10px;background:#000c;color:#9f9;font:14px/1.4 monospace;cursor:copy';
  el.title = t('Klicka för att kopiera', 'Click to copy');
  el.onclick = () => void navigator.clipboard.writeText(el.textContent ?? '');
  document.body.append(el);

  const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
  let busy = false;
  let done = false;
  let frame = 0;
  let round = 0;
  let index = 0;
  let changed = false;
  let sum = 0;
  let before = 0;

  const show = () => {
    const { width, height } = renderer.domElement;
    el.textContent = [
      done ? t('KLART – klicka för att kopiera', 'DONE – click to copy') : t(`Mäter… ${Math.round(((round * all.length + index) / (ROUNDS * all.length)) * 100)} %, rör inget`, `Timing… ${Math.round(((round * all.length + index) / (ROUNDS * all.length)) * 100)} %, leave it alone`),
      `${width}×${height} · ${t('en vanlig bild', 'an ordinary frame')} ${ordinary.length ? median(ordinary).toFixed(1) : '–'} ms`,
      ...(done ? all.map(([label], i) => `${label.padEnd(28)} ${median(saved[i]!).toFixed(1).padStart(6)} ms ${t('sparat', 'saved')}  (${Math.min(...saved[i]!).toFixed(1)} … ${Math.max(...saved[i]!).toFixed(1)})`) : []),
    ].join('\n');
  };
  show();

  const next = (ms: number) => {
    if (++frame > SETTLE) sum += ms;
    if (frame < SETTLE + TIMED) return;
    const mean = sum / TIMED;
    frame = sum = 0;
    if (!changed) {
      before = mean;
      ordinary.push(mean);
    } else {
      saved[index]!.push(before - mean);
      if (++index === all.length) {
        index = 0;
        done = ++round === ROUNDS;
      }
      show();
    }
    changed = !changed;
  };

  return {
    /** The frame before is still being drawn. */
    busy: () => busy,
    /** Right before the frame's render: every effect at its ordinary size but the one being timed. */
    begin() {
      const [, effect, share] = all[index]!;
      // The scene's goes first: it sets the size of others too.
      if (effects.has('scene')) effects.get('scene')!(1);
      for (const [name, set] of effects) if (name !== 'scene') set(1);
      if (changed && !done) effects.get(effect)?.(share);
      first = 0;
    },
    /** Right after it. */
    end() {
      if (done) return;
      busy = true;
      void queue.onSubmittedWorkDone().then(() => {
        busy = false;
        next(performance.now() - first);
      });
    },
  };
}
