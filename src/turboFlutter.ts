// One discharge per loaded throttle opening. Keep the pressure from just
// before the cut: the physics has already started bleeding it by this frame.
export class FlutterRelease {
  private armed = false;
  private boost = 0;

  reset() {
    this.armed = false;
    this.boost = 0;
  }

  update(pedal: number, pressure: number, shifting: boolean, antilag: boolean) {
    if (antilag) {
      this.reset();
      return 0;
    }
    if (!shifting && pedal >= 0.2) {
      if (pedal > 0.7) this.armed = true;
      this.boost = pressure;
      return 0;
    }
    const before = Math.max(this.boost, pressure);
    const release = (this.armed || (shifting && this.boost > 0.3)) && before > 0.3;
    this.reset();
    return release ? before : 0;
  }
}

// Valve character at stock boost. Pitch and spacing are relative to the Sora.
function profile(bar: number, pitch: number, spacing: number, pulses: number, air: number, tone: number, level: number) {
  return { bar, pitch, spacing, pulses, air, tone, level };
}
export type FlutterProfile = ReturnType<typeof profile> & { whistle?: number };
const sora = profile(1.07, 1, 1, 6, 0.38, 0.68, 1);
export const FLUTTER: Record<string, FlutterProfile> = {
  'Kvarn 240 Turbo':          profile(0.7, 0.72, 1.28, 5, 0.55, 0.46, 1.1),
  'Henry Mesa 2.0 Turbo 4x4': profile(0.7, 0.88, 1.06, 3, 0.95, 0.36, 0.55),
  'Henry Mesa 2.0 4x4 Rally': profile(1.6, 0.94, 0.83, 6, 0.48, 0.62, 0.29),
  'Henry Lens 2.0 Rally':    profile(2, 1.16, 0.79, 7, 0.35, 0.65, 0.37),
  'Hoshi 2.0 4WD':           { ...profile(0.9, 0.9, 0.78, 2, 1, 0.08, 0.95), whistle: 0.06 },
  'Hoshi 2.0 4WD Rally':     { ...profile(1.5, 0.89, 0.81, 3, 0.65, 0.16, 0.17), whistle: 0.08 },
  'Volpe 2.0 Turbo 16V Rally': profile(1.8, 0.91, 0.86, 6, 0.78, 0.28, 0.41),
  'Brenner 5T Coupé Rally':  profile(1.6, 0.64, 1.22, 5, 0.58, 0.54, 0.31),
  'Sora 2.0 Turbo': sora,
  'Sora II 2.0 Rally': { ...sora, bar: 2 },
  'Arashi III 2.0 Turbo':    profile(0.9, 0.84, 1.07, 3, 0.54, 0.32, 0.34),
  // A short descending chirp around 3 kHz at 1:19, successive pulses about 110 ms apart.
  'Corbeau 6 2.0 Rally':     { ...profile(2, 1.03, 1.2, 4, 0.62, 0.32, 0.125), whistle: 0.1 },
};

// Only evaluate on release. The boxer already blends its valve with bar in turboSound.
export function flutterAtBoost(base: FlutterProfile, bar: number, blendsTurbo: boolean) {
  if (blendsTurbo || bar === base.bar) return base;
  const change = Math.max(-0.4, Math.min(0.5, bar / base.bar - 1));
  return {
    ...base,
    level: base.level * (1 + change),
    pitch: base.pitch * (1 - 0.32 * change),
    spacing: base.spacing * (1 + 0.4 * change),
  };
}

// A free exhaust pops from 3500 rpm on the same lift or shift, over the chirps' own 2-5 kHz: the valve rises to stay above it.
export const flutterOverExhaust = (rpm: number, loud: number) => 1 + 1.7 * Math.min(1, loud) * Math.min(1, Math.max(0, (rpm - 3000) / 1500));

// Pulse times are relative to the valve opening, independent of frame rate.
export function flutterPulses(boost: number, shiftOnly: boolean, sound = sora) {
  const count = shiftOnly ? (boost > 0.65 ? 2 : 1) : Math.round(1 + (sound.pulses - 1) * boost);
  let at = 0;
  return Array.from({ length: count }, (_, i) => {
    const pulse = {
      at,
      level: 0.73 ** i,
      hz: (2800 + 350 * boost - 80 * i) * sound.pitch * (0.98 + Math.random() * 0.04),
    };
    at += (0.085 + i * 0.003 + Math.random() * 0.009) * sound.spacing;
    return pulse;
  });
}
