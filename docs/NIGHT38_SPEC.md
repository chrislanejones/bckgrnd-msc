# Night 38: recorded takes, and the small leftovers in 1.1

Date: 01-01-2027. No new features. Nothing tagged, published, deployed or merged into `main`. 1.0.0 isn't touched.

Chris's choice: fix the small things the last nights left. Two of the four were already fixed in 1.1 and only the note was old: the
arrangement export's "start settings this app doesn't know" message (Night 27), and the desktop suite leaving its PHP server running.
Both are still in 1.0.0, where they do no harm.

| Case | Before | Now |
|---|---|---|
| Record pressed again while the last take is in no file | The last take was replaced without a word | The app asks. The track keeps playing behind the question |
| A take made into an arrangement, and that saved as a file | Still asked about on quit | Not asked about |
| A take made into an arrangement that isn't saved | Two questions on quit once it was edited | One, about the arrangement |
| Such an arrangement left unchanged, the take cleared, then quit | Both gone without a word | The arrangement counts as unsaved from the start |

An arrangement can't always keep a take as it was performed (a Rise canceled halfway is left out, for example) and says so in its
notes. Then the take is still asked about itself. Pressing Clear doesn't ask: it is what the button says.

The code is in `frontend/lib/instrument.ts`, `arrangement.ts`, `recording.ts` and `frontend/ui/RecordToggle.tsx`.

## Checks

Run on the test build's own code, this branch with PR #49.

| Check | Result |
|---|---|
| Web suite / desktop suite | 24 of 24 / 33 of 33 |
| PHPUnit, app / phone | 395 (2 skipped) / 51 |
| Rust | 478 passed, 1 ignored |
| Phone WebView, **emulated** | 56 of 56 |
| New checks for the cases above, in both suites | Pass, and fail on `1.1.0-dev.36` |

The engine and contracts are the same bytes. The shared runtime isn't (`arrangement.ts` is in it), so 1.1's MCP needs a resync before
1.1 is released. What the MCP does with it doesn't change.

## The test build, `1.1.0-dev.38`

This branch at `aebd267` with PR #49 (`3e38a2c`), merged on the build machine only. It replaces `1.1.0-dev.36`. Installed on a
virtual display:

| Check | Result |
|---|---|
| The cases above, `.deb` | Pass. The track is still playing after the question |
| 1.0.0 → dev.36 → dev.38 → 1.0.0 → dev.38, `.deb` | No save lost |
| Import, save, export, stems, failed save, quit, `.deb` and tar | Pass. The `.deb` run timed out once beside the other suites, and passed alone |
| Damaged file, unsaved arrangement, track switches and mixes, `.deb` | Pass |
| Ten minutes of stems, 48 kHz, `.deb` | 157 s, 509 MB idle, 713 MB at the highest |

**Not run:** listening, a real desktop or touch screen, any phone, Safari, Firefox, Windows, macOS, iOS.

## Left

In [PARKING_LOT.md](../PARKING_LOT.md), "Left from the Night 38 work".
