# Night 29: performance controls, button placement and the mix matrix

Date: 12-30-2026. Version 1.1 development only: nothing tagged, published, deployed or merged.
`main` and the 1.0 lane are untouched. ADR-037 to ADR-041 are still drafts.

| | Commit |
|---|---|
| App, starting point | Night 28, `cc11163` (PR #46) |
| Tonight's change | `d18ed06` |
| Merged in later | Two fixes that reached PR #46 while this was being built, up to `86c6e16` |
| App, built and tested | `a1cb418`, build `ac8a57ee` |
| MCP | `d43e004` (PR #19), **not changed here, but it now needs a resync**: see below |
| Engine | `b8f4a2db52a964f881a2a82678c5d4177e302e61ab5efd8767a5edb0cfabc3d5`, the same bytes as Nights 27 and 28, rebuilt here from source |

**No sound, contract or file format changed.** Project version 7 and arrangement version 2 stay,
and so does the 1.0 rollback guard. No earlier matrix was found on any pushed branch.

## The deck: nothing moved, one bug fixed

Night 21 had already put Echo at the head of the Loop row and Release FX at the end of the Hold FX
row. Both hold up at all six sizes, so nothing was moved again. There is one deck panel for both
decks: its controls act on the live one, and a mix hands over to the other.

| Row | Controls | How they behave |
|---|---|---|
| Deck gestures | Cue, Brake, Backspin | One press |
| | Bend −, Bend + | While held |
| Hold FX | Filter, Repeat | While held |
| | 1/4, 1/8, 1/16 | One is always picked |
| | Release FX | One press; lets go of every held effect, Echo's too |
| Loop | Echo | While held |
| | 1, 2, 4, 8, 16 bars | Latched; picking the lit one turns it off |

Seventeen controls before, the same seventeen after, with the same names and shortcuts.

**Fixed: Repeat changed size when pressed.** A misplaced line in the stylesheet gave its label the
right layout only while held. At rest the icon sat above the word and the pad was 54.4 px tall beside
52 px neighbours; pressing it made it shrink. It is now 52 px always, icon beside the word. The same
line had also kept the small word on a held pad ("throw", "hold") dimmer than intended.

Echo and Loop are now a named group for screen readers, as Hold FX was.

## The matrix

**Comp** and **Side** each have a **Knobs / Matrix** switch. The matrix sets two values with one press.

| Tab | Down | Across |
|---|---|---|
| Side | Amount 2, 4, 6, 12 dB | Release 60, 120, 180, 250 ms |
| Comp | Threshold −6, −12, −18, −24 dB | Ratio 1.5, 2, 4, 8 to 1 |

These are the brief's values. All are inside the contracts' ranges and on their steps, and the app
refuses to start with a grid that isn't. "Depth" in the brief is the sidechain's existing **Amount**.

| Question | Answer |
|---|---|
| Where do the values live? | In the project's existing `sidechain` and `dynamics`. The matrix keeps none |
| What does a pick do? | Changes both values in one step: one engine message, one undo |
| Values between cells? | No cell is lit, the corner says **Custom**, and the exact values are beside the switch. A row or column that does match stays marked |
| Does opening it change anything? | No |
| Bypassed? | The cells are disabled, as the knobs are. A pick can't turn the stage on |
| The other controls? | Attack and Mix (Side), Attack and Release (Comp) stay as knobs beside it; Advanced is where it was |
| Automation? | Sweeps and scenes can't reach these settings, by contract. A pick during a sweep lands and has its own undo |
| Keyboard | One Tab stop. Arrows, Home and End move without changing the sound; Enter picks |
| Which view? | Remembered in the browser for both tabs, never saved in a project. Knobs until chosen |

**Space doesn't pick a cell.** It is play and stop everywhere in this app, so it is here too.

One component (`frontend/ui/ParameterMatrix.tsx`) draws both; `frontend/lib/matrix.ts` holds the grids.
There is no platform-specific code.

## Not built, and why

| Item | Why |
|---|---|
| **Echo matrix** (feedback by time) | Both controls exist, but Echo time has no 1/2: it ends at a dotted 1/4, and adding one changes the contract. Time is also Echo's off switch, so a pick could turn Echo on. And the Master tab, where it would go, has 5 px to spare at 1366×640. It could be done with 1/16, 1/8, dotted 1/8 and 1/4 |
| **Meters view** | Not prototyped. Comp with its loudness row fits every desktop size in both views, so a fifth tab would add a step and save nothing. The loudness row and the peak meter stay where they were |

Sweeps are still in the Arrangement drawer and stems in the Projects menu. Neither changed.

## Height

Content height of the inspector, in pixels, with the stage on. Every desktop size fits without
scrolling, in both views.

| Size | Comp, Night 28 | Comp, matrix | Side, Night 28 | Side, matrix |
|---|---|---|---|---|
| 1440×900 | 431 | 496 | 443 | 508 |
| 1280×720 | 399 | 469 | 423 | 493 |
| 1024×768 | 399 | 469 | 423 | 493 |

**On phones the matrix view scrolls inside its sheet**, because its cells are 44 px: by 20 px at
390×844 and 84 px at 360×780. On its side (844×390) the sheet already scrolled, and scrolls further.
Everything can be reached. The page itself is no longer than before at any size.

## Before and after

Night 28 on the left of each pair, tonight on the right.

![The deck at six sizes](night29/deck.webp)
![The Side tab at six sizes](night29/side.webp)
![The Comp tab at six sizes](night29/comp.webp)

## Results

Run step by step in parallel, not through `verify:web` and `verify:desktop`, on the commits above.

| Check | Result |
|---|---|
| Rust | 470 passed, 1 ignored (at `d18ed06`; the engine hasn't changed since) |
| PHPUnit, app / phone | 392 (1 skipped) / 51 |
| Contracts, scenes, recording, arrangement, editing, harmony, types, lint | Pass (lint: 5 older warnings) |
| Offline renders: arrangement, harmony, compressor, sidechain, loudness, stems, everything at once | Pass |
| Web build in Chromium | 9 of 9 steps |
| Desktop code paths in Chromium | 11 of 11 steps, PHPUnit included |
| New: matrices and held pads | 140 checks, on both builds |
| Phone WebView, **emulated** | 56 of 56 |
| Rust format and clippy, packaging, installed app, hosting image | **Not run tonight.** The engine and packaging code didn't change |

The new checks were tried against broken code: a pick made in two steps fails them, and so does
Night 28's Repeat pad.

The desktop checks and both matrix runs were on `a1cb418`. The render, shared, other web and phone checks
ran on the commit just before it was amended (not pushed), which differs by one line in the matrix test.

## The MCP needs a small resync

**The matrix doesn't touch the MCP.** Its sync tool, run on a copy against `d18ed06`, found all 206
vendored files identical.

**One of the fixes merged from PR #46 does.** `79891d3` saves an arrangement without sweeps as version 1,
and the MCP saves arrangements with the same code (`shared/runtime.js`). Until it is resynced, the MCP
can still save such a file as version 2 where the app says 1. The app opens either.

The resync was rehearsed on a copy of `d43e004` against `a1cb418`, with nothing edited by hand. It changes
`vendor/shared/runtime.js` and the ids in `vendor/SOURCE.json`, and nothing else.

On that copy: tests 125 of 125, types and lint clean, packaged install works, and app and MCP renders
byte-identical in 74 of 74 cases.

It has not been committed or pushed: PR #19 belongs to Night 28's branch.

## Still open for 1.1

| Item | State |
|---|---|
| Listening: compressor presets at matched loudness, Deep Pump's recovery | **NOT RUN** |
| Upgrade of an installed rc.5 on a real desktop | **NOT RUN** |
| Pixel 5, Windows, macOS, iOS | **NOT RUN** |
| Stems opened in a music program | **NOT RUN** |
| Stem export memory: 2.5 GB at its highest for ten minutes at 48 kHz (Night 28) | **Not fixed.** Limits unchanged: ten minutes, and 768 MB on the phone. A long export on a phone shouldn't be promised until it is measured there |

## Waiting for Chris

| Decision | Suggestion |
|---|---|
| ADR-037 to ADR-041, project v7, arrangement v2 | Listen first, then accept |
| The sixteen cells in each matrix | Chosen by the brief, not by ear. Listen before 1.1 |
| Echo matrix with the times that exist | Leave it out of 1.1 |
| The MCP resync | Do it on PR #19, once this branch or PR #46 has settled |
| Merging this branch into PR #46 | After review |

Night 30 goes back to hardware acceptance and release readiness, not features.
