# Arrangement playback (Night 13)

The working arrangement (`docs/ARRANGEMENT.md`) plays through the engine: every scene,
fill, Rise and Beat Repeat on its own step, from the start state the arrangement
records. There is **one scheduler**, in Rust. The TypeScript side compiles the document
once and hands the engine a flat list of cues. Live playback does that now; an offline
WAV render (Night 14) and the MCP server will hand the same cues to an engine of their
own.

```
arrangement JSON ──► compileArrangement (frontend/lib/arrangement-playback.ts, no DOM)
                         │  cues + four scene vectors + slot lanes + length + start + notes
                         ▼
                  Engine::arrangement_load_lanes / arrangement_play (engine-core/src/arrange.rs)
                         │  the onset serial is the clock
                 ┌───────┴────────┐
          live (worklet)    offline render (Night 14: same engine, same cues)
```

## The clock

Arrangement step `k` is the `k`-th onset since `arrangement_play`, counted on the
scheduler's onset serial. It **never wraps**: a loop, or the song's 256 steps, repeats
song steps, never arrangement steps. An arrangement longer than the track, or one that
started with a loop, keeps counting. Play starts the deck from song step 0, so the
arrangement's bar lines are the song's bar lines.

## When each kind happens

| Kind | How | Lands on |
|---|---|---|
| Scene | Committed on its onset, where a due scene commits: after a pattern edit due there, before a Rise moves and before the step's notes. Its crash plays after the transition sounds, as a launch's. | `at` |
| Fill (bar or beat) | `queue_fill_at` right after onset `at - 1`, as a press would; the engine starts it on the next eligible onset. | `at` |
| Fill into | `queue_fill_into`, the same way: the fill at `at`, the scene on the next bar line. | `at`, landing at the bar line |
| Rise (+ Fill) | `queue_build_with_length`, the same way. A Rise has no landing vector: it rises to the slot's mix, as a live Rise does. | `at`, landing at `at + bars * 16` |

**A scene's pattern lanes** (Night 17) land with it, where a launch's land: a scene
cue's and a Fill into's after the scene's targets and before `scene applied`, a Rise's
on the onset it lands, before `build applied`. Each posts `patterns applied` (32) with
the scene's (or build's) request id. Lanes move into the track when they land, so
`arrangement_play` gives every cue that lands a slot with lanes its own copy (a message,
not the audio path). When it lands, the lanes it replaces take the copy's place, so
nothing is allocated or freed while it plays. What landed stays after the end, as a
launch's lanes do.
| Beat Repeat | `set_repeat_division` and `gesture_begin` right after onset `at - 1`, under the player's own token, renewed on every onset it holds; let go on onset `at + length`, before the stutter would capture again. | `at` to `at + length` |

### Sweeps (Night 26)

On each onset, in this order:

1. Sweeps ending on this step write exactly their `to`.
2. The scene, Fill into or Rise landing here commits; a running Rise moves.
3. Sweeps starting here read where their control now is (or take their `from`), and every
   running sweep writes its value for the step. The notes of the step play after that.

So a sweep starting on a scene's step starts from the scene, a scene landing on a sweep's last
step wins, and a scene landing during one moves everything but the swept control. Between
steps the engine's usual smoothing glides, as it does for a Rise.

- A control moved by hand lets go of its sweep until another one on it starts. Low, Mid and
  High are one setter, so moving one takes all three.
- Held effects stay on top, and are not written to.
- A sweep ending with the arrangement reaches its `to` before the tail. Any other end leaves
  the control where it was.
- After the end the value stays, as a landed scene's does. Play again sets the start first.

Step 0's fills, Rise and repeat are asked for by `arrangement_play` itself, after Play
and before the first onset. A request the engine refuses (the performer queued a fill
meanwhile, say) is posted as that request's own rejection; the arrangement carries on.

Request ids and gesture tokens are `0xA0000000 + 2 × the cue's index` (`+ 1` for a
linked fill). A host counts up from 1, so these never meet its own.

## The end, and everything that ends it early

On the onset at `lengthBars * 16`, nothing of that step plays: new events stop, notes
release and the echo and reverb **ring out**, as an offline end of score (not a Stop,
which clears them). The transport stops.

Anything that moves or stops the clock ends the arrangement, because its bar lines can't
be followed after that. All of them go through the engine's `interrupt`, which ends it
first:

| What | `arrangement ended` `a` |
|---|---|
| Played to its end | **0** |
| Stop | 2 |
| Play, a seek or cue, a scratch, a brake, a backspin | 3 |
| A track load | 4 |
| Panic | 5 |
| A mix | 6 |

A scene pad, a fill button or an effect the performer presses meanwhile is not refused:
it plays over the arrangement, through the same request slots (latest wins).

## The start state

The deck is set to the arrangement's `initial` before step 0: tempo, swing, the loop,
Beat Repeat's division, and the mix (every scene parameter and every stem).

- **A missing mix id plays as the mix has it now.** This is the rule PARKING_LOT asked
  Night 13 for (takes open with ids missing or unknown since 42a3bad). The performer
  hears what they were hearing, never a default they didn't choose. Unknown ids are
  ignored. Both are counted in a note.
- An arrangement with no `initial` (an old file) starts from the mix as it is, with a
  note.
- Tempo is `initial.bpm`, else the document's `bpm`.

## What the compiler decides

`compileArrangement(doc, context)` returns `{ cues, scenes, lanes, lengthSteps, start,
seconds, notes }`, or a refusal in plain English:

| Refused when | Says |
|---|---|
| It's for another track | "This arrangement is for warehouse: load that track to play it." |
| It has conflicts | "Fix the conflict first: Two scene changes at bar 6.1…" |
| A fill names no fill the track has | "The fill at bar 3 can't play: this track has no fills." |
| A beat fill on a track with no beat fills | "…this track's library has no beat fills." |

And it decides, with a note:

- **Scenes play as this session's slots have them now**, their pattern lanes included
  (Night 17). An arrangement names slots, not mixes, so the same file can sound
  different with other slots (ADR-030). The lanes are compiled as a launch compiles
  them (`scenePayload`): a `{ factory: true }` lane is the track's own, which needs the
  context's `track`. Without it the compiler sends no lanes and its note says
  "without their pattern changes".
- **A fill with no style, and a Rise's fill** (the arrangement records none), play the
  style the take started with, when that was a style, else Classic. Random and Rotate
  are never used: they would make the same arrangement play differently each time. A
  Rise's fill is the take's fill length, when the track has beat fills.

## Wire format

Eight numbers per cue (`CUE_WIDTH`), sorted by step:

| Kind | `[0]` | `[1]` | `[2]` | `[3]` | `[4]` | `[5]` | `[6]` |
|---|---|---|---|---|---|---|---|
| Scene | 1 | at | slot 0-3 | crash 0/1 | | | |
| Fill | 2 | at | fill index | length 0 bar, 1 beat | into slot, or -1 | crash 0/1 | |
| Rise | 3 | at | slot | bars 2/4/8 | fill index, or -1 | crash 0/1 | fill length |
| Repeat | 4 | at | division 4/8/16 | length (steps) | | | |
| Sweep | 5 | at | scene-vector index of a continuous control | length (steps) | to | 1 with a start value, else 0 | start value |

Slots are full, sparse, build, drop (0-3). `scenes` is the four slots' 44-value vectors
in that order. `lanes` (Night 17) is, for each slot in that order, a count `n` then `n`
numbers of pattern payload (`docs/NIGHT4_PROTOCOL.md`), 0 for a slot that sets no lanes
or that no event lands; it is empty when none does, and then the engine is sent exactly
what it was before Night 17. `arrangement_load` checks every cue again (grid, span, landing before the
end, sorted, fill index on the loaded track) and refuses the whole load with 1 (malformed),
2 (no such fill) or 3 (one is playing); `arrangement_load_lanes` also refuses with 4 when
the landing cues' copies of their slots' lanes would pass 64 MiB (`LANE_COPY_BYTES`). What
was loaded stays. The worklet refuses with 5, before the engine sees it, an arrangement
compiled for the deck's previous track: a track or project loaded while Play was starting.

## Engine API

| Call | Does |
|---|---|
| `arrangement_load(cues, scenes, length_steps) -> u8` | Copies it in (a message). The same as `arrangement_load_lanes` with no lanes. |
| `arrangement_load_lanes(cues, scenes, lanes, length_steps) -> u8` | With the slots' lanes (Night 17). Malformed lanes refuse the whole load with 1; copies past 64 MiB with 4. |
| `arrangement_play() -> bool` | Play from song step 0, then step 0's requests. `arrangement started` (70, `a` = length). Makes each landing cue's copy of its lanes. |
| `arrangement_playing() -> bool` | |
| `arrangement_step() -> f64` | The step of the last onset, -1 before the first or when none plays. |
| `arrangement_length() -> u32` | 0 when none is loaded. |
| `arrangement_sweeps_into(out) -> u32` | Night 26: the controls sweeps moved since the last call, as `[scene-vector index, value]` pairs; returns how many. |

Events: `arrangement started` (70) and `arrangement ended` (71: `a` as above, `b` = the
last step played). Night 26: `sweep started` (72: `a` = the scene-vector index, `b` = where it
starts) and `sweep ended` (73: `b` = its `to`); one taken over by hand posts no end. Telemetry `[16]` is the live deck's arrangement step. Nothing on the
audio path allocates (`tests/no_alloc.rs`).

## The host

`inst.arrangement.play()` compiles the working arrangement, sets the start (tempo,
swing, loop, division, mix, on screen too), and plays it on the live deck.
`inst.arrangement.stopPlayback()` is an ordinary Stop. `inst.arrangement.playback` is
`{ status: 'idle' | 'playing' | 'ended', step, lengthSteps, seconds, notes, endedBy,
message }`. A scene or Rise the arrangement lands shows on the faders and as
"<scene> active (arrangement)", and its lanes are adopted into the pattern editor as a
launch's are (one undoable step, not sent again).

While sweeps run the worklet posts `sweeps` (`{ deck, values }`, those pairs) about 30 times a
second, and the knobs and faders follow. One the user has moved since its sweep began is left
alone. The idle deck follows too, as after a scene, so an auto mix starts from the mix you hear.

The drawer's edit toolbar starts with **Play** (Stop while playing) and draws a playhead
across the ruler and lanes.

## Checks

| Check | Covers |
|---|---|
| `cargo test arrange_tests` (24; nine are Night 26's sweeps) | Every kind on its own step at 44.1, 48 and 96 kHz; past the song's end; around a one-bar loop; step 0; a repeat longer than the 3 s lease; the end plays nothing of its step; Stop, Panic, seek, Play, a track load and a brake end it with their reason; load refusals; the same render sample for sample twice and in 128- or 37-frame blocks. Night 17: a slot's lanes land with the scene, Fill into and Rise on their steps, before the scene; the same slot lands them every time and again on the next Play; `arrangement_load` and empty or all-zero lanes render the same samples (two renders of
this engine; the MCP's `verify-parity` compares against the previous bundle); malformed lanes are refused; copies past the budget are refused at load. |
| `tests/no_alloc.rs` | A whole arrangement of every kind, to its end, allocates and frees nothing; so does one landing a drum and a note lane with every landing kind, played twice. |
| `check:arrangement-render` | Night 17: live and offline compile the same lanes; Sparse's own kick and Drop's factory kick land on their steps in the WAV; the samples are the same up to the first landing. |
| `check:arrangement-render`, sweeps | Live and offline compile the same cues; the engine takes exactly the 27 controls the app offers, over their whole ranges; each runs on its own steps; the same bytes twice at both rates. |
| `verify-ui-arrangement`, sweeps | Insert, edit, undo, overlap rows, a refusal, the knobs following in real time, a hand taking over, the end; the fields at seven sizes. |
| `verify-ui-arrangement` (8) | Play, the playhead, the scene on the status line, six bars to the end in real time, Stop, a refusal, no page errors. |

## Not yet

- Offline WAV render of an arrangement (Night 14, `docs/NIGHT14_SPEC.md`).
- Starting from a bar other than 1, and following the playhead while editing.
- MCP tools that compile and render an arrangement (Night 15).
