# Night 35: the 1.0 fixes in 1.1, and a review of 1.1

Date: 12-31-2026. No new features. Nothing tagged, published, deployed or merged into `main`. 1.0.0 isn't touched.

## The 1.0 fixes

1.1 had the same bugs Night 34 fixed in 1.0.0. The 1.0 branch (`76f53e3`) is merged into this one, so 1.1 now also:

| Case | What 1.1 does now |
|---|---|
| Edits that can get no recovery copy | Says so, and asks before another project is opened over them |
| A saved copy opened while newer unsaved work exists | Asks first, and the next edits get a recovery copy |
| One damaged project file | Is named, and the other projects are still listed |
| An arrangement that isn't saved as a file | Is asked about on quit, on reload, and before another file replaces it |

The fifth fix, room for a 30-minute export in one request, isn't needed here. 1.1 sends exports to the desktop's PHP in 8 MB
pieces, so its request limit stays at 128 MB. A test holds the two together.

`frontend/lib/projects.ts` conflicted. Both sides are kept: a sweep still isn't an edit while an arrangement plays, and
revisions still go above any unsaved copy.

## The review

Read: stem export and its files on disk, automation (sweeps), loudness, the compressor and sidechain, saving, and the engine code
behind them. No new bug that loses work was found.

| Looked at | Result |
|---|---|
| A click during a sweep could mark the project unsaved | Not reproduced: 27 clicks, each right after a sweep value |
| Random edits, undo, Save and playback, compared with the stored project | 12 rounds, nothing lost, every undo exact |
| Unsaved work, then an arrangement with a sweep over the older saved copy | The unsaved copy stays until there is a real change |
| The web suite's new save checks | **They never ran** on the static site. They do now, and the old 1.1 build fails them |
| The desktop stem check | Its stand-in for the project list was the old format. Fixed, 42 of 42 |

Small things that were left are in [PARKING_LOT.md](../PARKING_LOT.md), "Left from the Night 35 review".

## Checks

| Check | On | Result |
|---|---|---|
| Web suite | `4c784b2` | 24 of 24 |
| Desktop suite | `4c784b2` | 32 of 33. The one failure was the stem check's own stand-in; fixed in `1542e97` and run again alone: 42 of 42 |
| PHPUnit, app / phone | the test build | 395 (2 skipped) / 51 |
| Rust | `4c784b2` | 478 passed, 1 ignored |
| Phone WebView, **emulated** | `4c784b2` | 56 of 56 |
| Save checks, stem checks (47), types | the test build | Pass |

After `4c784b2` only tests and documents changed on this branch. The MCP needs no resync: the shared runtime, engine and
contracts are the same bytes.

## The test build, `1.1.0-dev.35`

This branch at `1542e97` with PR #49 (`91d446d`). They were merged on the build machine only, so the commit in its build
manifest (`03883ce`) isn't on GitHub. It replaces `1.1.0-dev.33`. Installed, on a virtual display:

| Check | Result |
|---|---|
| 1.0.0 → dev.33 → dev.35 → 1.0.0 → dev.35 | No save lost. 1.0.0 refuses the 1.1 project, keeps it, and says why |
| Import, save, export, stems, failed save, quit | Pass |
| A damaged project file; quitting with an unsaved arrangement | Named, untouched; asks, and Cancel stays |
| Ten minutes of stems, 48 kHz | Save dialog after 212 s. All of the app's processes: 507 MB idle, 679 MB at the highest. The browser's copy went 0.4 s after the dialog opened |

**Not run:** listening, a real desktop or touch screen, any phone, Safari, Firefox, Windows, macOS, iOS. The tar wasn't installed
this time, only the `.deb`.

## Next

- PR #49 now conflicts with this branch in `SESSION_LOG.md` only. Keep both entries.
- Chris: 1.0.0 first ([1.0-hands-on.md](releases/1.0-hands-on.md)), then [1.1-hands-on.md](releases/1.1-hands-on.md) with this build.
