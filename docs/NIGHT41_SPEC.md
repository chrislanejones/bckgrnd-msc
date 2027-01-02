# Night 41: a new take while an arrangement is open

Date: 01-02-2027. 1.1 only. Nothing tagged, published, deployed or merged into `main`. 1.0.0 isn't touched.

Chris's choice, from what Night 38 left. (Asked for as "Night 40"; the release rehearsal took that number first.)

| Case | Before | Now |
|---|---|---|
| A new take, with an arrangement open | Couldn't be arranged without opening a file or reloading | **Take**, then **Arrange this take**. It replaces the open one |
| Done with an arrangement | No way to close it | **Close**, beside Save and Open |
| Either, with unsaved work | | The app asks first, as Open does. Cancel keeps everything |
| The arrangement is playing when it's closed or replaced | With Open, the music went on and its playhead moved over the new one | The music stops |
| Closed, and the take it came from is in no file | | The app asks about the take again, before a new one and on quit |
| A take arranged while it's still being recorded | Counted as kept, though more could follow | Still asked about |

The drawer's own ✕ was named "Close the arrangement". It only hides the drawer, so it's now "Close the drawer".

Below 1180px, Save, Open and Close are icons with the same names, so the row and its status line fit. On a phone the second row lost
its separators: seven 44px buttons fit at 360px. At 320px the tools take three rows, as before.

The code is in `frontend/ui/ArrangementDrawer.tsx`, `frontend/lib/instrument.ts` and `frontend/styles.css`. The engine, the contracts
and the shared runtime are unchanged, so the MCP needs nothing.

## Checks, on `898aed0`

| Check | Result |
|---|---|
| The web and desktop suites and the checks beside them, run one by one | 38 of 38. New checks for every row above except the take still being recorded |
| PHPUnit, app / phone | 395 (2 skipped) / 51 |
| Phone WebView, **emulated** | 56 of 56 |

Rust wasn't run: the engine didn't change.

## The test build, `1.1.0-dev.40`

Built from `898aed0`. Replaces `dev.39`. Installed on a virtual display:

| Check | Result |
|---|---|
| Replacing and closing an arrangement, playing and stopped, then quitting, `.deb` | Pass |
| Import, save, export, stems, failed save, quit, `.deb` | Pass |
| An edit just before a track switch; a hand edit after a sweep, `.deb` | Pass |
| 1.0.0 → dev.40 → 1.0.0 → dev.40, `.deb` | No save lost. With Night 34's 1.0.0, not the one to be released |
| The tar | The same app files as the `.deb`. Not started |

The upgrade check first failed on a profile other tests had used: the Take events panel was remembered as open and lay over the
**Side** tab the script clicks. On a clean profile all four steps pass.

Installing it over `dev.39` wasn't tried; that package isn't on this machine.

**Not run:** listening, a real desktop or touch screen, any phone, Safari, Firefox, Windows, macOS, iOS.
