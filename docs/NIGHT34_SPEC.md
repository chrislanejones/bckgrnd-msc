# Night 34: a close review of 1.0.0

**Replaced on Night 37:** the packages below must not be released. Its long-export fix wasn't enough
either. See [NIGHT37_SPEC.md](NIGHT37_SPEC.md).

Date: 12-31-2026. **Nothing is tagged, published, deployed or merged.** Chris chose to have what 1.0.0 ships reviewed
before spending time testing it. The review found real bugs, so 1.0.0 is rebuilt. **The Night 32 packages (`05e4e88`)
are replaced and must not be released.**

- App 1.0.0: `9c69dd4`, build `b644ba037b66`. Same engine (`9fa823f3`), project format and arrangement format.
- MCP 1.0.0: paired with that build; only its records changed.
- [Release notes](releases/1.0.0.md), [runbook](releases/1.0-runbook.md), [hands-on list](releases/1.0-hands-on.md).

## Found and fixed

Each was reproduced on the Night 32 build first.

| What happened | Now |
|---|---|
| Two windows on one project: the second one's changes got no recovery copy, nothing said so, and opening another project dropped them | It says so, and asks before opening another project |
| Opening a saved copy over newer unsaved work, then editing: the edits had no recovery copy until their revision passed the old work's | They start above it. **Previous** and imports ask first too, as **Open** did |
| An unsaved arrangement was dropped by quitting, reloading or opening a file | All three ask |
| One damaged file in the projects folder stopped every project from listing or opening (desktop and phone) | The rest work, and Projects names the file. It is never replaced or deleted |
| On the desktop, an export over 128 MB (about 11 minutes at 48 kHz) failed after the whole render | The longest export, 30 minutes and 346 MB, works |

## Checks

| Check | Result |
|---|---|
| `verify:web` | 14 of 14 |
| `verify:desktop` | 15 of 16, then the last one after a fix to the check (below). PHPUnit: 355, 1 skipped |
| Rust | 392 passed, 1 ignored |
| Phone PHPUnit / WebView, **emulated** | 49 / 55 of 55 |
| `.deb` and tar, installed and driven on a virtual display | Pass, including a damaged file and the arrangement question |
| Installed `.deb`: a real 945-bar arrangement rendered and saved | 346,027,244 bytes, header correct. The render took four minutes on this busy machine; PHP peaked at 704 MB |
| rc.5 → 1.0.0 → removed and reinstalled → rc.5 | Projects unchanged |
| 1.1 (`1.1.0-dev.30`) → 1.0.0 → 1.1 | 1.0.0 refuses the 1.1 save, keeps it, and 1.1 opens it again |
| MCP: every resync gate | 105 tests; 58 of 58 renders byte-identical to the app's; packed install passes |

The desktop run's one failure was the arrangement walk-through: it opens a file over unsaved changes and didn't expect
the new question. It now answers it and checks that it was asked. That part was rerun on its own (131 of 131), not the
whole UI check. New checks for every fix are in `tools/verify-projects.mjs` and `ProjectFilesTest`.

**Not run:** listening, a real desktop, Pixel 5, Windows, macOS, iOS, the Docker image (no Docker here), and every
runbook step that signs in somewhere.

## For 1.1

The 1.1 branches have the same bugs, except the export limit: they already
send an export in parts. They get these fixes when `main` merges
into them after the release. That merge now has small conflicts; the runbook says how to settle them. The `1.1.0-dev.33`
test build doesn't have the fixes.

What was found and left is in [PARKING_LOT.md](../PARKING_LOT.md), "Left from the Night 34 review".
