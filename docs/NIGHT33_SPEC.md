# Night 33: a new 1.1 test build

Date: 12-31-2026. No new features. Nothing tagged, published, deployed or merged.

`1.1.0-dev.33` is built from `91d446d`, the head of PR #49 (stem export waits on disk), which sits on PR #47. So it
has the matrix, the Night 29 fixes, the Night 31 fixes and the smaller stem export. The engine is Night 30's,
`f198af93`. The list to test it with: [1.1-hands-on.md](releases/1.1-hands-on.md).

## PR #49 in the installed app

Its own record lists the installed desktop app as not run. Read through, then run here, installed, on a virtual
display. Nothing had to change.

| Check | Result |
|---|---|
| Ten minutes of stems, 48 kHz | Save dialog after about 190 s |
| Memory, all of the app's processes | About 505 MB idle, 656 and 679 MB at the highest (two runs) |
| The browser's copy | Gone 0.3 s after the Save dialog opens, not before it. 1.5 GB takes a moment to delete |
| App killed while exporting | After a relaunch, a leftover older than half an hour goes and a recent one stays, as designed |
| Save, then unzip | Pass, in `verify-native` |

The clean-up needs the app to come back at the same local address. It did (`127.0.0.1:8100`). If another program holds
that port, the app takes the next one, and a leftover waits until it is back on 8100.

## Checks on `91d446d`

| Check | Result |
|---|---|
| `verify:desktop` / `verify:web` | 33 of 33 / 24 of 24 |
| PHPUnit, app / phone | 393 (2 skipped) / 51 |
| Rust | 478 passed, 1 ignored |
| Phone WebView, **emulated** | 56 of 56 |
| `.deb` and tar, installed on a virtual display | Pass: import, save, export, stems, failed save, quit |
| 1.0.0 → 1.1 → 1.0.0 → 1.1, installed | No save lost. 1.0.0 refuses the 1.1 project, keeps it, and says why |
| `1.1.0-dev.30` → `dev.33` | Installs as an upgrade |
| MCP PR #20 against this build | Every vendored file identical; only the commit and build ID would change |

**Not run:** listening, a real desktop or touch screen, any phone, Safari, Firefox, Windows, macOS, iOS.

## Notes

- The web build ID (`32ed46057f85`) differs from the desktop's (`de9f6465c3fc`) on purpose since Night 29: the web one
  also counts the variation files only the static site reads. The code is the same.
- `SESSION_LOG.md` has no entry for tonight yet. PR #49 adds one at the same place, so this one goes in after #49 merges.
