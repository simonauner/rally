/**
 * Rasp as one pressure pulse per firing instead of noise, after the exhaust pulses in Leonxlnx/Strada (MIT): each firing
 * differs a little in strength and, up to half a millisecond, in timing (more so well below the limiter), so the note is
 * gritty even at a steady throttle. The input is a sawtooth at the firing frequency, one pulse per wrap, so the pulses
 * keep the engine oscillator's pace. The pulse height is the one a white noise of the same power would have.
 */
export const FIRING_WORKLET = `class Firing extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'variation', defaultValue: 0, automationRate: 'k-rate' },
      { name: 'scatter', defaultValue: 1, automationRate: 'k-rate' },
      { name: 'low', defaultValue: 0.5, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this.pressure = 0; this.target = 0; this.slew = 1 - Math.exp(-1 / (0.002 * sampleRate));
    this.prev = 0; this.lastFiring = -1; this.seed = 19873157; this.mood = 0; this.n = 0; this.queue = [];
  }
  random() {
    let x = this.seed | 0;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seed = x;
    return (x >>> 0) / 4294967296;
  }
  process(inputs, outputs, params) {
    const saw = inputs[0][0], out = outputs[0][0], pressure = outputs[1][0];
    if (!saw) { out.fill(0); pressure.fill(0); return true; }
    const scatter = params.scatter[0], low = params.low[0];
    for (let i = 0; i < out.length; i++) {
      const d = saw[i] - this.prev;
      this.prev = saw[i];
      if (d < -1) {
        const u = this.random();
        // A strong combustion event affects several following firings. Smooth the
        // change over 2 ms so the modulation itself does not introduce clicks.
        this.target = 0.68 * this.target + (u - 0.5) * params.variation[0];
        this.mood = 0.811 * this.mood + 0.189 * u;
        const delay = ((0.181 * low + 0.127) * u + 0.256 * this.mood) * 0.001 * sampleRate * scatter;
        const strength = 1 + scatter * ((0.272 + 0.133 * low) * this.random() + 0.624 * (this.mood - 0.5));
        // The band-limited saw rings near a wrap. Its last positive slope can
        // be almost zero, so measure the period between wraps instead.
        const period = this.lastFiring < 0 ? this.n + 1 : this.n - this.lastFiring;
        this.lastFiring = this.n;
        this.queue.push([this.n + delay, strength * Math.sqrt(Math.min(period, sampleRate / 20) / 3)]);
      }
      let sum = 0;
      for (let k = this.queue.length - 1; k >= 0; k--) {
        if (this.queue[k][0] <= this.n) { sum += this.queue[k][1]; this.queue.splice(k, 1); }
      }
      this.pressure += this.slew * (this.target - this.pressure);
      pressure[i] = this.pressure;
      out[i] = sum;
      this.n++;
    }
    return true;
  }
}
registerProcessor('firing', Firing);`;
