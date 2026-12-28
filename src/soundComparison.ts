import { driveAlongRoad } from './physics/autopilot';
import { Car } from './physics/car';
import { CARS } from './physics/params';
import { Stage } from './physics/stage';
import { STAGE_BOTTEN } from './physics/stages';

const rate = 240;
export const passSeconds = 10;
const views = ['förarvy', 'bakifrån nära'] as const;

// Re-run identical physics inputs independently of the browser frame rate.
export class SoundComparison {
  private stage = new Stage(STAGE_BOTTEN);
  private steps = 0;
  private elapsed = 0;
  private pass = 0;
  car = this.start();
  throttle = 0;

  private start() {
    const params = CARS.map(m => m.make()).find(p => p.name === 'Sora 2.0 Turbo')!;
    const car = new Car({ ...params, tyre: 'gravel' }, this.stage);
    const p = this.stage.poseAt(150);
    car.reset(p.x, p.z, p.heading, 12);
    return car;
  }

  get view() { return views[this.pass]!; }
  get seconds() { return this.steps / rate; }

  advance(dt: number, road: (car: Car, dt: number) => void, change: () => void) {
    this.elapsed += dt;
    while (this.elapsed >= 1 / rate) {
      if (this.steps === passSeconds * rate) {
        if (this.pass === views.length - 1) return false;
        this.pass++;
        this.steps = 0;
        this.car = this.start();
        change();
      }
      const input = driveAlongRoad(this.stage, this.car);
      this.throttle = input.throttle;
      this.car.step(1 / rate, input);
      road(this.car, 1 / rate);
      this.car.damageEvents.length = 0;
      this.steps++;
      this.elapsed -= 1 / rate;
    }
    return true;
  }
}
