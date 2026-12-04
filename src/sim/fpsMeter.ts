/**
 * Counts rendered frames and reports frames per second, averaged over a short window so the
 * number shown is steady enough to read. Pure: the caller passes the clock (ms).
 */
export class FpsMeter {
  private windowStart: number | null = null;
  private frames = 0;
  private current: number | null = null;
  /** Longest frame in the last window, ms: a stutter shows here even when the average is fine. */
  private worst = 0;
  private lastWorst: number | null = null;
  private last: number | null = null;

  constructor(private readonly windowMs = 500) {}

  /** Call once per rendered frame with the current time in milliseconds. */
  tick(now: number): void {
    if (this.last !== null) this.worst = Math.max(this.worst, now - this.last);
    this.last = now;
    if (this.windowStart === null) {
      this.windowStart = now;
      return;
    }
    this.frames++;
    const elapsed = now - this.windowStart;
    if (elapsed >= this.windowMs) {
      this.current = (this.frames * 1000) / elapsed;
      this.lastWorst = this.worst;
      this.frames = 0;
      this.worst = 0;
      this.windowStart = now;
    }
  }

  /** Frames per second over the last full window, or null before the first one ends. */
  get fps(): number | null {
    return this.current;
  }

  /** Longest frame time in the last full window, ms. */
  get worstFrameMs(): number | null {
    return this.lastWorst;
  }
}
