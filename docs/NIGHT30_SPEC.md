# Night 30: release readiness

Date: 12-30-2026. No new features. Nothing tagged, published, deployed or merged.

**Neither version is ready to ship: nobody has listened, and no real desktop or phone has been used.** No
computer or phone was connected to this session. What could be done without them is done.

| | Commit |
|---|---|
| 1.0 candidate | rc.5, `148f81a`. Rebuilt here from source: the same build id (`a4a7e986b074`) and engine (`9fa823f3`) as the release note |
| 1.1 test build | `208afc6`: PR #47 (matrix) and PR #48 (first kick of exports) together. Build `d2ba7aa9558b`, engine `f198af93` |
| MCP | `97cca49` (PR #20) matches it: only the commit and build id would change |

## PR #47 and PR #48 work together

They had only been tested apart. The code merges cleanly; only the logs conflicted. On both together:

| Check | Result |
|---|---|
| Rust | 478 passed, 1 ignored |
| PHPUnit, app / phone | 393 (2 skipped) / 51 |
| Shared checks and offline renders | Pass |
| Web 9 of 9, desktop 11 of 11, in Chromium | Pass, the matrix suite included (140) |
| Phone WebView, **emulated** | 56 of 56 |
| `.deb` installed, on a virtual display | Pass: import, save, export, stems, failed save, quit |

## Upgrade and rollback, on installed apps

Not run before, because no session had an rc.5 package. Both `.deb` files were installed with apt over each
other, under one ordinary user, on a virtual display (Ubuntu 24.04):

| Step | What happened |
|---|---|
| rc.5: save a project twice | Saved as version 5 |
| Upgrade to 1.1 | Starting changes no saved file. The project opens as version 7 with the same music, stopped |
| 1.1: pick a sidechain cell, save | Saved. The rc.5 save stays below it as Previous |
| Go back to rc.5 | Open is refused with a reason. **Previous** opens the rc.5 work |
| rc.5: edit that and Save | Refused, and it says why. The edit is kept as a recovery copy. Both saves are unchanged on disk |
| Upgrade to 1.1 again | It asks before leaving the recovery copy, then opens with the sidechain as set |

Quitting left nothing running after each step. The check is `tools/verify-upgrade.mjs`.

rc.5 lists the 1.1 project with an ordinary Open button, and explains only once it is pressed. That is
safe, and rc.5 is frozen, so it stays.

## Still open

| Item | 1.0 | 1.1 |
|---|---|---|
| Listening | **NOT RUN** | **NOT RUN** |
| A real Linux desktop | **NOT RUN** | **NOT RUN** |
| Pixel 5 | Preview, not part of 1.0 | **NOT RUN** |
| Windows, macOS, iOS | Not part of 1.0 | **NOT RUN** |
| Stems in a music program | – | **NOT RUN** |
| Stem export memory, 2.5 GB at its highest | – | **Not fixed** |
| ADR-037 to ADR-041 | – | Waiting for Chris |

## In this order

1. **1.0:** sections B2 (or B) and C of [1.0-hands-on.md](releases/1.0-hands-on.md) on rc.5. If they pass, 1.0 can go.
2. **1.1:** [1.1-hands-on.md](releases/1.1-hands-on.md), about 40 minutes without the phone.
3. Accept or change the ADRs, then merge. PR #48 with MCP PR #20, and PR #47, into Night 28's branches; those into `main` after 1.0.
4. Cut a 1.1 release candidate.
