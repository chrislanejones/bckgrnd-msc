# ADR-031: An arrangement renders offline by the same player, in end mode tail
Date: 2026-12-01   Status: draft

## Context
Night 14 exports the working arrangement as a WAV. ADR-030 built the Night 13 player so
a render could reuse it: a compiled cue program run on the engine's onset clock, with an
end mode that keeps the effect tails. What was left to decide: where the render cuts the
music, what happens after it, how the file stays repeatable and bounded in memory, and
what an export of a long arrangement may cost. Spec: `docs/NIGHT14_SPEC.md`.

## Decision
`frontend/lib/arrangement-renderer.ts` compiles with the live compiler
(`compileArrangement`, end mode `tail`) against a context built from the saved project
(`renderContext`), loads it into a fresh engine set up as the single-track export sets
one up (`applyProject`, plus the library's fill styles as live), resets the thread's
noise stream, and calls `arrangement_play`. It then only feeds `process()` 128-frame
blocks. The music ends on the engine's own sample of the end onset, which the engine
reports (`arrangement_end_offset`); with "Include effect tail" exactly 2 s more follows,
the last 20 ms of the file fade. The PCM leaves the worker in 64 Ki-frame chunks and
becomes a `Blob`'s parts. Up to 30 minutes of music; 44.1 or 48 kHz, 16-bit stereo.

## Consequences
+ One scheduler: live Play and the WAV run the same cues through the same engine paths;
  a check compares their event logs onset for onset.
+ The length is exact and the engine's: `musicFrames + tailFrames`, no second clock.
+ Byte-for-byte repeatable, in a fresh worker and on a thread that rendered before.
+ Renders without an arrangement are unchanged (40 of 40 hashes); `renderProject` and
  the project export are untouched.
- The engine grows two calls only a render uses (`arrangement_end_offset`,
  `reset_noise`); `reset_noise` must never run beside a live engine on the same thread.
- The step clock rounds each step up to a whole sample, so the music runs up to one
  sample per step past `steps × 15 / BPM` (21 ms over 64 bars at 48 kHz). The estimate
  shown before a render is nominal; the file's own length is exact.
- The main thread still holds the finished file (as Blob parts) and the desktop sends
  it to PHP whole: the 30-minute cap bounds that at about 346 MB.

## Alternatives rejected
- Predicting the end frame in TypeScript from the tempo: a second clock that would drift
  from the engine's rounding.
- A fixed duration from bars and BPM with the end score at that frame: cuts a step early
  or late by the rounding above, and the tail would start mid-step.
- A per-engine seeded noise: changes every existing render's bytes; a reset at render
  start gets repeatability without that.
- A new export panel or a modal: the Projects dialog's Export group already holds the
  job, its progress, cancel and the desktop's quit guard.

## Pre-mortem
It is six months later and this was a mistake. Most likely reason: a change to the end
of an arrangement (a new end reason, the end onset moving, `end_score` releasing
differently) changed where or how the music stops without anyone listening to an
export. Early warning sign to watch for: `tools/check-arrangement-render.mjs` "the
offline render runs the same events…" or `render_tests` "the music ends on the end
onset's sample" failing.
