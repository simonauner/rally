import type { CareerState } from '../account/protocol';
import { formatTime } from '../hud';
import { decimal, t, tn } from '../i18n';
import { carImage, stageBackdrop } from '../images';
import { CARS } from '../physics/params';
import { savedGaragePhotos } from '../render/garagePhotos';
import { modelIn, nameOf } from './menuParts';
import { menuKeys, onDeviceChanged } from '../gamepad';
import { bookOf } from './ledger';
import { mastersTrophy } from './mastersMenu';
import { rivalName } from './rivals';
import './mastersEnding.css';

interface Shot {
  label: string;
  headline: string;
  detail: string;
  car?: string;
  trophy?: boolean;
}

/** Read the career at the finish. Older saves can have times without a complete logbook. */
function shots(c: CareerState, car: string, time: number) {
  const names = new Set([car, ...Object.keys(c.garage), ...Object.keys(c.logbooks ?? {}),
    ...(c.history ?? []).filter(e => e.kind === 'car' && e.amount < 0).map(e => e.name)]);
  const books = [...names].sort().map(name => ({ name, book: bookOf(c, name) }));
  const starter = books.find(b => b.book.firstCar)?.name;
  const closest = books.flatMap(b => b.book.closest ? [{ car: b.name, ...b.book.closest }] : [])
    .sort((a, b) => a.value - b.value)[0];
  const stats = Object.entries(c.cars ?? {}).sort(([, a], [, b]) => b.m - a.m);
  const metres = stats.reduce((sum, [, s]) => sum + s.m, 0);
  const wins = Math.max(stats.reduce((sum, [, s]) => sum + s.wins, 0),
    Object.values(c.finished ?? {}).reduce((sum, f) => sum + f.won, 0));
  const rivals = Object.entries(c.rivalHistory ?? {}).map(([id, r]) => ({
    name: rivalName(id), meetings: r.wins + r.losses + r.ties,
  })).filter(r => r.name && r.meetings).sort((a, b) => b.meetings - a.meetings);
  const rival = rivals[0];
  const result: Shot[] = [{
    label: tn('Mästarfinalen'), headline: t('Du vann!', 'You won!'), detail: car + ' · ' + formatTime(time),
  }];
  if (starter) result.push({
    label: t('Din första bil', 'Your first car'), headline: starter, car: starter,
    detail: t('Här började det.', 'Where it all began.'),
  });
  if (metres > 0) {
    const n = stats.reduce((sum, [, s]) => sum + s.stages, 0);
    result.push({
      label: t('I karriären', 'Career record'), headline: decimal(metres / 1000) + ' km', car: stats[0]?.[0],
      detail: [n && t(`${n} etapper`, `${n} stages`), wins && t(`${wins} mästerskapssegrar`, `${wins} championship wins`)].filter(Boolean).join(' · '),
    });
  }
  if (closest) result.push({
    label: t('Din knappaste seger', 'Your closest win'), headline: decimal(closest.value, 2) + ' s',
    detail: tn(closest.event) + ' · ' + closest.car, car: closest.car,
  });
  if (rival) result.push({
    label: t('Flest möten', 'Most encounters'), headline: rival.name,
    detail: t(`Ni möttes ${rival.meetings} gånger`, `You met ${rival.meetings} times`),
  });
  result.push({
    label: 'Rallysim', headline: t('Mästarbucklan', 'Masters Trophy'), trophy: true,
    detail: t('Vägar', 'Roads') + ' © OpenStreetMap contributors · ODbL\n' +
      t('Terräng och skog', 'Terrain and forest') + ' · Lantmäteriet · Skogsstyrelsen · SLU\nThree.js · WebGPU',
  });
  return result;
}

/** The live finish camera stays behind the montage. The dev preview supplies a still instead. */
export async function mastersEnding(c: CareerState, car: string, time: number, preview = false) {
  const scenes = shots(c, car, time);
  const root = document.createElement('div');
  root.className = 'masters-ending';
  const skip = document.createElement('button');
  skip.type = 'button';
  let last = false;
  function skipLabel() {
    if (last) {
      skip.textContent = t('Fortsätt', 'Continue') + ' · ' + menuKeys(['Enter'])[0];
      return;
    }
    const key = menuKeys(['Escape'])[0];
    skip.textContent = t('Hoppa över', 'Skip') + ' · ' + (key === 'Escape' ? 'Esc' : key);
  }
  skipLabel();
  const unsubscribe = onDeviceChanged(skipLabel);
  const step = 25000 / scenes.length;
  const images = new Map<string, HTMLImageElement>();
  // Decode the stills during the opening. A missing photo leaves the finish camera visible.
  function picture(name: string) {
    const src = carImage(name, false);
    if (!src) return;
    if (!images.has(src)) {
      const img = new Image();
      img.alt = '';
      img.src = src;
      void img.decode().catch(() => {});
      images.set(src, img);
    }
    return images.get(src);
  }
  if (preview) {
    const still = picture(car);
    if (still) root.append(still);
  }
  for (const scene of scenes) if (scene.car) picture(scene.car);
  const progress = document.createElement('div');
  progress.className = 'ending-progress';
  progress.style.animationDuration = step * (scenes.length - 1) + 'ms';
  root.append(progress, skip);
  document.body.append(root);
  skip.focus({ preventScroll: true });
  const portraits = new Map<string, HTMLImageElement>();
  const urls: string[] = [];
  const wanted = new Set(scenes.map(scene => scene.car).filter(name => name && c.garage[name]));
  const models = CARS.filter(m => wanted.has(nameOf(m))).map(m => [nameOf(m), modelIn(m, () => c)] as const);
  void savedGaragePhotos(new Map(models)).then(photos => {
    if (!root.isConnected) return;
    for (const [name, blob] of photos) {
      const img = new Image();
      img.alt = '';
      img.src = URL.createObjectURL(blob);
      urls.push(img.src);
      void img.decode().then(() => portraits.set(name, img)).catch(() => {});
    }
  }).catch(() => {});
  let active: HTMLElement | undefined;
  let index = 0;
  let timer: number;
  const show = () => {
    const scene = scenes[index++]!;
    const frame = document.createElement('section');
    const portrait = scene.car && portraits.get(scene.car);
    if (portrait) {
      frame.className = 'ending-portrait';
      frame.style.backgroundImage = `url("${stageBackdrop('Grinsbol')}")`;
      frame.append(portrait.cloneNode());
    } else {
      const img = scene.car && picture(scene.car);
      if (img && img.naturalWidth) frame.append(img.cloneNode());
    }
    const copy = document.createElement('div');
    if (scene.trophy) {
      last = true;
      skipLabel();
      progress.hidden = true;
      frame.className = 'ending-trophy';
      copy.innerHTML = mastersTrophy();
    }
    for (const [tag, text] of [['small', scene.label], ['strong', scene.headline], ['p', scene.detail]] as const) {
      const el = document.createElement(tag);
      el.textContent = text;
      copy.append(el);
    }
    frame.append(copy);
    frame.setAttribute('aria-live', 'polite');
    active?.setAttribute('aria-hidden', 'true');
    active?.classList.add('ending-out');
    root.insertBefore(frame, progress);
    active = frame;
  };
  await new Promise<void>(resolve => {
    function finish() {
      clearTimeout(timer);
      for (const url of urls) URL.revokeObjectURL(url);
      unsubscribe();
      window.removeEventListener('keydown', key, true);
      root.remove();
      resolve();
    }
    function key(e: KeyboardEvent) {
      if (!['Escape', 'Enter', 'Space'].includes(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) finish();
    }
    function advance() {
      show();
      if (!last) timer = window.setTimeout(advance, step);
    }
    window.addEventListener('keydown', key, true);
    skip.onclick = finish;
    advance();
  });
}
