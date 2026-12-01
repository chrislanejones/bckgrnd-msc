# Night 14: arrangement audio export

Status: **built on `claude/cool-pascal-bl8imi`, 12-01-2026,** on top of PR #17
(`ccr-19b2d875-gdlrlf`, `81ea715`). Nobody has listened to an export. No installed
native app was run. ADR-031 (draft).

The aim: render the working arrangement (scenes, fills, Rise, Beat Repeat, the initial
mix and lanes) to a WAV that sounds like pressing Play in the drawer, with no second
scheduler, at 44.1 or 48 kHz, with progress and cancel, and an exact, stated length.

## Phase A: the baseline

| Question | Answer |
|---|---|
| Does #17 hold #12–#16? | Yes. Every head (`night9/run` … `night12/parking`) is an ancestor of `81ea715`; `git cherry` finds no commit of theirs missing |
| Night 9 reliability, arrangement length, multi-select, stalled audio | In #17 through those ancestors (#12, #16) |
| Night 13 playback | #17's implementation: `engine-core/src/arrangement.rs`, `frontend/lib/arrangement-player.ts` |
| PR #18 (`night13/playback`) | **A second, independent Night 13 playback** (`arrange.rs`, `arrangement-playback.ts`) that #17 does not contain. Not merged here: two players can't both ship. Its Night 14 plan (`docs/NIGHT14_SPEC.md` on that branch) agrees with this one and was used. Recommend closing #18 as superseded by #17 |
| Playback reliable? | cargo 382 pass; check-arrangement-player 29 pass; verify-ui-playback all pass. Built on, not fixed |

## The render

`frontend/lib/arrangement-renderer.ts`, pure (no DOM), run in the export worker and
exported on the shared runtime for the MCP.

1. **Compile** with `compileArrangement` (the compiler live Play uses), end mode `tail`,
   against `renderContext(project, source, fillStyles, beatFills)`: the project's four
   scenes and their lanes (a `{factory: true}` lane is the track's own), the library's
   fill styles and beat fills, the project's mix and swing for an arrangement with no
   `initial`, the track's stem defaults. A check compiles the same arrangement with live
   Play's context: the programs are identical but for the end mode.
2. **Set up** a fresh engine exactly as the single-track export does (`applyProject`:
   track, tempo, swing, master, the project's mix and lanes), with the fill styles
   appended as live loads them. These are the initial mixer and pattern state.
3. **Load and play**: `arrangement_load`, `arrangement_lanes` per cue, `reset_noise`,
   `arrangement_play(false)`. From here the engine's player runs every cue.
4. **Render** 128-frame blocks until `arrangement_active()` is false, then read
   `arrangement_end_offset()`: the music is every frame before the end onset.
5. **Tail**, if asked: exactly `2 s × rate` more frames of the engine after its end of
   score (no new notes; releases and delay/reverb ring). Then a 20 ms fade on the file's
   last frames.

### Exact output duration

| Part | Frames |
|---|---|
| Music | From Play to the sample of the onset at position `lengthBars × 16` (the downbeat after the last bar), as the engine's clock counts it |
| Tail on | + `round(2 × rate)` (96,000 at 48 kHz, 88,200 at 44.1) |
| Tail off | + 0: the file ends on the end onset |
| Fade | The last `round(0.02 × rate)` frames of the file, raised cosine, inside the total |

The music is within one sample per step of `steps × 15 / BPM × rate`: the step clock
rounds every step up to a whole sample (parking lot). 64 bars at 126 BPM, 48 kHz:
nominal 5,851,429, rendered 5,852,160 (swing 0.22: each long+short pair is 11,430 samples, not 11,428.6). The estimate before a render is nominal; the
header and the file are exact.

### What it plays

| | Rendered? |
|---|---|
| Scenes (+ crash), their lanes | Yes, through the live scene path |
| Fills: bar, beat, every style; Fill into | Yes (styles and beat fills from the library, as live) |
| Rise, Rise + Fill (Classic bar, as Night 13) | Yes |
| Beat Repeat at 1/4, 1/8, 1/16 | Yes |
| Initial mix, tempo, swing, loop, division, echo latch | Yes (the arrangement's `initial`, missing ids at their defaults) |
| Initial pattern lanes | The project's (as Night 13: take `initial` has no lanes) |
| Source loops | The arrangement counts on past the song's 256-step wrap and any initial loop; checked across 3¼ passes |
| Live Loop | Never: an export plays once |

### Formats, memory, limits

| | |
|---|---|
| Format | WAV, PCM 16-bit, stereo: what the export already writes. No new bit depths |
| Rates | 44.1 and 48 kHz; anything else is refused |
| Memory | Constant in the worker: one 64 Ki-frame float buffer plus the fade; PCM is posted out in ≤ 256 KiB chunks and kept by no one but the Blob |
| Limit | 30 minutes of music (≈ 346 MB at 48 kHz). Longer is refused before rendering, with the length |
| Progress | Frames rendered ÷ estimated frames, ≤ 99 until done |
| Cancel | The worker is terminated; the renderer also checks an `AbortSignal` every 16,384 frames (Node/MCP) |
| Repeatable | `reset_noise` first: the same bytes every run, on a fresh worker or a busy thread |

### Engine additions

| Call | What |
|---|---|
| `arrangement_end_offset() -> i32` | The end onset's sample in the `process()` call during which the arrangement reached its end; -1 until then and from the next Play |
| `reset_noise()` | The thread's noise stream back to its seed. Render only |

Nothing else changed. Renders without an arrangement: **40 of 40** hashes identical to
`81ea715`.

## Phase C: the export interface

The Projects dialog's **Export** group gets a **Current mix | Arrangement** switch.
Current mix is the default and is the export as it was (`Export WAV`: 64 beats of the
project at 48 kHz, unchanged). Arrangement adds one compact block, no new panel:

- `64 bars · 126 BPM · Stereo · 16-bit WAV` (the arrangement's own length and tempo);
- **44.1 kHz | 48 kHz** and **Include effect tail (2 s)**;
- Duration (acid), File size, Format, re-estimated as the rate and tail change;
- **Render arrangement** (acid), then **Cancel export (n%)** and a 4 px progress bar;
- the reason when it can't: no arrangement, another track, conflicts, too long.

The mockup's waveform is not drawn: there is nothing rendered to draw before Render. A
real one after the render is in the parking lot. Screenshots: `screenshots/night14/`.
Downloads are `<project>-arrangement-r<revision>.wav`; on the desktop the existing
export dialog saves it.

## Phase D: the MCP

Synced from this branch's build (`860011d`, build `95da481a`) onto MCP PR #5's branch
`night11/mcp-integration` (`be29a85` → `587f8d8`, a fast-forward: no new MCP PR). Bundle:
engine, shared runtime and `contracts/arrangement.json` change; library, variations and
the other contracts are byte-identical. MCP gates: typecheck, lint, vitest **87/87**,
verify-parity **48/48** byte-identical (app, MCP and the Night 11 bundle), test:package
pass. Capabilities gain `arrangement_rendering` and `arrangement_editing`, which
stay **false** until the Night 15 tools exist; `engine_features` reports the vendored
`arrangement_version` and whether the engine can render one. No tool was added.

### Proposed for Night 15

| Tool | Input | Output | On |
|---|---|---|---|
| `bckgrnd_create_arrangement` | track or project, a brief (length in seconds or bars, energy shape), optional seed | an arrangement v1 document, `validate`-clean, plus notes on what was chosen | `emptyArrangement`, `validate`, the grids in `arrangement.ts` |
| `bckgrnd_inspect_arrangement` | arrangement | events with bars/beats, scene timeline (`sceneChanges`), length, tempo, estimated duration and size | `describeArrangementEvent`, `estimateArrangement` |
| `bckgrnd_validate_arrangement` | arrangement + project | conflicts (`validate`) and compile refusals (`compileForRender`): missing scenes, beat fills, track | runtime, no engine |
| `bckgrnd_edit_arrangement` | arrangement + operations (insert, move, remove, set length) | the new document, or the refusal; an edit adding a conflict is refused (ADR-028) | `ArrangementEditor` |
| `bckgrnd_render_arrangement` | project snapshot + arrangement, rate, tail | WAV path, frames, music frames, peak, RMS, notes | `renderArrangement` (this night) |

Rules to keep: an arrangement names scene **slots**, so a render must say whose slots
it used (the project's, or the track's factory scenes when there is no project); flags
turn on only when the tool exists; long renders go through the MCP's job queue.

## Phase E: verification

| Check | Result |
|---|---|
| cargo fmt, clippy -D warnings | Pass |
| cargo test --release | **388 pass**, 0 fail, 1 ignored (6 new `render_tests`; no_alloc 11, +1) |
| Engine render parity, no arrangement | 40 of 40 hashes identical to `81ea715` |
| `tools/check-arrangement-render.mjs` (new) | **39 pass**: context = live's, cue timing, live vs offline events identical (23 of 23, same onsets), sample counts at both rates, header, determinism, tail on/off, source loops, chunking, cancel, refusals, renderProject unchanged |
| check-arrangement-player | 29 pass |
| `tools/verify-ui-export.mjs` (new, in verify-ui) | **19 pass** in Chromium against `php artisan serve`: real worker render, WAV header and length, size estimate, cancel, conflicts, 375 px |
| verify-ui-playback | Pass |
| verify-projects | Mix export and cancel pass; then stops at the library-mismatch warning, **the same on untouched `81ea715`** (parking lot) |
| typecheck, lint | Pass; lint the same 5 warnings |
| PHPUnit | 318, the same 3 root-container failures as Night 13 |
| Not run | Listening; installed native app; `verify:desktop`, browser/native render-parity (need `NATIVE_CDP`); full `verify-ui` (its export and playback stages ran on their own); Netlify build |
