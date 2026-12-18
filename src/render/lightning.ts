import type * as THREE from 'three/webgpu';

/** Brightness over a flash's 0.6 s: a strong flicker, a short gap and a weaker afterglow. */
function flashAt(t: number) {
  if (t < 0.08) return 1;
  if (t < 0.16) return 0.15;
  if (t < 0.24) return 0.7;
  return t < 0.6 ? 0.7 * (1 - (t - 0.24) / 0.36) : 0;
}

/** Lightning without a bolt: the screen and the light flash 2–4 times at random points along the stage. */
export class Lightning {
  /** Where along the stage it flashes, and those still to come on this run. */
  private all: number[];
  private at: number[] = [];
  private t = Infinity;
  private base: number;
  private overlay = document.createElement('div');

  constructor(stageLength: number, private hemi: THREE.HemisphereLight) {
    const n = 2 + Math.floor(Math.random() * 3);
    this.all = Array.from({ length: n }, () => (0.1 + Math.random() * 0.8) * stageLength).sort((a, b) => a - b);
    this.reset();
    this.base = hemi.intensity;
    this.overlay.style.cssText = 'position:fixed;inset:0;background:#e8eeff;opacity:0;pointer-events:none;z-index:1';
    document.body.append(this.overlay);
  }

  /** For a new run from the start: every flash again, none showing. */
  reset() {
    this.at = [...this.all];
    this.t = Infinity;
  }

  /** `s` = the car's distance along the stage. */
  update(dt: number, s: number) {
    if (this.at.length && s >= this.at[0]!) {
      this.at.shift();
      this.t = 0;
    }
    this.t += dt;
    const f = flashAt(this.t);
    this.overlay.style.opacity = String(f * 0.35);
    this.hemi.intensity = this.base + f * 2.5;
  }
}
