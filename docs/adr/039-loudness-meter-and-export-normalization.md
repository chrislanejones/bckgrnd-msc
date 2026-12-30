# ADR-039: One loudness meter, and exports normalized by a constant gain
Date: 2026-12-22   Status: draft (Chris accepts or turns it down)

## Context
Night 25 (version 1.1) adds loudness metering and export normalization. The MCP already
measures and masters, so it was audited first ([NIGHT25_SPEC.md](../NIGHT25_SPEC.md#audit-the-mcps-loudness)).
Its measuring is sound. Its mastering, ffmpeg's `loudnorm`, asks for one linear gain but
ffmpeg moves to a time-varying gain and a limiter by itself whenever that gain would pass the
peak ceiling, and the tool didn't say so.

The app had a sample-peak meter and no loudness at all. The browser and the phone have no
ffmpeg, and the MCP's project renders promise the app's own bytes without it.

## Decision
- **One meter, in the engine crate** (`engine-core/src/loudness.rs`): BS.1770-4 K-weighting
  and gating, the EBU R128 windows, 4x true peak. Fixed-size state, no allocation. It only
  listens. It feeds the live reading, every WAV export and the MCP's renders.
- **Normalizing an export is one constant gain**: target minus measured, or less if the true
  peak would pass the ceiling. No limiter. A file held under its target says so.
- **Two passes of the deterministic renderer**, not a buffered file: memory stays flat for a
  30-minute arrangement, and the export takes twice as long.
- **It is a choice for one export, not project data.** No version bump: the project format
  stays at 7. The choice lasts as long as the window; the default is as mixed.
- **Three targets**: Streaming −14, Podcast −16, Broadcast −23 LUFS, all under −1 dBTP
  (`contracts/loudness.json`). The MCP takes any target from −30 to −9.
- **The MCP's narration mastering is not changed**, only reported: `mastering_mode` is
  `linear` or `dynamic`.

## Consequences
+ An export as mixed is byte-identical to before, and now reports its loudness.
+ The mix's dynamics are never changed by normalizing.
- **Most tracks can't reach −14 LUFS this way.** Two or three of the 20 stock tracks do, the
  rest stop about 0.2 to 2.4 LU short; nearly all reach −16. Going further needs a limiter, which is mastering
  and was kept out of 1.1.
- The app and the MCP now have two kinds of "loudness target": the constant gain, and
  `final_lufs` for narration. They are named apart (`normalize_lufs`).
- The meter runs whenever the app does. Measured here, 16 µs of each 2,667 µs block. Not
  measured on a phone.

## Alternatives
- **ffmpeg everywhere.** Not in a browser or on a phone, and it brings the dynamic mode.
- **A limiter behind the gain.** Reaches −14, but it changes the sound, and no one has
  listened to it.
- **Saving the target in the project.** It would need a version, and describes a file being
  made rather than the music.
