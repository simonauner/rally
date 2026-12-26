import type { Car } from './physics/car';
import { rng } from './physics/rng';
import { balance } from './soundView';
import { TYRE_SURFACES, type TyreType } from './physics/surfaces';
import { wetRoad } from './physics/weather';

type Wheel = Pick<Car['wheels'][number], 'contact' | 'surface' | 'fz' | 'kappa' | 'tanAlpha'>;

/**
 * Tyres on asphalt, from eight recordings: seven of cars squealing, taken from outside, and one from inside a car
 * rolling on an asphalt road.
 *
 * Squeal: a tone with overtones, at 900–1,150 Hz in corners, 1,350 Hz in a handbrake turn and 1,550 Hz in a burnout. Its
 * pitch jitters by 5–7 % and its level by 5 dB, partly from one hundredth of a second to the next and partly slowly. The
 * overtones are 13, 20, 24 and 29 dB down, and the noise between them about 20 dB. A chirp rises in 60 ms and dies
 * away in 100–200 ms. Several wheels sound at once at different pitches.
 *
 * Rolling: a hump at 1,000–1,260 Hz, in third octaves 10 dB down at 500 Hz, 6 dB at 2 kHz and 20 dB at 4 kHz, and a second,
 * 12 dB down, at 250 Hz, the air in the tyre. The pitch is the same at every speed. Here most of it is separate tread
 * blocks letting go of the road, `blocks` a metre, which are heard one by one at walking pace and run together with speed.
 * The left and right wheels each roll over their own bit of road, so each ear has a noise of its own.
 */
const SQUEAL = {
  /** Slip as a share of the slip with the most grip: where the squeal starts and where it is full. */
  slip: [0.65, 1.6],
  corner: 1000,
  spin: 1550,
  overtones: [1, 0.22, 0.1, 0.06, 0.035],
  jitter: 0.055,
  level: 0.11,
  wet: 0.25,
};
const ROLL = { blocks: 40, hump: [1130, 1.6], top: 1800, air: [240, 2], level: 0.5 };
/** The wheels' pitches beside each other, so four of them don't sound like one. */
const PITCH = [1, 1.07, 0.92, 0.97];

/** What one wheel squeals: the level (0–1), the tone's pitch, and how much of it has broken up into scrubbing (0–1). */
export function squeal(w: Wheel, speed: number, load: number, tyre: TyreType, wet: boolean) {
  const { peakSlipRatio, peakTanSlipAngle } = TYRE_SURFACES[tyre].asphalt;
  const along = Math.abs(w.kappa) / peakSlipRatio;
  const across = Math.abs(w.tanAlpha) / peakTanSlipAngle;
  const slip = Math.hypot(along, across);
  const [from, full] = SQUEAL.slip as [number, number];
  if (!w.contact || w.surface !== 'asphalt' || load <= 0 || slip <= from) return { level: 0, hz: SQUEAL.corner, rough: 0 };
  // How fast the rubber slides over the road (m/s); the slip alone is large at a crawl. The physics floors the speed at 1.5.
  const ahead = speed / Math.hypot(1, w.tanAlpha);
  const slide = Math.hypot(w.kappa * Math.max(1.5, ahead), w.tanAlpha * ahead);
  const heavy = Math.min(1.8, load);
  const rough = Math.min(1, Math.max(0, (slip - full) / 12));
  return {
    level: Math.min(1, (slip - from) / (full - from)) * Math.min(1, slide / 0.6) * Math.sqrt(heavy) * (wet ? SQUEAL.wet : 1),
    hz: (SQUEAL.corner + ((SQUEAL.spin - SQUEAL.corner) * along) / slip) * (1.08 - 0.08 * heavy) * (1 - 0.1 * rough),
    rough,
  };
}

/** The rolling sound's level: 1 at 40 m/s, up 9 dB each time the speed doubles. */
export const rolling = (speed: number) => Math.min(1, speed / 40) ** 1.5;

export class AsphaltSound {
  readonly out: GainNode;
  private blocks: AudioBufferSourceNode;
  private roll: GainNode;
  private rollSide: StereoPannerNode;
  private voices: { osc: OscillatorNode; jitter: GainNode; tone: GainNode; band: BiquadFilterNode; scrub: GainNode }[];

  constructor(private ctx: AudioContext, output: AudioNode) {
    const rate = ctx.sampleRate;
    const random = rng(Math.floor(Math.random() * 0xffffffff));
    const loop = (seconds: number, fill: (data: Float32Array) => void, channels = 1) => {
      const buffer = ctx.createBuffer(channels, rate * seconds, rate);
      for (let c = 0; c < channels; c++) fill(buffer.getChannelData(c));
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.start(0, random() * seconds);
      return source;
    };
    const gain = (value = 0) => {
      const g = ctx.createGain();
      g.gain.value = value;
      return g;
    };
    const filter = (type: BiquadFilterType, hz: number, q: number) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      return f;
    };
    /** Uneven, half from `hz` down and half from 3 Hz down, with a standard deviation of 1. */
    const uneven = (data: Float32Array, hz: number) => {
      let fast = 0, slow = 0, sum = 0;
      const a = 1 - Math.exp((-2 * Math.PI * hz) / rate), b = 1 - Math.exp((-2 * Math.PI * 3) / rate);
      for (let i = 0; i < data.length; i++) {
        const x = random() * 2 - 1;
        fast += a * (x - fast);
        slow += b * (x - slow);
        data[i] = fast / Math.sqrt(a) + slow / Math.sqrt(b);
        sum += data[i]! ** 2;
      }
      const size = Math.sqrt(sum / data.length);
      for (let i = 0; i < data.length; i++) data[i]! /= size;
    };

    this.out = gain(1);
    this.out.connect(output);
    this.roll = gain();
    // Not placed(): in the middle a panner leaves a stereo source as loud as it was.
    this.rollSide = ctx.createStereoPanner();
    this.roll.connect(this.rollSide).connect(this.out);

    const white = (data: Float32Array) => {
      for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
    };
    const noise = loop(3, white);
    // At 1x this is 25 m/s; the source's rate follows the speed.
    this.blocks = loop(3, (data) => {
      const gap = rate / (25 * ROLL.blocks);
      for (let at = 0; at < data.length; at += gap * (0.4 + 1.2 * random())) data[Math.floor(at)] = (random() < 0.5 ? -1 : 1) * (0.3 + 0.7 * random()) * Math.sqrt(gap);
    }, 2);
    const road = gain(0.45);
    loop(3, white, 2).connect(road);
    const top = filter('lowpass', ROLL.top, 0.7);
    top.connect(this.roll);
    for (const source of [this.blocks, road]) {
      source.connect(filter('bandpass', ROLL.hump[0]!, ROLL.hump[1]!)).connect(top);
      // Turned over: the two humps cancel each other between them otherwise.
      source.connect(filter('bandpass', ROLL.air[0]!, ROLL.air[1]!)).connect(gain(-0.6)).connect(this.roll);
    }

    const wave = ctx.createPeriodicWave(new Float32Array(6), new Float32Array([0, ...SQUEAL.overtones]), { disableNormalization: true });
    this.voices = PITCH.map((_, i) => {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(wave);
      osc.frequency.value = SQUEAL.corner;
      osc.start();
      const jitter = gain();
      loop(5, (data) => uneven(data, 40)).connect(jitter).connect(osc.frequency);
      const swell = gain(0);
      loop(5, (data) => {
        uneven(data, 12);
        // 5 dB either way.
        for (let j = 0; j < data.length; j++) data[j] = Math.min(2.5, 10 ** (data[j]! / 4)) * 0.8;
      }).connect(swell.gain);
      const tone = gain();
      const band = filter('bandpass', SQUEAL.corner, 1.5);
      const scrub = gain();
      const pan = ctx.createStereoPanner();
      pan.pan.value = i % 2 ? 0.35 : -0.35;
      osc.connect(tone).connect(swell);
      noise.connect(band).connect(scrub).connect(swell);
      swell.connect(pan).connect(this.out);
      return { osc, jitter, tone, band, scrub };
    });
  }

  /** Called once per frame. */
  update(car: Car) {
    const t = this.ctx.currentTime;
    const p = car.params;
    const wet = wetRoad(car.world.weather);
    let left = 0, right = 0;
    car.wheels.forEach((w, i) => {
      const voice = this.voices[i]!;
      if (w.contact && w.surface === 'asphalt') p.wheels[i]!.left ? left++ : right++;
      const { level, hz, rough } = squeal(w, car.speed, (4 * w.fz) / (p.mass * 9.81), p.tyre, wet);
      const tau = level ? 0.025 : 0.05;
      voice.tone.gain.setTargetAtTime(level * SQUEAL.level * (1 - 0.5 * rough), t, tau);
      voice.scrub.gain.setTargetAtTime(level * SQUEAL.level * (0.25 + 0.6 * rough), t, tau);
      // A wheel that has let go keeps its pitch while it dies away.
      if (!level) return;
      const pitch = hz * PITCH[i]!;
      voice.osc.frequency.setTargetAtTime(pitch, t, 0.04);
      voice.band.frequency.setTargetAtTime(pitch, t, 0.04);
      voice.jitter.gain.setTargetAtTime(pitch * SQUEAL.jitter * (1 + rough), t, 0.04);
    });
    if (left + right) this.rollSide.pan.setTargetAtTime(balance(left, right), t, 0.05);
    this.roll.gain.setTargetAtTime(((left + right) / 4) * rolling(car.speed) * ROLL.level, t, 0.03);
    this.blocks.playbackRate.setTargetAtTime(Math.max(0.05, car.speed / 25), t, 0.03);
  }
}
