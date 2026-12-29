// Dev-only page (sound.html): rev the engine, shift and lift as in the game, tune the turbo and cam-change sound live,
// and hear the car roll, slide and spin its wheels on gravel and asphalt.
import { ENGINE_SOUND, Sound, type TurboSound } from './audio';
import { SoundMeter } from './soundMeter';
import { codriverVoices, previewVoice } from './codriver';
import { SoundComparison, passSeconds } from './soundComparison';
import type { Car } from './physics/car';
import { SOUND_VIEWS, type SoundView } from './soundView';
import { Drivetrain, spoolBoost } from './physics/drivetrain';
import { landingStrength } from './suspensionSound';
import { CARS } from './physics/params';
import { applyUpgrades, upgradesFor, UPGRADES } from './career/career';
import { FLUTTER } from './turboFlutter';
import { shiftProfiles } from './shiftSound';
import { settings } from './settings';

settings.sound = true;
const meter = new SoundMeter();
const sound = new Sound(true, (ctx, output) => meter.connect(ctx, output));
const $ = (id: string) => document.getElementById(id)!;
const viewSelect = $('view') as HTMLSelectElement;
viewSelect.innerHTML = Object.keys(SOUND_VIEWS).map((v) => `<option>${v}</option>`).join('');
// The damage view looks at the car's left side, so its nose is to the left.
viewSelect.onchange = () => {
  const side = viewSelect.value.startsWith('sidovy');
  sound.setView(viewSelect.value as SoundView, side ? 0 : 1, side ? -1 : 0);
};
const carSelect = $('car') as HTMLSelectElement;
const params = CARS.map((m) => m.make());
carSelect.innerHTML = params.map((p, i) => `<option value="${i}">${p.name}</option>`).join('');
const corbeau = 'Corbeau 5 1.6 GTi';
const reference = new URLSearchParams(location.search).get('ref');
const trackReference = reference === '205';
const bayern = 'Bayern 3 Sport';
const initialModel = trackReference ? corbeau : reference === 'spa' ? bayern : 'Sora 2.0 Turbo';
carSelect.value = String(Math.max(0, params.findIndex((p) => p.name === initialModel)));

let car: Car;
let throttle = false;
const boxes = [
  ['stock', 'Standard'], ['gearbox', 'Racelåda'], ['dogbox', 'Klolåda'], ['sequential', 'Sekventiell'],
] as const;
let selected = 0;
const buttons = boxes.map(([, label], i) => {
  const button = document.createElement('button');
  button.textContent = label;
  button.onclick = () => selectBox(i);
  $('boxes').append(button);
  return button;
});

let engineBox: Car['params']['gearbox'];
function selectBox(index: number) {
  selected = index;
  const [id] = boxes[index]!;
  // Reuse the actual parts, bypassing catalogue restrictions only on this page.
  // Always start from the original gearbox so repeated comparisons never stack.
  car.params.gearbox = { ...engineBox };
  if (id !== 'stock') UPGRADES.find((u) => u.id === id)!.apply(car.params, 0);
  car.drivetrain.gearbox = car.params.gearbox;
  updateGauges();
  buttons.forEach((button, i) => {
    button.classList.toggle('on', i === index);
    button.setAttribute('aria-pressed', String(i === index));
  });
}

const holdRpm = $('holdRpm') as HTMLInputElement;
const targetRpm = $('targetRpm') as HTMLInputElement;
targetRpm.oninput = () => { $('rpmValue').textContent = targetRpm.value; };
const intakeIds = ['airfilter', 'intake', 'twincarbs', 'throttles'];
const exhaustIds = ['exhaust', 'exhaust2', 'racecat', 'racecat2', 'headers1', 'headers2', 'downpipe', 'headers'];
let parts: Record<string, number> = {};
let bypass = false;
function motorParts() {
  return upgradesFor(car.params.name).filter(u => u.group === 'Motor');
}

function fitMotor() {
  const base = structuredClone(params[+carSelect.value]!);
  // Works cars already have their exhaust and valve. The test box selector applies the dog box once.
  const p = CARS[+carSelect.value]!.livery ? base : applyUpgrades(base, bypass ? {} : parts);
  car.params = p;
  car.drivetrain.engine = p.engine;
  engineBox = p.gearbox;
  selectBox(selected);
  sound.resetDrivingSounds();
  sliders();
  const names = motorParts().filter(u => parts[u.id]).map(u => u.name);
  $('partsSummary').textContent = bypass || !names.length ? 'Original' : names.join(' · ');
  const button = $('toggleBuild') as HTMLButtonElement;
  button.disabled = !names.length;
  button.textContent = bypass ? 'B · Valda delar' : 'A · Original';
  const list = $('parts');
  list.replaceChildren();
  for (const u of motorParts()) {
    const row = document.createElement('label');
    row.textContent = u.name;
    const select = document.createElement('select');
    select.add(new Option('Av', '0'));
    (u.settings?.map(s => s.name) ?? ['På']).forEach((name, i) => select.add(new Option(name, String(i + 1))));
    select.value = String(parts[u.id] ?? 0);
    select.onchange = () => {
      parts[u.id] = Number(select.value);
      bypass = false;
      fitMotor();
    };
    row.append(select);
    list.append(row);
  }
}
function preset(ids?: string[]) {
  parts = Object.fromEntries(motorParts().filter(u => !ids || ids.includes(u.id)).map(u => [u.id, 1]));
  bypass = false;
  fitMotor();
}
$('stockEngine').onclick = () => preset([]);
$('intakeOnly').onclick = () => preset(intakeIds);
$('exhaustOnly').onclick = () => preset(exhaustIds);
const trackParts = ['headers1', 'airfilter'];
$('corbeauTrack').onclick = () => preset(trackParts);
$('fullEngine').onclick = () => preset();
$('toggleBuild').onclick = () => { bypass = !bypass; fitMotor(); };

function pick() {
  sound.resetDrivingSounds();
  lastGear = 1;
  const p = structuredClone(params[+carSelect.value]!);
  const dtn = new Drivetrain(p.engine, p.gearbox);
  dtn.reset();
  // Only what Sound.update reads; the wheels stand on gravel, silent until the sliders give them speed and slip.
  const wheels = p.wheels.map(() => ({ contact: true, surface: 'gravel', kappa: 0, tanAlpha: 0, omega: 0, plough: 0, fz: p.mass * 9.81 / 4 }));
  car = { params: p, drivetrain: dtn, wheels, speed: 0, world: { weather: 'clear' } } as unknown as Car;
  $('corbeauTrack').hidden = p.name !== corbeau;
  const works = !!CARS[+carSelect.value]!.livery;
  $('builds').hidden = $('partsList').hidden = works;
  selected = works ? 2 : 0;
  preset([]);
}

function slider(parent: HTMLElement, name: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void) {
  const l = document.createElement('label');
  l.innerHTML = `<span>${name}</span><input type="range" min="${min}" max="${max}" step="${step}"><output></output>`;
  const input = l.querySelector('input')!;
  const out = l.querySelector('output')!;
  input.value = String(get());
  out.textContent = input.value;
  input.oninput = () => {
    set(+input.value);
    sound.refreshEngine();
    out.textContent = input.value;
    dump();
  };
  parent.append(l);
}

function turboSliders(parent: HTMLElement, title: string, t: TurboSound) {
  const f = document.createElement('fieldset');
  f.innerHTML = `<legend>${title}</legend>`;
  t.blowoff ??= [0, 0.4];
  const bo = t.blowoff;
  slider(f, 'Visselstyrka', 0, 0.4, 0.005, () => t.level, (v) => (t.level = v));
  slider(f, 'Hz utan laddtryck', 200, 12000, 50, () => t.hz[0], (v) => (t.hz[0] = v));
  slider(f, 'Hz fullt laddtryck', 200, 12000, 50, () => t.hz[1], (v) => (t.hz[1] = v));
  slider(f, 'Sus', 0, 0.4, 0.005, () => t.hiss ?? 0, (v) => (t.hiss = v));
  slider(f, 'Avblåsning styrka', 0, 1, 0.01, () => bo[0], (v) => (bo[0] = v));
  slider(f, 'Avblåsning längd (s)', 0.05, 1.5, 0.05, () => bo[1], (v) => (bo[1] = v));
  parent.append(f);
}

function sliders() {
  const root = $('sliders');
  root.innerHTML = '';
  const tp = car.params.engine.turbo;
  const es = ENGINE_SOUND[car.params.name];
  const cam = es?.cam;
  $('flutterTest').hidden = !tp || !FLUTTER[car.params.name];
  const flutter = $('flutter') as HTMLInputElement;
  flutter.checked = sound.flutterEnabled;
  flutter.onchange = () => {
    sound.resetDrivingSounds();
    sound.flutterEnabled = flutter.checked;
  };
  // 0.5 is a sports exhaust system, ~1 a full system with race cat and headers (career parts).
  const ex = (car.params.exhaust ??= { loud: 0 });
  slider(root, 'Avgassystem', 0, 1.5, 0.05, () => ex.loud, (v) => Object.assign(ex, { loud: v, tip: v >= 0.6 ? 'race' : v >= 0.45 ? 'steel' : v > 0 ? 'sport' : undefined }));
  // The rasp as one pulse per firing (0 is the noise it was), after Strada; uneven strength and timing make it grit.
  // A car without values starts between the Sora's and the Kaze's, which sprayed at a higher level; they are the car's
  // own from here on and show in the box below.
  if (es) {
    const p = (es.pulses ??= { share: 0.5, level: 0.2, scatter: 1.2 });
    const pulses = document.createElement('fieldset');
    pulses.innerHTML = '<legend>Rasp: tändpulser</legend>';
    slider(pulses, 'Pulser (0 = brus)', 0, 1, 0.05, () => p.share, (v) => (p.share = v));
    slider(pulses, 'Styrka ×', 0, 3, 0.05, () => p.level, (v) => (p.level = v));
    slider(pulses, 'Ojämnhet ×', 0, 3, 0.05, () => p.scatter, (v) => (p.scatter = v));
    root.append(pulses);
  }
  roadSliders();
  if (cam) {
    const f = document.createElement('fieldset');
    f.innerHTML = '<legend>Kamskifte</legend>';
    slider(f, 'Varvtal', 3000, 9000, 50, () => cam.rpm, (v) => (cam.rpm = v));
    slider(f, 'Volym ×', 0.2, 2, 0.05, () => cam.level, (v) => (cam.level = v));
    slider(f, 'Insug ×', 1, 4, 0.05, () => cam.intake, (v) => (cam.intake = v));
    slider(f, 'Rasp ×', 1, 4, 0.05, () => cam.rasp, (v) => (cam.rasp = v));
    slider(f, 'Distorsion +', 0, 1, 0.01, () => cam.drive, (v) => (cam.drive = v));
    root.append(f);
  }
  if (!tp || !es?.turbo) {
    if (!cam) root.append('Den här bilen har ingen turbo.');
    return dump();
  }
  slider(root, 'Laddtryck (bar)', 0.5, 2.5, 0.01, () => tp.bar, (v) => (tp.bar = v));
  // How the boost is let go off throttle; anti-lag holds it, so there is nothing to blow off.
  const modes: [string, boolean, number][] = [['Fabriksventil', false, 0], ['Blow-off-ventil ut i luften', true, 0], ['Antilag', false, 0.8]];
  for (const [name, vents, antilag] of modes) {
    const l = document.createElement('label');
    l.innerHTML = `<span>${name}</span><input type="radio" name="release">`;
    const radio = l.querySelector('input')!;
    radio.checked = (antilag > 0 || !!tp.vents === vents) && (tp.antilag > 0 || !!ex.antilag) === antilag > 0;
    radio.onchange = () => {
      Object.assign(tp, { vents, antilag });
      ex.antilag = false;
    };
    root.append(l);
  }
  slider(root, 'Antilag-smällar', 0, 5, 0.05, () => es.crackle ?? 0.8, (v) => (es.crackle = v));
  turboSliders(root, 'Fabriksturbo', es.turbo);
  if (es.bigTurbo) turboSliders(root, `Stor turbo (fullt vid ${es.bigTurbo.bar[1]} bar)`, es.bigTurbo);
  dump();
}

function roadSliders() {
  const road = $('road');
  road.replaceChildren();
  slider(road, 'Fart (km/h)', 0, 180, 1, () => car.speed * 3.6, (v) => (car.speed = v / 3.6));
  slider(road, 'Hjulspinn', 0, 0.5, 0.01, () => car.wheels[2]!.kappa, (v) => car.wheels.forEach((w) => (w.kappa = v)));
  slider(road, 'Sidledssladd', 0, 0.5, 0.01, () => car.wheels[0]!.tanAlpha, (v) => car.wheels.forEach((w) => (w.tanAlpha = v)));
}

function dump() {
  const es = ENGINE_SOUND[car.params.name];
  const all = Object.entries(ENGINE_SOUND)
    .filter(([, e]) => e.pulses)
    .map(([name, e]) => `'${name}': ${JSON.stringify(e.pulses)}`)
    .join('\n');
  $('all').textContent = `Alla bilar med pulser:\n${all}`;
  $('out').textContent = es ? JSON.stringify({ pulses: es.pulses, turbo: es.turbo, bigTurbo: es.bigTurbo, crackle: es.crackle, cam: es.cam }, null, 1) : '';
}

const gas = $('gas');
const setGas = (on: boolean) => {
  throttle = on;
  gas.classList.toggle('on', on);
};
gas.onpointerdown = () => setGas(true);
gas.onpointerup = gas.onpointerleave = () => setGas(false);
$('up').onclick = () => car.drivetrain.shiftUp();
$('down').onclick = () => car.drivetrain.shiftDown();
addEventListener('keydown', (e) => {
  if (comparison) return;
  if (/^Digit[1-4]$/.test(e.code) && !e.metaKey && !e.ctrlKey && !e.altKey) selectBox(Number(e.code.slice(-1)) - 1);
  else if (e.code === 'Space') setGas(true);
  else if (e.code === 'ArrowUp') car.drivetrain.shiftUp();
  else if (e.code === 'ArrowDown') car.drivetrain.shiftDown();
  else return;
  e.preventDefault();
});
addEventListener('keyup', (e) => e.code === 'Space' && setGas(false));
const soloCrash = $('soloCrash') as HTMLInputElement;
const hitForce = $('hitForce') as HTMLInputElement;
hitForce.oninput = () => { $('hitValue').textContent = hitForce.value + ' Ns'; };
$('crash').onclick = () => sound.impact([{ local: { x: 0 }, impulse: +hitForce.value }]);
const solo = $('soloShift') as HTMLInputElement;
const shifts = $('shiftSound') as HTMLInputElement;
const soloSuspension = $('soloSuspension') as HTMLInputElement;
for (const [kind, name, speed, load] of [
  ['stop', 'Genomslag', 0, 0],
  ['landing', 'Mjuk landning', 2.8, 2.8],
  ['landing', 'Hård landning', 5.8, 6],
] as const) {
  const button = document.createElement('button');
  button.textContent = name;
  button.onclick = () => sound.playSuspension(kind, kind === 'stop' ? 0.9 : landingStrength(car.params.name, speed, load));
  $('suspension').append(button);
}
const knock = document.createElement('button');
knock.textContent = 'Duns';
knock.onclick = () => sound.playSuspension('knock', 0.2 + 0.3 * Math.random());
$('suspension').append(knock);
const snow = $('snow') as HTMLInputElement;
const bank = $('bank') as HTMLInputElement;
$('sapling').onclick = () => sound.sapling(car.speed || 20);
const soloAsphalt = $('soloAsphalt') as HTMLInputElement;
const wet = $('wet') as HTMLInputElement;
// Speed (km/h), then the front wheels' and the rear wheels' slip ratio and slip angle.
for (const [name, kmh, front, rear] of [
  ['Stopp', 0, [0, 0], [0, 0]],
  ['Rulla 30', 30, [0, 0], [0, 0]],
  ['Rulla 90', 90, [0, 0], [0, 0]],
  ['Kurva på gränsen', 75, [0, 0.22], [0, 0.1]],
  ['Sladd', 70, [0, 0.1], [0.1, 0.5]],
  ['Handbroms', 60, [0, 0.1], [-1, 0.35]],
  ['Hjulspinn', 15, [0, 0], [0.4, 0]],
] as const) {
  const button = document.createElement('button');
  button.textContent = name;
  button.onclick = () => {
    car.speed = kmh / 3.6;
    car.wheels.forEach((w, i) => ([w.kappa, w.tanAlpha] = i < 2 ? front : rear));
    gravel.forEach((g) => (g.checked = false));
    roadSliders();
  };
  $('asphalt').append(button);
}
const soloStones = $('soloStones') as HTMLInputElement;
const stones = $('stones') as HTMLInputElement;
const leftOnly = $('leftOnly') as HTMLInputElement;
const airborne = $('airborne') as HTMLInputElement;
const gravel = document.querySelectorAll<HTMLInputElement>('input[name="gravel"]');
function updateMix() {
  if (solo.checked) shifts.checked = true;
  if (soloStones.checked) stones.checked = true;
  shifts.disabled = solo.checked;
  stones.disabled = soloStones.checked;
  sound.stonesEnabled = stones.checked && !soloCrash.checked && !solo.checked && !soloSuspension.checked && !soloAsphalt.checked;
  sound.suspensionEnabled = !soloCrash.checked && !solo.checked && !soloStones.checked && !soloAsphalt.checked;
  sound.muteAsphalt(soloCrash.checked || solo.checked || soloStones.checked || soloSuspension.checked);
  sound.muteBackground(solos.some(input => input.checked));
}
const solos = [soloCrash, solo, soloStones, soloSuspension, soloAsphalt];
for (const input of solos) {
  input.onchange = () => {
    for (const other of solos) if (input !== other) other.checked = false;
    updateMix();
  };
}
stones.onchange = updateMix;
carSelect.onchange = () => pick();
function updateGauges() {
  const d = car.drivetrain;
  const box = boxes[selected]![1];
  const ms = Math.round(d.gearbox.shiftTime * 1000);
  const boost = d.engine.turbo ? ' · laddning ' + Math.round(d.boost * 100) + ' %' : '';
  $('gauges').textContent = `${Math.round(d.rpm)} rpm   växel ${d.gear}   ${box} ${ms} ms${boost}   ${(throttle || holdRpm.checked) && d.shiftTimer <= 0 ? 'GAS' : ''}`;
}

let comparison: SoundComparison | undefined;
const compare = $('compare');
const stress = $('stress');
let dense = false;
let previous = 0;
function report(view: string) {
  const row = document.createElement('p');
  row.textContent = view + ' · ' + meter.report();
  $('results').append(row);
}
function denseMix(seconds: number) {
  sound.crowd(seconds < 9 ? 1 : 0);
  if (previous < 3 && seconds >= 3) {
    const voices = codriverVoices();
    const voice = voices.find(v => v.voiceURI === settings.codriver) ?? voices[0];
    $('voiceStatus').textContent = voice ? 'Kartläsare · ' + voice.name : 'Ingen lämplig röst hittades';
    if (voice) previewVoice(voice);
  }
  if (previous < 5 && seconds >= 5) sound.playSuspension('stop', 0.9);
  if (previous < 8 && seconds >= 8) sound.playSuspension('landing', 1);
  previous = seconds;
}
function applyPass() {
  previous = 0;
  meter.reset();
  sound.resetDrivingSounds();
  if (comparison) sound.setView(comparison.view, 1, 0);
}
function stopComparison() {
  comparison = undefined;
  stress.hidden = false;
  if (dense) {
    sound.crowd(0);
    if (previous >= 3 && 'speechSynthesis' in window) speechSynthesis.cancel();
  }
  sound.resetDrivingSounds();
  viewSelect.dispatchEvent(new Event('change'));
  updateMix();
  $('manual').hidden = false;
  compare.textContent = 'Starta jämförelse';
  $('pass').textContent = '';
}
stress.onclick = () => startComparison(true);
compare.onclick = () => startComparison(false);
function startComparison(stressTest: boolean) {
  if (comparison) return stopComparison();
  dense = stressTest;
  if (dense) codriverVoices(); // Start loading browser voices before the first call.
  stress.hidden = true;
  $('results').replaceChildren();
  $('voiceStatus').textContent = '';
  setGas(false);
  comparison = new SoundComparison();
  $('manual').hidden = true;
  compare.textContent = 'Avbryt';
  sound.stonesEnabled = sound.suspensionEnabled = true;
  sound.muteAsphalt(false);
  sound.muteBackground(false);
  applyPass();
  last = performance.now();
}

// A rough rev model: the engine climbs more slowly in higher gears and drops by the ratio step on a shift.
let last = performance.now();
let lastGear = 1;
function frame(now: number) {
  const ms = Math.max(0, now - last);
  const dt = Math.min(0.05, ms / 1000);
  last = now;
  if (comparison) {
    const run = comparison;
    const view = run.view;
    if (run.seconds > 0) meter.read(ms);
    if (run.advance(dt, (c, step) => sound.stepRoad(c, step), () => {
      report(view);
      applyPass();
    })) {
      if (dense) denseMix(run.seconds);
      sound.update(run.car, run.throttle);
      $('pass').textContent = `${run.view} · ${run.seconds.toFixed(1)} / ${passSeconds} s · ${Math.round(run.car.speed * 3.6)} km/h`;
    } else {
      report(view);
      stopComparison();
    }
    requestAnimationFrame(frame);
    return;
  }
  const d = car.drivetrain;
  const { idleRpm, limiterRpm } = d.engine;
  const ratios = d.gearbox.ratios;
  if (d.gear !== lastGear && d.gear > 0 && lastGear > 0) d.rpm = Math.max(idleRpm, (d.rpm * ratios[d.gear - 1]!) / ratios[lastGear - 1]!);
  lastGear = d.gear;
  d.shiftTimer = Math.max(0, d.shiftTimer - dt);
  const pedal = throttle || holdRpm.checked;
  const thr = pedal && d.shiftTimer <= 0 ? 1 : 0;
  if (holdRpm.checked) d.rpm = Math.min(+targetRpm.value, limiterRpm - 1);
  d.limiterCut = d.rpm >= limiterRpm;
  const climb = (6000 * ratios[Math.max(0, d.gear - 1)]!) / ratios[0]!;
  if (!holdRpm.checked) d.rpm += (thr && !d.limiterCut ? climb : -2500) * dt;
  d.rpm = Math.min(limiterRpm + 50, Math.max(idleRpm, d.rpm));
  // The turbo sound reads the physics' boost, which this page fakes like the revs.
  if (d.engine.turbo) d.boost = spoolBoost(d.boost, d.engine.turbo, d.rpm, thr && !d.limiterCut ? 1 : 0, dt);
  car.wheels.forEach((w, i) => {
    w.contact = !airborne.checked && (car.params.wheels[i]!.left || !leftOnly.checked);
    w.surface = bank.checked || snow.checked ? 'snow' : gravel[i]!.checked ? 'gravel' : 'asphalt';
    w.plough = bank.checked ? 1000 : 0;
    w.omega = (car.speed + 20 * w.kappa) / car.params.wheelRadius;
  });
  car.world.weather = wet.checked ? 'rain' : 'clear';
  sound.stepGravel(car, dt);
  sound.update(car, Number(pedal), {
    shiftSound: shifts.checked && !soloCrash.checked && !soloStones.checked && !soloSuspension.checked && !soloAsphalt.checked,
    box: shiftProfiles[boxes[selected]![0]],
  });
  updateGauges();
  requestAnimationFrame(frame);
}
pick();
if (trackReference && params[+carSelect.value]?.name === corbeau) {
  preset(trackParts);
  viewSelect.value = 'förarvy';
  viewSelect.dispatchEvent(new Event('change'));
} else if (reference === 'spa' && params[+carSelect.value]?.name === bayern) {
  preset(exhaustIds);
  targetRpm.value = $('rpmValue').textContent = '6500';
}
requestAnimationFrame(frame);
