# Night 15B: finish the MCP and lock down the release

Night of 12-07-2026. Baseline: app `main` `ab4c281e`, PR #22 head `f5ef1578`, MCP `main`
`5c2aded5`. Branch `claude/busy-brown-c1zyyb` in both repositories. Results are recorded
under each phase; "not run" means not run, not passed.

## Constraints

- No npm publish, no production deploy, no native package publish.
- Tests are not weakened to pass. Where a test was wrong, the fix and the reason are below.
- No new architecture. No separate Android or iOS app; no Kotlin, Swift, Flutter or
  React Native ([ADR-035](adr/035-one-shared-application-in-thin-nativephp-shells.md)).
- If time is short, create/validate/render come before edit and architecture cleanup.

## A. Consolidation

| Item | Result |
|---|---|
| PR #22 (Mobile Night 4) | Merged onto `main` here (`b459b06`): PHP hosting, the NativePHP bridge guard, the phone workspaces and the arrangement export are kept. One conflict area, docs only |
| ADR number collision | Hosting kept **034**. The shared-app ADR is renumbered **035**; every reference updated (`AGENTS.md`, `INDEX.md`, the roadmap, the mobile docs, `NIGHT15_SPEC.md`, the logs) |
| Competing arrangement engines | Not merged. `main`'s player (`arrange.rs`, ADR-030, already accepted) is the one; PR #19's `arrangement.rs` player stays out |
| #17, #19, MCP #4 | Superseded: #17 and #19 by PR #22 and main's player, MCP #4 by tonight's resync. Recommended for closing; **not closed** (Chris's call) |

## B. MCP resync

`pnpm run resync ../bckgrnd-msc --expect-commit 159bacd25e03cc1d100406403ba3cd3449b46834`
(MCP `22c7cd8`).

| Record | Value |
|---|---|
| App commit | `159bacd25e03cc1d100406403ba3cd3449b46834` (the merge plus the shared-runtime change below) |
| Engine wasm sha256 | `f52ef12c370b0f739f2066cf60b9321419d27d9afbe703069155658b984210eb` |
| Build id | `9ffa57bda8f09f84ec5eb3df7126b4d19b36f05d93b8df7d7ec9cafc2883bcaf` |
| Engine API | Arrangement exports are now main's `arrangement_playing` / `arrangement_step`; PR #19's `_active`, `_lanes`, `_pass`, `_position`, `_set_loop`, `_stop` are gone. No MCP code used them |
| Contracts, fixtures | Byte-identical to the previous bundle |
| Gates after the sync | vitest 87/87, `verify-parity` 48/48 byte-identical against the previous bundle, `test:package` pass |

The commit after `159bacd` (`e6a0c0c`, `61e07b9`) changes no engine, contract, library or
shared-runtime file (`git diff 159bacd HEAD -- frontend/lib engine-core contracts
public/library` is empty), so the sync stays exact.

## C. The five tools

The app side (`159bacd`): `ArrangementEditor.insert` gains `rise` and `repeat` (the
drawer only inserted scenes and fills), and `shared.ts` exports the editor and its
helpers, so the MCP edits with the app's own rules rather than a copy
(`NIGHT15_SPEC.md`, "Editing uses the app's edit rules"). `check-arrangement` gains 12
checks for the new inserts.

The MCP side (`343e5f3`): `bckgrnd_create_arrangement`, `bckgrnd_validate_arrangement`,
`bckgrnd_inspect_arrangement`, `bckgrnd_edit_arrangement`, `bckgrnd_render_arrangement`.
Reference: `bckgrnd-msc-mcp/docs/Arrangement-Tools.md`.

- Every rule is a shared-runtime call: `openArrangementText`, `validateArrangement`,
  `ArrangementEditor`, `compileForRender`, `estimateArrangement`, `renderArrangement`.
- Create uses four deterministic templates (`intro`, `corporate`, `podcast`, `peaks`) and
  a seeded RNG; every event goes in through the editor.
- Render runs in a worker with its own WASM instance, streams 64 Ki-frame chunks to disk,
  writes atomically, honours cancellation, and refuses conflicts, compile refusals and
  more than 30 minutes before any audio. The tail is exactly 2 s.
- Edit is all-or-nothing and writes a new file unless told to overwrite; validate and
  inspect never write.
- `capabilities.arrangement_rendering` and `arrangement_editing` turn on because the
  tools are registered (derived from the tool list), after the tests below passed.

| Gate | Result |
|---|---|
| MCP vitest | **102/102** (15 new tool tests) |
| MCP lint, typecheck | clean |
| `test:package` (packed install, stdio client, fifteen tools, create → validate → edit → render) | pass |
| `verify-parity` | **56/56 byte-identical**: 48 project renders + 4 compositions × 44.1/48 kHz, app runtime in a worker against the MCP tool |
| App `check-arrangement` (with mutants), `check-editing`, `check-arrangement-render` | ok |

## D. End to end

`bckgrnd-msc-mcp/scripts/verify-app-roundtrip.mjs` against the static build of this
branch, in Chromium: the MCP creates, validates and renders (48 kHz, tail) each brief
twice; the app opens the file, edits it, undoes back, and exports it.

| Brief | Track | Shape | Bars at BPM | Events | Music | WAV sha256 | Peak |
|---|---|---|---|---|---|---|---|
| 30 s product intro | warehouse | intro | 16 at 126 | 5 | 30.48 s | `5e126379fdaf97c8…` | −2.21 dBFS |
| 3 min corporate | glass | corporate | 83 at 110 | 11 | 181.11 s | `5445124624254624…` | −2.52 dBFS |
| 5 min podcast bed | rain | podcast | 105 at 84 | 7 | 300.02 s | `922178bb0fedba09…` | −9.94 dBFS |

For each: two renders give the same bytes; the music is within a sample per step of
`bars × 16 × 15 / BPM` and the tail exactly 96,000 frames; the WAV header is RIFF/WAVE,
PCM, 2 ch, 48 kHz, 16-bit with correct sizes; the app's Open reads the file unchanged
with no conflicts and one marker per event; a scene nudge and a fill delete work and
Undo returns to the file exactly; **the app's Arrangement export is byte-identical to
the MCP's render**; no page errors.

Project and take compatibility: `verify-projects` passes, including v1 and v3 → v4
migration; takes v2 open through the same `openArrangementText` the tools use.

Not run: a real interactive MCP client (Claude Code or Codex) against the local server.
The packed smoke test drives the server through a real stdio MCP client.

## E. NativePHP architecture

ADR-035 is **accepted** (12-07, `61e07b9`, a separate commit so it can be reverted
alone). The re-audit is in the ADR. Changed tonight, as low-risk: the Events drawer's
take download now uses `downloadTake` from `lib/recording` instead of an inline copy
(`e6a0c0c`). Left for Night 17, with the reason in the ADR: the two save paths
(`<a download>` and the desktop bridge) behind one adapter; the phone app's own phone
layout; `isDesktop()` in `projects.ts`; `nativephp/mobile-ui`, compiled in but unused
(removing it needs an APK build to check). No platform code was added.

## F. Release preparation

| Check | Result |
|---|---|
| Docker image | **Blocked.** Base images pull, but `apt-get` inside the build can't reach `deb.debian.org` through this container's proxy ("Unable to locate package binaryen"), and stage 2's `composer install` would hit the GitHub 403 below. Not a Dockerfile fault as far as can be seen; rerun on a normal network |
| Composer | **Blocked.** GitHub zipball downloads (`api.github.com`, `codeload.github.com`) return 403, also after adding both hosts to the environment's allowlist. No `vendor/` |
| Hosting checks (health endpoint, read-only presets, disabled bridge routes) | **Not run** (need `vendor/`). PR #22's PHPUnit and endpoint results stand; nothing tonight touches `app/`, `routes/` or `config/` |
| PHPUnit, `verify:desktop` (1,156 UI checks) | **Not run** (need `vendor/`) |
| Contract check | 52 ok (run with a temporary autoload shim onto `tools/autoload-app.php`, removed after) |
| Static build | `build:static` ok; `check:dist` ok; `verify-static` 12/12; WASM loads (every UI suite below plays and renders) |
| Web UI | `verify-ui-arrangement` 130, `verify-ui-export` 19, `verify-ui-drawer` 115, `verify-ui-recording` 47: all ok |
| Rust (`cargo test --release`) | **386 passed**, 0 failed |
| App gates | typecheck ok; lint ok (5 warnings, all pre-existing); scenes, recording, editing, arrangement, arrangement render: ok |
| Mobile WebView check, APK, devices | Not run. No device; nothing phone-specific changed |
| Security | No new endpoints or routes. The MCP tools read and write only absolute paths the caller gives, through the existing `outputProblem` / `atomicOutput` checks; arrangement input is capped at 16 MiB and parsed by the app's reader |
| Listening | Not done |

Tools set up in this container: wasm-pack 0.15.1, wasm-opt 132, rustc 1.97.0 with
wasm32, and PHP 8.4 through the `php:8.4-cli` image (the host has 8.3).

## Acceptance

- [x] Integration candidate passes the regression tests that could run (PHPUnit and the
  desktop suite could not: no Composer)
- [x] MCP synced to `159bacd`, engine `f52ef12c…`
- [x] Create, validate and render work end to end (and inspect, edit)
- [x] Arrangement JSON opens in the shared app unchanged
- [x] Existing project formats stay compatible
- [x] ADR-035 accepted
- [x] Docker image: blocker documented
- [x] No new critical security issues found
- [x] Release checklist updated
