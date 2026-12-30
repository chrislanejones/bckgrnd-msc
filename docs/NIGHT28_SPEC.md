# Night 28: 1.1 brought together, refined and measured

Date: 12-24-2026. One branch holds Nights 23 to 27 with tonight's fixes. Version 1.1 development
only: nothing tagged, published, deployed or merged. `main` and the 1.0 lane are untouched, and
the original pull requests stay open. ADR-037 to ADR-041 are still drafts.

| | Commit |
|---|---|
| App, starting point | Night 27, `f83506c`. It already contains all of `main` (`e921f0b`), so there was nothing to merge and no conflict |
| App, built and packaged | `99a6fc0`, build `284a5f0a`. Later commits change only docs and the installed-app check |
| MCP, starting point | Night 27, `50448ec`. It already contains all of `main` (`90680f2`) |
| Engine | `b8f4a2db52a964f881a2a82678c5d4177e302e61ab5efd8767a5edb0cfabc3d5`, the same bytes as Night 27, rebuilt here from source |

**The sound didn't change tonight.** No preset was tuned, because nobody has listened yet.

## Found and fixed

Two independent reviews of the whole 1.1 change, and tonight's tests, found these. Nights 24 to 27
had not been reviewed before.

| Problem | Now |
|---|---|
| **Playing an arrangement with sweeps filled Undo** with dozens of steps nobody made, and marked the project changed every sixteenth note | One step for the whole play |
| **Recovery copies stopped while a sweep moved.** A crash then lost any edit made just before | Copies are written as usual |
| **A full disk during a desktop export** left partial files behind and showed a raw PHP error | Checked before rendering, on both disks. If it fills anyway: a plain message and no leftovers |
| **Cancel did nothing** while a finished export was handed to the desktop or phone app | It stops, and the partial file goes |
| **A failed phone export** left up to 768 MB behind, and could block the next one | Cleaned up at once |
| **A browser out of room** could report an export that had no readable file | The file is read back before "Exported" |
| **A slash in the project name** made extra folders inside the stems ZIP | Removed from the name |
| **The note about a stem set turned down** gave the wrong shortfall | Gives the whole amount |
| **An export that saved fine could be reported as failed**, if noting its folder failed | Saved is saved |
| **Sidechain: Ducks could be changed while it was off** | Disabled with the rest |
| **MCP: the stems folder was readable by its owner only** | Ordinary permissions |
| **M, S, I and TP were explained only by hovering**, which a phone can't do | The heading says what each covers and what Reset does |

The new sweep checks fail on Night 27's build and pass on this one.

## The compressor and the sidechain, measured

`node tools/measure-dynamics.mjs`: all 20 tracks, 12 seconds each, against the same track with
neither.

| Preset | Loudness, median (range), LU | Highest true peak, dBTP |
|---|---|---|
| Gentle Glue | −3.4 (−3.8 to −1.8) | −3.4 |
| Punch | −4.2 (−5.2 to −2.8) | −3.3 |
| Parallel | −2.3 (−2.4 to −1.8) | −3.3 |
| Podcast Bed | −4.8 (−5.4 to −3.0) | −3.5 |
| Subtle Space | −0.2 (−0.6 to −0.1) | −1.9 |
| Kick Space | −0.4 (−1.3 to −0.1) | −2.0 |
| Deep Pump | −0.7 (−2.1 to 0.0) | −2.1 |
| Tight Bass | −0.3 (−0.7 to −0.1) | −2.0 |

- **Every compressor preset is quieter than Off**, by 2 to 5 LU. That makes them sound worse in a
  quick on/off comparison. Makeup gain was not added: it would change every project that uses them.
- **Deep Pump doesn't fully let go between kicks.** The gain comes back to −1.8 dB (median), and
  only −2.9 to −3.4 on Ravetape, Acid Line, Tunnel and Warehouse. That may be the point of the
  preset. It needs ears, so it stays.
- **A fast sweep with high resonance doesn't click.** Above 10 kHz, each step measures −72 dBFS,
  against −75 with the filter simply held open.
- **Everything at once** (compressor with 12 dB makeup, Deep Pump, sweeps, echo and room) stays
  under the limiter's ceiling at both rates, and the stems still add up. Panic and Stop are silent,
  and music returns after each. `node tools/check-combined.mjs`, now part of both suites.

**Listening: NOT RUN.** This machine has no speakers. 27 files at matched loudness are ready:
Warehouse, Acid Line and Kettle, each with Off and all eight presets. Make them with
`node tools/measure-dynamics.mjs --out <folder>`.

## Stem export, measured

Memory is the whole of Chromium, before and at its highest.

| Set | ZIP | Memory | Time |
|---|---|---|---|
| 30 s, 48 kHz | 76 MB | 386 → 541 MB | 7 s |
| 3 min, 44.1 kHz | 411 MB | 497 → 1,063 MB | 40 s |
| 4 min, 48 kHz | 598 MB | 498 → 1,247 MB | 58 s |
| **10 min, 48 kHz** | **1,474 MB** | **560 → 2,528 MB** | **141 s** |

| Question | Answer |
|---|---|
| Where is the memory? | In the browser, not the page: 1.7 of the 2.5 GB. Night 27 said the audio waited outside memory. That was wrong, and the comment is corrected |
| Did the page keep answering? | Yes. The longest pause was 0.1 s |
| Desktop PHP? | 36 MB at most, saving a 1,488 MB set |
| Disk full? | Tested on a real 200 MB disk: refused before rendering, plain message part-way, nothing left behind, an older file at the destination untouched |
| Do the limits change? | No. Ten minutes, and 768 MB on the phone |
| Could it stream straight to disk? | Not in every browser, and the browser still holds the file until it is saved. Left as is |

A phone with a large set is **NOT RUN**.

## Audio work

Node on this 4-core machine, one 128-frame block at 48 kHz (the time allowed is 2,667 µs).
`node tools/measure-cpu.mjs`.

| | Typical | Of the time allowed |
|---|---|---|
| One deck, 1.1 features off | 195 µs | 7% |
| One deck, loudness meter | 205 µs | 8% |
| One deck, compressor, sidechain and meter | 230 µs | 9% |
| Two decks, off | 350 µs | 13% |
| Two decks, everything on | 420 µs | 16% |

Medians of four runs, which varied by up to half on this shared machine. The engine's memory is
4.8 MB with one deck and 8.5 MB with two; the meter adds nothing to that. No phone was measured.

## Compatibility

| File or build | 1.1 (this branch) | Checked by |
|---|---|---|
| Project v1 to v6 | Opens, upgraded to v7, music unchanged | `check-contract`, PHPUnit, `verify-projects` |
| Project v7 | Opens and saves | the same, and MCP parity |
| Project v8 or later | Refused with a reason; the file is left alone | the same |
| Broken compressor or sidechain settings | Refused | the same |
| Arrangement without sweeps | Saved as version 1: 1.0 can open it | `check-arrangement` |
| Arrangement with sweeps | Version 2: 1.0 refuses it with a reason | `check-arrangement` |
| A 1.1 project in 1.0 (rc.5) | Kept, never overwritten | The rollback guard's checks. Not tried with an installed rc.5 |
| Quitting while a newer copy is held; failed save; `.bak`; moved file; recovery; no autoplay | Work | `verify-projects`, PHPUnit, the installed Linux app |
| One-file exports with 1.1 features off | The same bytes as 1.0 rc.4 and Night 23 | `check-dynamics-render`, `check-sidechain-render` |
| MCP narration | Its own mastering, unchanged; reports `mastering_mode` | MCP tests |

**Kept as they were:** project version 7 and arrangement version 2. Nothing tonight needed more.

## Results

| Gate | Result |
|---|---|
| Rust: tests, fmt, clippy | **PASS**, 470 passed, 0 failed, 1 ignored |
| PHP, app (8.4.29) | **PASS**, 392 tests, 1 skipped |
| PHP, phone | **PASS**, 51 tests |
| Typecheck, lint | **PASS**, 5 older warnings |
| Web steps | **PASS**, 23/23 (one new: everything at once) |
| Desktop steps | **PASS**, 25/25. The interface check alone is 1,250 checks |
| Arrangement drawer | **PASS**, seven sizes, with 3 new sweep checks |
| Comp and Side tabs | **PASS** at 1440×900, 1280×720, 1024×768, 390×844, 360×780 and 844×390 |
| Phone WebView (emulation) | **PASS**, 56/56 |
| MCP | **PASS**, vitest 125/125, parity 74/74, 206 vendored files match their hashes, packed server over stdio. 16 local tools and 5 hosted, unchanged |
| Linux tar, installed | **PASS** on a virtual display (Xvfb): menu entry, import, save, reopen, export, stems, failed save, quit. Again with no network |
| `.deb`, installed | **PASS**, the same on Ubuntu 24.04 in Xvfb; projects unchanged after remove and reinstall |
| Hosting image (PHP 8.4.29) | **PASS**: not root, presets read-only (403), desktop bridge off (404), same engine. Not deployed |
| Static build | **PASS** |
| **Listening** | **NOT RUN** |
| **Fedora/KDE, or any real desktop session** | **NOT RUN** |
| **Pixel 5, Windows, macOS, iOS** | **NOT RUN** |
| **Stems opened in a music program** | **NOT RUN** |
| **Upgrade from an installed rc.5** | **NOT RUN**: no rc.5 package here |
| **An interactive MCP client** | **NOT RUN**. The packed server was driven over stdio |

The suites' steps were run one by one, side by side, not through `verify:web` and
`verify:desktop`. The first MCP run had three tests time out at 5 s while four other jobs were
running; on a quiet machine all passed.

## Test packages

Built from `99a6fc0`, for testing only. The version is `1.1.0-dev.28`, set for this build alone so
they can't be mistaken for rc.5; the repository still says 1.0.0-rc.5.

| File | SHA-256 |
|---|---|
| `bckgrnd-msc-1.1.0-dev.28.tar.xz` | `2ced6e3b69580ff139d20f326b499fccb501260a0452825d3c7840001c62bd12` |
| `bckgrnd-msc_1.1.0-dev.28_amd64.deb` | `5d56f95ab5b9352ddac718907db23cba99239fcb6121ab1201341c70e5453f74` |

**No public copy.** The tar was sent to Chris in the session. The `.deb` goes with the temporary
container that built it. Build them again at `99a6fc0`; a rebuild may not match these checksums:

```bash
pnpm install && pnpm run build:netlify && pnpm run build
composer install && composer native:install
NATIVEPHP_APP_VERSION=1.1.0-dev.28 php artisan native:build linux x64
```

## Waiting for Chris

| Decision | Suggestion |
|---|---|
| ADR-037 to ADR-041 | Listen first, then accept |
| Project v7 and arrangement v2 | Keep |
| Presets quieter than Off | Keep; compare with the matched files or the Loudness reading |
| Deep Pump | Listen to Warehouse and Acid Line. If the bass never comes back, a shorter release is the change |
| A 1.1 release candidate | After 1.0 ships, and after the listening |

Feature freeze for 1.1: no dry stems, new automation types, live voice input, multiband, extra
limiter or new instruments. Open items are in [PARKING_LOT.md](../PARKING_LOT.md), "Found on
Night 28".
