# ADR-038: A kick sidechain stage, and project version 7
Date: 2026-12-22   Status: draft (Chris accepts or turns it down)

## Context
Night 24 (version 1.1) adds optional ducking of the bass or the music under the kick, with
controls and presets. Two things already duck and must not change:

- **The built-in pump** (`mixer::Ducker`). Every track's stems dip on the sequencer's kick
  step by a fixed envelope per kind (House to 0.22, Lofi to 0.78). It is a timer, not a
  detector, and it is part of how 1.0 sounds.
- **The MCP's ducking under a narration** (`bckgrnd_mix_under_voice`), offline, on finished
  music.

The project format is version 6 on the unreleased 1.1 branch (ADR-037, still a draft). That
branch is public, and a version 6 reader's `migrateProject()` copies known keys only: given
a bare project with a new `sidechain` key it drops it without a word, while its snapshot
reader refuses the same file.

## Decision
- **One new engine stage**, `engine-core/src/sidechain.rs` (`KickDucker`): feed-forward,
  stereo-linked, zero lookahead, one per engine and so one per deck. It shares the
  compressor's knee, ballistics and dB conversion; no second detector design.
- **The key is the kick you can hear**: the kick stem after its fader, mute and solo. A cut
  or unsoloed kick ducks nothing. An optional highpass shapes the key only.
- **The target** is the bass, or the music (bass, stab, lead, pad, arp). The drums are never
  turned down.
- **Where.** On each target stem after its fader and pump, before its echo send and before
  the sum. So the sends are ducked, and the Beat Repeat capture, the master chain, the mix
  bus compressor and the limiter all see the ducked signal. The echo and room returns are
  shared with the drums and are not ducked: a tail rings through, as on a console.
- **Amount is a ceiling.** Threshold, ratio and knee give the reduction; Amount caps it.
- **It multiplies with the built-in pump** and does not replace it.
- **Off and settled is not processed.** The output is then bit-identical to Night 23.
  Switching fades over 10 ms (not before an engine's first sample; Night 29), values glide over 20 ms. Stop and Panic clear the readings and
  let the gain release by itself (ADR-037's rule). A track load keeps the setting.
- **Engine API.** `set_sidechain(&[f32]) -> bool` takes the whole vector or refuses it whole.
  `take_sidechain_reduction()` and `take_sidechain_key()` return NaN while it did not run.
- **Project version 7.** `sidechain` is an optional, project-global field after `dynamics`,
  written only when it differs from the default and read strictly in TS and PHP. Migration
  v6 to v7 changes only `version`; a v6 document carrying `sidechain` is refused.
- **UI.** A Side tab beside Comp, with the same header. The trigger is shown as text, not as
  a menu with one entry. Two meters: the kick as the detector hears it, and the reduction.

## Consequences
+ With it off, 48 renders match Night 23 byte for byte (24 plain, 24 through Gentle Glue).
+ Live, both exports, the phone and the MCP use the one stage through `applyProject()`.
+ Files written by the unreleased Night 23 branch open unchanged.
- **1.1 moves the format twice before release** (6, then 7). If no version 6 file matters
  when 1.1 is cut, the owner may fold both fields into version 6 instead. That is a small
  change now and impossible after release. The rollback guard needs no change either way: it
  compares against each build's own version.
- With four kicks to the bar the gain does not quite return to unity between hits: with
  Deep Pump it recovers to about 1.5 to 3 dB below (median). A higher threshold barely
  changes that and costs the quieter lofi kicks their duck. Release is the control for it.
- Preset values are measured starting points, not listened to.
- The tab row grew to four, so the word "Drag" beside the knob-drag icons is now for
  screen readers only; the icons and their tooltips stay.

## Alternatives
- **Extend version 6.** Simpler, and nothing is released. But a Night 23 build would drop
  the setting silently on one of its two paths, and only the owner can say no such build or
  file matters.
- **Key from the sequencer.** It exists: that is the pump. It ducks to kicks that are cut or
  turned down, and it can't follow the kick's real level.
- **Key before the fader.** It would duck to a kick nobody hears.
- **Duck the returns too.** They carry the drums' echo and room, so the snare's tail would
  pump. Measured at stock settings, the unducked returns cost less than 1 dB of a 12 dB duck.
