# Night 36: the last save gaps in 1.1

Date: 12-31-2026. No new features. Nothing tagged, published, deployed or merged into `main`.

The reviews left two known ways to lose work. Looking into them found two more. Each was reproduced on `1.1.0-dev.35` first.

| Case | Before | Now |
|---|---|---|
| An edit less than 0.4 s before another track is picked | Gone | A recovery copy is written as the track goes |
| An edit during an auto or continuous mix, at any time | Gone at the handover: nothing is autosaved during a mix | The same |
| The loaded track picked again | It resets, and the reset replaced the recovery copy | The copy stays, and the track starts "As written" |
| A recorded take that isn't in a file | Quit without a word | Asked about on quit and reload, until it is exported |

If the copy can't be written, the app says so. The code is in `frontend/lib/projects.ts`; `instrument.ts` now counts track loads,
because loading a track twice gives the same object and looked like an edit.

**1.0.0 loses work in the first three cases too**, reproduced on `9c69dd4`. It isn't changed here: a fix means new packages, and
that is Chris's call.

## Checks

Run on the test build's own code, this branch with PR #49.

| Check | Result |
|---|---|
| Web suite / desktop suite | 24 of 24 / 33 of 33 |
| PHPUnit, app / phone | 395 (2 skipped) / 51 |
| Rust | 478 passed, 1 ignored |
| Phone WebView, **emulated** | 56 of 56 |
| New checks for the four cases, in both suites | Pass, and fail on `1.1.0-dev.35` |

The engine, contracts and shared runtime are the same bytes, so the MCP needs no resync.

## The test build, `1.1.0-dev.36`

This branch at `2be594e` with PR #49 (`3e38a2c`), merged on the build machine only. It replaces `1.1.0-dev.35`. Installed from the
`.deb`, on a virtual display:

| Check | Result |
|---|---|
| The four cases above, then quit and open again | Pass: three copies in Projects to recover |
| 1.0.0 → dev.35 → dev.36 → 1.0.0 → dev.36 | No save lost |
| Import, save, export, stems, failed save, damaged file, unsaved arrangement | Pass |
| Ten minutes of stems, 48 kHz | 158 s, 510 MB idle, 684 MB at the highest |

**Not run:** listening, a real desktop or touch screen, any phone, Safari, Firefox, Windows, macOS, iOS, the tar installed.

## Left

In [PARKING_LOT.md](../PARKING_LOT.md), "Left from the Night 36 work".
