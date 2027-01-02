# Night 39: 1.1 on one branch again

Date: 01-01-2027. No new features. Nothing tagged, published, deployed or merged into `main`. 1.0.0 isn't touched.

Two sessions had worked on 1.1 side by side. Each had made a test build called `1.1.0-dev.38`, and neither build had every fix:

| Build | Has | Lacks |
|---|---|---|
| `dev.38`, `fe5cf357ecea`, from #47 | The question before a new take replaces an unsaved one ([Night 38](NIGHT38_SPEC.md)) | The five fixes in [NIGHT35_BUGS.md](NIGHT35_BUGS.md) |
| `dev.38`, `7244c1fe7844`, from #52 | Those five | Night 38 |

Chris's choice: #47's branch, `claude/happy-davinci-ur7dja`, gets all of it. #49, #51 and #52 are merged into it in `fc506ec`. Only
the hands-on list conflicted; no code was changed for the merge.

**From here on, 1.1 work goes on #47's branch only, and a test build's number is used once.**

## Checks, on `fc506ec`

| Check | Result |
|---|---|
| Web suite / desktop suite | 24 of 24 / 33 of 33, both sessions' new checks included |
| PHPUnit, app / phone | 395 (2 skipped) / 51 |
| Rust | 478 passed, 1 ignored |
| Phone WebView, **emulated** | 56 of 56 |

## The test build, `1.1.0-dev.39`

Built from `fc506ec`. Replaces every earlier 1.1 build, both `dev.38`s included. Installed on a virtual display:

| Check | Result |
|---|---|
| Import, save, export, stems, failed save, quit, `.deb` and tar | Pass |
| 1.0.0 → dev.38 (`fe5cf357ecea`) → dev.39 → 1.0.0 → dev.39, `.deb` | No save lost |
| Nights 34, 36 and 38's cases, `.deb` | Pass |
| Ten minutes of stems, 48 kHz, `.deb` | 161 s, 508 MB idle, 664 MB at the highest |

Night 35's five fixes were checked in the suites, not in the installed app.

Installing it over the other session's `dev.38` wasn't tried; that package isn't on this machine.

## The MCP

Branch `claude/night39-mcp-1.1` in `bckgrnd-msc-mcp`, on top of its PR #23: 1.0.0's last documents, and a resync from `fc506ec`. The
shared runtime changed by one optional argument that the MCP doesn't use. Tests 145 of 145, parity 74 of 74, packed install passes.

**Not run:** listening, a real desktop or touch screen, any phone, Safari, Firefox, Windows, macOS, iOS.
