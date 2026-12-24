import { SCENE_PARAMS, type Project } from './contract';
import { canonical } from './snapshot';
import { STEM_ORDER } from './stems';

/**
 * The control values a playing arrangement's sweeps last put on screen (Night 28).
 *
 * A sweep moves the project a sixteenth at a time, and none of those steps is something the
 * user did. Undo and the project's revision both ask `absorbs`: when all that changed is a
 * control sitting where a sweep left it, the change isn't an edit yet. What the sweeps come
 * to in the end is one ordinary change, once the arrangement stops.
 */
export class SweptValues {
  /** True while an arrangement plays. Nothing is absorbed otherwise. */
  playing = false;
  private readonly values = new Map<number, number>();

  clear() { this.values.clear(); }

  /** Remember what a sweep showed: scene slots (`engine.onSweeps`) and their values. */
  show(pairs: readonly (readonly [number, number])[]) {
    for (const [slot, value] of pairs) this.values.set(slot, value);
  }

  /** Whether `to` is `from` with nothing moved but swept controls, each where its sweep put it. */
  absorbs(from: Project | null, to: Project): boolean {
    if (!this.playing || !from || !this.values.size) return false;
    const moved: Project = { ...from, params: { ...from.params }, stems: { ...from.stems } };
    for (const [slot, value] of this.values) {
      const stem = STEM_ORDER[slot >> 2];
      if (stem) {
        const key = slot % 4 === 0 ? 'volume' : 'send';
        if (to.stems[stem]?.[key] === value) moved.stems[stem] = { ...moved.stems[stem]!, [key]: value };
      } else {
        const id = SCENE_PARAMS[slot - STEM_ORDER.length * 4];
        if (id && to.params[id] === value) moved.params[id] = value;
      }
    }
    return canonical(moved) === canonical(to);
  }
}
