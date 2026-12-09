# ADR-033: An arrangement renders offline by the live cue player, cut on the engine's end sample
Date: 2026-12-03   Status: draft

Ported from PR #19's draft ADR-031 (Night 14B, 12-01-2026), which was written against
that branch's own Night 13 player (`arrangement.rs`, end modes). main merged the other
Night 13 (PR #18: `arrange.rs`, ADR-030), and 031 and 032 are now the mobile shell's, so
the decision is restated here against main.

## Context
Night 14 exports the working arrangement as a WAV. ADR-030 built the Night 13 player so
a render could reuse it: cues fired on the onset serial, and on the onset at the
arrangement's length an end of score (notes release, tails ring). What was left to
decide: where the render cuts the music, what happens after it, how the file stays
repeatable and bounded in memory, and what an export of a long arrangement may cost.
Spec: `docs/NIGHT14_SPEC.md`.

## Decision
`frontend/lib/arrangement-renderer.ts` compiles with the live compiler
(`compileArrangement`, `arrangement-playback.ts`) against a context built from the saved
project (`renderContext`: its mix as the live mix, its four scene slots, the library's
fill styles as live). It sets up a fresh engine as the mix export does (`applyProject`),
with the compiled start (tempo, swing, mix) folded into the project (`startProject`),
then `set_loop` and `set_repeat_division` as live Play sends them, resets the thread's
noise stream and calls `arrangement_play`. It then only feeds `process()` 128-frame
blocks. The music ends on the engine's own sample of the end onset, which the engine now
reports (`arrangement_end_offset`); with "Include effect tail" exactly 2 s more follows,
and the last 20 ms of the file fade. The PCM leaves the worker in 64 Ki-frame chunks and
becomes a `Blob`'s parts. Up to 30 minutes of music; 44.1 or 48 kHz, 16-bit stereo.

## Consequences
+ One scheduler: live Play and the WAV run the same cues through the same engine paths.
  The render context compiles to the same cues, scenes and start as live Play's
  (`tools/check-arrangement-render.mjs`).
+ The length is exact and the engine's: `musicFrames + tailFrames`, no second clock.
+ Byte-for-byte repeatable, in a fresh worker and on a thread that rendered before.
+ `renderProject` and the mix export are untouched.
+ The phone gets it for free: the Projects page is the same `ProjectPanel`, and the
  download goes through ADR-032's chunked upload and share sheet.
- The engine grows two calls only a render uses (`arrangement_end_offset`,
  `reset_noise`); `reset_noise` must never run beside a live engine on the same thread.
- The step clock rounds each step up to a whole sample, so the music runs up to one
  sample per step past `steps × 15 / BPM`. The estimate shown before a render is
  nominal; the file's own length is exact.
- Scenes render as the project's slots have them, without their pattern changes, as
  live arrangement playback plays them (ADR-030). PR #19's player sent scene lanes; main's
  doesn't, so neither does the export. *Night 17: both now play them (ADR-030's
  addendum); the render's context passes the source track so factory lanes resolve.*
- The main thread still holds the finished file (as Blob parts), and the desktop and the
  phone each pass it on whole: the 30-minute cap bounds that at about 346 MB.

## Alternatives rejected
- Predicting the end frame in TypeScript from the tempo: a second clock that would drift
  from the engine's rounding.
- A fixed duration from bars and BPM with `end_score` at that frame: cuts a step early or
  late by the rounding above.
- A per-engine seeded noise: changes every existing render's bytes; a reset at render
  start gets repeatability without that.
- Merging PR #19's own Night 13 player to get its export as written: it would replace
  the merged, accepted ADR-030 player.

## Pre-mortem
It is six months later and this was a mistake. Most likely reason: a change to the end
of an arrangement (a new end reason, the end onset moving, `end_score` releasing
differently) changed where or how the music stops without anyone listening to an
export. Early warning sign to watch for: `render_tests` "the music ends on the end
onset's sample" or `tools/check-arrangement-render.mjs` "events: ended on the onset after
step 127" failing.
