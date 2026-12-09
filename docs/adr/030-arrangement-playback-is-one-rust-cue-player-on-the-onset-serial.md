# ADR-030: Arrangement playback is one Rust cue player on the onset serial, fed by a compiler that only flattens
Date: 2026-11-30   Status: accepted (12-01-2026)

## Context
Night 13 plays the working arrangement (ADR-028). It has to land every scene, fill,
Rise and Beat Repeat on its own step, and three things will play it: the live deck now,
an offline WAV render on Night 14, and the MCP server on Night 15. If each of those
schedules the arrangement its own way, they drift apart. A worklet block is 128 frames,
so a host that posts requests on a timer can't say which sample a cue lands on. Spec:
`docs/ARRANGEMENT_PLAYBACK.md`. Code: `engine-core/src/arrange.rs`,
`frontend/lib/arrangement-playback.ts`.

## Decision
There is one scheduler, in Rust. `compileArrangement` (TypeScript, no DOM, no clock)
only flattens the document: 8 numbers per cue, the four scene slots' vectors, the
length and the start state, plus notes. `arrangement_load` checks the cues again and
copies them in. Live, offline and MCP all hand the same cues to the same engine.

- **Clock:** arrangement step `k` is the `k`-th onset since `arrangement_play`, on the
  scheduler's onset serial. It never wraps. A loop or the song's end repeats song
  steps, never arrangement steps.
- **Through the existing requests:** a fill, a Fill into, a Rise and a repeat's start
  are asked for right after onset `k - 1` through `queue_fill_at`, `queue_fill_into`,
  `queue_build_with_length` and `gesture_begin`, as a press would. So they keep every
  rule and event those paths already have. A scene commits on its onset, where a due
  scene commits. A repeat lets go on its end onset, and its lease is renewed each onset.
- **The end:** the onset at the length plays nothing of its step, and tails ring out
  (end of score, not a Stop). Anything that goes through `interrupt()` ends it early:
  Stop, Panic, Play, a seek, a scratch, a brake, a backspin, a track load, a mix. Event
  71 says which. Events 70 (started) and 71 (ended) and telemetry `[16]` (the step) are
  new wire surface.
- **Missing mix ids:** a missing `initial.mix` id plays as the live mix has it now, and
  an unknown one is ignored. Both are counted in `notes`. This settles the PARKING_LOT
  item "Replay needs a rule for a missing `initial.mix` id" and ADR-028's consequence
  about it.
- **Fill styles:** a fill with no style, and a Rise's fill, play the take's starting
  style when that was a concrete style, else Classic. Never Random or Rotate, so the
  same arrangement plays the same way every time.
- **Scenes** play as the open session's slots have them now, without their pattern
  lanes.
- **Ids:** request ids and gesture tokens are `0xA0000000 + 2 × the cue's index` (`+ 1`
  for a linked fill). A host counts up from 1, so they never meet.

## Consequences
+ One scheduler means live, offline and MCP can't drift apart. The tests render the same
  arrangement sample for sample twice, and in 128- and 37-frame blocks.
+ Arrangement fills, Rises and repeats obey the same rules and post the same events as
  a performer's presses. A refusal shows up as that request's own rejection.
+ The audio path allocates nothing (`tests/no_alloc.rs`), and the missing-mix-id
  question is closed.
- The wasm grows 5,202 B (251,517 to 256,719, +2.1%).
- An arrangement names slots, not mixes. The same file can sound different in another
  session with other scene slots.
- Scene pattern lanes don't play yet (parked). A scene with pattern changes doesn't
  sound like it did live. *Fixed on Night 17: see the addendum below.*
- Playback isn't locked. A performer's scene, fill or effect still plays over it
  through the same request slots, and the latest one wins.
- A user scene pending for exactly the end onset is canceled by the end, because end of
  score goes through `interrupt()`.

## Alternatives rejected
- **A JS-side scheduler posting requests ahead of time:** timer jitter, a second
  scheduler for the offline render, and no way to be sample-accurate inside a 128-frame
  block.
- **New internal start paths for each kind:** they'd copy the fill, Fill into, Rise and
  repeat rules, and the copies would drift from the press paths.

## Pre-mortem
It is six months later and this was a mistake. Most likely reason: naming slots
instead of mixes. Night 14's render and Night 15's MCP have no open session, so they
had to make up the four slots, and the same arrangement file sounded different live,
offline and through MCP. That's the drift one scheduler was meant to prevent, just one
level up. The fix is to carry each scene's mix (and its pattern lanes) in the
arrangement, which means a v2 document. Or a later rule change to a press path (a new
phrase rule in `queue_fill_at`, say) quietly moved arrangement cues off their steps,
because the player borrows those paths.
Early warning sign to watch for: an offline render or MCP render of a file that doesn't
match the live play of it, or a request to "save the scenes with the arrangement."

## Addendum, Night 17 (12-09-2026): scene lanes play

A scene slot's pattern lanes now land with the arrangement's scene cues, Fill into
landings and Rise landings, where a launch's land, live and offline alike (CodeRabbit's
Major finding on MCP #6). The compiler sends each landed slot's lanes once
(`arrangement_load_lanes`); `arrangement_play` gives each landing cue its own copy,
because lanes move into the track when they land; when it lands, the lanes it replaces
take the copy's place, so the audio path still neither allocates nor frees. An
arrangement whose landed slots set no lanes sends none and plays sample for sample as
before. The slot-naming risk in the pre-mortem stands: the lanes are the session's
slots', as the mixes are.

- Memory: each landing cue holds its own copy of its slot's lanes while loaded (a drum
  lane is 1 KiB; a note lane is about 10 KiB plus its pitches). The load adds the copies
  up and refuses with 4 past 64 MiB (`LANE_COPY_BYTES`), before Play makes any: about 800
  landings of the largest possible slot, or every cue the contract allows for a slot
  with a kick lane.
- Landings the host hears after a track or project load (posted before it) are ignored:
  the host keeps the deck's load generation with what it plays.
- The host adopts the landed lanes into the pattern editor as a launch's are, so the
  screen and the engine agree during and after playback.
