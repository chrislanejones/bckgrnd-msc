# Mobile Night 4: hardware acceptance and integration

12-05-2026, from 10:53 PM (12-04). Branch `claude/funny-heisenberg-pa7ojs`, started from
Mobile Night 3's `7273d8b` (`claude/clever-franklin-9sjuqd`), which is main `43ff4ae`
plus Night 14's export ported onto main's player.

**No phone was attached.** The session ran in a cloud container with no computer
connected, so nothing here was heard, touched or timed on a device. Phase C is a
written checklist, [PIXEL5_ACCEPTANCE.md](PIXEL5_ACCEPTANCE.md), and every hardware
row in it is still open.

## Phase A: one integration candidate

| Branch | Head | Against main | Verdict |
|---|---|---|---|
| Mobile Night 3, `claude/clever-franklin-9sjuqd` | `7273d8b` | main + 7 commits, nothing behind | **Base for this branch**: Night 14's export on main's `arrange.rs` player (ADR-033) |
| PR #19, `claude/cool-pascal-bl8imi` | `6f81942` | 12 commits ahead, 20 behind, base `6c5577f` | **Superseded.** Its Night 10–12 reached main as #12–#16. Its Night 13 (`arrangement.rs`, end modes) lost to #18 (`arrange.rs`, ADR-030); its Night 14 is ported in Night 3 |
| PR #17, `ccr-19b2d875-gdlrlf` | `81ea715` | 6 commits ahead, 20 behind | **Superseded.** It's PR #19's first six commits (the same Night 13) |

Checked tonight, file by file, rather than taken from Night 3's notes:

- Every PR #17/#19 change to shared engine files (`build.rs`, `fills.rs`,
  `scheduler.rs`, `lib.rs`) serves their own player: refusals while arranging (reason
  12), `arrangement_build`, `place_fill`, `finish_fill`, events 71–74. None of it is an
  independent fix that main lacks.
- Their UI (an arrangement transport in the drawer, `verify-ui-playback.mjs`, its
  telemetry wait) is for their player; main's drawer has its own Play/Stop and playhead.
- Not carried, on purpose, as before: `engine-core/examples/render_hashes.rs` and the
  live-against-offline comparison (main's player has no stop end mode to compare to).
  Renders are covered by `render_tests.rs`, `tools/check-arrangement-render.mjs` (the
  same bytes twice, cues against the live compiler) and the MCP's parity script.
- Features of PR #17's player that main's doesn't have: loop playback, end modes, lanes
  during playback, live commands refused while arranging. Parked as features, not merge
  debt (PARKING_LOT.md).

Recommendation: merge this branch's PR, then close #17 and #19 as superseded, with a
pointer to it. Nothing was merged from them.

## Phase B: the build

Toolchain built in the container (php.net, the ondrej PPA and GitHub release downloads
are blocked here; see MOBILE_BUILD.md, "Building in a locked-down container"):
PHP 8.4.28 with GD, SDK 36, build-tools 36.0.0, NDK 27.0.12077973, CMake 3.22.1,
JDK 21.0.13, rustc 1.97.0, wasm-pack 0.15.1, wasm-bindgen-cli 0.2.129, wasm-opt 133.

See the session log's gate table for the APK's checksum, size and source commit.

**The engine hash moved with the toolchain, not the source.** Night 3's wasm was
`7e2d6780…f931fa`; tonight's, from the same `engine-core` source, is `5764e4de…69d9cf`.
wasm-opt 133 and rustc 1.97 aren't byte-reproducible against Night 3's tools. Renders
are: the MCP's parity script found 48/48 WAVs byte-identical between this build and
the MCP's bundle.

**Where the APK's 110 MB goes** (debug build, arm64-v8a only):

| Part | In the APK |
|---|---|
| Dex (Compose, Kotlin, NativePHP; debug, no R8) | 82.7 MB |
| `assets/laravel_bundle.zip` (the app, PHP vendor, public/) | 13.8 MB (15.2 raw) |
| `lib/arm64-v8a` (PHP, the bridge) | 11.5 MB (35.1 raw) |
| Resources, other | 2.5 MB |

Of the bundle, dev packages are about 20 MB raw: `fakerphp/faker` 10.1 MB, `phpunit`
4.4 MB, `psy/psysh` 1.9 MB, plus sebastian/* and a `.phpunit.result.cache`. NativePHP
packages whatever `vendor/` holds. A release build with R8 and a `--no-dev` vendor is
where the size goes; neither was changed tonight (parking lot).

## Phase D: fixes

| Item | What changed | Proof |
|---|---|---|
| Arrange toolbar clips Snap at 393 px | Below 900 px the tools are two rows: compose (Play, Scene, Fill, Snap) and edit (Duplicate, Delete, Undo, Redo, Save, Open). Snap is one native picker; Save and Open keep their names for screen readers and show their icons; the keyboard-shortcut help goes (no keyboard). On desktop, Snap moved beside Scene and Fill (it sets where they insert); otherwise unchanged | 393 and 360 px: two 44 px rows, nothing past the edge (it was a 799 px strip in a 349 px row, Snap at 461 px). New checks in `verify-ui-arrangement.mjs` (375 and 360 touch) and `verify-webview.mjs` |
| Web phone transport: "01/16" over the events toggle | The bar count moves to the top row's right end, beside the wordmark. The phone app's own transport is unchanged (`data-shell`) | 412, 393, 375 and 360 px: no overlap, no overflow. The count now shows below 380 px too, where it was hidden |
| (found tonight) Part chips under the events toggle at 320 px | Below 380 px the chips show initials (I G B D); the names stay for screen readers | `verify-ui-drawer.mjs` now checks the chips and the count for overflow, at 412 and 393 as well. The old box test couldn't see either |
| `DocumentPicker.Save` takes any source path | `GuardNativeBridge`: the page can't call bridge functions; PHP calls them in process after confining paths. Plugins stay pinned | `NativeBridgeGuardTest` (4); WebView check 55/55; ADR-032 amendment |
| Diagnostics opens by default | `NATIVEPHP_START_URL=/`; **App diagnostics** at the foot of Projects | WebView check. `/diagnostics` still works as a start URL for a test build |
| APK size | Measured (above); not changed | |
| Icon 512 px | `mobile/resources/icons/icon-ios-1024.png`: 1024 px, opaque, full-bleed, rendered from `public/favicon.svg` | Not used by a build yet |

Not done, as the brief said: continuous background audio, lock-screen controls, a
redesign.

## Phase E: gates and parity

In the session log. Two pre-existing failures were investigated:

- **Root-UID `ProjectFilesTest`**: root ignores the 0500 folder the test relies on, so
  the write succeeded and nothing was tested. The test now checks its premise and
  skips with the reason under root; it runs and passes, assertions unchanged, as a
  normal user (`nobody`).
- **`verify-projects.mjs` stopping at line 272** (Mobile Night 2): didn't reproduce.
  The whole script passed on this branch, in the desktop suite. No cause was found, so
  it isn't called fixed.

**MCP parity.** `bckgrnd-msc-mcp` main `5c2aded` vendors app commit `860011d`, a PR #19
commit, so its engine carries PR #19's player. The contracts are byte-identical to
this branch's, and project renders match (48/48 byte-identical WAVs). But the engine's
arrangement API differs: the MCP's has `arrangement_active`, `_lanes`, `_pass`,
`_position`, `_set_loop`, `_stop`; this branch has `arrangement_playing` and
`arrangement_step`. The MCP calls none of them today. It only feature-detects
`arrangement_end_offset`, which both have. **Before Night 15's arrangement tools, resync
the MCP from this branch's merge commit** (`pnpm run resync <app> --expect-commit
<sha>`), or the tools will be built on the superseded player.
