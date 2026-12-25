import type { Car } from '../physics/car';

/** Road vibration in metres, sampled at the physics rate so even short hits register. */
export class ChaseVibration {
  x = 0;
  y = 0;
  private distance = 0;
  private baseline = 1;
  private kick = 0;
  private velocity = 0;

  reset() {
    this.distance = 0;
    this.baseline = 1;
    this.x = this.y = this.kick = this.velocity = 0;
  }

  step(car: Car, dt: number) {
    let load = 0;
    let roughness = 0;
    for (const w of car.wheels) {
      if (!w.contact || w.fz <= 0) continue;
      load += w.fz;
      roughness += w.fz * (w.surface === 'asphalt' ? 0.4 : 1);
    }
    if (!load) {
      this.reset();
      return;
    }

    // Use total support in multiples of body weight. Braking and cornering
    // redistribute load between wheels without producing a landing impulse.
    const support = load / (car.params.mass * 9.81);
    this.baseline += (Math.max(1, support) - this.baseline) * (1 - Math.exp(-dt * 10));
    const hit = Math.min(3, Math.max(0, support - this.baseline - 0.2));
    // Short, damped vertical response, separate from the slower chase height.
    this.velocity += (hit * 36 - 32 * this.velocity - 1900 * this.kick) * dt;
    this.kick += this.velocity * dt;

    // Road texture follows distance travelled, blending all loaded surfaces.
    const maxSpeed = 120 / 3.6;
    const speed = Math.min(car.speed, maxSpeed);
    this.distance += speed * dt;
    const texture = 0.0045 * (speed / maxSpeed) ** 2 * Math.min(1, support) * (roughness / load);
    this.x = Math.sin(this.distance * 1.1) * texture;
    const road = (Math.sin(this.distance * 1.42) + Math.sin(this.distance * 0.89)) * texture;
    this.y = 0.035 * Math.tanh((road + this.kick) / 0.035);
  }
}
