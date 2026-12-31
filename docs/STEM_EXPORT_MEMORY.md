# Stem export: on disk, not in memory

Date: 12-31-2026. Version 1.1. Nothing tagged, published, deployed or merged. The engine, contracts and
file formats are unchanged, and the ZIP is the same to the byte.

## Before and after

Chromium on Linux, every browser process counted, the app idle and then at its highest while exporting.
One run each, `node tools/measure-export-memory.mjs`:

| Set | ZIP | Before | After | Time |
|---|---|---|---|---|
| 3 min, 44.1 kHz | 411 MB | 377 to 875 MB | 384 to 471 MB | 40 s, both |
| **10 min, 48 kHz** | **1,488 MB** | **381 to 1,995 MB** | **386 to 447 MB** | 140 s and 144 s |

Night 28 measured 2.5 GB for the longer one; this machine varies. Memory no longer grows with length.

## How

The browser kept every chunk of audio in memory, although the page had let go of it. Now the export worker
writes each stem to the browser's private storage for this app (the origin private file system), and the ZIP
refers to those files. They are read from disk as the file is saved. `frontend/lib/scratch.ts`.

| Question | Answer |
|---|---|
| Which shells? | All of them, through the same code |
| A browser without that storage, or without the quota? | The set waits in memory, as before |
| When does the copy go? | Desktop: once PHP has its own, about 0.3 seconds after the Save dialog opens. Browser and phone: half an hour after the download starts, because a download never says it is done |
| Cancelled or failed? | At once |
| The page closed or crashed? | The next time the app opens or exports, once half an hour old. Never another open window's |
| Disk space? | The apps ask for room for two copies before rendering. Desktop never needs three |
| Disk full part-way? | "There was no room to keep the finished file", and nothing is left. Tried on a real 250 MB disk |

The desktop app and the phone now ask for twice the space before a render starts, so a nearly full disk is
refused sooner than it was.

## Checks

| Check | Result |
|---|---|
| Web, desktop and shared checks, in Chromium | 35 of 35 |
| Stem export, web and desktop pages | All pass. New: files on disk, cancel, a closed page's leftovers, another window's export left alone, the same bytes out of memory when the disk can’t be used, and when a set renders twice |
| PHPUnit, app / phone | 393 (2 skipped) / 51 |
| Phone WebView, **emulated** | 56 of 56 |

Rust and the MCP were not rerun: nothing they use changed.

**Not run:** a real phone, an installed desktop app, Safari, Firefox, Windows, macOS, iOS, listening. The
Pixel 5's memory was the reason for this work, and it is still untested.

## Left

- A long arrangement exported as **one WAV** still waits in memory, about 12 MB a minute.
- The Night 30 test package doesn't have this.
