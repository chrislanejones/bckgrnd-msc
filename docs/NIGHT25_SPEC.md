# Night 25: loudness metering and export normalization (1.1)

Date: 12-22-2026. Stacked on Night 24: app `77cf397` (PR #42), MCP `cb8ef90` (PR #15).
Version 1.1 development only: nothing tagged, published, deployed or merged, and the 1.0 lane
is untouched. Decision record: [ADR-039](adr/039-loudness-meter-and-export-normalization.md)
(draft). Contract: [`contracts/loudness.json`](../contracts/loudness.json). Guide:
[Loudness](GUIDE.md#loudness-version-11).

## Audit: the MCP's loudness

Read and measured on MCP `cb8ef90`, ffmpeg 6.1.1, before any change.

| Part | What it does | Finding |
|---|---|---|
| `loudnessLufs`, `measureAudio` | ffmpeg `ebur128`: integrated LUFS, true peak of the finished file | **Sound.** Known tones read exactly, at 44.1 and 48 kHz; silence reads −70; the file measured is the encoded one |
| `levelsFor` | One gain on the voice, one on the music | **Sound.** Constant gains; silent music is left alone |
| Final limiter | `alimiter` at 0.95 | **A sample-peak limiter, not a true-peak one.** A voice target of −9 came out at −0.4 dBTP. Already in the parking lot from rc.2 |
| `final_lufs` (`masterAudio`) | `loudnorm`, two passes, up to three tries | **Not always linear.** See below |
| Lead-in and tail | Quiet music around the voice | **Lowers a short clip's reading.** The 8 s fixture aimed at −16 finishes at −17.4, and at −16.1 with no lead-in or tail. The voice itself is on target. The quiet music lets softer speech past the relative gate |
| `mastering_target_met` | Within 0.7 LU and 0.1 dB | **Correct, but it hid the mode** |
| Length and repeatability | | **Sound.** Same frames, same bytes twice, in both modes |
| Project and arrangement renders | No loudness at all, only sample peak and RMS | **The gap tonight fills** |

**Linear that isn't.** `masterAudio` asks for `linear=true`. When that single gain would pass the
peak ceiling, ffmpeg changes to its dynamic mode without an error: the gain moves over time and
a limiter runs. 45 s of each, before the change:

| Music | Target LUFS / dBTP | Result | Mode | Loudness range |
|---|---|---|---|---|
| Warehouse | −16 / −1.5 | −16.0 / −2.6 | linear | 8.4 → 8.4 LU |
| Warehouse | −14 / −1.5 | −14.2 / −1.8 | **dynamic** | 8.3 → 8.3 |
| Warehouse | −9 / −1.5 | −12.9 / −1.6, missed and reported | **dynamic** | 8.3 → 3.8 |
| Kettle | −16 / −1.5 | −16.0 / −1.8 | **dynamic** | 9.5 → 9.6 |
| Tape (MP3) | −9 / −1.5 | −10.8 / −1.6, missed and reported | **dynamic** | 7.7 → 2.8 |

At a modest target the change is small. Pushed, it halves the loudness range or worse. The tool
now reports the mode; what it does is unchanged, which is the owner's call.

**Stock tracks** (45 s, as written): −15.1 (Tunnel) to −20.9 LUFS (Porch), true peaks −1.7 to
−7.2 dBTP. By their headroom, two or three of 20 reach −14 LUFS under −1 dBTP with a constant
gain, and nearly all reach −16.

## What was built

| Part | Where |
|---|---|
| Meter: momentary (400 ms), short-term (3 s), integrated, true peak | `engine-core/src/loudness.rs`, `Engine.loudness_meter()` |
| Rule, targets, reading what a file measures | `frontend/lib/loudness.ts` |
| Two-pass normalization of the current mix and the arrangement | `project-renderer.ts`, `arrangement-renderer.ts` (`settings.normalize`) |
| Live reading, under the compressor in the Comp tab | `frontend/ui/LoudnessReadout.tsx`, the worklet's telemetry 20–23 |
| Loudness menu in Projects → Export; the notice reports the file | `ExportSource.tsx`, `projects.ts` |
| MCP: `normalize_lufs`, `normalize_true_peak_dbtp` and `loudness` on both WAV renders; `mastering_mode` on narration, preview and video | MCP `settings.ts`, `mix.ts` |

| Question | Answer |
|---|---|
| Where is the live tap? | On what leaves the worklet, both decks summed: the master meter's place |
| When does integrated restart? | Play from stopped, starting an arrangement, a track load, a finished auto mix, or Reset. Stop keeps it |
| What is no reading? | "—": the window isn't filled, or the level is under −70 LUFS |
| Samples measured in an export | The 16-bit ones written, after fades and gain |
| Silent, or under 0.4 s | Written as mixed, and says so |
| Cancel | Works in either pass; the first writes nothing |
| Project format | Unchanged, version 7. No PHP change |

## Results

App `17e8046` (code) and `e26e1fb` (contract docs, the commit built: `0776214c`, clean tree).
Engine `374c8b2d0d8613f6792b933657a7775598b0bacf9cd66837c7bf88d5842e2752` (Night 24
`0305369a…`), the same bytes from repeated builds. MCP `5571906`.

| Gate | Result |
|---|---|
| Rust release tests | 449 passed, 1 ignored (Night 24: 439); clippy and fmt clean |
| EBU Tech 3341 cases 1–5, both rates | Within 0.1 LU |
| Meter against ffmpeg `ebur128`, 20 tracks, both rates | Within 0.05 LU and 0.05 dB, which is ffmpeg's own rounding |
| As mixed | Night 23's 48 renders and rc.4's 24 still byte-identical |
| Normalized | One gain to the 16-bit step, same length, same bytes twice, never past the ceiling |
| Loudness in the app | 41/41 on the static build and on Laravel |
| Web steps / desktop steps, run one by one | 20/20, 22/22 (ui 1,226; PHPUnit 379, 1 skipped) |
| Phone | PHPUnit 49/49; WebView 55/55 (emulation) |
| MCP | Vitest 117/117; parity 68/68, six of them normalized; packed stdio test passed |

The first MCP test run had four 5-second timeouts while the Rust suite and two browser suites ran
beside it. Rerun with only the browser suites beside it, all pass.

## Not run

- **Listening**: nothing tonight has been heard.
- **A real phone, the installed desktop app.** WebView runs are Chromium emulation. The meter's
  cost on a phone is unmeasured.

## For the owner

1. ADR-039, with ADR-037 and ADR-038.
2. Whether narration mastering should keep the dynamic mode, or stop at one gain as the app does.
3. Whether −14 LUFS is worth a true-peak limiter later.
