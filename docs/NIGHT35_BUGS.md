# Night 35: five more bugs in 1.1

Date: 12-31-2026. **Nothing is tagged, published, deployed or merged, and there is no test build of this.**
Branch `claude/night35-review-1.1`, on top of the stem memory work. App code: `77a7fd9`.
The other Night 35 record, with 1.0's fixes and the `1.1.0-dev.35` test build, is [NIGHT35_SPEC.md](NIGHT35_SPEC.md).
**That test build has none of the five fixes below.**
Same engine, project format and arrangement format, and none of the files the MCP shares changed, so the MCP
needs no resync.

## 1.0's fixes

Night 34's five fixes were merged into 1.1 here and on the 1.1 branch at the same time; the two are now one. One is met differently: 1.0 raised its upload limit so a 30-minute
export fits, while 1.1 already sends exports to PHP in 8 MB pieces, so its limits stay. The test for the longest
export now measures 1.1's way.

## Found and fixed in 1.1

Two reviewers read the code 1.1 adds. They found nothing else in stem export, the uploads, cancelling and quitting,
arrangement editing, the sweep engine, the compressor and sidechain, or loudness.

| What happened | Now | In 1.0 too? |
|---|---|---|
| While an arrangement played, a control put back by hand exactly where a finished sweep had left it wasn't seen as an edit. Save said Saved without it | It is an edit | No: 1.0 has no sweeps |
| Undoing any edit made after a sweep also took the sweep back, in the sound too | Undo takes back that edit; one more Undo takes back the sweep | No |
| Opening an older revision that holds the same music as the unsaved work gave a false "no recovery copy" warning | It continues at that work's revision | **Yes** |
| A project name cut at 80 characters could end in half an emoji, which PHP refuses to save | The half is dropped | **Yes** |
| On the phone, a long name in wide characters lost its `.zip` or `.wav` | The name is shortened, the ending kept | **Yes**, the same line |

The first three and the phone one were reproduced on the old code first. The emoji one comes from reading the code;
its new check passes, but was not run against the old build.

1.0.0 was not changed. The three bugs it shares are small, and whether they are worth another 1.0 build is Chris's call.

**Left alone:** choosing another track in the middle of a sweep can leave an effect knob showing a value one
sixteenth-note old. The next touch of the knob corrects it. It is in the parking lot.

## Checks

| Check | Result |
|---|---|
| App, web and desktop pages | 32 of 33 at `77a7fd9`, then the last after a fix to the check (below) |
| Arrangement and mix matrix, every size | Pass |
| PHPUnit | 395, 2 skipped |
| Phone PHPUnit / WebView, **emulated** | 51 / 56 of 56 |

The one failure was the desktop stem export check: it faked PHP's old answer to "list the projects", which 1.0's fix
had changed. The check now fakes the new one. The app didn't change.

The file check needs a UTF-8 locale (`LANG=C.UTF-8`): without one Chromium can't pick a file whose folder has an accent.

**Not run:** listening, a packaged desktop app, a real phone, Windows, macOS, iOS, Safari, Firefox, and the Rust
tests (the engine didn't change).
