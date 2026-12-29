/**
 * Fixed exhaust resonances in Hz. As rpm rises, successive engine orders
 * pass through these bands. A negative gain represents a muffled band.
 * Gain at full load in the middle and at the top of the rev range, in dB.
 */
type Band = readonly [hz: number, mid: number, high: number];
export interface ExhaustResponse {
  body: Band;
  edge: Band;
  /** How strongly the engine waveform modulates the turbulent rasp. */
  depth: number;
  /** Phase spread of the high orders in radians per squared harmonic. */
  spread?: number;
}

// Broad peaks from matched rev sweeps. Avoid narrow roller and gearbox tones.
// The 240 Turbo and Sierra retain more of the earlier engine note under load.
export const EXHAUST_RESPONSES: Partial<Record<string, ExhaustResponse>> = {
  'Kvarn 240 GL':              { body: [505, 2, 2.5], edge: [1260, 3, -2], depth: 0.94 },
  'Kvarn 240 Turbo':           { body: [405, -1, -2], edge: [690, 2, 3], depth: 1 },
  'Bayern 3 Sport':            { body: [590, 1, 2], edge: [1210, 1.5, -1], depth: 0.95 },
  'Hoshi 2.0 4WD':            { body: [350, 1, 1], edge: [1370, 2, 2], depth: 0.45 },
  'Hoshi 2.0 4WD Rally':      { body: [190, 1, 2.5], edge: [735, 1, -1.5], depth: 0.62 },
  'Arashi III 2.0 Turbo':     { body: [420, 2, 3], edge: [1070, -2, 1], depth: 0.85 },
  'Ljung 1600 S':             { body: [495, 3, 2], edge: [820, -2, -1], depth: 1 },
  'Sora 2.0 Turbo':           { body: [435, 3, 1], edge: [890, -4, 2], depth: 0.78 },
  'Sora II 2.0 Rally':        { body: [310, -1, -3.5], edge: [1180, 1, 2], depth: 0.71 },
  'Kaze 1.8 R':               { body: [275, 1, 4], edge: [1040, -2, -1], depth: 0.48, spread: 0.008 },
  'Volpe 2.0 Turbo 16V Rally': { body: [330, 2, -1], edge: [1370, 1, 3], depth: 0.86 },
  'Nami 1.6 Roadster':        { body: [780, -1, -3], edge: [1300, 3, 2], depth: 0.52, spread: 0.003 },
  'Corbeau 5 1.6 GTi':        { body: [710, 3, 4], edge: [1310, -3, -2], depth: 0.45 },
  'Brenner 5T Coupé Rally':   { body: [655, 1, 2], edge: [1420, 3, 1.5], depth: 0.75 },
  'Henry Mesa 2.0 Turbo 4x4': { body: [315, 3, 2], edge: [760, 1, 3], depth: 0.98 },
  'Henry Mesa 2.0 4x4 Rally': { body: [515, 3, 4], edge: [1280, -1, -3], depth: 1 },
  'Corbeau 6 2.0 Rally':      { body: [349, 3.4, 1.4], edge: [688, 4, 4.8], depth: 0.84, spread: 0.007 },
  // No dedicated recording for the Lens. Use mild four-cylinder settings.
  'Henry Lens 2.0 Rally':     { body: [515, 2, 2], edge: [1280, -1, -2], depth: 0.9 },
};

/** Preserve the idle note. At closed throttle the exhaust still rings on overrun. */
export function resonanceDb(band: Band, rev: number, throttle: number) {
  const high = Math.max(0, (rev - 0.45) / 0.55);
  const gain = band[1] + (band[2] - band[1]) * high;
  return gain * Math.min(1, rev * 4) * (0.25 + 0.75 * throttle);
}
