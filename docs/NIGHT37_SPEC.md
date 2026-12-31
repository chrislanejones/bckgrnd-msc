# Night 37: 1.1 brought up to date

Date: 12-31-2026. No new features. Nothing tagged, published, deployed or merged into `main`. 1.0.0 isn't touched.

## The test build, `1.1.0-dev.37`

Built from `c49fd7b`, the head of PR #51, so its commit is on GitHub. It is `1.1.0-dev.35` plus the five fixes in
[NIGHT35_BUGS.md](NIGHT35_BUGS.md), and replaces it: dev.35 can leave a hand edit out of a save. The list to test it
with: [1.1-hands-on.md](releases/1.1-hands-on.md).

| Check | Result |
|---|---|
| Installed `.deb`: build `0161926fbfcf`, engine `f198af93`, commit clean | Pass |
| Installed `.deb` on a virtual display: import, save, export, stems, failed save, quit | Pass |
| 1.0.0 → dev.37 → 1.0.0 → dev.37, installed | No save lost. 1.0.0 refuses the 1.1 project, keeps it, and says why |
| The tar | The app files are identical to the installed `.deb`'s. Not started |

1.0.0 was built again from `9c69dd4` for the upgrade check, and its build ID came out as in its release notes
(`b644ba037b66`).

The full app and web suites last ran on `77a7fd9`. The frontend, engine, contracts and phone code are the same bytes
since; the save, desktop stem, arrangement, type and PHPUnit checks were run again on `c49fd7b`.

## The MCP

`claude/night37-mcp-1.1` in `bckgrnd-msc-mcp` (`376f3ed`) has 1.0.0 and its Night 36 fixes merged into 1.1, and is
resynced from `c49fd7b`: only the commit and build ID changed. Tests 145 of 145, parity with the app 74 of 74.
The stem export got two of the fixes as well, which 1.0 has no use for.

## Building where a GitHub token is set

With `GH_TOKEN` or `GITHUB_TOKEN` in the environment, `native:build` makes both packages and then stops with "Cannot read
properties of null (reading 'channel')": the packager looks for a GitHub release to prepare. Unset them first.

**Not run:** listening, a real desktop or touch screen, any phone, Safari, Firefox, Windows, macOS, iOS. The five fixes
were checked in the web build of the same code, not one by one in the installed app.
