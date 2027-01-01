# ADR-041: Stems are rendered in one pass, with the mix's own gains
Date: 2026-12-22   Status: draft (Chris accepts or turns it down)

## Context
Night 27 (version 1.1) adds stem export: each part as its own file, to take into another
program. The files have to line up, and added together they should be the mix.

Rendering each stem soloed gives neither for free. The glue compressor, saturator, bus
compressor and limiter react to the whole mix, so a soloed kick is louder and shaped
differently than the kick in the mix, and eight soloed files add up to something else. It also
takes nine renders.

## Decision
- **One engine pass.** The mix renders as always. Every stage that reacts to it is a gain for
  each sample, so the engine keeps those gains and applies them to nine separate lanes, each
  with its own copy of the linear parts (filters, echo, room, Beat Repeat's recording).
- **Nine lanes**: the eight stems and **Transitions** (Rises, crashes and the like, which belong to no stem).
- **Wet stems**: each holds its share of the echo, room and master processing. Added together
  they are the mix, within rounding (under −64 dBFS at worst, all of it below about 200 Hz).
- **Files**: 24-bit stereo WAV, every one starting on the same sample and the same length, in
  one ZIP, stored rather than compressed. The MCP writes a folder instead.
- **A silent stem gets no file** and is named in the result.
- **One gain for the set.** A loudness target is measured on the mix and applied to every stem.
  If one stem would clip where the mix doesn't, the whole set is turned down together and the
  result says by how much.
- **Ten minutes at most**, and on the phone no set that could pass the 768 MB its outbox takes.
- **Desktop exports reach PHP in pieces**, not one request. A long arrangement's WAV already
  passed the 128 MB limit at about eleven minutes.
- **The set waits on disk, not in memory** (added 12-31-2026). The export worker writes to the
  origin private file system and the ZIP refers to those files. Where a browser can't, it waits
  in memory as before. See [STEM_EXPORT_MEMORY.md](../STEM_EXPORT_MEMORY.md).
- Not project data: no format, project or arrangement version changes.

## Consequences
+ Dropped into another program at the start of the timeline, the stems play back as the mix.
+ The one-file export is unchanged, to the byte, and costs one check a sample more.
+ The same code serves the app and the MCP.
- About three times as long to render as the mix.
- The mix's compressors and limiter are baked into the stems: turn one down and the others keep
  the ducking and glue they had. That is the price of adding up.
- A stage added to the master chain later has to be a gain or linear, or be modelled in
  `engine-core/src/stems.rs`. The null tests fail if it isn't.

## Alternatives
- **Solo renders.** Simple, but they don't add up, for the reason above.
- **Dry stems, before the master chain.** Useful for remixing, and could come as a second
  choice. They don't add up to the mix.
- **32-bit float files.** No clipping to handle, but a third larger, and 24-bit opens everywhere.
- **Separate downloads.** Browsers ask before several downloads, and the phone's Save sheet
  takes one file.
