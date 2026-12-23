# Night 27: synchronized stem export (1.1)

Date: 12-22-2026. Stacked on Night 26: app `9d3efde` (PR #44), MCP `d6e0645` (PR #17).
Version 1.1 development only: nothing tagged, published, deployed or merged, and the 1.0 lane
is untouched. Decision record: [ADR-041](adr/041-stems-by-the-mixs-own-gains.md) (draft). Rules:
[`contracts/stems.json`](../contracts/stems.json). Guide:
[Exporting stems](GUIDE.md#exporting-stems-version-11).

Night 24's brief named the night and nothing more, so the scope below is this session's proposal.

## What was built

Export can now write each part of the music as its own file, to finish in another program. The
files line up, and added together they are the mix.

| Part | Where |
|---|---|
| Nine lanes from one engine pass | `engine-core/src/stems.rs`, taps in `mixer.rs`, `dsp.rs`, `dynamics.rs`, `repeat.rs` |
| 24-bit writer, both renderers | `frontend/lib/stem-writer.ts`, `stem-renderer.ts` |
| ZIP | `frontend/lib/zip.ts` |
| Files: One file or Stems | `frontend/ui/ExportSource.tsx`, `frontend/lib/projects.ts` |
| Desktop saving in pieces | `app/Support/Project/ExportUpload.php` |
| MCP: `bckgrnd_render_stems` | MCP `src/stems.ts` |

| Question | Answer |
|---|---|
| Why not solo each stem and render it? | The compressors, saturator and limiter react to the whole mix, so soloed files don't add up to it |
| How is it done? | The mix is rendered once, and the gain each of those stages used on each sample is applied to every stem |
| Which files? | The eight stems, and Transitions for rises and crashes |
| Wet or dry? | Wet: echo, room and master processing are in the stems |
| A silent stem? | No file, and the message names it |
| Loudness target? | Measured on the mix; one gain for every stem |
| A stem that would clip? | All of them are turned down together, and the message says by how much |
| How long? | Ten minutes of music. On the phone, also no more than its 768 MB file limit |
| Format | None changes: stems are a choice for one export, not project data |

## Fixed on the way

- **Long arrangements couldn't be exported on the desktop.** PHP took the whole WAV in one request,
  capped at 128 MB: about eleven minutes. Exports now arrive in pieces.
- **The export panel's choices ignored the arrow keys**, so the unselected ones couldn't be reached
  from the keyboard.
- **An arrangement export said "2 start settings this app doesn't know were left out"** about the
  app's own loop and echo throw. It no longer does.

## Results

App `db86121` (the commit built and synced: `19a90ce9`, clean tree) and `fce07fd` (the panel's
layout). Engine
`b8f4a2db52a964f881a2a82678c5d4177e302e61ab5efd8767a5edb0cfabc3d5` (Night 26 `e22319ad…`).
MCP `50448ec`.

| Gate | Result |
|---|---|
| Rust release tests | 470 passed, 1 ignored (Night 26: 459); clippy and fmt clean |
| Stems against the mix, engine | 20 tracks at both rates, and three with everything moving. Worst sample off by 4.4e-4 (−67 dBFS), all of it under about 200 Hz; above that, under −104 dBFS RMS |
| The mix with stems on | Bit for bit the same |
| Stem files against the export | Mix and arrangement, both rates: worst 4.3e-4. Same bytes twice |
| The ZIP | Opened and checksummed by another program |
| Render time, Node, 2 min of Warehouse | 57 s against 21 s for the mix, on a busy machine; memory stayed near 110 MB |
| An ordinary render | No measurable difference from Night 26 |
| Export panel | Six sizes, keyboard, cancel, cut stem, loudness |
| Web steps | 22/22 |
| Desktop steps | 24/24 |
| Phone PHP, WebView (emulation) | 50/50, 56/56 |
| MCP | vitest 125/125, parity 74/74, packed stdio test passed |

**NOT RUN:** listening, a real phone, an installed desktop app, opening the stems in a music
program. The desktop's Save dialog was answered by a test. The suites' steps were run one by one,
side by side, and not through `verify:web` and `verify:desktop`. The desktop UI run first failed
because the Files row made the Export group 321 px tall against a limit of 300. Files and Loudness
now share a row (289 px), and the browser and phone checks that touch the panel were run again.

## Open

See [PARKING_LOT.md](../PARKING_LOT.md), "Found on Night 27".
