# Night 20: release candidate acceptance and hardware verification

Night of 12-10-2026. Timebox 2–3 hours. Feature freeze. **Result: `1.0.0-rc.3`, not 1.0.**
Two code fixes made rc.2: the Rise knob regression (an app bug, not a slow test) and a
desktop packaging defect that rc.1 also had. Review of the rc.2 PR found a case the Rise fix
missed (a knob turned right after Panic), fixed in rc.3 (R, below). Every software gate passes
on the rc.3 commit. The hardware gates (an installed `.deb` on a real desktop, listening, a phone) can't
run in a cloud session and are **not run**. 1.0 waits on them and on the owner. Nothing
published, deployed, tagged or distributed.

"Not run" means not run, not passed. "Blocked" names the missing machine, device or person.
Xvfb and Chromium phone emulation are never counted as hardware.

| | |
|---|---|
| Candidate (app) | `8def7515cac9` on `claude/intelligent-babbage-3cl0xt` (merged `main` `a48264e` + five code commits) |
| Candidate (MCP) | `bckgrnd-msc-mcp` `1.0.0-rc.3` on its `claude/intelligent-babbage-3cl0xt` (from MCP `main` `fe43a6f`), vendored from app `8def751` (MCP `487c846`) |
| Build id (web and desktop) | `34f3249ca778caf6c0f21074d78259481cf585c918716654b22d0a1a2806c03f` (reproduced in a fresh worktree, engine rebuilt from source) |
| Engine | `9fa823f332f46033ae9bc8cb6c424391a936a4ed46ef36b09bcc5104cff6bec6` (unchanged since rc.1; rustc 1.98.1, wasm-pack 0.15.0, wasm-opt 132) |
| Project / snapshot | v5 / v1, `project-renderer-1` |
| Release notes | [releases/1.0.0-rc.3.md](releases/1.0.0-rc.3.md); record [releases/2026-12-10-1.0.0-rc.3.json](releases/2026-12-10-1.0.0-rc.3.json); hands-on list [releases/1.0-hands-on.md](releases/1.0-hands-on.md). rc.2: [notes](releases/1.0.0-rc.2.md), [record](releases/2026-12-10-1.0.0-rc.2.json) |

## Constraints kept

- Feature freeze: no new features, effects, instruments or workspaces. The two code changes
  are a bug fix and a packaging exclusion, each with a regression test written first.
- One shared app (ADR-035): no Android/iOS app, no Swift/Kotlin/Flutter/React Native.
- Nothing published: no npm, GitHub release, tag, Netlify or container deploy, native
  package upload. No signing credentials exist or were used.
- No test weakened, skipped or retried into passing. One check that used to swallow its own
  timeout now fails loudly.
- PRs prepared for review only; not merged.

## A. Preflight and release review

| Item | Finding |
|---|---|
| Remotes | App `main` `a48264e` (PR #32 merged), MCP `main` `fe43a6f` (PR #11 merged). No open PRs in either repo before tonight |
| Merged PRs | #32 and MCP #11 merged on green CI and local suites. CodeRabbit's rate limit meant their last heads (`690382d`, MCP `1a7a3f8`) were not re-reviewed by CodeRabbit |
| Security: bridge guard | `GuardNativeBridge` fails closed: a malformed method override (`POST1`, `po st`, `P0ST`, `POST;`, `GET/`, empty, `-`, in query and body) is a 400, anything else not from the page a 403. `NativeBridgeGuardTest` and `NativeBridgeGuardBypassTest` pass in the phone suite (49/49). No open critical finding |
| Security: open item | `/_native/api/events` accepts unsigned events unless `NATIVEPHP_EVENTS_SIGNED=1` (phone only, no listeners registered). Stays open for the Pixel 5 pass; Android is preview |
| Dynamics (Night 17B) | Never started; **deferred to 1.1** (post-release backlog). Nothing partial ships |
| ADR-036 (draft) | Implemented as written: harmony is a project field (v5), its moves are pattern revisions with origin `harmony`, melody runs in the shared runtime; contract, PHPUnit, harmony and render suites cover it. Its "Tonight's MCP branch does that" is now done (MCP merged, vendoring the v5 contracts). **Recommendation: accept.** Status left as draft for Chris |
| Toolchain | Rust 1.98.1 (`engine-core/rust-toolchain.toml`), wasm-pack 0.15.0, wasm-opt 132, PHP 8.4.28 (Docker `php:8.4-cli`), Node 22.23.5, pnpm 10.26.0 |
| Hardware attached to this session | None (no computer folder, no phone) |

## B. Installed Linux package: real desktop **NOT RUN**; container and Xvfb checks pass

No desktop, OS menu, audio device or file manager is attached to this session
(`list_computer_folders` returned none). The hands-on list, with exact commands and nothing
pre-ticked, is [releases/1.0-hands-on.md](releases/1.0-hands-on.md). What could run here,
on the rc.2 packages built from `7310383`:

| Check | Where | Result |
|---|---|---|
| Package audit: manifest build `9910b320…`, commit `7310383`, not dirty, engine `9fa823f3…`; no `.pnpm-store`, `test_files`, `.git`, `node_modules`, `mobile/`, tests, docs or sources; `.env` holds only four `LOG_*` keys | unpacked package | pass (Symfony's `vendor/*/Tests/` fixture keys remain: parked) |
| `.deb` metadata: `bckgrnd-msc` `1.0.0~rc.2`, amd64, GTK/NSS deps; postinst sets the sandbox per user-namespace support and installs an AppArmor profile on Ubuntu 24+ | `dpkg-deb -I`, `-e` | pass |
| `apt install ./bckgrnd-msc_1.0.0-rc.2_amd64.deb` (the release file, byte-compared) | this container | pass: `install ok installed`, `/opt/bckgrnd-msc`, `/usr/bin` alternative, `.desktop` (Utility), hicolor icon |
| `verify-native` on the apt-installed app as a normal user: native GTK import and cancel, Save As, WAV export, edited drums and bass, Full → Drop → Cancel, failed-save close, keep-open/cancel-export quit, persistent reopen without autoplay | Xvfb | pass |
| `apt remove` then `apt install` again: the user's projects byte-identical | container | pass |
| `install-linux.sh` on the tar as a normal user, over an rc.1 install: versioned folder, launcher, `.desktop` (Audio/Music) | container | pass; the launcher resolves to the rc.2 version (build `9910b320`) |
| `verify-native` on the tar install | Xvfb | **pass 3 of 3** (one with no network: a loopback-only network namespace) |
| Remove the install, reinstall: 14 project files byte-identical, then `verify-native` again | container | pass |
| Checksums, apt through a real package manager on a desktop, menu launch, build id read on the machine, offline playback, Save As/`.bak`, moved file, v3/v4 → v5, cancel, failed save, WAV export, quit/reopen stopped, remove/reinstall **on a real desktop** | — | **NOT RUN (blocked: no desktop)** |

## C. Listening **NOT RUN**

No speakers or headphones here. No listening claim is made from headless tests. The
automated audio evidence (levels, all stems present, no clipping, determinism, app = offline
renderer = MCP byte for byte) is in F. The listening list is in
[releases/1.0-hands-on.md](releases/1.0-hands-on.md#c-listening-with-real-speakers-or-headphones).

## D. The Rise regression (0.500 vs 0.800)

**Reproduced deterministically, an app bug, fixed (`9111596`). Not a slow-machine artefact.**

`verify-ui`'s "a knob turned during the rise stays where the user put it" failed twice
before (Night 16 under load, Night 19 on a quiet machine), each time reading 0.500 right
after the user turned Cutoff to 0.800 and 0.800 at the end.

**Stale UI or DSP?** The engine was right. `engine-core/src/build.rs` marks a slot the user
writes during a running build as touched, never drives it again (each tick and at the
landing) and reports its actual value in every base. So the sound kept the user's 0.800. The
store and the screen did not: briefly 0.500, which a Save or capture in that window would have
written.

**Cause.** The Rise follower (`followBuild`, `frontend/lib/instrument.ts`) learned that a knob
was the user's only by diffing the store against the last base it showed. A base the worklet
sent *before* the turn reached it still carries the old value, and the turn waits up to a
frame in the parameter queue (`postParam`, flushed on `requestAnimationFrame`). When such a base
arrived as the Rise's first (nothing shown yet to diff against), it put the knob back until a
fresh base came.

**Reproduction (controlled delayed telemetry).** A test-only hook on `MessagePort` holds the
worklet's `buildBase` messages from the moment the pad is pressed; the test turns Cutoff to
0.800, waits for the store to hold it, then delivers the held (pre-turn) bases one at a time.

| Run | Unfixed (`a48264e`) | Fixed |
|---|---|---|
| Scratch reproduction, normal CPU | 0.500, 0.500 (3 of 3 runs) | 0.800, 0.800 (3 of 3) |
| The same, CPU throttled 6× | (not needed: deterministic) | 0.800, 0.800 |
| `verify-ui-rise` "rise late telemetry" (new) | **FAIL** 0.500, 0.500 | pass |

Other orderings did not fail: turning the knob after a base was shown, stale bases
delivered later, a stale base and the turn in one task (React renders a discrete event
synchronously), CPU throttling at 4× and 8×, and verify-ui's three-Rise sequence at 1× and 6×. That matches the
cause: only the no-base-shown-yet case (or one with no render between bases) loses the turn.

**Fix (minimal).** The engine wrapper reports each scene-vector write as a setter is called
(`onSceneWrite`, the same slots `touch` marks in the engine). While its Rise is building, the
follower keeps those values as written. The old diffing stays for anything else. Display and
store only: nothing new is sent to the engine.

**Tests.** The new "rise late telemetry" section (four checks) runs inside `verify-ui`
(`riseChecks` → `riseRequestChecks`). `verify-ui`'s own Rise check no longer swallows its wait's
timeout (`.catch(() => {})`): it now has its own check, "the store takes a knob turned during
the rise". UI checks go from 1,156 to 1,161. No assertion was loosened and nothing retries.

**Shared runtime.** Unchanged: `engine.ts` and `instrument.ts` are not in the bundle the MCP
vendors, and the engine bytes are the same. The MCP resync changed only `SOURCE.json`.

## Packaging finding: a 263 MB pnpm store in the desktop package (rc.1 too)

The first rc.2 package (`36a576d`), audited with `ls -a` this time, carried
`resources/build/app/.pnpm-store`: 263 MB of npm tarballs. pnpm puts its store inside the
project when the project sits on another filesystem than the home folder (here: the build
container). **rc.1's tar has it as well**; Night 19's audit listed the app folder without
hidden entries and missed it. It also carried flysystem's `test_files`, which include a file
shaped like an RSA private key (a public upstream fixture).

Fixed in `7310383`: `cleanup_exclude_files` now leaves out `.pnpm-store` and `*/test_files`.
`DesktopPackageExclusionsTest` (new, 15 cases) checks NativePHP's own fnmatch rule against
what must and mustn't ship. It failed on both new paths before the change. The packages
built from `36a576d` were discarded unpublished; every gate reran on `7310383`.

## E. NativePHP compatibility

| Platform | Status |
|---|---|
| Linux desktop | Built (tar, `.deb`) and driven as above. Hardware pass outstanding |
| Android (NativePHP Mobile) | **Preview.** No Pixel 5 attached; `PIXEL5_ACCEPTANCE.md` not run. Chromium Pixel 5 emulation (`verify-webview` 55/55) is a regression check, not device evidence. `NATIVEPHP_EVENTS_SIGNED=1` still to verify on the device |
| Windows, macOS | Not built, not tested, not advertised |
| iOS | Not built, not advertised |

No separate apps: the phone shell is the same shared app (ADR-035).

## F. Final coordinated gates (rc.2, `7310383`; superseded by R)

All on one commit, one suite at a time (never two at once), clean tree, PHP 8.4.28.

| Gate | Result |
|---|---|
| Rust (`cd engine-core && cargo test --release`, fmt, Clippy `-D warnings`) | **PASS**: 392 passed, 1 ignored (13 suites), rustc 1.98.1. engine-core is unchanged since rc.1 |
| PHPUnit, app | **PASS**: 346 (1 skipped: runs as root), including `DesktopPackageExclusionsTest` 15 |
| PHPUnit, phone shell | **PASS**: 49/49, including the bridge guard tests |
| TypeScript, lint | **PASS** (the same five old warnings) |
| `verify:desktop` | **PASS**: 16/16 steps; ui 1,161/1,161 (the Rise checks included) |
| `verify:web` (Netlify output) | **PASS**: 14/14 steps, dist audit included |
| Phone WebView (`mobile/tools/verify-webview.mjs`) | **PASS**: 55/55. A first run failed 38/39 because this session's PHP 8.4 Docker wrapper didn't pass `LARAVEL_STORAGE_PATH` (a save landed in `mobile/storage`); with the variable passed through, 55/55. Harness, not app |
| Hosting image (Docker, PHP 8.4, from `git archive`) | **PASS**: 22/22 on 127.0.0.1 (health, `presetsWritable: false`, read-only presets, uid 1000, bridges off with a forged token, no `.env`/`APP_KEY`, `application/wasm`, engine `9fa823f3` instantiates). Not deployed |
| Engine and build id | Engine `9fa823f3…` in `public/`, `dist/`, the packages, the hosting image and the MCP; build `9910b320…` in web and desktop, and again from a fresh worktree |
| Packaging smoke | **PASS** (B) |
| MCP resync from `7310383` | Only `SOURCE.json` changed (commit, build id): engine, contracts and runtime byte-identical |
| MCP typecheck, lint, vitest | **PASS**: 105/105 |
| MCP `verify-parity` | **PASS**: 58/58 byte-identical (app `7310383` ↔ MCP bundle, and against the previous bundle) |
| MCP `test:package` | **PASS**: packed install outside the repo, fifteen tools |
| MCP version and source | `1.0.0-rc.2` (rc.1's archive would differ only in `SOURCE.json`; a new name keeps every archive's name unique); `--check`: server `1.0.0-rc.2`, app `7310383`, build `9910b320`, 15 tools |
| Packed Claude Code workflow with one `project_path` | **PASS**: headless Claude Code with only the packed server: create (21 bars at 126 BPM, 40 s, `slots_from`: the project's scene slots, revision 7) → validate (valid, same `slots_from`) → render twice (42.005 s, identical sha256 `31f16137…`). Without `project_path`, validate reports "Warehouse's factory scenes". Checked independently: both WAVs PCM 16-bit stereo 48 kHz 42.005 s, identical; the project file unchanged |
| Checksums | `SHA256SUMS` verifies all six files; the `.deb` apt installed is byte-identical to the release one |
| No secrets or dev trees | Packages: see B. Static archive: no `.env`, PHP, source maps, `node_modules` or `vendor`. MCP archive: 180 files, no env, keys, tests, `.git` or logs. Hosting image: no `.env` or `APP_KEY` |

## R. Review of PR #33 (CodeRabbit), and rc.3

| Finding | Verified | Done |
|---|---|---|
| A write after Panic, before the cancelled Rise's last base arrives, is not recorded; the earlier write kept from the Rise overrides it (`instrument.ts`) | **Real.** Panic cancels the request in the book, so `onSceneWrite` stopped recording; the worklet posts the Rise's last base before its cancel event, and `followBuild` laid the stale `mine` value over it. The engine (no build after a cancel) took the new value: knob and project said 0.8, the sound 0.6 | New check `rise panic late write` holds every worklet message from the Panic until after a second turn: **failed 3/3 (0.800 for a turn to 0.600)** on rc.2's build. Fix `94b9353`: record writes while the request is the one closing. Passes after |
| Hands-on backup line reported "no previous data" when `cp` failed; a second backup the same day nested in the first | Real | Fresh, timestamped destination; stops on any failure |
| Hands-on expected version `1.0.0-rc.2`; dpkg reports `1.0.0~rc.2` | Real | `1.0.0~rc.3` (Debian's spelling) |
| Failed-save step needs an unsaved edit to test keeping one | Real | Edit first, then check the edit and the unsaved state survive |
| Panic stops playback, so the new listening step needs Play | Real | Added |
| The list now names rc.3 while the checklist and records named rc.2 | Real | Records, checklist and notes moved to rc.3 together |

A code change after rc.2 means a new identifier: `8def751` sets `1.0.0-rc.3`. rc.2 was never
published; its notes are marked superseded and keep its hashes.

### Gates on rc.3 (`8def751`)

Rerun for everything the change can reach, one suite at a time, clean tree, PHP 8.4.28.

| Gate | Result |
|---|---|
| Rust | **not rerun**: `engine-core` unchanged since rc.2 (PASS there). The engine rebuilt from source in a fresh worktree is byte-identical (`9fa823f3…`) |
| PHPUnit, app / phone shell | **PASS**: 346 (1 skipped) / 49 |
| `verify:desktop` | **PASS**: 16/16 steps; ui 1,164 (rc.2's 1,161 and the three new checks; none dropped) |
| `verify:web` / phone WebView | **PASS**: 14/14 / 55/55 (emulation, not device evidence) |
| Build id | `34f3249c…`, not dirty, the same in `public/`, `dist/` and a fresh worktree |
| Hosting image | **PASS**: 22/22 (`sha256:478e0e2b…`, `BCKGRND_APP_COMMIT=8def751`). Not deployed |
| Native packages | Built on the second try (the same Electron downloader assertion behind this session's proxy). A first packaging attempt from a worktree built without `build:static` (build `6d0e89f6`, no variation catalog) was stopped before any check and discarded. Audit: build `34f3249c`, engine `9fa823f3`, 20 variation files, `.env` LOG_* only, no `.pnpm-store` or `test_files`; `.deb` version `1.0.0~rc.3`, control scripts as rc.2 |
| Tar via `install-linux.sh` (over rc.2, as a normal user, Xvfb) | **PASS** 3/3: `verify-native` normal, offline (no outside network), and after remove + reinstall; 22 project files unchanged |
| `.deb` via apt (upgrade from rc.2, container, Xvfb) | **PASS**: `verify-native` on `/opt/bckgrnd-msc/bckgrnd-msc`; apt remove + install keeps projects; the installed file is the release file |
| MCP | **PASS**: resync from `8def751` (only `SOURCE.json`), typecheck, lint, vitest 105/105, parity 58/58, `test:package`; `--check` on the packed archive: 1.0.0-rc.3, `8def751`, `34f3249c`, 15 tools |
| Claude Code client, one `project_path` | **PASS**: create (21 bars, 126 BPM), validate, render ×2, all `slots_from` the project's scene slots (revision 7); renders identical (`31f16137…`, the same as rc.2: the engine didn't change); without a project, "Warehouse's factory scenes". Checked independently: PCM 16-bit stereo 48 kHz 42.005 s; project file unchanged |
| Checksums | `SHA256SUMS` verifies all six files |
| Lockfiles | unchanged since rc.2 |

## G. Signoff

| Gate | Status |
|---|---|
| Security: bridge guard and its regression tests | **PASS** |
| Security: open critical issues | **none** (`/_native/api/events` signing is a phone-preview item) |
| Data integrity: migrations v1–v4 → v5, v6 refused, save/reopen, `.bak`, failed save | **PASS** (automated and in Xvfb); `.bak` and moved file on a real desktop **NOT RUN** |
| Data integrity: Rise knob store | **PASS** (both cases fixed and regression-tested, rc.3) |
| Supported platforms: web | **PASS** (not deployed) |
| Supported platforms: Linux desktop | software **PASS**; real desktop **NOT RUN** |
| Listening | **NOT RUN** |
| Android | **NOT RUN** (preview, not a 1.0 platform) |
| Windows, macOS, iOS | not built (not 1.0 platforms) |
| MCP | **PASS** |

**Recommendation: NO-GO for 1.0.0 tonight; keep `1.0.0-rc.3` as the candidate.** Security
and data-integrity gates pass, but the brief makes GO conditional on the listening and
supported-platform gates, and the Linux desktop has never been installed on a real desktop
or heard. When Chris runs [releases/1.0-hands-on.md](releases/1.0-hands-on.md) B and C on
rc.3 and they pass, rc.3's commit can become 1.0.0 with only the version strings changed.
Publishing (merge, tag, Netlify, npm, GitHub releases) needs the owner's approval.

## Artifacts

rc.3, in this session's scratch folder (`release-1.0.0-rc.3/`), not durable and not uploaded:

```
d19823e63ef70d58fa19c6e50e840291fd7c9058da1f95c65ffd2a710b69602f  bckgrnd-msc-1.0.0-rc.3.tar.xz
7a709ba6ba877508f929ae757bb1eaf45b2d05f62de530656490e2c7bb5dc414  bckgrnd-msc_1.0.0-rc.3_amd64.deb
66aefc2aeaeb4c0341a18c2059e096d77060493ba46d688a706c51a55fcaaeae  bckgrnd-msc-static-34f3249ca778.tar.xz
1bf3352c05d33dc8b0d171ecdc40efc78ec4feba48c22de441cc7784b333a8fc  bckgrnd-msc-mcp-1.0.0-rc.3.tgz
c0e0e8ffdc87af05e97e79c5f1212f0dbc0e2c12221106594e773640e705d2c5  build-manifest.json
f03285c8695580d1c84b5ce5e232cc0aa57e4ea09e3ca33bd41c43a6c8123be8  install-linux.sh
```

Candidate tags, **not created**: `v1.0.0-rc.3` on app `8def751` and MCP `487c846`. The MCP
archive was packed at `487c846`, after its changelog entry; later MCP commits touch only
`docs/` and `SESSION_LOG.md`, which the package doesn't include.

rc.2's artifacts (from `7310383`, MCP `faba6e5`) are listed with their hashes in
[releases/1.0.0-rc.2.md](releases/1.0.0-rc.2.md). They were never published.

## Commits

| Repo | Commit | What |
|---|---|---|
| app | `9111596` | The Rise follower keeps knob writes made during a Rise; the "rise late telemetry" regression; verify-ui's wait fails loudly |
| app | `36a576d` | Desktop version `1.0.0-rc.2` |
| app | `7310383` | Desktop package excludes `.pnpm-store` and `*/test_files`; `DesktopPackageExclusionsTest` |
| app | `c51e49c`, `ff863f7` | This spec, rc.2 notes and record, the hands-on list, checklist, session log, parking lot, README |
| app | `94b9353` | Keep a knob turned after a Panic while the cancelled Rise closes; the "rise panic late write" regression (CodeRabbit, PR #33) |
| app | `8def751` | Desktop version `1.0.0-rc.3` |
| app | `0b84910`, `3018880`, docs | Hands-on list fixes from review; rc.3 notes and record; this spec, checklist, log |
| MCP | `91a98dd` | `1.0.0-rc.2`: version, skill, docs; resync from `36a576d` |
| MCP | `faba6e5` | Resync from `7310383` (`SOURCE.json` only) |
| MCP | `9ab046c`, `68a4ebd` | Release record, changelog, change summary, session log (rc.2) |
| MCP | `6519400` | `1.0.0-rc.3`; the tools table names its build (CodeRabbit, PR #12) |
| MCP | `611c74d` | Resync from `8def751` (`SOURCE.json` only) |
| MCP | `487c846`, docs | Changelog v1.0.0-rc.3; release record, change summary, session log |
