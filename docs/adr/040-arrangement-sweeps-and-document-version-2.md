# ADR-040: Arrangement automation is a sweep event, in arrangement version 2
Date: 2026-12-22   Status: draft (Chris accepts or turns it down)

## Context
Night 26 (version 1.1) adds arrangement automation. An arrangement could place scenes, fills,
Rises and repeats, but the only way to move a control over time was a Rise, which moves every
control at once toward a scene. There was no way to close the filter over eight bars, or fade
one stem out.

The arrangement is its own document (ADR-028), played by one Rust cue player (ADR-030), the
same live, offline and in the MCP.

## Decision
- **One more event kind, `sweep`**: one control moves in a straight line from step `at` to
  exactly `to`, `length` steps later. Without `from` it starts where the control is.
- **Not curves with points.** A sweep is an event like the others, so moving, snapping, undo,
  duplicate, conflicts, files and the MCP's edit tool work on it already. A shape is several
  sweeps end to end.
- **27 controls**: each stem's level and echo send, and the 11 continuous effects a scene
  holds. Straight in the control's own space, as a Rise is.
- **Played by the cue player**, one value on each sixteenth with the engine's usual smoothing
  between. Fixed-size state; no allocation while it plays.
- **Who wins**, most to least: a held effect, the hand, a sweep, a scene. A scene landing during a sweep moves
  everything but the swept control. One landing on its last step wins. A control moved by hand
  is the performer's until another sweep on it begins.
- **Refused**: two sweeps on one control at once, and a sweep under a Rise, which already moves
  every control.
- **Arrangement version 2, only when there is a sweep.** Without one a file is still saved as
  version 1, so 1.0 opens it. 1.0 refuses a version 2 file and says it is newer. The project
  format stays at 7 and takes stay at 2.

## Consequences
+ The same sweep plays live, in an export and from the MCP, to the byte.
+ An arrangement with no sweeps renders exactly as before.
- Sweeps are heard in steps of a sixteenth, smoothed over 15 to 30 ms. A fast resonant filter
  sweep could show it. Nobody has listened yet.
- Straight lines only: no curves, and no choice of taper.
- Low, Mid and High are sent to the engine together, so moving one by hand takes all three.
- What a sweep leaves stays, as a landed scene does: after an arrangement that fades the bass
  out, the bass fader is down.

## Alternatives
- **An automation lane of breakpoints per control.** More to draw with, but a second kind of
  editing beside the events, with its own selection, undo and conflicts, and hard on a phone.
- **Automation in the project.** It would need project v8, and live mixing has no timeline to
  put it on.
- **Always writing version 2.** Simpler, but 1.0 could no longer open plain arrangements.
- **Sweeping the master level, tempo, compressor or sidechain.** Left out: a master fade would
  leave the listener's own volume at zero, tempo moves the clock the arrangement counts on, and
  the other two are project settings by decision (ADR-037, ADR-038).
