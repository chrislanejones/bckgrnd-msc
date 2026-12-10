# Night 19: version 1.0 release candidate and final polish

Night of 12-09-2026. Timebox 3–4 hours. Features frozen. **Result: release candidate
`1.0.0-rc.1`, not 1.0.** The software gates pass. The hardware gates (a listening pass,
an OS-menu install, a physical phone) can't run in a cloud session, and 1.0 waits on
them and on the owner. Nothing published, deployed or tagged.

"Not run" means not run, not passed. "Blocked" names the missing machine, device or person.

| | |
|---|---|
| Candidate (app) | `08329d3a9c3c` on `claude/intelligent-babbage-3cl0xt` (from `main` `f78532c`) |
| Candidate (MCP) | `bckgrnd-msc-mcp` `1.0.0-rc.1` on its `claude/intelligent-babbage-3cl0xt` (from MCP `main` `ea4f95c`), bundle from app `08329d3` |
| Build id (web and desktop) | `404d8746774113643a3ddd81871909d592d361740cf4fac489685d3f3e0aa7d5` |
| Engine | `9fa823f332f46033ae9bc8cb6c424391a936a4ed46ef36b09bcc5104cff6bec6` (rustc 1.98.1, wasm-pack 0.15.0, wasm-opt 132) |
| Project / snapshot | v5 / v1, `project-renderer-1` |
| Release notes | [releases/1.0.0-rc.1.md](releases/1.0.0-rc.1.md); record [releases/2026-12-09-1.0.0-rc.1.json](releases/2026-12-09-1.0.0-rc.1.json) |

## Constraints kept

- One shared app (ADR-035): no new effects, instruments, workspaces or architecture; no
  Swift/Kotlin/Flutter/React Native. Tonight's app changes are wording, one wrong label,
  and packaging exclusions.
- Nothing published: no npm, no GitHub release, no Netlify or container deploy, no tag
  pushed, no native package uploaded. No signing credentials exist in the repo or were used.
- No test weakened or skipped.

## Environment (cloud container)

| Need | What was used |
|---|---|
| PHP 8.4 | `php:8.4-cli` (8.4.28) in Docker through a `php` shim; the host has 8.3 |
| Engine toolchain | Rust 1.98.1 from `engine-core/rust-toolchain.toml`, wasm-pack 0.15.0, binaryen 132 (npm) |
| Browser checks | `/opt/pw-browsers/chromium` (`PLAYWRIGHT_CHROMIUM`) |
| NativePHP build | A scratch image (`php:8.4-cli` + Node 24 + pnpm 10.26 + zip + Composer + fpm deps), in a separate worktree with a `--no-dev` vendor from the same `composer.lock`. Not committed |
| Hosting image | The repo's `Dockerfile` from `git archive`, with the Night 17 local-only patches (proxy CA, apt over HTTPS, host-installed `vendor/`) |
| Desktop session | Xvfb (no window manager), a throwaway non-root user, no audio device |
| MCP client | Claude Code 2.1.341, headless (`claude -p`, one-off `--mcp-config`) |

## A. Release audit

**Remotes.** App `main` `f78532c` (PR #31), MCP `main` `ea4f95c` (MCP PR #10); no open
PRs in either. Branches with commits not on `main`:

| Branch | What | Tonight |
|---|---|---|
| `claude/modest-planck-s94dej` (2 commits, 12-09) | **Night 18's only work:** pin the engine toolchain (`rust-toolchain.toml`, `build-engine.mjs` refuses other wasm-opt/wasm-pack/rustc and prints the hash, Cargo home mapped); don't ship a vendor package's `.git` | Reviewed and **merged into the candidate** (`d0d6cf5`). Verified below: two machines give the same engine bytes |
| `ccr-19b2d875-gdlrlf`, `claude/cool-pascal-bl8imi`, `claude/tender-sagan-stmwjt` | Night 13 docs, Night 14 MCP-resync docs, a Rise WIP (11-23) | Old, superseded by later merges; left alone (deleting is the owner's call) |
| MCP `night10/mcp-v5` | An old sync | Superseded; left alone |

**Night 17B and Night 18 were never completed.** There is no NIGHT17B_SPEC or
NIGHT18_SPEC in either repo. Night 18 left only the two commits above, and no installed
build.

**Dynamics: deferred, explicitly.** The engine has no compressor, ducking or dynamics
stage (only the existing master limiter and saturator); no branch holds one. Nothing
partial ships, so there's no bypass parity to prove. Post-release backlog, with the
other items the brief names.

**Security.** The bridge guard fix is on `main` with its regression tests:
`mobile/tests/Feature/NativeBridgeGuardBypassTest.php` (8 tests) and
`NativeBridgeGuardTest.php` (4), part of the phone suite's 49/49 tonight. No critical
finding is open. One non-critical one is: `/_native/api/events` accepts unsigned events
until `NATIVEPHP_EVENTS_SIGNED=1` is set and checked on a phone (no listener acts on
them; phone only).

**Schema.** Project v5 / snapshot v1 everywhere: TS (`PROJECT_VERSION`), PHP
(`ContractTest`, `ProjectFilesTest`), `check-contract` (58 checks), `verify-projects`
(v3/v1 → v5, recovery), MCP (`readable_project_versions` 1–5; `bckgrnd_render_project`
read a stored v3 file as v5 through a real client).

## B. Final polish (`b1b3480`)

From a screenshot pass at 375 px and 1440 px (fresh profile, no errors in the console):

| Was | Now |
|---|---|
| The Projects dialog's footer said **"project v3"** | It shows `PROJECT_VERSION` (5) |
| The empty timeline repeated the take drawer's "No take yet: press Rec, then perform." directly under it (phone) | Next to **Start an empty arrangement** it says what an arrangement is and the two ways to make one |
| Export notices ended in a frame count (`· 3072000 frames`) | The WAV's duration (`· 1:04 WAV`) |
| "Storage unavailable: <error>" | Says what still works (playing, Download project file) |
| "Recovery write failed: <error>" | Says how to keep the work |

Already in place and checked, so left alone: export progress and Cancel (`verify:web`
"export cancellation"), project recovery (`verify-projects`), transport status, the
diagnostics page. Desktop package version `1.0.0-rc.1`.

## C. NativePHP desktop

**Built, installed and driven: yes, in Xvfb. Installed from an OS menu and heard: no.**

`php artisan native:build linux x64` at `08329d3`:

| Artifact | SHA-256 | Bytes |
|---|---|---|
| `bckgrnd-msc-1.0.0-rc.1.tar.xz` | `1dad6661c7f686fec174c52f928fbd1061b798c4d8f3178bbcdd13ca8afd3c7b` | 150,359,296 |
| `bckgrnd-msc_1.0.0-rc.1_amd64.deb` | `8136af9353c69ecf7aea82b07ba676d263b291c2d5cae1b7ae573408facd1840` | 182,186,824 |

**Package audit.** The packaged manifest reads commit `08329d3`, not dirty, build
`404d8746…` (the web build's), engine `9fa823f3…`. No `.git`, no tests, docs, sources or
`node_modules`. The packaged `.env` holds only four `LOG_*` settings. The `*.key` files
inside are upstream Symfony/Flysystem test fixtures under `vendor/*/Tests/`.

**Finding F1, fixed (`08329d3`).** The first package carried `mobile/` (the phone shell)
and `AGENTS.md`, `CLAUDE.md`, `Dockerfile`, `docker/`, `render.yaml`,
`eslint.config.js`. On a developer machine `mobile/` also holds its own `vendor/` and
the Android build tree, which would have shipped inside the desktop app.
`cleanup_exclude_files` now lists them; the rebuilt package has none.

**Installed checks** (a throwaway non-root user, `install-linux.sh`, Xvfb, no window
manager, no audio device):

| Check | Result |
|---|---|
| `install-linux.sh` on the tar: versioned folder, `~/.local/bin` launcher, `.desktop` entry (name, icon, categories) | pass |
| `tools/verify-native.mjs` on the installed app: native GTK import and cancel, Save As, WAV export and its file permissions, edited drums and bass, Full → Drop → Cancel, failed-save close, keep-open/cancel-export quit, persistent reopen without autoplay, renderer sandboxed (`window.require` undefined) | **pass, 3 of 3 runs** |
| The same with no network (a network namespace with loopback only) | pass |
| Remove the install (versions, launcher, menu entry), reinstall: project files byte-identical, then `verify-native` again | pass |
| The release fixture is a v3 project: imported and migrated in the installed app | pass (inside `verify-native`) |
| Launch from an OS application menu; `.deb` through apt | **Blocked:** no desktop session or package manager install here |
| `.bak` on Save, the moved-file warning | Not run installed (PHPUnit `ProjectFilesTest` covers them in PHP) |
| Arrangement playback in the installed app | Not run installed (the same shared code passes in `verify:desktop`) |
| Hearing it: playback, WAV, sleep/resume, device changes | **Blocked:** no audio hardware |

**Windows, macOS:** not built; no machine. **Phone (Pixel 5):** not run; no device, no
`adb`. Chromium phone emulation passes (`verify:web`, `verify-ui` phone checks) and is
not device evidence. Mobile stays **preview**.

## D. Web and PHP hosting

**Netlify production output** (`build:engine`, `build`, `build:static` at `08329d3`,
clean tree): `verify:web` **14/14 steps**, dist audit 38 checks (assets, WASM,
AudioWorklet, manifest hashes, no PHP/env/vendor/source maps, desktop and web share the
frontend), the static browser checks (library, audio, projects, save/reopen, export and
its cancellation, chords). Archive `bckgrnd-msc-static-404d87467741.tar.xz`, SHA-256
`07923ec1ec8ed1b04869390ed75fa1e877ee32b8b2bb123e304063b5d06ae50a`. **Not deployed.**
The live site couldn't be checked from here (this session's network doesn't allow it).

**PHP 8.4 Docker image** (`sha256:3593c054045706c5c8998dfbfb3c33fa6096e9e7cb0f01841306c658dd92446c`
at `08329d3`), built from `git archive` and run on `127.0.0.1` only (not deployed):
**22/22 checks**. They cover health and `presetsWritable: false`, read-only
presets (POST 403, DELETE 403/404), a non-root process (uid 1000), the desktop and phone
bridges off (404 with a forged token too), static assets, the worklet,
`application/wasm`, and that the served engine instantiates. No `.env` or `APP_KEY` is in
the image or logs, and `BCKGRND_APP_COMMIT` is set. Local writable presets are covered by PHPUnit
(`PresetApiTest`; the phone's `ShellTest` pins `presetsWritable: true`).
**Reproducibility, verified:** the engine built inside the image (`/usr/local/cargo`,
another machine) is byte-identical to the host build, `9fa823f3…`.

## E. MCP companion

| Gate | Result |
|---|---|
| Resync from app `08329d3` (`--expect-commit`) | `SOURCE.json` commit `08329d3`, `dirty: false`, build `404d8746…`; engine `9fa823f3…`; only the engine bytes and `SOURCE.json` changed |
| typecheck, lint | pass |
| vitest | **105/105** (includes four cancellation tests: render, project, mix, MCP cancel after progress) |
| `verify-parity` | **58/58 byte-identical** against the app and against the previous bundle: twenty tracks at 44.1 and 48 kHz, five project fixtures, eight arrangement renders. The toolchain change moved no audio |
| `test:package` | pass: packed install outside the repo, fifteen tools, saved-project validate/render/narration, arrangement create/validate/edit/render, skill, WASM render, mastered ffmpeg mix |
| Package contents | 180 files, 579,807 bytes: `dist`, `vendor` (engine, library, contracts, shared runtime, fixtures), the skill, README, LICENSE. No env, keys, tests, `.git` or logs |
| A real MCP client (Claude Code, headless, the packed `1.0.0-rc.1` installed outside the repo) | **pass**: check_setup (`1.0.0-rc.1`, v5, arrangement capabilities on); create (rain, 40 s → 14 bars at 84 BPM, podcast shape); validate; inspect; edit (insert Full at bar 13); render twice; render a stored-v3 project |
| Checked independently of the client's report | Both renders `e591217a…`, identical (and identical on the earlier `b1b3480` pack); 16-bit stereo PCM, 48 kHz, 42.0027 s = 14 bars + 2 s tail; the arrangement JSON round-trips; 8 s project WAV |
| Versions | MCP `1.0.0-rc.1` (was `0.4.0-rc.2`, never published) with app `1.0.0-rc.1`; changelog, README, tools table, Getting Started and the skill updated; [MCP Release-1.0.md](https://github.com/chrislanejones/bckgrnd-msc-mcp/blob/claude/intelligent-babbage-3cl0xt/docs/Release-1.0.md) |
| Skill: render a project arrangement with its `project_path` (the last parked CodeRabbit item) | fixed on the MCP branch |

## F. Final acceptance

| Gate | Result |
|---|---|
| Critical security issues resolved and regression-tested | **pass** (guard tests in the phone suite, 49/49) |
| Rust | **pass**: 392 passed, 1 ignored (13 suites), fmt and Clippy `-D warnings` clean, rustc 1.98.1 |
| PHP | **pass**: root 331 (1 skipped: root user), phone 49/49, PHP 8.4.28 |
| TypeScript and UI | **pass**: `verify:desktop` 16/16 steps on `b1b3480` (the commit after it changes only the desktop package's exclusion list; PHPUnit and `verify:web` reran on `08329d3`) (ui 1,156, editor 76, audio 33, scenes 175, recording 128, arrangement 138, arrangement render 46, harmony 535, harmony render 30, chords 44, contract 58, projects); `verify:web` 14/14 |
| Old projects migrate and reopen without data loss | **pass** (v1/v3 → v5 in `verify-projects`, `check-contract`, PHPUnit; v3 in the installed app and through the MCP) |
| Arrangement scene-slot patterns render correctly | **pass** (`check:arrangement-render` lanes; parity's eight arrangement renders) |
| Dynamics bypass preserves old renders | **n/a: dynamics deferred**; renders unchanged anyway (parity against the previous bundle) |
| Live/offline/MCP audio | **pass, automated**: `verify-audio` 33, offline renderer = app = MCP byte-identical |
| No audio-thread allocation regressions | **pass**: `engine-core/tests/no_alloc.rs` in the Rust run |
| Listening pass at comparable loudness | **Blocked: no audio hardware.** Not done |
| Installed NativePHP target tested | **partial**: installed and driven in Xvfb (3/3, offline, reinstall); not from an OS menu, not heard |
| Web production candidate tested | **pass** (not deployed) |
| Docker and mobile status recorded honestly | **yes**: Docker 22/22 locally; mobile preview, no device |
| MCP packed package and parity | **pass** |
| Release notes, checksums, rollback | **ready**: [releases/1.0.0-rc.1.md](releases/1.0.0-rc.1.md) |

**Decision: no-go for 1.0.0; go for 1.0.0-rc.1 as the candidate.** The listening pass
and an OS-menu install are part of the brief's acceptance and haven't happened. Web,
desktop (Linux) and MCP are ready to promote once they do. Mobile is preview.
Windows/macOS/iOS are deferred.

## G. Artifacts

In this session's scratch folder (`release-1.0.0-rc.1/`), not durable and not uploaded.
`SHA256SUMS` there:

```
1dad6661c7f686fec174c52f928fbd1061b798c4d8f3178bbcdd13ca8afd3c7b  bckgrnd-msc-1.0.0-rc.1.tar.xz
8136af9353c69ecf7aea82b07ba676d263b291c2d5cae1b7ae573408facd1840  bckgrnd-msc_1.0.0-rc.1_amd64.deb
07923ec1ec8ed1b04869390ed75fa1e877ee32b8b2bb123e304063b5d06ae50a  bckgrnd-msc-static-404d87467741.tar.xz
85f620f8917de49dcf0941bf75add672bda54fec4811ab4f623bc669733f0791  bckgrnd-msc-mcp-1.0.0-rc.1.tgz
225dfd72431f24215fb77b21e77ac8a5e7c0c18ac0f6221daea39a94eed6a12d  build-manifest.json
f03285c8695580d1c84b5ce5e232cc0aa57e4ea09e3ca33bd41c43a6c8123be8  install-linux.sh
```

The engine and frontend bytes rebuild identically from the commit with the pinned
toolchain. The packages embed build timestamps, so rebuilding them on the laptop
gives new package hashes with the same build id and engine. Candidate tags, **not
created**: `v1.0.0-rc.1` on app `08329d3`, the commit these artifacts were built from, and
`v1.0.0-rc.1` on the MCP release commit.

**rc.1 is not the merged head.** The PR's review fixes came after `08329d3`. One is app code:
Save and Delete no longer say storage failed when only the project list failed to load.
So `main` after the merge holds a newer app than rc.1. The 1.0 gates below run on that
merged `main`, and its build id, recorded when you build it, replaces `404d87467741` for 1.0.
Only to reproduce rc.1 itself, check out `08329d3a9c3c` instead (buildId includes the commit).

On the laptop, to finish the gates:

```bash
git fetch origin && git checkout origin/main   # what 1.0 would ship; 08329d3a9c3c reproduces rc.1
rm -rf public/library/variations          # ignored and never pruned: a stale file changes the build id
wasm-opt --version && rustc --version     # 132; rust-toolchain.toml picks 1.98.1
pnpm install && pnpm run build:netlify    # engine sha256 must print 9fa823f3…
pnpm run build                            # again, now the variation catalog exists; record this build id
composer install && composer native:install && php artisan native:build linux x64
sudo apt install ./nativephp/electron/dist/bckgrnd-msc_1.0.0-rc.1_amd64.deb
```

Then the RELEASE_CHECKLIST Night 19 hands-on list: menu launch, listening, `.bak` and
the moved-file warning, an arrangement played and exported, sleep/resume, remove +
reinstall.
