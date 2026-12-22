/** Test page only. Read both channels separately so opposite peaks cannot cancel. */
export class SoundMeter {
  private channels: AnalyserNode[] = [];
  private samples = new Float32Array(4096);
  private peak = 0;
  private intervals: number[] = [];
  private gap = false;

  connect(ctx: AudioContext, output: AudioNode) {
    const split = ctx.createChannelSplitter(2);
    output.connect(split);
    this.channels = [0, 1].map(i => {
      const meter = ctx.createAnalyser();
      meter.fftSize = this.samples.length;
      split.connect(meter, i);
      return meter;
    });
  }

  reset() {
    this.peak = 0;
    this.intervals = [];
    this.gap = false;
  }

  read(ms: number) {
    this.intervals.push(ms);
    for (const channel of this.channels) {
      if (ms * channel.context.sampleRate > 1000 * this.samples.length) this.gap = true;
      channel.getFloatTimeDomainData(this.samples);
      for (const sample of this.samples) this.peak = Math.max(this.peak, Math.abs(sample));
    }
  }

  report() {
    if (!this.peak) return 'Ingen signal';
    const sorted = this.intervals.slice().sort((a, b) => a - b);
    const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1]!;
    return `topp ${(20 * Math.log10(this.peak)).toFixed(2)} dBFS · bildtid p95 ${p95.toFixed(1)} ms${this.gap ? ' · mätlucka' : ''}`;
  }
}
