/** Vertical motion relative to the tight chase camera's usual framing, in metres. */
export class ChaseHeight {
  private offset = 0;
  private speed = 0;

  reset() {
    this.offset = this.speed = 0;
  }

  update(rise: number, dt: number) {
    if (dt > 0) {
      // Critically damp changes in vertical speed. On a steady climb the camera
      // catches up completely. Integrate exactly for constant speed over this frame.
      const rate = 7.5;
      const decay = Math.exp(-rate * dt);
      const carSpeed = rise / dt;
      const change = (this.speed - carSpeed + rate * this.offset) * dt;
      this.offset = (this.offset + change) * decay;
      this.speed = carSpeed + (this.speed - carSpeed - rate * change) * decay;
    }
    // Keep the car in frame over large jumps without a hard stop.
    const limit = 0.15;
    return limit * Math.tanh(this.offset / limit);
  }
}
