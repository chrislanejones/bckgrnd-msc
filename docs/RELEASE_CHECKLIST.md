# Night 6 release checklist

Candidate evidence is in [NIGHT6_PROTOCOL.md](NIGHT6_PROTOCOL.md) and the
[final artifact record](releases/2026-11-06-linux-rc1.json). A check is complete
only for the named artifact/environment. Historical passes and pushes are not
release evidence.

- [x] Protect baseline commits, branch/remotes, lockfiles and unrelated MCP files.
- [x] Preserve November 5 layout and expanded Cancel behavior.
- [x] Browser edit/save/reopen without autoplay/export; failed save, recovery,
  old import and excluded variation preview.
- [x] Static build has independent assets/persistence and no accidental API calls.
- [x] Unified project undo, coalesced velocity keys, resolved pattern visuals.
- [x] Targeted audio correctness tests and optimized engine build.
- [x] NativePHP v2 provider, compatible PHP/Node, identity, persistent adapter.
- [x] Installed Linux tar: native dialogs, file cancellation, failed close save,
  export keep-open/cancel-and-quit, persistent stopped reopen.
- [x] Installed app starts with checkout hidden and restricted network requests.
- [x] Browser/native/MCP edited and silent fixtures produce matching events/frames/WAV.
- [x] MCP packed clean installation: ten tools, contracts/assets, project rendering,
  narration, preset backup migration and missing dependency errors.
- [x] Freeze clean source commit, rebuild native/static/MCP, record final hashes.
- [x] Recheck the final distributable after all packaging transformations.
- [ ] Installed app, after a rebuild: Save As, edit, Save. The chosen file updates and a `.bak` appears. Then move the file, Save again, and read the warning.
  11-13-2026: Chris reports Save As and Save work, but the installed app is RC1 (11-06),
  built before the save fixes. Recheck on rc.2.
- [x] Execute saved-project validation/render/narration from this actual T3 client.
  11-07-2026, MCP 0.4.0-rc.1-d47ee15-deps: validate valid with no warnings, an 8 s
  render in 583 ms, narration mix at -17.7 LUFS.
- [x] Human listening on the installed Linux app, including solo/held effects.
  11-13-2026: Chris, hands-on, installed RC1: pass.
- [x] Physical sleep/resume and output-device changes.
  11-13-2026: Chris, hands-on, installed RC1: pass.
- [x] Actual minimization (WSL ignored the automated request).
  11-13-2026: Chris, hands-on, installed RC1: pass.
- [x] Verify the intended production deployment identity and cached/fresh clients.
- [x] Record final rollback locations and source/artifact evidence in the handoff.

Unsigned Linux candidate only. `.deb` package-manager installation, Windows,
macOS and real iOS/Android devices are untested until separate evidence exists.
No automatic updater is enabled. No release may infer those platforms from WSL
signal measurements or responsive browser checks.

## Night 6G — final acceptance (rc.2)

Cloud half done 11-13-2026; laptop runbook in
[sessions/2026-11-13-night6g.md](sessions/2026-11-13-night6g.md). Desktop runtime changed
(file permissions/symlink fix, UI), so the desktop is rebuilt as `0.6.0-rc.2`. The musical
bundle (engine, library, contracts, shared renderer) did not change.

Section 1 — architecture
- [x] Netlify build needs no Composer install, no NativePHP, PHP CLI at build time only
  (verified with no `vendor/`, PHP 8.3).
- [x] Static bundle cannot select the native store; zero `/api/native` calls even with a token.
- [x] `check:dist`: dist assets, manifest hashes, and desktop↔web parity of engine, worklet,
  contracts, shared renderer, project/snapshot versions and track library.
- [x] Separate `verify:web` (7/7 pass in cloud) and `verify:desktop` commands.
- [x] `verify:desktop` and Rust gates on the laptop with the RC toolchain; engine hash = RC1.
  11-13-2026: verify:desktop 9/9, Rust 259, PHPUnit 247; engine `6ed97035573c` = RC1.

Section 2 — desktop (laptop)
- [ ] Installed rc.2: Save As, edit, Save; file updates, `.bak` appears, mode not 0600.
  11-15-2026: `verify-native` on rc.2 passes Save As; the new project file is `-rw-r--r--`.
  `.bak` and the moved-file warning are still Chris's hands-on check.
  11-13-2026: Chris reported pass on the installed RC1; rc.2 not built yet, so not rc.2 evidence.
- [ ] Move the file, Save: warning names the missing file; quit asks; recovery available.
  11-13-2026: Chris reported pass on the installed RC1; rc.2 not built yet, so not rc.2 evidence.
- [ ] Human listening: eight stems, solo/mute, Echo Throw, Filter Hold, scenes, fills, drops,
  start/stop clicks, stereo, kick/bass, exported WAV vs live.
  11-13-2026: Chris reported pass on the installed RC1; rc.2 not built yet, so not rc.2 evidence.
- [ ] Sleep/resume, output-device change, headphones unplug/replug, minimize/restore,
  close while exporting; nothing stuck.
  11-13-2026: Chris reported pass on the installed RC1; rc.2 not built yet, so not rc.2 evidence.
- [ ] `.deb` through the package manager: menu launch, identity/icon, storage, audio, export,
  remove + reinstall keeps projects.
  11-13-2026: Chris reported pass on the installed RC1; rc.2 not built yet, so not rc.2 evidence.

Section 3 — release (laptop)
- [ ] Netlify preview from the rc.2 `dist/`, fresh and cached; promote only after Section 2.
  11-13-2026: preview `6af6c83ce8d6948f50e91aa2` (build `e479e3e1ae63`) passes 12/12 fresh.
  Cached reload runs after promotion.
- [x] MCP through T3 against rc.2 projects; hashes match.
  11-13-2026: all workflows pass; installed rc.2 ↔ browser ↔ MCP WAVs byte-identical. 55/57 vendored
  files identical; the 2 shared-renderer files differ only by ADR-018's unused callback.
- [ ] rc.2 release record, hashes, deploy ID, Codeberg/GitHub sync, integration PR, rollback.
  11-13-2026: record drafted with hashes and rollback; production deploy ID and sync follow promotion.

## Night 6I — rc.3 (11-15-2026)

rc.2's installed run found exported WAVs written 0600. rc.3 (`19c93c5`) fixes that and
nothing else at runtime; the musical bundle is unchanged (engine = RC1). Section 2 above
now applies to rc.3.

- [x] WAV export gets ordinary permissions; an existing file keeps its own; the store stays
  0600. PHPUnit 248 (new regression test).
- [x] `verify-native` closes the app after a pass or a failure, and asserts the Save As file
  and WAV permissions. Red on rc.2 (`600` vs `644`, exits in 13 s, no app left); green on
  rc.3 three runs in a row, no app left.
- [x] `verify:web` 7/7, `verify:desktop` 9/9, Rust 259, fmt and Clippy clean; engine
  `6ed97035573c` = RC1; web and desktop build `073a8e825fb4`.
- [x] Package audit: same 7,636 paths as rc.2; only the two fixed PHP files, the version,
  the build stamp and Composer's commit reference differ.
- [x] Installed rc.3 (tar) ↔ browser ↔ MCP: byte-identical WAVs (`verify-render-parity`).
- [x] Preview `6af9d459f084f3cad0d32243`: verify-static 12/12, verify-projects pass, fonts load.
- [x] MCP through T3: rc.3 Save As project validates (schema 3, no warnings) and renders.
- [ ] Chris: `.deb` via apt, `.bak` and moved-file warning, listening pass, remove + reinstall.
- [x] Promote the preview, reload the cached profile, record the production deploy ID.
  Production `6afa88d474abbd321c4f629a` (build `073a8e825fb4`) passes 13/13; the profile cached
  on `2ae6c399f35f` ran the rc.3 `app.js`. Rollback: publish `6af6b434aa3215de71a06c18`.

## Night 15B — MCP arrangements, release lockdown (12-07-2026)

App `claude/busy-brown-c1zyyb` (`61e07b9` and the docs commit after it); MCP
`claude/busy-brown-c1zyyb` (`1d00a96`), synced from app `159bacd`, engine `f52ef12c…`.
Details: [NIGHT15B_SPEC.md](NIGHT15B_SPEC.md). Nothing published or deployed.

- [x] PR #22 integrated; one arrangement player (main's); ADR numbers unique (034 hosting,
  035 shared app).
- [x] MCP vendor = app `159bacd`; contracts unchanged; 48 project renders byte-identical
  to the previous bundle.
- [x] Five arrangement tools; vitest 102/102; packed install with fifteen tools.
- [x] Arrangement renders byte-identical between app and MCP (8/8), and the app's Export of
  an MCP-made arrangement byte-identical to the MCP's render (3/3).
- [x] Project formats: `verify-projects` pass (v1/v3 → v4).
- [x] Static build: `check:dist`, `verify-static` 12/12, web UI suites.
- [x] ADR-035 accepted.
- [x] Rust: `cargo test --release` 386 passed.
- [ ] PHPUnit, `verify:desktop` (1,156 UI checks) on this branch. Blocked in the
  cloud container (no Composer); laptop.
- [ ] Hosting: Docker image builds; `/up` health; presets read-only; bridge routes disabled;
  static assets and WASM served by the container. Blocked (no Debian mirror, no Composer).
- [ ] An interactive MCP client runs create → render.
- [ ] Listening pass on the three representative compositions.
- [ ] Device evidence (Nights 17–18).

## Night 16 — chord editing and melodic controls (12-08-2026)

App `claude/modest-planck-s94dej`, stacked on PR #24. MCP branch stacked on MCP PR #6.
Details: [NIGHT16_SPEC.md](NIGHT16_SPEC.md). Nothing published or deployed.

- [x] Project v5 (`harmony`), migration v4 → v5 version-only; TS and PHP agree on every
  fixture (`check-contract`), PHPUnit on PHP 8.4.28.
- [x] Original harmony renders byte-identical to before; a changed harmony renders the
  same bytes every time in the project and arrangement renderers; Restore gives the
  original bytes (`check-harmony-render`).
- [x] Chord editor and melodic controls in the browser: `verify-ui-harmony` 44/44, phone
  layout emulated at 375 px.
- [x] Engine unchanged; `cargo test --release` 386 passed.
- [ ] Listening pass: each preset on a few tracks, and generated bass and lead melodies.
- [ ] The chord editor on a phone and in the installed desktop app (Nights 17–18).
- [ ] An interactive MCP client renders a v5 project.
- [ ] Fix the bridge-guard finding on PR #24 before it merges.


## Night 17 — integration, security and release consolidation (12-09-2026)

App candidate `claude/intelligent-babbage-3cl0xt` (#24 + #26 + #27 + Night 17). MCP
candidate: MCP PR #7 `f7cf8781` (on #6), unchanged; no resync needed. Details:
[NIGHT17_SPEC.md](NIGHT17_SPEC.md). Nothing merged, closed, published or deployed.

- [x] Bridge guard (CodeRabbit Critical on #24) fixed fail-closed: `84a457e`, `340a353`.
  8 regression tests on NativePHP's `FakeBridge`; mobile PHPUnit 49/49 on PHP 8.4.28;
  independent review, 6,930 requests through `BridgeDispatcher`, 0 bridge calls.
- [x] `presetsWritable` on the phone's health check (#27) merged into the candidate;
  `ShellTest` pins `true` for the phone. The root health check reads the same config.
- [x] One platform adapter (`frontend/lib/platform.ts`) for storage, file access and export;
  behaviour unchanged. `verify:desktop` 16/16 steps (`ui` 1,156/1,156, editor 76,
  audio 33, projects incl. v1/v3 → v5 and recovery, chords 44).
- [x] Rust 386 passed; PHPUnit root 331 (1 skipped, root user) on PHP 8.4.28.
- [x] MCP: typecheck, lint, vitest 105/105, `test:package`; `verify-parity` against the app
  candidate 58/58 byte-identical, and against the hosting image's engine 58/58.
- [x] `verify:web` 14/14 steps (PHP 8.4 `build:static`, no library drift).
- [x] v1–v4 migrate to v5 and v6 is refused (`check-contract`, `ContractTest`,
  `ProjectFilesTest`, `verify-projects`).
- [x] Hosting image built from the commit and run locally (not deployed): health,
  `presetsWritable: false`, presets read-only (POST 403, DELETE 403/404), static assets,
  worklet, `application/wasm`, desktop and phone bridges off, uid 1000, no `.env` or
  `APP_KEY` in the image or logs. The image from `78569cf` **served an engine that
  doesn't load** (binaryen 108); fixed in `14a6640`, whose image passes 23/23 and loads
  the engine in Chromium.
- [x] Responsive pass at 375/393/412 px, landscape and 1440 px in both shells (emulation):
  no overflow, keyboard focus, no page errors. Mixer faders 35 px wide (pre-existing, parked).
- [ ] Before the next Netlify `dist/`: `wasm-opt --version` on the laptop (132 known good).
- [x] Owner approved, 12-09-2026: app #28 merged (`c31627cb`); MCP #6 (`d6556f28`) and #7
  (`db3e33ac`) merged; #26, #19 and MCP #4 closed; #25 and #17 closed by the owner;
  #24, #27 and #22 marked merged by GitHub.
- [ ] Owner: ADR-036 (draft) accepted or changed.
- [ ] Installed NativePHP Desktop: build, install, menu launch, offline playback, v5
  save/reopen, older migrations, Save As, `.bak`, moved-file warning, arrangement
  playback, WAV export, close/cancel, remove/reinstall. **Not done tonight** (see spec D).
- [ ] Pixel 5 with `PIXEL5_ACCEPTANCE.md`. **Blocked**: no device attached to this session.
- [ ] Listening: original and edited harmony, transitions, arrangement, WAV, on hardware.
  **Blocked**: no audio hardware in the cloud session.
- [ ] Interactive Claude Code/Codex MCP client: create, validate, edit, render.
- [ ] Set `NATIVEPHP_EVENTS_SIGNED=1` in the phone build (parking lot) and check on device.

## Night 19 — 1.0 release candidate (12-09-2026)

Candidate `1.0.0-rc.1`: app `08329d3` (main `f78532c` + Night 18's toolchain pins + Night
19), MCP `1.0.0-rc.1` vendored from it. Build `404d87467741`, engine `9fa823f3…`.
Details: [NIGHT19_SPEC.md](NIGHT19_SPEC.md); notes, checksums and rollback:
[releases/1.0.0-rc.1.md](releases/1.0.0-rc.1.md). Nothing published, deployed or tagged.

- [x] Audit: Night 18 was two commits (toolchain pins), merged into the candidate; Night 17B
  dynamics never started, **deferred** (nothing partial ships). No open PRs.
- [x] Bridge guard regression tests on `main` (phone suite 49/49). No open critical finding.
- [x] Rust 392 passed (1 ignored), fmt and Clippy clean, rustc 1.98.1; engine reproduces
  byte for byte on a second machine (the hosting image).
- [x] PHPUnit root 331 (1 skipped, root), phone 49/49, PHP 8.4.28.
- [x] `verify:desktop` 16/16 steps (ui 1,156/1,156) on `b1b3480`; `verify:web` 14/14 on `08329d3`.
- [x] v1–v4 projects migrate to v5 without loss; v6 refused (contract, PHPUnit, `verify-projects`,
  the installed app, the MCP).
- [x] Arrangement scene-slot lanes render (`check:arrangement-render`, MCP parity).
- [x] App ↔ MCP renders byte-identical, 58/58; unchanged from the previous bundle.
- [x] Polish: the Projects footer showed "project v3"; export, storage and recovery notices;
  the empty timeline.
- [x] Desktop package no longer ships `mobile/` or repo-only files (`08329d3`).
- [x] Linux tar and `.deb` built (`native:build linux x64`); the tar installed with
  `install-linux.sh` and driven by `verify-native` in Xvfb: 3/3 passes, one with no network;
  remove + reinstall keeps the projects byte for byte.
- [x] Hosting image from `08329d3`, run locally: 22/22 (health, read-only presets, bridges off,
  uid 1000, no secrets, engine loads).
- [x] MCP: typecheck, lint, vitest 105/105, parity 58/58, `test:package`; package contents
  audited; a Claude Code client ran create → validate → inspect → edit → render twice
  (identical WAVs) → render a v3 project.
- [x] Release notes, install, migration, rollback, checksums, candidate tags (not created).
- [x] PR review fixes after the candidate (`97ec129` and later): a list failure no longer reads
  as a failed Save; `composer test:rust` runs on the pinned Rust; the rebuild recipe. One is app
  code, so merged `main` is newer than rc.1 (`08329d3`): run the hands-on gates below on
  `main` and record its build id for 1.0.
- [ ] **Chris: listening pass** on the installed app at comparable loudness: a few tracks in
  their presets, an edited harmony, a Rise and a transition, an arrangement, and its WAV.
- [ ] **Chris: `.deb` through apt**, launch from the menu, `.bak` and the moved-file warning,
  an arrangement played and exported, sleep/resume, remove + reinstall.
- [ ] Owner: approve 1.0.0 (or keep rc), then merge the two PRs, tag, `netlify deploy --prod`,
  `pnpm publish` for the MCP, the GitHub releases. None of it done tonight.
- [ ] Mobile: Pixel 5 with `PIXEL5_ACCEPTANCE.md` and `NATIVEPHP_EVENTS_SIGNED=1`. Until then
  the phone app is a preview.
- [ ] Owner: ADR-036 (draft).

## Night 20 — release candidate acceptance (12-10-2026)

Candidate `1.0.0-rc.3` (supersedes rc.2 and rc.1): app `8def751`, build `34f3249ca778`, engine
`9fa823f3…` (unchanged), MCP `1.0.0-rc.3` (`487c846`) vendored from it. Details:
[NIGHT20_SPEC.md](NIGHT20_SPEC.md); notes, checksums and rollback:
[releases/1.0.0-rc.3.md](releases/1.0.0-rc.3.md); hands-on list:
[releases/1.0-hands-on.md](releases/1.0-hands-on.md). Nothing published, deployed or tagged.

- [x] Preflight: PR #32 and MCP #11 merged; no open PRs; bridge guard fails closed (phone suite
  49/49); dynamics deferred to 1.1; ADR-036 reviewed (recommend accept); toolchain verified.
- [x] Rise 0.500 vs 0.800: reproduced deterministically (held engine bases), an app bug, fixed
  (`9111596`) with a regression that failed first; verify-ui's wait no longer swallows a timeout.
- [x] Review of PR #33 (CodeRabbit): a knob turned after Panic, while the Rise closed, was
  overwritten by the earlier one. Reproduced 3/3, fixed (`94b9353`), new check; version rc.3.
- [x] Desktop package: `.pnpm-store` (263 MB, also in rc.1) and `*/test_files` excluded
  (`7310383`) with a test that failed first.
- [x] Rust 392 (1 ignored), fmt, Clippy (on rc.2; `engine-core` unchanged since, engine rebuilt byte-identical). PHPUnit 346 (1 skipped, root) and phone 49/49.
- [x] `verify:desktop` 16/16 (ui 1,164), `verify:web` 14/14, phone WebView 55/55 (emulation), all on `8def751`.
- [x] Hosting image from `8def751`: 22/22 locally. Not deployed.
- [x] Linux tar and `.deb` from `8def751`: tar via `install-linux.sh`, `.deb` via apt (container),
  `verify-native` in Xvfb on both (tar 3/3, one offline); remove + reinstall keeps projects.
- [x] MCP `1.0.0-rc.3`: vitest 105/105, parity 58/58, `test:package`; Claude Code client with one
  `project_path` for create → validate → render ×2 (`slots_from`: the project's slots; identical WAVs).
- [x] Checksums for all six artifacts; no secrets or dev trees in them (Symfony `Tests` fixtures parked).
- [ ] **Chris: real Linux desktop** — hands-on list B on rc.3 (apt, menu, build id, offline,
  Save As/`.bak`, moved file, migration, cancel, failed save, WAV, quit/reopen, remove/reinstall).
- [ ] **Chris: listening** — hands-on list C.
- [ ] Owner: GO or keep rc; then merge tonight's two PRs, tag, `netlify deploy --prod`, `pnpm publish`
  for the MCP, GitHub releases. None done tonight.
- [ ] Mobile: Pixel 5 with `PIXEL5_ACCEPTANCE.md` and `NATIVEPHP_EVENTS_SIGNED=1`. Preview until then.
- [ ] Owner: ADR-036 (draft, recommended for acceptance).

## Night 21 — deck controls and release candidate 4 (12-13-2026)

Candidate `1.0.0-rc.4` (supersedes rc.3): app `15c173f`, build `e9de15620955`, engine
`9fa823f3…` (unchanged). MCP stays `1.0.0-rc.3` (`487c846`): its vendored files are
byte-identical to rc.4's. Details: [NIGHT21_SPEC.md](NIGHT21_SPEC.md); notes, checksums and
rollback: [releases/1.0.0-rc.4.md](releases/1.0.0-rc.4.md); hands-on list:
[releases/1.0-hands-on.md](releases/1.0-hands-on.md). Nothing published, deployed, tagged or merged.

- [x] Preflight: PR #33 and MCP #12 merged; rc.3 tags pushed by Chris; dynamics deferred to 1.1;
  no bridge, guard or route change; ADR-036 unchanged (recommend accept).
- [x] Echo leads the Loop row; Release FX ends the Hold FX row (`51c1035`). The 29-step gesture
  probe gives the same result on rc.3 and rc.4 (mouse, touch, keys, cancel, lost capture, blur,
  hidden tab, Stop, Panic, track change). Deck height unchanged on desktop; no overflow at
  1440×900, 1280×720, 390×844 or 844×390.
- [x] Phone fader: the input box now spans the 44.8 px grab area (it was 35 px); verify-ui checks both.
- [x] `.deb` menu category Audio/Music (`1f6f614`), checked in the built package and after an apt upgrade from rc.3 (`Utility` → `AudioVideo;Audio;Music;`).
- [ ] Stretch: native Save for takes and arrangements. Deferred: needs a new bridge action.
- [x] PHPUnit 346 (1 skipped) and phone 49/49. `verify:desktop` 16/16 (ui 1,226), `verify:web`
  14/14, phone WebView 55/55 (emulation), all on `15c173f`. Rise checks pass. Rust not rerun
  (`engine-core` unchanged; engine rebuilt byte-identical).
- [x] Hosting image from `15c173f`: 22/22 locally. Not deployed.
- [x] Linux tar and `.deb` from `15c173f` (build id reproduced in a fresh worktree): tar via
  `install-linux.sh` over rc.3, `.deb` via apt upgrade from rc.3 (container); `verify-native` in Xvfb
  on both (tar 3/3, one offline); remove + reinstall keeps projects. Package audit clean.
- [x] Checksums for the five rc.4 artifacts (the MCP archive is rc.3's).
- [ ] **Chris: real Linux desktop**: hands-on list B (Debian/Ubuntu `.deb`) or B2 (Fedora tar) on rc.4.
- [ ] **Chris: listening**: hands-on list C, including Echo over a loop and Panic.
- [x] Owner: MCP stays `1.0.0-rc.3` with app rc.4 (Chris, 12-14-2026); resync when 1.0 is cut.
- [ ] Owner: GO or keep rc; then tag, deploy, publish (Night 21's PRs #34 and #35 are merged).
- [ ] Mobile: Pixel 5 with `PIXEL5_ACCEPTANCE.md` and `NATIVEPHP_EVENTS_SIGNED=1`. Preview until then.
- [x] Owner: ADR-036 accepted (Chris, 12-14-2026).

## Night 23 — mix bus compressor, version 1.1 (12-16-2026)

Not part of 1.0. App branch `claude/night23-mix-bus-compression` (`281b8d2` code and
review fixes `79c88f3` and `bc49f44`, from rc.4 `007b503`); MCP branch of the same name, from rc.3 `2c8e564`. Details:
[NIGHT23_SPEC.md](NIGHT23_SPEC.md). Nothing published, deployed, tagged or merged.

- [x] Audit: the fixed glue compressor stays; the new stage shares its knee curve. Remote
  state rechecked before the resync: both mains unchanged, no open PRs.
- [x] Engine stage, tests (416 passed / 1 ignored), no allocation on the audio path, clippy and fmt clean.
- [x] Compressor off: 24 rc.4 renders byte-identical; 40 stock MCP renders match the rc.3 bundle.
- [x] Project v6, TS and PHP readers agree (contract fixtures, PHPUnit 359).
- [x] Comp tab: undo/redo, save/reopen, six sizes, 24/44 px targets, Echo and Loop unmoved (86/86).
- [x] `verify:web` 16/16, `verify:desktop` 18/18, phone 49/49 and WebView 55/55 (emulation).
- [x] MCP resynced from `71dede5` with `pnpm run resync`; vitest 108/108; parity 60/60 with the compressor on; `test:package` passed.
- [ ] Owner: ADR-037 (draft).
- [ ] **Listening on real speakers**: each preset at matched level; makeup values. Not done (no hardware attached).
- [ ] Owner: review and merge the 1.1 PRs after 1.0 ships; release notes mention v6 files and 1.0.

## Night 24 — kick sidechain, version 1.1 (12-22-2026)

Not part of 1.0. Stacked on Night 23 in both repositories (`claude/amazing-meitner-sh85o0`;
app code `2a2c158`, MCP `cb8ef90`). Details: [NIGHT24_SPEC.md](NIGHT24_SPEC.md). Nothing published,
deployed, tagged or merged.

- [x] Engine stage, tests (439 passed / 1 ignored), no allocation on the audio path, clippy and fmt clean.
- [x] Sidechain off: 48 renders byte-identical to Night 23, 24 to rc.4, 40 stock MCP renders to rc.3.
- [x] Project v7, TS and PHP readers agree (contract fixtures, PHPUnit 379).
- [x] Side tab: undo/redo, both decks, Panic, save/reopen/recovery, six sizes, 24/44 px targets, Echo and Loop unmoved (87/87).
- [x] Web steps 18/18, desktop steps 20/20, phone 49/49 and WebView 55/55 (emulation).
- [x] MCP resynced from `2a2c158`; vitest 111/111; parity 62/62; packed stdio test passed.
- [ ] Listening at matched loudness on three tracks. **NOT RUN**
- [ ] A real phone and an installed desktop app. **NOT RUN**
- [ ] Owner: ADR-037, ADR-038, and v7 or a folded v6 before 1.1 is cut.

## Night 25 — loudness, version 1.1 (12-22-2026)

Not part of 1.0. Stacked on Night 24; app `e26e1fb`, MCP `5571906`. Details:
[NIGHT25_SPEC.md](NIGHT25_SPEC.md). Nothing published, deployed, tagged or merged.

- [x] Meter: EBU Tech 3341 cases, agreement with ffmpeg on 20 tracks at both rates, no allocation (Rust 449 / 1 ignored).
- [x] Exports as mixed byte-identical to before; normalized ones are one gain and never pass the ceiling.
- [x] Live reading and export menu, six sizes (41/41 on both builds). Web steps 20/20, desktop steps 22/22.
- [x] Phone 49/49 and WebView 55/55 (emulation). MCP 117/117, parity 68/68, packed stdio test passed.
- [ ] Listening. **NOT RUN**
- [ ] A real phone and an installed desktop app. **NOT RUN**
- [ ] Owner: ADR-039, and whether narration mastering keeps its dynamic mode.

## Night 26 — arrangement automation, version 1.1 (12-22-2026)

Not part of 1.0. Stacked on Night 25; app `b9c6dce`, MCP `d6e0645`. Details:
[NIGHT26_SPEC.md](NIGHT26_SPEC.md). Nothing published, deployed, tagged or merged.

- [x] Engine: start, end, scene, Rise and hand rules, no allocation (Rust 459 / 1 ignored).
- [x] Without sweeps, byte-identical to Night 25; with them, app and MCP byte-identical at both rates.
- [x] Drawer at seven sizes. Web steps 20/20, desktop steps 22/22.
- [x] Phone 49/49 and WebView 55/55 (emulation). MCP 120/120, parity 70/70, packed stdio test passed.
- [ ] Listening. **NOT RUN**
- [ ] A real phone and an installed desktop app. **NOT RUN**
- [ ] Owner: ADR-040.

## Night 27 — stem export, version 1.1 (12-22-2026)

Not part of 1.0. Stacked on Night 26; app `db86121`, MCP `50448ec`. Details:
[NIGHT27_SPEC.md](NIGHT27_SPEC.md). Nothing published, deployed, tagged or merged.

- [x] Engine: stems add up to the mix, the mix unchanged, no allocation (Rust 470 / 1 ignored).
- [x] Files for the mix and the arrangement; app and MCP stems byte-identical at both rates.
- [x] Export panel at six sizes. Web steps 22/22, desktop steps 24/24.
- [x] Phone 50/50 and WebView 56/56 (emulation). MCP vitest 125/125, parity 74/74, packed stdio test passed.
- [ ] Listening, and a set opened in a music program. **NOT RUN**
- [ ] A real phone (memory with a large set) and an installed desktop app (Save dialog). **NOT RUN**
- [ ] Owner: ADR-041.

## Night 28 — 1.1 brought together (12-24-2026)

Not part of 1.0. Nights 23 to 27 on one branch; app `99a6fc0`, MCP synced from it. Details:
[NIGHT28_SPEC.md](NIGHT28_SPEC.md). Nothing published, deployed, tagged or merged.

- [x] Both repos reviewed as a whole; what was found is fixed. Same engine as Night 27, rebuilt here.
- [x] Rust 470 / 1 ignored; PHPUnit 392 / 1 skipped; phone 51/51 and WebView 56/56 (emulation).
- [x] Web steps 23/23, desktop steps 25/25, arrangement drawer at seven sizes.
- [x] MCP vitest 125/125, parity 74/74, packed stdio test passed.
- [x] Stem export: memory measured to ten minutes, disk full, cancel. Limits unchanged.
- [x] Linux tar and `.deb` installed and driven on a virtual display; projects kept on reinstall.
- [x] Hosting image: PHP 8.4, not root, presets read-only, desktop bridge off. Not deployed.
- [ ] Listening: presets at matched loudness, sweeps, a set of stems in a music program. **NOT RUN**
- [ ] A real desktop session (Fedora/KDE), upgrade from rc.5. **NOT RUN**
- [ ] Pixel 5, Windows, macOS, iOS. **NOT RUN**
- [ ] Owner: ADR-037 to ADR-041.
- [ ] Owner: a 1.1 release candidate, after 1.0.

## Night 29 — 1.1's open items (12-30-2026)

Not part of 1.0. On top of Night 28; app `0b98f27`, MCP synced from it. Details:
[NIGHT29_OPEN_ITEMS.md](NIGHT29_OPEN_ITEMS.md). Nothing published, deployed, tagged or merged.

- [x] An export's first kick is ducked as live playback ducks it. Renders with neither effect are
  byte-identical to Night 23.
- [x] No empty link type in the `.deb`; one build id for the packages and the hosting build.
- [x] Rust 477 / 1 ignored; PHPUnit 393 / 2 skipped; phone 51/51 and WebView 56/56 (emulation).
- [x] App, web and desktop checks 33/33; MCP vitest 135/135, parity 74/74, packed stdio test passed.
- [ ] The full desktop package and Docker image, rebuilt from this commit. **NOT RUN**
- [ ] Listening and devices, as under Night 28. **NOT RUN**

## Night 29 — controls and the mix matrix, version 1.1 (12-30-2026)

Not part of 1.0. App `90663f4`, MCP `8b5532a`. Details: [NIGHT29_SPEC.md](NIGHT29_SPEC.md).
Nothing published, deployed, tagged or merged.

- [x] Rust 474; PHPUnit 393 and 51; shared checks and offline renders.
- [x] Web and desktop browser steps in Chromium, the new matrix suite included (140 checks).
- [x] Phone WebView, emulated: 56 of 56. Not device evidence.
- [x] Same engine, contracts, library and shared runtime as PR #46, so no MCP resync.
- [ ] Listening, now including the matrix cells. **NOT RUN**
- [ ] Upgrade from an installed rc.5 on a real desktop; Pixel 5; Windows, macOS, iOS. **NOT RUN**
- [ ] Stems in a music program; stem export memory on a phone. **NOT RUN**
- [ ] Owner: ADR-037 to ADR-041; project v7 and arrangement v2.

## Night 30 — release readiness (12-30-2026)

App `208afc6` (PR #47 and PR #48 together), MCP `97cca49`. Details: [NIGHT30_SPEC.md](NIGHT30_SPEC.md).

- [x] rc.5 rebuilt from source: the released build id and engine.
- [x] Both Night 29 pull requests in one build: every automated check.
- [x] rc.5 → 1.1 → rc.5 → 1.1 with installed `.deb` files, on a virtual display. No save lost.
- [ ] 1.0: [hands-on list](releases/1.0-hands-on.md), B2 or B, and C. **NOT RUN**
- [ ] 1.1: [hands-on list](releases/1.1-hands-on.md). **NOT RUN**
- [ ] Owner: ship 1.0; ADR-037 to ADR-041; then a 1.1 release candidate.

## Night 31 — known small bugs (12-30-2026)

App `4aee400`. Details: [NIGHT31_SPEC.md](NIGHT31_SPEC.md).

- [x] `verify:desktop` 33 of 33 and `verify:web` 24 of 24, each as one command; phone 51 and WebView 56 of 56
  (emulated).
- [ ] The top bar on a real touch screen. **NOT RUN**

## 1.0 rollback guard (12-19-2026)

Owner decision (Chris, 12-19-2026): before 1.0 ships, make it safe to roll back from 1.1 to 1.0
against the same project store. 1.1 writes project v6, which 1.0 can't open. Without this guard,
1.0 could retire that work. Saving from the older Previous or an import could move the v6
current aside, and a second Save would drop it. Save or autosave could also replace a v6
recovery copy. Branch `claude/1.0-keep-newer-project-records`, from rc.4 `007b503`. Nothing
tagged, published, deployed or merged.

- [x] All three stores (browser IndexedDB, desktop and phone `ProjectFiles`) keep any revision
  written by a newer app (`fromNewerApp`: snapshot format above 1, or project version above this
  build's). Save refuses to move one out of current or drop one from Previous, and says so:
  Save As keeps the work as a new project. Save keeps a newer recovery copy at any revision.
  Autosave refuses to replace one, and says Save or Save As keeps the changes.
- [x] The Open warning ("Editing it will replace that work") no longer shows for a newer
  recovery copy, because the store now keeps it.
- [x] Desktop quit with unsaved work: the dialog says "A recovery copy stays in Projects" only
  if one was written. When the store refuses it too, the dialog says quitting loses the
  changes and points to Save As or Download project file. Before, it promised a copy whatever
  happened (review on PR #40). `recover()` now reports whether the store holds these edits,
  so this also covers a recovery write that did nothing because another window saved the
  same revision first. That gap was already in rc.4.
- [x] PHPUnit: six new store tests (five for the guard, four of which fail without it; one for
  `recover()`). `verify-projects`: a seeded
  rollback in IndexedDB (Previous → Save refused, both revisions intact, Save As works; newer
  recovery kept through autosave and two Saves; no Open warning).
- [x] Gates on build `a86c2abe335f`: `verify:web` 14/14, `verify:desktop` 16/16 (PHPUnit 352,
  1 skipped), phone PHPUnit 49/49 and WebView 55/55 (emulation), typecheck clean, lint 5 old
  warnings. The quit check's refused and not-kept cases fail without their fixes. Rust not rerun (`engine-core`
  unchanged). No hardware run.
- [x] Owner: this is `1.0.0-rc.5` (Chris, 12-19-2026). Cut on 12-20-2026; see below.
- [x] The guard is in the 1.1 branch (`claude/night23-mix-bus-compression`), so 1.1 also keeps
  v7 and later. PR #40 wasn't merged yet, so the guard branch (`eb2753b`) was merged straight
  in (`c6b2059`, 12-21-2026); merging main after PR #40 only adds the merge commit. Gates on
  `c6b2059`: `verify:web` 16/16, `verify:desktop` 18/18 (PHPUnit 365, 1 skipped), phone
  PHPUnit 49 tests / 831 assertions and WebView 55/55 (emulation), typecheck clean, lint 5 old
  warnings. MCP: all 173 vendored files byte-identical to this build, so no resync.
- [x] The guard's review fixes (`15af8dc`, on PR #40) merged in again as `68b51ed`
  (12-21-2026). Gates on `68b51ed`: `verify:web` 16/16, `verify:desktop` 18/18 (PHPUnit 366,
  1 skipped), phone PHPUnit 49 tests / 831 assertions and WebView 55/55 (emulation). MCP's
  vendored files are still byte-identical, so no resync.
- [x] PR #40 merged into main as `fc2df04` (Chris, 12-21-2026); main merged into the 1.1 branch
  as `2f92fad`, with no file changes (1.1 already had every commit of PR #40).

### 1.0.0-rc.5 (12-20-2026)

Candidate `148f81a` (version `c0273e0`, build fixes `4c081cf` and `148f81a`). Release note:
[releases/1.0.0-rc.5.md](releases/1.0.0-rc.5.md). Tagged `v1.0.0-rc.5` and merged to main (PR #40,
`fc2df04`) on 12-21-2026. Nothing published or deployed.

- [x] Build id `a4a7e986b074…`, `dirty: false`, in `public/` and `dist/`. A fresh worktree at
  the full sha, with the engine rebuilt from source, built the same id and engine (`9fa823f3…`).
- [x] Two build-hygiene fixes, found while packaging. `public/shared` and Vite's assets
  folder now start empty, so another branch's build can't leak into the build id or the
  desktop package.
- [x] Gates on `148f81a`:
  - `verify:web` 14/14 and `verify:desktop` 16/16 (PHPUnit 352 tests, 31,684 assertions,
    1 skipped; UI 1,226 checks).
  - Typecheck clean; lint 0 errors and the same 5 warnings.
  - Phone PHPUnit 49 tests, 822 assertions, the same as at `007b503`. rc.4's record says
    837; that came from another checkout. Phone WebView 55/55 (emulation).
  - Rust not rerun: `engine-core` is unchanged, and the engine rebuilt from source is
    byte-identical.
- [x] Linux tar and `.deb` from `148f81a`; package audit 18/18. Both carry:
  - the build id, the commit, `dirty: false`, the engine and the 20 variation files;
  - an assets folder of 8 files with one engine, and no 1.1 code;
  - no `.pnpm-store`, `test_files` or `mobile/`, and a `.env` with only `LOG_*`.

  The `.deb` is `1.0.0~rc.5` amd64, category Audio/Music.
- [x] Tar via `install-linux.sh` as a normal user: `verify-native` 3/3 in Xvfb (online, with
  no network, and after remove + reinstall). The projects were unchanged by the reinstall
  (8 files).
- [x] `.deb` via apt (this Ubuntu 24.04 container): the installed manifest has the build id.
  `verify-native` passed on `/opt/bckgrnd-msc/bckgrnd-msc`, and apt remove + install kept
  the projects (12 files).
- [x] Hosting image from `git archive 148f81a`: 22/22 on 127.0.0.1. The image is
  `sha256:088cc00583b7…`; it was built with a local `Dockerfile` copy that adds only the
  session's proxy CA, HTTPS Debian sources and a Composer cache mount (see SESSION_LOG).
  Its build id differs only by the variation catalog, which the Dockerfile doesn't build.
  Not pushed or deployed.
- [x] MCP: no resync. Its 150 vendored files are byte-identical to the `148f81a` build, with
  nothing extra; it stays `1.0.0-rc.3`.
- [x] `SHA256SUMS` verifies all five files.
- [ ] **Not run:** the rc.4 → rc.5 upgrade (no rc.4 package was at hand; both installs were
  fresh), a real-desktop install and menu launch, a listening pass, a Pixel 5, Windows,
  macOS and iOS.
- [x] Known issue, kept out of rc.5 (Chris, 12-20-2026): at desktop quit after a failed save,
  an edit made during the recovery write isn't in the copy, yet the dialog promises it. Fixed
  after the candidate in `a6829e0`: the window stays open and says to close again. The new
  `verify-projects` case fails on the old handler.
- [x] Review on PR #38 (CodeRabbit, 12-21-2026), fixed after the candidate in `15af8dc` (test
  names `924ed35`, `953b314`):
  - A recovery write compared an older version's stored copy unmigrated, so the quit dialog
    could say no recovery copy was kept when one was. This is in rc.5. A new PHPUnit case
    fails without the fix.
  - After a rollback and back, Open didn't ask before editing a saved copy that lacks a
    readable recovery copy below it. The newer app is where it matters; the fix is shared.
    The new `verify-projects` return case fails on the old warning.
  - Not changed: switching projects stops while the store refuses the recovery copy. The
    notice names Save As, which always works.
  - Gates on `953b314`: `verify:web` 14/14, `verify:desktop` 16/16 (PHPUnit 353, 1
    skipped), phone PHPUnit 49 tests / 822 assertions, WebView 55/55 (emulation),
    typecheck clean, lint 5 old warnings.
- [x] Owner: rc.5 stays at `148f81a`, with this as a known issue (Chris, 12-21-2026).
- [x] Owner: PR #40 merged into main as `fc2df04` (Chris, 12-21-2026).
- [x] Owner: tag `v1.0.0-rc.5` pushed (Chris, 12-21-2026): annotated, tag object `70b133b`, on
  `148f81a`. Checked against GitHub. Nothing published or deployed.

## 1.0.0 prepared (Night 32, 12-31-2026)

App `05e4e88`, build `16d8cef4e928`. Details: [NIGHT32_SPEC.md](NIGHT32_SPEC.md).

- [x] Web and Linux packages built from a clean commit; the same build ID in all of them.
- [x] Upgrade from rc.5, remove and reinstall, back to rc.5, and 1.1 → 1.0.0 → 1.1: every project kept (virtual display).
- [x] MCP 1.0.0 gates; its audio is byte-identical to the app's.
- [ ] Owner: [the hands-on list](releases/1.0-hands-on.md) on 1.0.0. **NOT RUN**
- [ ] Owner: go, then [the runbook](releases/1.0-runbook.md).
