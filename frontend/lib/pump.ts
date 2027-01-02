/**
 * The picture of the kick sidechain at work (Night 44): one bar of the gain the engine
 * reported, written over itself every bar, so dips that repeat stand still. No drawing and
 * no engine here; `ui/PumpTrace.tsx` draws it.
 */

/** Cells across the bar: at 126 BPM one is about as long as one reading. */
export const PUMP_CELLS = 160;

/** The dip must move this far to count as a turn, so a wobble on the way isn't one. */
const TURN_DB = 1;
/** How many kicks `stillDown` is taken over. */
const TOPS = 4;
/** The sweep follows the step counter only when it is this far off: a reading comes 30 times a second. */
const RESYNC_SECONDS = 0.06;

export class PumpTrace {
  /** Gain in dB (0 or negative) across the bar; NaN where nothing has been heard yet. */
  readonly cells = new Float32Array(PUMP_CELLS).fill(Number.NaN);
  /** Where in the bar the newest reading ends, 0 to 1. */
  head = 0;

  private at = -1;
  private step = -1;
  private tops: number[] = [];
  private top = Number.NEGATIVE_INFINITY;
  private low = 0;
  private falling = false;
  private sinceTurn = 0;

  clear(): void {
    this.cells.fill(Number.NaN);
    this.head = 0;
    this.at = -1;
    this.step = -1;
    this.forget();
  }

  /** Drop the kicks counted so far, as after a change of setting. */
  forget(): void {
    this.tops = [];
    this.top = Number.NEGATIVE_INFINITY;
    this.low = 0;
    this.falling = false;
    this.sinceTurn = 0;
  }

  /** `dips` are equal parts of the last `seconds`, in dB; `step` is the sixteenth now sounding. */
  push(dips: ArrayLike<number>, seconds: number, step: number, barSeconds: number): void {
    if (!(seconds > 0) || !(barSeconds > 0) || dips.length === 0) return;
    const downbeat = step >= 0 && step % 16 === 0 && step !== this.step;
    this.step = step;
    // The downbeat fell somewhere inside this reading: take its middle.
    const start = this.head * barSeconds;
    const off = Math.abs(start + seconds / 2 - Math.round((start + seconds / 2) / barSeconds) * barSeconds);
    if (downbeat && off > RESYNC_SECONDS) {
      this.head = (((-seconds / 2) / barSeconds) % 1 + 1) % 1;
      this.at = -1;
    }
    for (let i = 0; i < dips.length; i += 1) {
      const db = dips[i]!;
      this.head += seconds / dips.length / barSeconds;
      const cell = Math.floor((this.head % 1) * PUMP_CELLS);
      this.head %= 1;
      if (cell === this.at) this.cells[cell] = Math.min(this.cells[cell]!, db);
      else {
        // A reading longer than a cell fills every cell it covers.
        for (let c = this.at < 0 ? cell : (this.at + 1) % PUMP_CELLS; ; c = (c + 1) % PUMP_CELLS) {
          this.cells[c] = db;
          if (c === cell) break;
        }
        this.at = cell;
      }
      this.turn(db);
    }
    this.sinceTurn += seconds;
    // Two bars with no dip: the kick is out, so there is no "between kicks".
    if (this.sinceTurn > 2 * barSeconds) this.tops = [];
  }

  /** How far down the target still is when the next kick lands, in dB (0 or negative), or null before three kicks. */
  get stillDown(): number | null {
    if (this.tops.length < 3) return null;
    const sorted = [...this.tops].sort((a, b) => a - b);
    return (sorted[(sorted.length - 1) >> 1]! + sorted[sorted.length >> 1]!) / 2;
  }

  private turn(db: number): void {
    if (this.falling) {
      if (db < this.low) this.low = db;
      else if (db > this.low + TURN_DB) {
        this.falling = false;
        this.top = db;
      }
    } else if (db > this.top) this.top = db;
    else if (db < this.top - TURN_DB) {
      this.tops.push(this.top);
      if (this.tops.length > TOPS) this.tops.shift();
      this.falling = true;
      this.low = db;
      this.sinceTurn = 0;
    }
  }
}
