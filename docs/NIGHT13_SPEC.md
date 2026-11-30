# Night 13: arrangement playback

Status: **built on `ccr-19b2d875-gdlrlf`, 11-29-2026,** from `night12/parking` (`6c5577f`,
PR #16). Nobody has listened to it. No installed native app was run.

The aim: press Play in the arrangement drawer and hear the working arrangement from bar
1, every scene, fill, Rise and Beat Repeat on its own step, the playhead following the
engine, and the live instrument exactly as it was once it stops.

## The split

| Part | Where | Owns |
|---|---|---|
| **Compiler** | `frontend/lib/arrangement-player.ts`, pure | An arrangement and the project it plays against → a flat, sorted **cue program**: numbers only. Refuses an arrangement with conflicts, for another track, or naming a scene or fill the project lacks, in plain English |
| **Player** | `engine-core/src/arrangement.rs` | Runs the program on the engine's own onset clock: one arrangement position per onset, cues executed inside `process()` through the engine's existing scene, fill, build and Beat Repeat paths |
| **Host** | `frontend/lib/engine.ts`, `frontend/worklets/engine-processor.ts` | One `arrangement` message (load, play, stop, loop); telemetry `[16]` position and `[17]` pass; arrangement events go to their own listeners, never to the live request books or the recorder |
| **UI** | `frontend/ui/ArrangementDrawer.tsx`, `frontend/lib/instrument.ts` | A transport row in the drawer: Play, Stop, Restart, Loop, the position, a playhead. The performance area is inert while it plays |

The compiler and the player know nothing of the page, so the Night 14 WAV renderer
reuses both: compile, `arrangement_load`, `arrangement_play`, `process()` until
`arrangement ended`, then `end_score()`. The header's end mode says whether completion
stops and restores (live) or leaves the tails (render).

## The cue program

The compiler turns each arrangement event into one or two cues, `[at, kind, event,
vector, fillIndex, fillLength, arg, accent]`, sorted by `at` then kind:

| Event | Cues | Notes |
|---|---|---|
| `scene` | `SCENE` at `at` | The slot's 44-value vector and lanes; the event's own `crash` |
| `fill` | `FILL` at `at` | Style → the track's fill index (null is Classic); a beat fill needs beat fills loaded |
| `fill` with `into` | `FILL_INTO` at `at` | The fill and its scene as one linked request; the scene lands on the fill's last onset + 1, the next bar line |
| `rise` | `RISE` at `at` | Target = the slot's vector, no separate landing (as a live Rise), the slot's lanes at its landing |
| `rise` with `withFill` | `RISE` at `at`, `RISE_FILL` at `at + (bars − 1) × 16` (+ 12 for a beat fill) | The fill is placed on the bar it plays, not queued at the Rise's start, so a plain fill earlier in the Rise is not refused for a busy fill slot |
| `repeat` | `REPEAT_ON` at `at`, `REPEAT_OFF` at `at + length` | Division in `arg`; the off cue may sit on the end |

Header: `[1, lengthSteps, bpm, swing, loopBars, repeatDivision, echoLatch, endMode]`.
Vector 0 is the **initial state**; the others are the scenes, one per slot used. Lanes go
in one `arrangement_lanes(cue, payload)` call per cue that has them, in the pattern
payload format (`docs/NIGHT4_PROTOCOL.md`).

Request ids: `0x40000000 + event × 4 + part` (0 the event, 1 its fill, 2 a Fill into's
scene). The app's own ids count up from 1, so the host tells them apart by range.

## The initial musical state

What a restart puts back, every pass, every time:

| Part | From |
|---|---|
| Mix (44 values) | `initial.mix`. **A missing or unknown id starts from its contracts/parameters.json default**, with a note naming them (the Night 11B parking-lot rule) |
| Tempo, swing | `initial.bpm` (else the arrangement's `bpm`), `initial.swing` |
| Loop | `initial.loopBars`, from song step 0 |
| Beat Repeat division | `initial.repeatDivision` |
| Echo throw latch | `initial.mix.params['performance.echoThrow']` |
| Pattern lanes | **The project's lanes as they are when Play is pressed.** Take v2's `initial` has no lanes. A scene's lanes swap in as they land and swap back out, in reverse, at a loop wrap and at the end |
| Song position | **Step 0.** The arrangement records no song step for bar 1, so it plays from the song's top, like Play |

With no `initial` at all (a file written without one), the mix and swing are the live
ones at Play, with a note. Nothing in the take or the arrangement is changed.

## The player

On each onset while an arrangement plays, right after the onset is counted and before
anything else on it:

1. Cues at the position run, in program order. A `REPEAT_OFF` releases the stutter
   before the onset's Beat Repeat check; a `REPEAT_ON` sets the division and holds it, so
   it engages on this very onset. A fill is placed in the one fill slot due on this
   onset; a Fill into also puts its scene in the one pending-scene slot, due on the
   fill's end; a Rise is put in the build slot, started by this onset's build step. A
   scene is committed in the scene step, after a linked landing due here.
2. At the end (`lengthBars × 16`): with Loop, the lane swaps are undone in reverse, the
   initial mix, division and latch come back, the position goes to 0 and step 1 runs
   again; without, a fill that played its last step ends normally and the arrangement
   ends.
3. The rest of the onset runs as it always has: build, fill, notes, transition sounds,
   accent.

Positions never wrap with the song: the song wraps at 256 steps (or the loop), the
arrangement counts on. Because it starts on song step 0 and every loop is whole bars,
the song step and the arrangement position agree on every bar line and every Beat Repeat
grid line.

Nothing is allocated on the audio path: the program, the vectors, the lanes and the
swap journal are allocated when loaded (a message handler), and a lane moves by
`std::mem::swap`, which the journal undoes by swapping again.

### Ending

| How | Reason in `arrangement ended` (74) | Then |
|---|---|---|
| The last step played, no loop | 0 | Live: as Stop (tails cleared) and everything restored. Render: as `end_score` |
| `arrangement_stop`, Restart | 10 | Stop, restore |
| Stop | 2 | Stop, restore |
| Play (live) | 3 | Restore, then Play as ever |
| Panic | 5 | Panic, restore |
| A track load | 4 | Lanes swapped back into the old track, restore, then the load |

**Restore** is the mix, tempo, swing, loop, division and latch as they were when Play
was pressed: arrangement playback leaves no trace on the live instrument.

### Refused while an arrangement plays

`queue_scene*`, `queue_fill*`, `queue_build*`, `queue_patterns` return reason **12**
(`arrangement`); `gesture_begin` returns false; `jump`, `nudge`, `set_loop`, `brake`,
`backspin` and `scratch_start` do nothing; `cancel_pending` and cancels of an
arrangement id return false. The host also makes the performance area inert, refuses
the same commands with a reason, and the drawer's edits say "Stop the arrangement to
edit it." The parameter setters stay open (the idle deck follows them) but nothing on
the page can reach them.

### Events

| Kind | id | a | b |
|---|---|---|---|
| 71 arrangement started | `0x40000000` | length in steps | loop 0/1 |
| 72 cue | the cue's request id | position | cue kind |
| 73 wrapped | `0x40000000` | the pass now starting (2, 3, …) | 0 |
| 74 ended | `0x40000000` | the position it ended at | reason |

The scene, fill, build and Beat Repeat events the cues cause are the usual ones (2,
12, 13, 46, 47, 42, 51, 53, 61, 62) with arrangement ids.

## Not built

| Item | Why |
|---|---|
| Seek, pause and resume | Stretch. A seek has to rebuild a Rise half-built, a fill mid-bar and a held repeat exactly; nothing partial was built |
| WAV export of an arrangement | Night 14, on this compiler and player |
| MCP arrangement tools | Night 15 |
| Bit-exact audio across restarts | The engine's noise is one stream per thread (PARKING_LOT, Night 11): events repeat exactly, noise does not |
