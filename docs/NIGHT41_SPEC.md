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
