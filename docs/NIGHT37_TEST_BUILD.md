# Night 37: 1.1 brought up to date

Date: 12-31-2026, finished 01-01-2027. No new features. Nothing tagged, published, deployed or merged into `main`. 1.0.0 isn't
touched.

1.1's fixes were on two branches, and each test build lacked some of them: `dev.36` has none of the five in
[NIGHT35_BUGS.md](NIGHT35_BUGS.md), and `dev.37` has none of the four in [NIGHT36_SPEC.md](NIGHT36_SPEC.md). `dev.37` was made an hour
before this record and is withdrawn. Both sets are now in one branch, `claude/night37-test-build` (PR #52).

## The test build, `1.1.0-dev.38`

Built from `bf244c0`, which is on GitHub. The list to test it with: [1.1-hands-on.md](releases/1.1-hands-on.md).

| Check, on the installed `.deb` and a virtual display | Result |
|---|---|
| Build `7244c1fe7844`, engine `f198af93`, commit clean | Pass |
| Import, save, export, stems, failed save, quit | Pass |
| An edit just before switching tracks, then Recover (Night 36) | Pass |
| A control put back by hand after a sweep, saved, and opened after a restart (Night 35) | Pass |
| 1.0.0 → dev.38 → 1.0.0 → dev.38 | No save lost. 1.0.0 refuses the 1.1 project, keeps it, and says why |
| The tar | The app files are identical to the `.deb`'s. Not started |

| Check, on `bf244c0` | Result |
|---|---|
| App, web and desktop checks | 38 of 38 |
| PHPUnit, app / phone | 395 (2 skipped) / 51 |
| Phone WebView, **emulated** | 56 of 56 |

1.0.0 was built again from `9c69dd4` for the upgrade check, and its build ID came out as in its release notes
(`b644ba037b66`).

## The MCP

`claude/night37-mcp-1.1` in `bckgrnd-msc-mcp` (PR #23 there, `376f3ed`) has 1.0.0 and its Night 36 fixes merged into 1.1, and is
resynced from `c49fd7b`. Tests 145 of 145, parity with the app 74 of 74. The stem export got two of the fixes as well, which
1.0 has no use for. At `bf244c0` the engine, contracts, library and the shared
code that runs are the same bytes. One type declaration differs (`recording.d.ts`, which the MCP doesn't use), so a resync can wait.

## Building where a GitHub token is set

With `GH_TOKEN` or `GITHUB_TOKEN` in the environment, `native:build` makes both packages and then stops with "Cannot read
properties of null (reading 'channel')": the packager looks for a GitHub release to prepare. Unset them first.

**Not run:** listening, a real desktop or touch screen, any phone, Safari, Firefox, Windows, macOS, iOS, Rust (the engine is unchanged).

## Left

1.0.0 has Night 36's save fixes since [its own Night 37](NIGHT37_SPEC.md). Night 35's three small bugs are still in it: a false
recovery warning, an emoji cut in half in a project name, and a long file name losing its ending on a phone. Chris decided (01-01-2027) that they wait for 1.1,
which has the fixes, so 1.0.0 isn't rebuilt for them.
