// Dev-only. Use the actual stage, lighting and photo camera in the frame.
// A change of stage, time of day or weather rebuilds it. Everything else is live.
import { lang, t } from './i18n';
import type { FogSettings } from './render/fogBanks';

export interface FogPreview {
  settings: FogSettings;
  length: number;
  stages: string[];
  nextDip: (at: number) => number;
  compare: (previous: boolean) => void;
  move: (at: number, cam: number[]) => void;
}

const $ = (id: string) => document.getElementById(id)!;
const frame = $('preview') as HTMLIFrameElement;
const query = new URLSearchParams(location.search);
document.documentElement.lang = lang;
document.title = t('Dimtest', 'Fog test') + ' · Rallysim';
document.querySelector('h1')!.textContent = t('Dimma', 'Fog');
const save = () => history.replaceState(null, '', '?' + query);
const menu = (id: string, label: string, options: Record<string, string>, fallback: string) => {
  const box = $(id) as HTMLSelectElement;
  box.setAttribute('aria-label', label);
  box.replaceChildren(...Object.entries(options).map(([key, text]) => new Option(text, key)));
  const selected = query.get(id) ?? fallback;
  box.value = Object.hasOwn(options, selected) ? selected : fallback;
  box.onchange = () => {
    query.set(id, box.value);
    if (id === 'stage') query.set('at', '100');
    save();
    if (id === 'camera') move();
    else load();
  };
  return box;
};
const light = menu('light', t('Ljus', 'Light'), {
  dawn: t('Gryning', 'Dawn'), day: t('Dag', 'Day'), dusk: t('Skymning', 'Dusk'), night: t('Natt', 'Night'),
}, 'dawn');
const weather = menu('weather', t('Väder', 'Weather'), {
  clear: t('Klart', 'Clear'), overcast: t('Mulet', 'Overcast'), fog: t('Dimma', 'Fog'), rain: t('Regn', 'Rain'),
}, 'clear');
const views: Record<string, number[]> = {
  chase: [0, 2.1, -5.5, 0, 1.1, 10], road: [0, 1.1, 1.7, 0, 0.65, 20],
  high: [0, 9, -15, 0, 0, 20], rear: [0, 2.1, 5.5, 0, 1.1, -10],
  low: [-4, 0.8, 7, 0, 0.45, 2],
  photo: [-3.5, 1.6, -6.5, 0, 0.8, 0],
};
const camera = menu('camera', t('Kamera', 'Camera'), {
  chase: t('Bakifrån', 'Chase'), road: t('Väg', 'Road'), high: t('Överblick', 'Overview'),
  low: t('Lågt framifrån', 'Low front quarter'), rear: t('Framifrån', 'Front'), photo: t('Sned vy', 'Quarter view'),
}, 'chase');
const at = () => Number(query.get('at') ?? 800);
let preview: FogPreview;
const move = () => preview.move(at(), views[camera.value]!);

function load() {
  $('controls').hidden = true;
  $('status').hidden = false;
  $('status').textContent = t('Laddar sträckan…', 'Loading stage…');
  const params = new URLSearchParams({
    etapp: query.get('stage') || 'Grinsbol', ljus: light.value, vader: weather.value,
    dimma: 'sänkor', car: query.get('car') || 'Sora', at: String(at()), cam: views[camera.value]!.join(','), fogTest: '1', lampor: '1',
  });
  for (const key of ['webgl', 'lite', 'dpr', 'perf']) if (query.has(key)) params.set(key, query.get(key)!);
  frame.src = './?' + params;
}

function slider(parent: HTMLElement, key: string, title: string, min: number, max: number, step: number, value: number, unit: string, update: (v: number) => void) {
  const label = document.createElement('label');
  const input = document.createElement('input');
  const output = document.createElement('output');
  input.type = 'range';
  input.id = key;
  input.setAttribute('aria-label', title);
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = query.get(key) ?? String(value);
  label.append(title, input, output);
  parent.append(label);
  const display = () => output.textContent = input.value.replace('.', t(',', '.')) + unit;
  input.oninput = () => {
    if (input.valueAsNumber === value) query.delete(key);
    else query.set(key, input.value);
    display();
    save();
    update(input.valueAsNumber);
  };
  display();
  return input;
}

frame.addEventListener('fog-ready', (event) => {
  preview = (event as CustomEvent<FogPreview>).detail;
  menu('stage', t('Sträcka', 'Stage'), Object.fromEntries(preview.stages.map(name => [name, name])), 'Grinsbol');
  $('position').replaceChildren();
  const position = slider($('position'), 'at', t('Position', 'Distance'), 0, preview.length, 1, 800, ' m', move);
  if (position.valueAsNumber !== at()) position.dispatchEvent(new Event('input'));
  $('next').textContent = t('Nästa sänka', 'Next dip');
  $('next').onclick = () => {
    position.value = String(preview.nextDip(at()));
    position.dispatchEvent(new Event('input'));
  };
  const sliders = $('sliders');
  sliders.replaceChildren();
  const heading = (title: string) => {
    const h = document.createElement('h2');
    h.textContent = title;
    sliders.append(h);
  };
  const defaults = { ...preview.settings };
  const field = (key: keyof FogSettings, name: string, min: number, max: number, step: number, unit: string) => {
    const input = slider(sliders, key, name, min, max, step, defaults[key], unit, v => preview.settings[key] = v);
    preview.settings[key] = input.valueAsNumber;
  };
  heading(t('Dimbankar', 'Fog banks'));
  field('density', t('Täthet', 'Density'), 0, 3, 0.05, ' ×');
  field('height', t('Höjdläge', 'Elevation'), -8, 10, 0.25, ' m');
  field('softness', t('Mjuk kant', 'Soft edge'), 0.25, 6, 0.25, ' m');
  field('size', t('Skala', 'Scale'), 20, 200, 5, ' m');
  heading(t('Markdimma', 'Ground mist'));
  field('ground', t('Täthet', 'Density'), 0, 3, 0.05, ' ×');
  field('depth', t('Höjd', 'Height'), 0, 5, 0.1, ' m');
  heading(t('Ljus i dimman', 'Light in fog'));
  field('beams', t('Strålkastare', 'Headlights'), 0, 3, 0.05, ' ×');
  field('spread', t('Ljusbredd', 'Beam width'), 0.4, 2, 0.05, ' ×');
  field('pitch', t('Ljusvinkel', 'Beam pitch'), -5, 5, 0.1, '°');
  field('upward', t('Spridning uppåt', 'Upward spread'), 0, 1.5, 0.05, ' ×');
  field('tails', t('Bakljus', 'Tail lights'), 0, 3, 0.05, ' ×');
  field('halo', t('Bakljusets räckvidd', 'Tail light reach'), 0.4, 2, 0.05, ' ×');
  heading(t('Volymetriska skuggor', 'Volumetric shadows'));
  field('sunShade', t('Sol', 'Sun'), 0, 1, 0.05, ' ×');
  field('beamShade', t('Strålkastare', 'Headlights'), 0, 1, 0.05, ' ×');
  field('tailShade', t('Bakljus', 'Tail lights'), 0, 1, 0.05, ' ×');
  heading(t('Struktur och vind', 'Texture and wind'));
  field('variation', t('Variation', 'Variation'), 0, 1.5, 0.05, ' ×');
  field('wind', t('Vindstyrka', 'Wind speed'), 0, 5, 0.05, ' m/s');
  field('direction', t('Vindriktning', 'Wind direction'), 0, 360, 5, '°');
  const compare = (old: boolean) => {
    preview.compare(old);
    sliders.classList.toggle('inactive', old);
    sliders.inert = old;
    $('compare').setAttribute('aria-pressed', String(old));
    $('compare').textContent = old ? t('Visa ny dimma', 'Show new fog') : t('Visa tidigare', 'Show original');
  };
  compare(false);
  $('compare').onclick = () => compare(!sliders.inert);
  $('reset').textContent = t('Återställ', 'Reset');
  $('reset').onclick = () => {
    compare(false);
    for (const input of sliders.querySelectorAll('input')) {
      input.value = String(defaults[input.id as keyof FogSettings]);
      input.dispatchEvent(new Event('input'));
    }
  };
  $('controls').hidden = false;
  $('status').hidden = true;
});
const copy = t('Kopiera testlänk', 'Copy test link');
$('copy').textContent = copy;
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $('copy').textContent = t('Länk kopierad', 'Link copied');
    setTimeout(() => $('copy').textContent = copy, 1600);
  } catch {
    window.prompt(copy, location.href);
  }
};
$('toggle').textContent = t('Dölj', 'Hide');
$('toggle').onclick = () => {
  const hidden = $('panel').hidden = !$('panel').hidden;
  $('toggle').setAttribute('aria-expanded', String(!hidden));
  $('toggle').textContent = hidden ? t('Visa', 'Show') : t('Dölj', 'Hide');
};
load();
