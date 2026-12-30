# ADR-037: A mix bus compressor stage, and project version 6
Date: 2026-12-16   Status: draft (Chris accepts or turns it down)

## Context
Night 23 (version 1.1) adds a compressor the listener controls on the whole mix:
threshold, ratio, attack, release, knee, makeup, mix, and four presets. The master chain
already has a fixed glue compressor (`dsp::Compressor`, −12 dB, 2.6:1, before the
saturator) and a limiter at the end. Neither has a control. The 1.0 release candidate
(rc.4) must stay as it is, and every 1.0 project must sound exactly as it did.

The project format is version 5 (ADR-036). Every 1.0 reader, the app's `migrateProject()`,
`Contract::normalize()` and the MCP's vendored copy, copies known keys only and refuses
unknown ones (ADR-012). A field added to version 5 would be dropped without a word by a
1.0 writer, or refused by a 1.0 reader, depending on the path.

## Decision
- **One new engine stage, not a second compressor design.** `engine-core/src/dynamics.rs`
  holds `BusCompressor`: stereo-linked (the louder channel drives both), feed-forward,
  zero lookahead, with a peak detector and attack/release ballistics on the gain reduction
  in dB. Its static curve is the glue compressor's soft knee, moved into one shared
  function `dsp::knee_reduction_db` that both call with the same arithmetic. The glue
  compressor is unchanged: its tests and 24 1.0 renders are byte-identical.
- **Where.** After the tape sweep, before master gain, width, balance and the limiter,
  so the limiter still holds the ceiling whatever makeup is set.
- **Off is not processed.** Bypassed and settled, the stage is skipped, so output is
  bit-identical to 1.0. Turning it on or off crossfades over 10 ms (not before an engine's
  first sample, so an export starts as live playback does; Night 29); threshold, ratio
  (as its slope), knee, makeup and mix glide over 20 ms. Stop and Panic clear the detector
  and keep the setting. A track load keeps the setting, as it keeps `master.level`.
- **Engine API.** `set_dynamics(&[f32]) -> bool` takes the whole setting as one vector in
  `contracts/dynamics.json` order and refuses (returns `false`, keeps the running
  setting) anything out of range or non-finite. `take_dynamics_reduction() -> f32`
  returns the deepest gain reduction since the last read, or NaN while the stage did not
  run, so a meter never shows a made-up reading. No allocation, lock or log on either path
  (`engine-core/tests/no_alloc.rs`).
- **One contract.** `contracts/dynamics.json` holds the vector order, each value's range,
  step and default, and the presets. TS (`frontend/lib/dynamics.ts`), PHP
  (`App\Support\Project\Dynamics`), the engine's tests and the MCP read it. Defaults:
  bypassed, −18 dB, 2:1, 12 ms, 140 ms, knee 6 dB, makeup 0 dB, mix 100 %.
- **Project version 6.** `dynamics` is an optional, project-global field after
  `harmony`, written only when it differs from the default. Migration v5 → v6 changes only
  `version`. A v5 document carrying `dynamics` is refused. A present value is read
  strictly: every key, no other, `enabled` a boolean, each value in its range; anything
  else refuses the project, with the same message from TS and PHP. Values are kept as
  written, never clamped.
- **Not automation.** No scene, take, arrangement or automation event carries the
  compressor. A scene launch, a fill or a Rise leaves it alone.
- **UI.** The inspector gets a Comp tab beside Master: switch, preset menu, reset, the
  gain-reduction meter, threshold/ratio/attack/release, and a folded Advanced row (knee,
  makeup, mix). A tab, so the master rack keeps its 1.0 layout and its fit at 1366 × 640.
  A preset is one undoable edit that turns the compressor on.

## Consequences
+ A 1.0 project renders the same bytes in 1.1 (24 renders, both sample rates, project and
  arrangement paths: `tools/check-dynamics-render.mjs`).
+ Live playback, both export paths, the phone and the MCP all run the same engine stage
  through `applyProject()`; there is no second implementation to drift.
+ A 1.0 build refuses a 1.1 file by name ("Project version 6 is newer than this app
  understands (5)") instead of dropping the compressor.
- A 1.1 file that uses the compressor doesn't open in 1.0. One that doesn't is still
  written as version 6, so 1.0 refuses it too. That is the same trade ADR-023 and ADR-036
  made, for the same reason: a silent drop is worse than a clear refusal.
- Presets with makeup 0 dB make the mix quieter (Gentle Glue −3.8 dB RMS on Warehouse,
  Punch −4.7, Parallel −2.4, Podcast Bed −5.4). Makeup is left at 0 until someone listens
  on real speakers and sets it by level-matched comparison.
- Zero lookahead lets the first milliseconds of a transient through. With a heavy setting
  the output is above the static curve on the attack, by design; the limiter catches it.
- Podcast Bed is a steadier music level, not ducking. A sidechain from a voice is a
  separate decision, not made here.

## Alternatives
- **Expose the glue compressor's controls.** It sits before the saturator and the EQ, and
  every 1.0 project depends on its fixed setting. Changing it would change 1.0 sound.
- **An optional field in version 5.** 1.0 readers would drop it or refuse it depending on
  the path; the bump makes the outcome the same everywhere.
- **A group in the master rack.** Tried: even folded, its heading row pushes the rack past
  a 1366 × 640 window and past 1024 × 768 with Output open, which the 1.0 layout was built
  to fit (`tools/verify-ui.mjs`).
