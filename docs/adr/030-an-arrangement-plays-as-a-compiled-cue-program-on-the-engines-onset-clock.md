# ADR-030: An arrangement plays as a compiled cue program on the engine's onset clock
Date: 2026-11-29   Status: draft

<!-- 029 is left for the take v2 split proposed for ADR-026 (INDEX.md). -->

## Context
Night 13 plays the working arrangement (ADR-028). Its events must land on exact steps,
for minutes, through song wraps, a loop, a Rise's 8 bars and a Beat Repeat's hold, and
Night 14 has to render the same thing offline. A host timer posting live requests ahead
of time would drift with the main thread and couldn't run in a render. Spec:
`docs/NIGHT13_SPEC.md`.

## Decision
The host compiles the arrangement (`frontend/lib/arrangement-player.ts`, pure) into a
flat cue program: a header, sorted cues, the scene vectors and their lanes. The engine
loads it whole (`arrangement_load`, checked before anything is kept) and runs it inside
`process()`, one arrangement position per onset, never wrapping with the song. Cues go
through the paths a live request uses (the pending scene, the fill slot, the build
slot, Beat Repeat's hold), placed so they are due on the cue's own onset. Lanes move by
swap and a journal undoes them in reverse. Every way it ends puts back the live state
from before Play; while it plays, live commands are refused with reason 12.

## Consequences
+ Sample-accurate on the engine's clock; the same events on the same onsets every run.
+ One compiler and one player for live playback and the Night 14 render (end mode).
+ Nothing new on the audio path allocates; with no arrangement loaded, renders are
  byte-identical to Night 12 (40 of 40 hashes).
- The engine grows a second scheduler-shaped thing (`arrangement.rs`, ~700 lines) that
  must follow every change to the live paths it reuses.
- No seek or pause: rebuilding a half-built Rise or a held repeat at an arbitrary step
  is not done, so playback always starts at bar 1.
- Bar 1 plays from song step 0: the arrangement records no song step for it.

## Alternatives rejected
- Host-side scheduling of live requests from `setTimeout`: drifts, can't render offline.
- New engine paths for arrangement scenes, fills and Rises: two implementations of the
  same musical behaviour that would sound different.

## Pre-mortem
It is six months later and this was a mistake. Most likely reason: a change to the live
fill or build paths (a new link, a new slot rule) quietly changed what an arrangement
cue does, because the player relies on placing work in those slots at the right moment.
Early warning sign to watch for: `tools/check-arrangement-player.mjs` or
`arrangement_tests` failing after a change that only meant to touch live requests.
