/** Speech events can arrive after cancellation, or omit the final end event. */
export class NoteFocus {
  private current?: SpeechSynthesisUtterance;
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private active = false;

  constructor(private change: (active: boolean) => void) {}

  track(call: SpeechSynthesisUtterance) {
    const generation = this.generation;
    call.onstart = () => {
      if (generation !== this.generation) return;
      clearTimeout(this.timer);
      this.current = call;
      if (!this.active) this.change(true);
      this.active = true;
      this.timer = setTimeout(() => this.release(), Math.max(4000, 2000 + call.text.length * 120));
    };
    call.onend = call.onerror = () => {
      if (this.current !== call) return;
      this.current = undefined;
      clearTimeout(this.timer);
      // Bridge the short pause between queued calls.
      this.timer = setTimeout(() => this.release(), 140);
    };
  }

  stop() {
    this.generation++;
    clearTimeout(this.timer);
    this.release();
  }

  private release() {
    this.current = undefined;
    if (this.active) this.change(false);
    this.active = false;
  }
}
