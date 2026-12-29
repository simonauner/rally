// Run from the repo with Playwright and its Chromium installed:
// node tools/acceleration.mjs --out /tmp/after 'Sora II 2.0 Rally'
// Supply --root /path/to/old/checkout for the other take. Both use this same score.
// --references renders the full reference set, including exhaust variants.
// For one named car, --trace path.json replays [rpm, pedal] pairs at 50 Hz
// instead of the standard run. --loud 0.3 selects an exhaust blend for either mode.
// No car arguments selects all the comparison cars. Output stays outside the repo.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    references: { type: 'boolean' }, root: { type: 'string' }, out: { type: 'string' },
    trace: { type: 'string' }, loud: { type: 'string' },
  },
});
const root = resolve(values.root ?? '.');
const out = resolve(values.out ?? join(tmpdir(), 'rally-acceleration'));
const cars = {
  'Sora II 2.0 Rally': 'subaru-rally',
  'Henry Mesa 2.0 4x4 Rally': 'sierra-rally',
  'Brenner 5T Coupé Rally': 'quattro',
  'Hoshi 2.0 4WD Rally': 'celica',
  'Sora 2.0 Turbo': 'subaru-road',
  'Henry Mesa 2.0 Turbo 4x4': 'sierra-road',
};

// Exhaust loudness at the end of each car's measured blend. No performance changes.
const references = [
  ...Object.keys(cars).map(name => ({ name })),
  { name: 'Kvarn 240 GL', sport: 0.9 },
  { name: 'Kvarn 240 Turbo' },
  { name: 'Bayern 3 Sport', sport: 1 },
  { name: 'Hoshi 2.0 4WD', sport: 0.3 },
  { name: 'Arashi III 2.0 Turbo' },
  { name: 'Ljung 1600 S', sport: 0.5 },
  { name: 'Kaze 1.8 R', sport: 1 },
  { name: 'Volpe 2.0 Turbo 16V Rally' },
  { name: 'Nami 1.6 Roadster', sport: 0.9 },
  { name: 'Corbeau 5 1.6 GTi', sport: 0.9 },
];
if (values.references && positionals.length) throw Error('Choose --references or specify car names');
if ((values.trace !== undefined || values.loud !== undefined) && positionals.length !== 1)
  throw Error('--trace and --loud require one named car');
const loudness = Number(values.loud ?? 0);
if (!(loudness >= 0 && loudness <= 1)) throw Error('Expected --loud between 0 and 1');
const selected = values.references
  ? references.flatMap(({ name, sport }) => sport ? [{ name }, { name, loud: sport }] : [{ name }])
  : (positionals.length ? positionals : Object.keys(cars)).map(name => ({ name, loud: loudness }));
let trace;
if (values.trace !== undefined) {
  trace = JSON.parse(readFileSync(values.trace, 'utf8'));
  if (!Array.isArray(trace) || !trace.length || !trace.every(row => Array.isArray(row) && row.length === 2 &&
    row.every(Number.isFinite) && row[0] > 0 && row[1] >= 0 && row[1] <= 1))
    throw Error('Expected a non-empty array of [positive rpm, pedal from 0 to 1] pairs');
}

// Build in memory, including any optional local assets used by the selected revision.
const entry = join(root, 'acceleration-entry.js');
// Include the development car list, as on sound.html.
process.env.NODE_ENV = 'development';
const result = await build({
  configFile: false, root, publicDir: false, logLevel: 'error',
  plugins: [{
    name: 'acceleration-entry',
    resolveId(id) { if (id === entry) return entry; },
    load(id) {
      if (id === entry) return `
        export { Sound } from './src/audio';
        export { Car } from './src/physics/car';
        export { CARS } from './src/physics/params';
        export { FlatWorld } from './src/physics/specs';
        export { spoolBoost } from './src/physics/drivetrain';
      `;
    },
  }],
  build: { write: false, minify: false, lib: { entry, name: 'Rally', formats: ['iife'] } },
});
const code = [result].flat()[0].output.find(x => x.isEntry).code;

// A scripted rev sweep, not a timed performance run. No road or wind noise.
async function render({ name, loud, trace }) {
  const { Sound, Car, CARS, FlatWorld, spoolBoost } = window.Rally;
  const rate = 48000, fps = 50;
  // Warm up the filters and turbo before a matched window. Keep the fades outside it.
  const pre = trace ? 25 : 0;
  const frameCount = trace ? pre + trace.length + 10 : 22 * fps;
  const ctx = new OfflineAudioContext(2, frameCount * (rate / fps), rate);
  window.AudioContext = function () { return ctx; };
  let seed = 1234;
  Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const params = CARS.map(m => m.make()).find(c => c.name === name);
  if (!params || params.gearbox.ratios.length < 5) throw Error('Expected five forward gears on ' + name);
  if (loud) params.exhaust = { loud };
  const car = new Car(params, new FlatWorld('asphalt'));
  const d = car.drivetrain;
  const { idleRpm: idle, limiterRpm: max, launchRpm, turbo } = d.engine;
  const { ratios, shiftTime } = d.gearbox;
  // Only this isolated page uses the offline context. Wait for the game's firing worklet.
  const { loadFiring } = Sound.prototype;
  let ready;
  Sound.prototype.loadFiring = function (c) { return (ready = loadFiring.call(this, c)); };
  // The game's sound waits, suspended, for a key press; an offline context can't before it renders.
  ctx.suspend = ctx.resume = async () => {};
  const sound = new Sound();
  sound.prepareExhaust?.(name);
  // Older builds make the whole sound at the key press.
  if (sound.init) sound.init();
  else sound.start();
  delete ctx.suspend;
  delete ctx.resume;
  await ready;
  if (!sound.firing) throw Error('Engine firing worklet unavailable');
  if (sound.muted) sound.toggleMute();
  sound.setVolume(1);
  sound.setView('bakifrån nära', 1, 0);
  d.autoShift = false;
  d.gear = 1;
  d.rpm = idle;
  const shifts = [7, 10, 17, 21];
  const ramp = (t, a, b, from, to) => from + (to - from) * Math.max(0, Math.min(1, (t - a) / (b - a)));
  function step(frame) {
    // Reset each frame so a different number of effects can't desynchronise later noise.
    seed = 1000003 + frame * 7919;
    if (trace) {
      const [rpm, pedal] = trace[Math.max(0, Math.min(trace.length - 1, frame - pre))];
      d.rpm = rpm;
      d.gear = 3;
      if (turbo) d.boost = spoolBoost(d.boost, turbo, rpm, pedal, 1 / fps);
      sound.update(car, pedal, { onStartLine: false });
      return;
    }
    const t = frame / fps;
    const pedal = t < 2 || (t >= 12 && t < 14) ? 0 : 1;
    const onStartLine = t < 4.4;
    if (t < 2.4) {
      d.rpm = ramp(t, 2, 2.4, idle, max);
    } else if (onStartLine) {
      if (frame === 120) {
        d.rpm = max;
        d.limiterCut = true;
      } else {
        for (let k = 0; k < 5; k++) d.update(1 / (fps * 5), 1, 0, 1, true);
      }
    } else {
      const gear = 1 + shifts.filter(at => t >= at).length;
      const start = shifts[gear - 2] ?? 4.4;
      const end = shifts[gear - 1] ?? 26;
      const engage = start + (gear === 1 ? 0.4 : shiftTime);
      const bottom = gear === 1 ? launchRpm : max * ratios[gear - 1] / ratios[gear - 2];
      d.gear = gear;
      d.shiftTimer = gear === 1 ? 0 : Math.max(0, engage - t);
      if (t < engage) d.rpm = ramp(t, start, engage, max, bottom);
      else if (gear === 3 && t < 12) d.rpm = ramp(t, engage, 12, bottom, max - 1000);
      else if (gear === 3 && t < 14) d.rpm = ramp(t, 12, 14, max - 1000, max - 2200);
      else if (gear === 3) d.rpm = ramp(t, 14, end - 1 / fps, max - 2200, max);
      else d.rpm = ramp(t, engage, end - 1 / fps, bottom, max);
    }
    if (!onStartLine || t < 2.4) d.limiterCut = d.rpm >= max;
    if (turbo && (!onStartLine || t <= 2.4)) {
      d.boost = spoolBoost(d.boost, turbo, d.rpm, d.shiftTimer > 0 ? 0 : pedal, 1 / fps);
    }
    sound.update(car, pedal, { onStartLine });
  }
  step(0);
  // Older builds decode optional local recordings asynchronously.
  if (sound.hoshiLoaded) {
    for (let i = 0; i < 200 && !sound.bangBuffer; i++) await new Promise(r => setTimeout(r, 10));
    for (let i = 0; i < 200 && !sound.launchBuffer; i++) await new Promise(r => setTimeout(r, 10));
    if (!sound.bangBuffer || !sound.launchBuffer) throw Error('Missing local Hoshi reference clips');
  }
  const frames = [];
  for (let i = 1; i < frameCount; i++) {
    frames.push(ctx.suspend(i / fps).then(() => { step(i); return ctx.resume(); }));
  }
  const [mix] = await Promise.all([ctx.startRendering(), ...frames]);
  const channels = [mix.getChannelData(0), mix.getChannelData(1)];
  const pcm = new Int16Array(2 * mix.length);
  let peak = 0;
  for (let i = 0; i < mix.length; i++) {
    const fade = Math.min(1, i / (rate * 0.05), (mix.length - i - 1) / (rate * 0.1));
    for (let c = 0; c < 2; c++) {
      const v = channels[c][i] * fade;
      peak = Math.max(peak, Math.abs(v));
      pcm[i * 2 + c] = Math.round(v * 32767);
    }
  }
  if (!(peak > 0.01 && peak <= 1)) throw Error('Bad output peak ' + peak);
  const start = pre * (rate / fps) * 2;
  const samples = trace ? pcm.subarray(start, start + trace.length * (rate / fps) * 2) : pcm;
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { pcm: btoa(binary), rate, peak };
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const { name, loud } of selected) {
    const page = await browser.newPage();
    // A secure local origin for Web Audio without a running HTTP server.
    await page.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
    await page.goto('http://localhost/');
    await page.addScriptTag({ content: code });
    const { pcm, rate, peak } = await page.evaluate(render, { name, loud, trace });
    await page.close();
    const data = Buffer.from(pcm, 'base64');
    const header = Buffer.alloc(44);
    header.write('RIFF');
    header.writeUInt32LE(36 + data.length, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(2, 22);
    header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate * 4, 28);
    header.writeUInt16LE(4, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(data.length, 40);
    const file = join(out, (cars[name] ?? name.replace(/[^a-z0-9]/gi, '-')) + (loud ? '-sport' : '') + (trace ? '-trace.wav' : '.wav'));
    writeFileSync(file, Buffer.concat([header, data]));
    console.log(file, 'peak', peak.toFixed(3));
  }
} finally {
  await browser.close();
}
