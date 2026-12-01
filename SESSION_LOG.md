Latest handoff: [2026-11-05 — Stems, scenes, and pattern editor](docs/sessions/2026-11-05-stems-scenes-ui.md).

# Night 3 session log

Branch `night3/scenes-performance`, worktree `~/ai-repo/bckgrnd-msc-night3`, started
11-04-2026 from main at `a8917a2`. Spec: the Night 3 brief (scenes, musical timing,
live performance). Working protocol: `docs/NIGHT3_PROTOCOL.md`.

## Who owns what

| Area | Owner | Files |
|---|---|---|
| Scene contract, migration, factory scenes | main session | `contracts/`, `app/Support/Project/`, `frontend/lib/contract.ts`, `tests/`, `tools/check-contract.mjs` |
| Scheduler, scene transaction, events, worklet glue | Silas | `engine-core/`, `frontend/worklets/engine-processor.ts`, `frontend/lib/engine.ts` |
| ADR 014 (scenes in project v2), ADR 015 (engine scheduling, overrides) | Dara | `docs/adr/` |
| Scene strip, timing selector, Compare A/B, Release FX, Panic | main session | `frontend/ui/`, `frontend/lib/instrument.ts`, `frontend/app.tsx` |

## Decisions

| Decision | Why |
|---|---|
| Scene parameters = `sceneVector` in `contracts/scenes.json` (the twelve `fx.*`) | One list that is also the engine vector order, so the TS, PHP and Rust readers cannot drift. |
| A v2 document with a malformed scene is refused whole, not clamped | The spec: reject malformed scenes as a whole and leave the mix untouched. Project-level `params` keep their v1 clamp rule. |
| A v1 document that carries `scenes` is refused | v1's schema forbids extra keys; reading it would mean silently ignoring data. |
| Active scene is session state, not saved | Opening a project must never launch a scene over the saved mix. |
| No file save is claimed | The app has none until Night 5; scenes live in the in-memory project. |

## Gates

| Commit | Gates |
|---|---|
| `375003a` feat(contract): scenes in project v2 | PHPUnit 201 pass; check:contract 16/16, every track round-trips with scenes; typecheck pass |
| `4d74911` feat(music): one-bar fills | PHPUnit 204 pass; check-arrangement 18 tracks pass; parity 165 pass; check:contract pass |
| `5181e98` feat(engine): musical scheduler | fmt, clippy -D warnings, cargo test 210 pass (debug + release), build:engine, build:worklet, typecheck. Wasm +6,525 bytes (+3.2%) |
| `43a598d` feat(engine): overrides, fills, silence, panic | fmt, clippy, cargo test 236 pass (debug + release), build:engine, build:worklet, typecheck. Wasm +13,168 bytes (+6.3%); 60 s native render within noise |
| `fcceeb9` feat(ui): scene strip, compare, fill, held effects, panic | PHPUnit 204, check:contract, check:scenes 25/25, typecheck, verify:ui pass, verify:audio pass (room check reworked + new all-cut check) |

## Order deviations

| What | Spec said | Did | Why |
|---|---|---|---|
| Fill recipes (PHP data + export) | Commit 5 | Committed after commit 1, as data only | Nothing plays them until the engine's fill lands; shipping the data early lets Silas test against real recipes. |
| Engine work | Commits 2, 3, 5 | Two engine commits: scheduler + atomic scene commit (5181e98), then overrides + fills + silence + panic (43a598d) | Silas built them as two coherent tasks; splitting further would have split one file's changes across commits for no reader's benefit. |
| UI | Commits 4 and 5 | One UI commit | The strip, fill, compare and held effects share the same lines in instrument.ts and app.tsx. |
| verify-audio room check | (not in spec) | Reworked: 7 cut + 1 whispering instead of all 8 cut | The old check stopped the music by cutting every stem, which the new all-cut rule now (correctly) silences. A new check holds that rule. |

## Found along the way

| Finding | Status |
|---|---|
| Before the first Play there is no worklet, so a scene picked while stopped waited forever ("Sending…") | Fixed: UI applies it through the parameter path when `!engine.booted` (getter landed in 43a598d) |
| At boot EngineHost replayed parameters *before* the held track load, and `load_track` resets faders, sends and tempo, so anything moved before the first Play was lost (pre-existing) | Fixed in 43a598d: held messages replay first, then the latest parameters |
| Reverb decay changes instantly on a scene change (`set_rt60`), not with the ADR-013 glide | Parking lot |
| "Stem groups" (Full mix / No drums / No music) also sets cuts, next to the new Full scene | Left alone, flagged to Chris |
| Capturing B left A marked "Listening" although B is what plays after its capture | Fixed: each capture marks that slot as the one heard |
| Held effect during an auto-mix would apply to the outgoing deck and go stale | UI refuses held effects while mixing and releases them when a mix starts |
| Panic mid-mix sends no mixEnd | UI resets its own mix state on Panic |
| Rename… dropped focus to the page, so Escape stopped closing the menu (Tara) | Fixed: the field takes focus |
| Keep current with a compare listen still queued let it land afterwards and replace the kept mix (Tara) | Fixed: Keep current cancels a queued listen or Exit |
| Any focus change released a held pad, so on touch "hold Filter, tap Drop" let go of Filter (Tara found, main session fixed) | Fixed: focus loss ends keyboard holds only; pointer holds end on pointer up / cancel / lost capture. verify-ui pins it |

## Browser probes (worktree on :8180)

| Flow | Result |
|---|---|
| Drop mid-bar | Queued · Bar 2 → Active at the boundary; knobs show Drop's values |
| Knob after launch | Active · Modified |
| Build then Sparse before the boundary | Only Sparse launches, on Build's bar |
| Queue then Cancel queued | Nothing changes |
| Menu: capture, rename (blank refused), duplicate, reset, Escape | All work |
| Scene before first Play | Active at once, playback stays stopped; still applied after Play (boot-order fix) |
| Fill: queue, second press, play, return; while stopped | Fill · Bar 2 → cancelled → playing (disabled) → Fill; stopped: disabled with "Press play first" |
| Hold Filter, capture, launch Drop, release | Heading says "Filter · held", knob shows base; capture stores the base; release lands on Drop |
| Hold Echo, window blur | Released |
| Compare A → B → Exit | Each heard on the boundary; Exit restores the earlier mix; scenes intact |
| Panic with a launch queued | Stopped, nothing queued, effects released |

## Final gates (worktree build, :8180 / :8190)

| Gate | Result |
|---|---|
| cargo fmt / clippy -D warnings | pass |
| cargo test (Silas, after 43a598d) | **236** pass, debug and release |
| PHPUnit | **204** pass |
| check:contract | 16/16 fixtures, every track round-trips with scenes |
| check:scenes | **25/25** |
| typecheck, build, build:static | pass |
| verify:ui | **152** ok (was 75), 0 FAIL, mutation-tested by Tara |
| verify:audio | all pass, including balance and the new all-cut silence check |
| verify:static | pass; static library carries the fills |
| Listening pass | **not done: needs Chris** |

## Skipped or deferred

| Item | Where it went | Why |
|---|---|---|
| Compact and expanded mixer (was on the roadmap's Night 3 list) | Night 4 | Not in the Night 3 spec; the Night 4 editor drawer competes for the same space |
| Stutter / beat-repeat | Night 4 | Spec: defer unless the DSP already exists; it doesn't |
| Group pads that mute groups on the next bar | Later | The existing Stem groups still apply at once; scenes cover the quantized case |
| Last-beat fill, Fill into Drop, Drop + Crash accents | Night 4 | Spec: one predictable one-bar fill first |
| Timed 8-bar builds / automation | Night 4 | Spec: Build is a snapshot in Night 3 |
| Scene ownership across a crossfade | Night 5 | Spec: launches and fills are refused during an auto-mix |
| Saving scenes and Compare A/B to disk | Night 5 | No project save exists yet |
| A listening pass (clicks, tails, level jumps, held-effect feel) | Chris | Can't be done by an agent; state checks pass but do not prove it sounds right |

## Session saved 11-04-2026

| Item | State |
|---|---|
| Branch | `night3/scenes-performance`, 6 commits on `a8917a2`, **not pushed, not merged** |
| Worktree servers | `php artisan serve` on 127.0.0.1:8180, static `php -S` on :8190 (main checkout stays on 8080 / 8090) |
| Waiting on Chris | Listening pass (the spec's final demonstration), then "push" and/or "merge" |
| Open decisions | Stem groups next to the Full scene (keep, rename, remove); accept ADR 014 and 015; compact mixer in Night 4 or 5 |

Next session: run Chris's listening notes as fixes on this branch, re-run the full gates
(cargo, PHPUnit, check:contract, check:scenes, typecheck, build, build:static, verify:ui,
verify:audio, verify:static), then push or merge only on an explicit word.

---

# Night 4 session log

Branch `claude/music-instrument-roadmap-5d70t5` (restarted from main after PR #1
merged), 11-04-2026. Spec: the Night 4 brief (pattern editing, constrained variation,
better vertical faders). Working protocol: `docs/NIGHT4_PROTOCOL.md`.

## Order kept

4A vertical faders → 4B contract v3 → engine revisions (4F's engine half) →
4C/4D editor with real undo → 4E humanize, PHP variations, preview/keep/revert → 4F
scenes with lanes and acceptance tests. The engine half of 4F moved ahead of the
editor, because undo before audible, "latest wins" and the boundary order had to be
testable in Rust before any UI depended on them.

## Decisions

| Decision | Why |
|---|---|
| Whole-lane revisions, every touched lane in every revision (ADR-016) | Order-free "latest wins"; an undo is just another revision. |
| Pattern edits always use bar timing | "Edits apply at the next bar while playing"; Hear Bar is the explicit seek. |
| A scene captures only lanes the session touched | A scene captured on an unedited track still launches the mix only, as in Night 3. |
| Variation scope = the four-bar part on screen | Matches the brief's "Bars 9–12", and keeps the static catalog to 3,888 entries. |
| Melodic variation rhythm-only, said up front | No harmony data; guessing a key would be a substitution the brief forbids. |
| PHP generates; static build hash-matches (ADR-017) | ADR-001; never substitute a variation for different notes. |

## Found along the way

- **Boot-order bug (fixed):** `init` went through `post`, which flushes coalesced
  parameters first, so anything moved before the first Play (a pattern edit, a
  fader) reached the worklet before `init` and the track loads. It was dropped or
  refused as stale. Found by verify-editor's "an edit made before the first Play is
  in the music".
- **SceneStrip focus steal (fixed in 4A):** the menu's focus effect depended on an
  `onClose` whose identity changed every render.
- Beat-start cells hid hit fills (CSS specificity). Fixed before the first screenshot
  review.

## Gates

| Gate | Result |
|---|---|
| `cargo test --release` | 251 pass (17 new pattern tests, 1 contract) |
| `cargo clippy -D warnings`, `cargo fmt --check` | clean |
| PHPUnit | 240 pass (22 new variation tests) |
| `check:contract`, `check:scenes`, `check:editing` | pass |
| `verify:ui` | pass (3/3 after the 4A fixes; 1 run after the editor landed) |
| `verify:editor` | pass (3/3) |
| `verify:audio` | pass, including the two pattern-edit checks |
| `verify:static` | pass, including the catalog and "unavailable" |

## Skipped or deferred

See the Night 4 entries in `PARKING_LOT.md` and "Not done" under Night 4 in
`docs/ROADMAP.md`.

# Night 7 session log: timed builds (engine + worklet plumbing)

Branch `night7/timed-build`, worktree `~/ai-repo/bckgrnd-night7-build`, from main at
`16bb059`, 11-17-2026. Protocol: `docs/NIGHT7_PROTOCOL.md`. No UI, PHP or track
changes; Dara writes the ADR.

## Decisions

| Decision | Why |
|---|---|
| `queue_build(id, bars, target, land) -> u8`, `cancel_build(id) -> bool`, `base_into` | One request holds both vectors, so one cancel withdraws both. An empty `land` means no landing, so there's no Option across the wasm ABI. |
| Always starts on the next bar line, no timing code | A build that starts off the bar ends off the bar, and the landing would miss the downbeat. |
| Linear per onset, in each control's own space | The filter knob is already exponential in Hz, so a straight line in knob space is an even rise in octaves. ADR-013 glides fill in between onsets. |
| Unmute at the start (fader from 0), mute at the end (fader to 0), solo and echo time at the end | Every switch happens where the stem is silent, or at the boundary. |
| A scene that commits over a build replaces it, with no restore | Latest wins. The scene is complete, so nothing half-built remains, and cancelling the scene before it lands leaves the build running. |
| A build replaces a pending scene and a waiting or running build | Latest wins. A running build hands over where it got to, and a cancel still goes back to before both. |
| A control moved during a build is taken out of it | Otherwise the next onset fights the user's hand. |
| The base during a build is the interpolated value | A released gesture lands on what is playing, and capture reads that. |

## Gates

| Gate | Result |
|---|---|
| `cargo fmt --check`, `cargo clippy --all-targets -D warnings` | clean |
| `cargo test --release` | 277 pass (259 before, 18 new in `build_tests.rs`, none changed) |
| wasm size | 231,072 → 239,321 bytes (+8,249) |
| render timing, 60 s of Warehouse | 1268–1281 ms before, 1260–1270 ms after |
| `pnpm run typecheck`, `pnpm run build:netlify` | pass |
| `verify:desktop` | pass, 9/9 steps (498 ok), including the two new build checks in `verify-audio`. The first run failed one editor check ("velocity: held arrow is one undoable gesture") while another session's heavy job held the machine. It passed 3/3 standalone (73/73), then the full suite passed. Keyboard-repeat timing under load; no editor code changed. |
| `verify:web` | pass, 7/7 steps (142 ok) |

# Night 7 session log: the Rise button (timed builds in the UI)

Branch `night7/build-ui`, worktree `~/ai-repo/bckgrnd-night7-buildui`, from
`night7/timed-build` (`2028030`) with `night7/density` merged in (parking-lot sections
both kept), 11-17-2026. Protocol: `docs/NIGHT7_PROTOCOL.md`, "The UI: Rise".

## Decisions

| Decision | Why |
|---|---|
| A fourth **Switch on** choice, Rise, plus 2 · 4 · 8 bars, instead of a separate Build pad | You pick the scene to rise into with the pad you'd press anyway, and Shift+1–4 work unchanged. |
| Called Rise in the UI, build in code and protocol | One factory scene is already called Build. |
| A build is a `SceneRequest` with `build: {bars, bar}` | Cancel, the other pads, Compare A/B and the status line already handle a pending request. |
| The worklet streams `buildBase` (~30 Hz, plus a final one before applied or cancelled) | The knobs move with the rise, and capture, Compare and Save read the moving mix. |
| A control the user moves during a rise is theirs, on screen as in the engine | The host sees a value it didn't show and stops moving it. A snapshot React hasn't rendered yet doesn't count. |
| `buildShownId` kept apart from `buildPendingId` in the worklet | Stop, panic and the host cancel clear the pending id before `build cancelled` is drained, so the knobs didn't glide back (caught by verify-ui). |
| Stopped: a Rise press only says to press Play | The engine refuses it (reason 7) anyway. |

## Gates

| Gate | Result |
|---|---|
| `check-scenes` | pass, 12 new build checks |
| `pnpm run typecheck` | pass |
| `pnpm run build:netlify` | pass (engine unchanged) |
| `verify:web` | pass, 7/7 steps (153 ok) |
| `verify:desktop` | pass, 9/9 steps (523 ok), with 14 new Rise checks in `verify-ui` |
| 1440 × 900 scene toolbar | 74 px with Rise off and with Rise on (no growth) |
| 1280 × 800 | +38 px while Rise is on (parked) |
| 390 phone | Switch on uses Beat / Bar short labels; the bars row adds 56 px while Rise is on |

# Night 8 session log: stabilize Night 7 (11-19-2026)

Branch `night8/stabilize`, worktree `~/ai-repo/bckgrnd-night8`, from main `fdfcdf8`
(PRs #5–#9 merged). Three agents worked in their own worktrees and branches, merged
here without conflicts: `night8/staging` (Silas), `night8/responsive` (Lacey),
`night8/rise-tests` (Tara). Phase 5–6 docs written here.

## Baseline

`main` at `fdfcdf8`: `build:netlify`, `verify:web` and `verify:desktop` all pass (682 ok).

## What changed

| Area | Change | Commit |
|---|---|---|
| Engine | Linked lanes wait in a `staged` slot until their scene or build is accepted; a refusal withdraws only its own lanes | `2e29170` |
| Engine tests | `staging_tests.rs` (refuse, replace, cancel, interrupt); Rise gaps: cancel at half for 2/4/8 bars, tempo change, `end_score`, lanes at 2/4/8 | `2e29170`, `6bf6852` |
| Host | A track load mid-Rise restores the effect knobs from the engine's last base; a re-announced Rise moves its bar | `56c5fc2` |
| Host/UI tests | `verify-ui-rise.mjs`: bar counts, cancel, ownership, lanes, Stop/seek/Panic/load, tempo, not playing, loop; `check-scenes` 36 → 52 | `2e42e6e` |
| Layout | 1180–1279 mouse tier, inspector fits 1280×800 and 1024×768, 1366×640 drawer, Output fold remembered | `ccf3ece` |
| Layout tests | Viewport checks for all of the above, plus 375 px no sideways scroll and 44 px targets | `11b4944` |
| Docs | `docs/releases/RC_MANUAL_CHECKLIST_11-19-2026.md`, `docs/NIGHT8_SPEC.md` | `fa682c9`, `566d477` |

## Decisions

| Decision | Why |
|---|---|
| Three lane slots (`staged`, `scene_lanes`, `build_lanes`) moved by value | Accept-then-claim makes staging transactional with no allocation on the audio path |
| No DSP change for slow Rise | Measured a staircase at 70 bpm (up to 141 ms flat per 16th); Chris listens first |
| Output fold saved like the knob-drag preference | Same localStorage pattern as `knobPrefs.tsx`; default folded |
| Knob-drag preference moved into the inspector tab row | Recovers the height that let 1024×768 fit, knobs stay 48 px |

## Gates (integrated branch)

| Gate | Result |
|---|---|
| `cargo fmt --check`, `clippy --all-targets -D warnings` | clean |
| `cargo test --release` | 292 pass, 1 ignored (filter-step measurement) |
| wasm | 240,185 → 240,448 B (+263) |
| bench (same run) | build +0.3%, lanes +0.4% vs plain |
| typecheck, lint, check:scenes | pass (lint: the 5 known hook warnings) |
| `verify:web` | pass |
| `verify:desktop` | pass, 10/10 steps |

Agents' runs: Silas's first `verify:desktop` failed the known "held arrow" editor flake
under load, then passed 10/10; Lacey's first run failed 4 of her own new checks (hidden
Output knobs counted), fixed in `11b4944`.

## Not done here (needs Chris)

Listening (Rise at 70–140 bpm, filter stepping, live vs WAV), the Linux candidate rebuild
and .deb checks, MCP resync before rc.2, and the 7 open questions in `NIGHT8_SPEC.md`.

# Night 8 session log: transitions (11-19-2026)

Branch `night8/transitions`, worktree `~/ai-repo/bckgrnd-night8-fills`, from main
`393bed4` (PR #10, the stabilize pass). Built to `docs/NIGHT8_DECISIONS.md` in Chris's
priority order. Branches merged in: `night8/adrs` (Dara), `night8/fill-ui`,
`night8/crash-v4` (Vivek), `night8/layout2` (Lacey). Engine by Silas on this branch.

## What changed

| Area | Change |
|---|---|
| Engine | `queue_fill_at` (phrase 2/4/8/16, late press rolls to the next phrase, loop wrap counts); `queue_fill_into` (fill + scene, atomic); `queue_build_with` (Rise + Fill); accent on scene/Fill into/Rise; events 51–53, reason 11. `docs/NIGHT8_PROTOCOL.md` |
| UI | Fill at (Next bar · Phrase end) + phrase bars; Fill → Drop beside Fill; Finish with Fill on Rise; prefs saved (Rise bars now saved too) |
| Project | Version 4: required boolean `crash` per scene; v1–v3 files and v3 snapshots migrate on read; originals untouched until Save; `.bak` keeps v3 |
| Crash | "Crash on launch" in each pad's menu, bolt + "Crash ·" mark; one undo step; status "Drop active, with a crash" |
| Layout/a11y | Scene toolbar 108 px at every mouse width; pickers are radio groups, toggles are switches, fill buttons `aria-disabled` with reasons; phone targets ≥ 44 px |
| ADRs (draft) | 020 phrase fills, 021 linked atomic requests, 022 crash accent, 023 project v4 |

## Decisions made in the build (per Chris: decide by intent)

| Call | Why |
|---|---|
| v4 bump, field `crash` (boolean) | ADR-014 completeness; `accent` already names a note field |
| Fill → Drop over a queued plain Fill upgrades it | Forgiving, not refusing |
| Fill disabled while a Rise ends with a fill | One fill slot; say why instead of a silent refusal |
| Fill → Drop targets slot 4, named after it | Predictable; follows a rename |
| Crash available on every scene, off | Explicit; Chris said others don't *need* one, not that they can't |

## Gates (`night8/transitions` before layout; layout pass re-ran the app suites)

| Gate | Result |
|---|---|
| cargo fmt / clippy `--all-targets -D warnings` | clean |
| cargo test | 324 pass, 1 ignored |
| wasm | 240,448 → 246,024 B (+5,576, +2.3%) |
| bench, same run | build +1.1%, lanes +1.3% vs plain; Fill into costs nothing measurable vs its Night 3 control |
| Existing renders | bit-identical to main (90 s parity render) |
| typecheck / lint / check:contract / check:scenes / phpunit | pass (lint: the same 5 warnings) |
| verify:web | pass, 8/8 |
| verify:desktop | pass, 10/10 (1,005 browser checks after the layout pass) |

## Waiting on Chris

Listening: Fill → Drop and Rise + Fill at 70/105/140 bpm, crash level alone and merged,
slow Rise stepping. ADRs 020–023 to accept. MCP resync + npm publish to ship with v4.

# Night 9 session log (11-24-2026)

Baseline `main` 5e2e809 (Night 8 merged). Integration branch `night9/run` merges three
task branches; the MCP work is on `night9/mcp-v4` in bckgrnd-msc-mcp.

## What changed

| Task | Commits | Result |
|---|---|---|
| 9A host requests | `49f896b` | One record per request id (`RequestBook`). A scene canceled over a running Rise no longer blanks Drop. Following a Rise writes exact values, not float32 copies (a saved project could not reopen) |
| 9A audio thread | `473d13c` | Tone notes no longer allocate in `process()`; ported from bf21398 on `claude/tender-sagan-stmwjt` |
| 9B fill styles | `ea7cd66`, `3608cbd`, `9498552` | Classic (default, byte-for-byte the old fill), Simple, Busy, Syncopated. PHP generates them; shipped as `fillStyles` beside the track; app preference `bckgrnd-msc:fill-style`; used by Fill, Fill → Drop and Rise + Fill |
| 9C inspector | `c5d9385` | Short-window rack: 1366×640 fits; Output open fits at 1280×800 and 1024×768 |
| 9C toolbar / Compare | none | Investigated only; recommendation below |
| Docs | `9567b63` | ADR-024 (draft) and amendments to ADR-015, 016, 019; NIGHT8_PROTOCOL fill index |

## Decisions made in the build

| Call | Why |
|---|---|
| Styles beside the track, not in `track.fills` | A saved project names its track by a hash of the track JSON; changing `fills` would flag every saved project and the MCP would refuse them (ADR-024) |
| Fill Style menu in the Scenes header | The Fill row was full at 900–1280 px; there it kept the toolbar at 108 px |
| Compare A/B not moved | No spot holds it without adding a row when Rise or Phrase end is on. Recommend folding it behind a header toggle (toolbar 70 px by default) |
| Ported the WIP branch's fixes, didn't merge it | Its own message says "a record to port from, not something to merge" |

## Gates (`night9/run`, integrated)

| Gate | Result |
|---|---|
| cargo fmt / clippy `--all-targets -D warnings` | clean |
| cargo test | 330 pass, 1 ignored |
| no-alloc test | 7/7 (4 fail on main's engine) |
| wasm | 246,024 → 245,282 B (−742) |
| bench | flat, +0.2 to +0.7% (noise) |
| Renders | 20 tracks × 44.1/48 kHz × plain and under Rises: 80/80 bit-identical |
| phpunit | 286 tests, 19,050 assertions |
| verify:web | 8/8 |
| verify:desktop | 10/10, 1,082 checks |
| MCP (branch) | v4 read, v3 migrate, v5 refused; vitest 74/74; parity 48/48 byte-identical |

## Waiting on Chris

Listening: the four fill styles on each track kind (none listened to). ADR-024 and the
three amendments to accept. The Compare A/B fold. MCP release (version, changelog,
npm publish) together with the next desktop build.

# Night 9B session log (11-24-2026)

Continued on `night9/run` from 5fed84b (PR #12). Chris approved the Compare A/B fold.

| Task | Commits | Result |
|---|---|---|
| Random and Rotate | `224a7fb`, `c89f1fc` | Resolved when a fill is queued; Rotate cycles Classic → Simple → Busy → Syncopated; Random is seeded, never repeats, only the track's styles; a pick moves on only when a fill starts playing; menu and Fill button name the next pick |
| Review: effective style | `224a7fb` | A track without `fillStyles` now says Classic, not the chosen style (CodeRabbit) |
| Review: Panic under a Rise | `ba64537`, `fb672bf` | Panic or auto-mix with a scene queued over a running Rise no longer leaves the knobs half-risen (CodeRabbit); ADR-016/019 amendment wording fixed |
| Compare A/B fold | `3a04c94`, `b2c5440` | Header toggle, remembered (`bckgrnd-msc:compare-open`, closed by default). Toolbar 70 px folded, 108 while comparing, 900–1440 |
| Touch | `3a04c94` | 44 px taps for knob value, Reset, Echo time and inspector buttons; a press on an unavailable Fill shows the reason |

No engine, contract or PHP changes since 5fed84b, so the audio parity above still holds.
Gates for the final commit follow in the PR.

# Night 10 / 10B session log (11-25-2026)

Branch `night10/run`, worktree `~/ai-repo/bckgrnd-night10`, from `night9/run` at
`9611412` (PR #12, not merged yet). Spec: the Night 10B brief (Beat Repeat first,
recording second, one-beat fills moved to Night 11). Written up in
[docs/NIGHT10_SPEC.md](docs/NIGHT10_SPEC.md).

## Who owned what

| Area | Owner | Branch |
|---|---|---|
| PR #12 review fixes, `.env` packaging | main session | `night9/run` |
| Beat Repeat engine, worklet, host wiring, NIGHT10_PROTOCOL | Silas | `night10/beat-repeat` |
| Performance event contract v1, recording session | recording agent | `night10/recording` |
| Performance surface, state language, Repeat slot, Record indicator | Lacey | `night10/perf-ui` |
| ADR-025 (Beat Repeat), ADR-026 (performance take) | Dara | files on `night10/run` |
| One-beat fills | fills agent | `night10/beat-fills` (parked) |

## Work

| Task | Commits | Result |
|---|---|---|
| PR #12: double Panic under a Rise | `c57013d` | A second cancel with no Rise no longer drops one still closing (CodeRabbit) |
| PR #12: stale reason notice | `c57013d` | A press's reason notice clears when the status line moves on (CodeRabbit) |
| PR #12: fixed delays in fill checks | `9611412` | Checks wait for the expected status line (CodeRabbit) |
| `.env` in a packaged build | `fecea69` | NativePHP copies `.env` by design; the deny-list now strips secret-shaped keys, pinned by `NativeEnvCleanupTest`. No secrets read |
| **Beat Repeat** | `f8129d1`, `729ede4` | Gesture kind 3, 1/4 · 1/8 · 1/16 (default 1/8), next grid line, 2.5 ms seams, 8 ms release. Wasm **+5,029 B (+2.1%)** |
| **Performance events v1** | `7948116`, `cd1014f`, `76cafcc`, `65808fa`, `fa219a5` | Applied scene, fill and Rise events at song steps; Start, Stop, Clear in memory; developer log |
| Performance surface | `a8d0119`, `2f9e05f` | One surface for Scenes and Deck, Hold FX row, rest/queued/active/held states. Toolbar still 70 px |
| Record indicator | `81347f3` | Hollow, pulsing or solid dot in the save cell; Clear when stopped; 44 px on touch |
| Repeat check flake | `c007db9` | The lost-capture check released a capture still pending (Chrome fires no event then). Fixed in the test; **23 of 24** standalone runs pass |
| ADRs | `0e6e860`, `39ac28d` | ADR-025 and ADR-026, both **draft** |

## Decisions

| Decision | Why |
|---|---|
| Beat Repeat loops the pre-master feed (after the stem sum, before the master chain) | One slice of the whole mix, and the master chain still shapes it. ADR-025 |
| The Repeat division is a viewer preference, not mix state | It's a performance setting, like the Fill style. Not in scenes, projects or renders |
| A brake, backspin or scratch ends a repeat (event 21, `b = 1`) | The platter takes the deck; a held loop over it would fight the gesture |
| A take records only applied events | Queued, canceled and replaced requests were never heard. ADR-026 |
| A take ends on Stop, Panic, a track change or auto-mix | One take is one uninterrupted run of one track. Cue and seek keep it |
| `cancelled` stays in the v1 contract | It matches `scenes.ts`'s status words; renaming only the contract would split them. Parked |

## Order deviations

| Spec said | Did | Why |
|---|---|---|
| Night 10 plan: one-beat fills (10C) | Moved to Night 11 | The Night 10B brief replaced the plan |
| Agents in parallel | Lacey round 3 and ADR-026 waited about 3.5 hours | Rate limit (resets 5:10 am); resumed at 8:38 am |

## Skipped or not claimed

| Item | Why |
|---|---|
| Listening to Beat Repeat | Chris's ears; not claimed |
| npm publish, Netlify deploy, Linux rc.4 | Chris's steps |
| Browser/installed-native render parity leg | Needs `NATIVE_CDP`; Node parity only |
| Replay, timeline, export of a take | Nights 12–14 by plan |

## Final gates (`3fda197`, under heavy)

| Gate | Result |
|---|---|
| cargo fmt --check | Pass |
| clippy --all-targets -D warnings | Pass |
| cargo test --release (no_alloc included) | **344 pass**, 0 fail, 1 ignored (as before) |
| Beat Repeat bypass | **80 of 80 renders bit-identical** (Silas, `f8129d1`) |
| build:netlify (engine, worklet, app, static) | Pass |
| typecheck | Pass |
| lint | 0 errors; 5 warnings, all on main before Night 10 |
| verify:web | **9 of 9 stages ok** (contract, scenes, recording, editing, typecheck, lint, dist audit, static library/audio, static projects) |
| verify:desktop | **11 of 11 stages ok**; 1,224 ok checks; PHPUnit 308 tests, 19,072 assertions |
| verify-ui-repeat standalone | 23 of 24 after `c007db9` |
| Installed native app | Skipped (needs `VERIFY_NATIVE=1` and the installed app) |

The first gate run stopped during verify:desktop at a 10-minute limit set by mistake;
verify:desktop was rerun alone and passed.

# Night 11 and 11B session log (11-26-2026 and 11-27-2026)

Branch `night11/run`, worktree `~/ai-repo/bckgrnd-night11`, from `night10/run` at `a362eea`
(PR #13, not merged yet). Night 11 was the Thanksgiving morning brief; Night 11B, the Black
Friday brief, finished it and added take files and a timeline preview. Both land on this one
branch to keep the PR backlog down. Written up in [docs/NIGHT11_SPEC.md](docs/NIGHT11_SPEC.md).

## Who owned what

| Area | Owner | Branch |
|---|---|---|
| Integration order, PR #12 threads, merges, gates, MCP resync | main session | `night11/run` |
| Repeat events 61/62, the onset serial, bypass hashes | Silas | `night11/engine-rec` |
| Beat-fills QA, Dara's three fixes, Panic investigations | Tara | `night11/fills-qa`, `night11b/panic` |
| Take v2, export, `initial`, opening a take | recording agent | `night11/recording`, `night11b/takes` |
| Events drawer, Fill length pill, Arrangement timeline | Lacey | `night11/drawer`, `night11b/timeline` |
| ADR-027, ADR-026 v2 amendment | Dara | on `night11/run` |

## Work

| Task | Commits | Result |
|---|---|---|
| **One-beat fills** | `5ce2fba`, `2e495cd` | PHP beat recipes beside the track; Bar (default) or Beat; all styles and modes; Fill into Drop and Rise with Fill. QA: phrase lines, loop wrap, cancel, old projects |
| Fill length wording and guard | `2e495cd` | Beat plays only when beat fills loaded; "last beat of bar N" wording (Dara's review) |
| **Repeat events and onset serial** | `507d209` | Events 61/62 with token, step, division or reason; a fifth event column with the onset serial. Wasm **+739 B** |
| **Take v2 and export** | `defaae2`, `6952787`, `75de437` | Onsets, passes, repeats, fill length; `bckgrnd-take-<track>-<date>.json` |
| Events drawer, Fill length pill | `015673b`, `132b659` | Collapsed by default; toolbar still **70 px** |
| **State at Record** | `72c29aa` | `initial`: scene, full mix, fill, repeat division, loop. v2 amendment |
| **Opening a take** | `72c29aa`, `69b6139`, `9fcb7af` | View only; plain-English errors; one shared validator |
| Tolerant reader | `42a3bad` | A take still opens after a parameter or stem is added or removed |
| **Arrangement timeline** | `e3ef8c2`, `2ac076e` | Read-only sheet: bars, four lanes, inspector, zoom 8–256 px/bar |
| Panic diagnostics | `19c7a1a` | The mixing Panic check records the worklet port; no root cause found |
| Gate fixes | `c655135` | The take input's accessible name; project checks pick the project input |
| ADRs | `d80d522`, `18d6e46`, `b13b92f` | ADR-027 and the ADR-026 v2 amendment, both **draft** |
| PR #12 review threads | — | **3 of 3** resolved on GitHub, each with the fixing commit |

## Decisions

| Decision | Why |
|---|---|
| Night 11B lands on `night11/run`, not a new stacked branch | Five PRs were open; one more layer, not two |
| `initial` amends v2 instead of a v3 | No v2 file was ever pushed or released |
| A reader requires no mix id | Adding a parameter must not lock old takes out (Dara) |
| Opening a take is view only | Replay is Night 13; loading its mix would overwrite the live state |
| The timeline opens from the events drawer | No room in the transport at 1180–1280 px or on a phone (Lacey, measured) |
| The worklet event field stays `s` | The recorder reads `e.s`; renaming one side alone would lose serials silently (Silas) |

## Skipped or not claimed

| Item | Why |
|---|---|
| Listening to beat fills, Beat Repeat | Chris's ears; not claimed |
| Installed native app | Needs `VERIFY_NATIVE=1` and the installed app |
| npm publish, Netlify deploy | Chris's steps |
| The Panic failures' cause | Not reproduced in 48 load runs; diagnostics left in |
| Timebox | Night 11 ran hours over (agents hit a usage limit); 11B ran about 2½ h |

## Final gates (`c655135`, under heavy)

| Gate | Result |
|---|---|
| cargo fmt --check, clippy -D warnings | Pass |
| cargo test --release (no_alloc included) | **370 pass**, 0 fail |
| Bypass renders | **120/120** identical to main `5e2e809`; **160/160** to `5ce2fba` with Beat Repeat (Silas) |
| build:netlify, typecheck, lint | Pass; lint 0 errors, the same 5 warnings |
| verify:web | **9 of 9** stages ok |
| verify:desktop | **11 of 11** stages ok; **1,516** ok checks |
| PHPUnit | **OK, 318 tests**, 31,596 assertions |
| Wasm | **251,517 B** |
| MCP resync | See the MCP PR (parity against `c655135`) |

The first full run on `d253f35` failed two checks, both from the new hidden take input; fixed
in `c655135` and the browser stages rerun. The base run on `13752e0` failed the mixing Panic
check once; the final runs passed it.

# Night 12 session log (11-28-2026)

Branch `night12/run`, worktree `~/ai-repo/bckgrnd-night12`, from `night11/run` at `aad127b`
(PR #14, not merged yet). Spec: the Night 12 brief (the arrangement editor). Written up in
[docs/NIGHT12_SPEC.md](docs/NIGHT12_SPEC.md). Paused 1:05–2:03 AM for a usage limit.

## Who owned what

| Area | Owner | Branch |
|---|---|---|
| PR review state, merges, gates, docs | main session | `night12/run` |
| Arrangement model, contract, history, files | recording agent | `night12/model` |
| Arrangement editor UI | Lacey | `night12/editor-ui` |
| Stale telemetry after Panic | Tara | `night12/panic` |
| ADR-024 to 027 review, ADR-028 | Dara | on `night12/run` |

## Work

| Task | Commits | Result |
|---|---|---|
| PR review state | — | #12, #13, #14 and MCP #5: **0** unresolved threads. CodeRabbit skips #13/#14 (not into `main`) |
| ADR review | `0d11cf0` | 024–027 checked against `aad127b`; stale details fixed; recommendations for Chris |
| **Arrangement model** | `3a5b631`, `b231cae`, `10a85d3` | `bckgrnd-msc/arrangement` v1; linked pairs folded; snapping; conflict refusal; 200-step undo; save and open. 68 checks, 22 of 22 mutants caught |
| **Editor UI** | `58b725d`, `e6a1022`, `c2896e2` | Toolbar, drag and keys, editable inspector, conflicts, resizable drawer. 94 editor checks |
| ADR-028 | `705186e` | The working arrangement contract, **draft** |
| **Stale telemetry fix** | `b2181df` | Forced in a test (fails on the old code); transport serial echoed in telemetry |
| Docs | `59f71a6` | Stale timeline and fill-style lines |

## Decisions

| Decision | Why |
|---|---|
| An arrangement is its own document | The take stays what was performed (ADR-028) |
| Linked pairs fold into one event | Orphans can't exist, rather than being checked for |
| Conflicting edits are refused | A working arrangement is always valid; a reason is always shown |
| Canceled Rises are dropped from a take's arrangement | The take has no step for where it was cut |
| A take's arrangement gets 16 bars or 4 past the take | A one-scene take made a one-bar arrangement with no room to edit |
| No MCP resync tonight | Only a new contract file changed; the MCP doesn't read it |

## Skipped or not claimed

| Item | Why |
|---|---|
| Listening | Chris's ears; not claimed |
| That the stale frame caused the suite failures | Likely, not proven: no run showed a long enough stall |
| Installed native app | Needs `VERIFY_NATIVE=1` and the installed app |
| Split, multi-select, length control | Stretch; parked |
| npm publish, deploy | Chris's steps |

## Final gates

| Gate | Result |
|---|---|
| cargo fmt, clippy -D warnings | Pass (`10a85d3`) |
| cargo test --release (no_alloc included) | **370 pass**, 0 fail (`10a85d3`; no Rust changed after) |
| PHPUnit | **OK, 318 tests** (`10a85d3`) |
| typecheck, lint | Pass (`3d3cf21`) |
| build:netlify, verify:web | Pass (`3d3cf21`) |
| verify:desktop | **11 of 11** stages, **1,658** ok checks (`3d3cf21`) |
| Wasm | 251,517 B, unchanged |
| Render parity | No engine change; bypass unchanged from Night 11 |

# Night 12 parking lot pass (11-28-2026, morning)

Branch `night12/parking` from `night12/run` (`4cec3e2`, PR #15). Chris: "go ahead and push
and do parking lot". `night12/run` was already pushed to both remotes; this pass works the
Night 12 and 11B parking lot items that need no decision from Chris.

## Work

| Item | Commit | Result |
|---|---|---|
| **Arrangement length** | `5e962e9`, `4b95e29` | `setLength`, refused under `minLength()`; Length field (- and + by 4 bars, or typed) with nothing selected |
| **Multi-select** | `5e962e9`, `4b95e29` | Selection is a list; Shift or Ctrl/⌘ click; a conflict selects all its events; Delete and arrows act on all |
| **Take inspector shows `initial`** | `4b95e29` | "At Record": tempo, swing, scene, fill, repeat, loop |
| **Stalled audio thread** | `29bd71f` | "Audio has stalled" alert after 1.5 s with no telemetry while playing; clears itself |
| Check fixes | `a048d75` | Three timing and order mistakes in the new UI checks, not app bugs |
| Model checks | `5e962e9` | **90** checks (was 68), **29** mutants (was 22), all caught |

## Decisions

| Decision | Why |
|---|---|
| Group nudge uses the coarsest grid among the selection | Every event stays on its own grid; no event drifts off it |
| A stall is said, not acted on | A stall can clear itself; stopping the transport would be a guess |
| Drag still moves one event | A group drag needs a ghost per event; parked |
| No chris-voice pass on ARRANGEMENT.md | A developer contract, like PERFORMANCE_EVENTS.md |
| No ADR | No file format, dependency or boundary changed; `lengthBars` was already in v1 |
| No MCP resync | No engine or shared contract file changed |

## Skipped or not claimed

| Item | Why |
|---|---|
| MCP resync for `arrangement.json` | Waits on PR #15 merging |
| `58b725d wip(ui):` | Rewriting history under a merge; left |
| Listening, installed native app | Chris's steps |

## Final gates

| Gate | Result |
|---|---|
| cargo fmt, clippy -D warnings | Pass (`29bd71f`) |
| cargo test --release | **370 pass**, 0 fail (`29bd71f`; no Rust changed) |
| PHPUnit | **OK** (`29bd71f`) |
| typecheck, lint | Pass; lint has the same 5 warnings as `night12/run` |
| build:netlify, verify:web | Pass (`a048d75`) |
| verify:desktop | **12 of 12** stages, **1,709** ok checks (`a048d75`, was 1,658) |
| Wasm | 251,517 B, unchanged |

# Night 13 session log (11-29-2026)

Branch `ccr-19b2d875-gdlrlf`, a cloud session, from `night12/parking` at `6c5577f` (PR #16,
not merged; it stacks on #15 at `4cec3e2`). Spec: the Night 13 brief (arrangement
playback). Written up in [docs/NIGHT13_SPEC.md](docs/NIGHT13_SPEC.md). One session, no
agents. Timebox about two hours.

## Work

| Task | Where | Result |
|---|---|---|
| **Compiler** | `frontend/lib/arrangement-player.ts` | Arrangement + project → a flat cue program. Refuses conflicts, another track, a missing scene, beat fills a track lacks. A missing `initial` id starts from its default and says so (the Night 11B parking-lot rule) |
| **Player** | `engine-core/src/arrangement.rs` | Cues run inside `process()` through the live scene, fill, build and Beat Repeat paths, one position per onset, never wrapping with the song. Loop wrap puts the song back on step 0 and the initial state back. Lanes swap with an undo journal |
| Ending | same | Completion, Stop, `arrangement_stop`, Restart, Play, Panic and a track load each end it with their own reason and put back the mix, tempo, swing, loop, division and latch from before Play |
| Live commands refused | `lib.rs`, `fills.rs`, `build.rs` | Reason 12 for scenes, fills, builds and patterns; gestures, cue, loop, brake, backspin, scratch and nudge do nothing |
| Host | `engine.ts`, `engine-processor.ts` | One `arrangement` message; telemetry `[16]` position, `[17]` pass; ids from `0x40000000` go to `onArrangementEvents` only, never the request books or a take |
| **UI** | `ArrangementDrawer.tsx`, `instrument.ts`, `app.tsx` | Play/Stop, Restart, Loop and the position in the drawer's toolbar; a playhead; the sounding event outlined; edit tools step aside; the performance area and inspector inert; a take recording ends at Play |
| ADR-030 | `docs/adr/` | **Draft.** 029 left for the take v2 split |

## Decisions

| Decision | Why |
|---|---|
| The engine runs the program, the host only compiles it | The engine's clock is the only one that doesn't drift, and the Night 14 render needs the same player |
| Cues go through the live paths, placed due on their own onset | One implementation of what a fill, a Fill into, a Rise and a repeat sound like |
| A Rise + Fill's fill is placed on its last bar, not queued at the Rise's start | Live, the Rise's fill holds the one fill slot from the start; an arrangement may have a plain fill earlier in the Rise |
| Bar 1 plays from song step 0 | The arrangement records no song step for bar 1; adding one is a format change (parked) |
| Initial lanes are the project's at Play | Take v2's `initial` has no lanes |
| A Rise + Fill plays Classic, a bar | The `rise` event has no fill style or length (ADR-028); the Fill menu is a live preference |
| Playback leaves no trace | The UI never followed it (inert), so the engine puts back what the UI still shows |
| Completion live = Stop (tails cleared); render = `end_score` | Matches the app's Stop; the header's end mode keeps the render's tails |
| No seek, pause or resume | Stretch; a partial state (half a Rise, a held repeat) would be guessed |
| No MCP resync | No contract the MCP reads changed; renders without an arrangement are byte-identical; this session can't push to the MCP repo |

## Panic

The two intermittent Panic checks ("repeat: Panic stops the transport", "mixing: Panic
abandons the mix") both passed in the one full `verify-ui` run. One run proves nothing about
an intermittent failure; they stay open in the parking lot with their diagnostics. Arrangement Panic was traced by reading and tested: the worklet handles `play`
then `panic` in order, the engine ends the arrangement inside `panic()` after the cancels
and before the latch goes, and the host drops telemetry older than either command (both
carry the transport serial). No retry was added anywhere.

## Skipped or not claimed

| Item | Why |
|---|---|
| Listening | Nobody listened. Event timing is tested; the sound is not |
| Installed native app, `verify:desktop` in full | No installed app in a cloud container; the browser stages ran against `php artisan serve` |
| Browser and native render-parity legs | `tools/verify-render-parity.mjs` needs `NATIVE_CDP`. The engine-level parity ran instead (below) |
| Bit-exact audio across restarts | The engine's noise is one stream per thread (Night 11 parking lot). Events repeat exactly |
| npm publish, deploy | Not asked; not done |

## Final gates (`7a98c6a`)

| Gate | Result |
|---|---|
| cargo fmt --check, clippy --all-targets -D warnings | Pass |
| cargo test --release (no_alloc included) | **382 pass**, 0 fail, 1 ignored (329 lib, was 319; no_alloc 10, was 9) |
| Engine render parity, no arrangement loaded | **40 of 40** render hashes identical to `6c5577f` (`examples/render_hashes.rs`: 20 tracks, plain and with a live scene, fill and Rise) |
| check-arrangement-player | **29** pass (compiler, then compiled programs on the built wasm) |
| check-arrangement --mutants, contract, scenes, recording, editing | Pass |
| typecheck, lint | Pass; lint the same 5 warnings |
| verify-ui (full, `php artisan serve`) | **1,111 ok, 1 fail**: "playback: Stop ends it" read `data-playing` before the telemetry frame after the stop event. Fixed in the check (`7a98c6a`, waits up to 5 s, prints what it read); the playback checks then passed 3 runs of 3 |
| Both old Panic checks | Passed in that run |
| PHPUnit | 318 tests, **3 fail**, the same 3 on the untouched `6c5577f` in this container (root, PHP 8.3) |
| Wasm | **263,869 B** (+12,352, +4.9%) |
| verify:web, verify:desktop as suites, build:netlify | Not run as suites: the stages above ran one by one; no static build or Netlify build was made |
| Installed native app, browser/native render parity | Not run (no installed app) |

## Stacked PRs

Integration order is unchanged and bottom-up: #12 (`night9/run`) → #13 → #14 → #15 →
#16 → this branch. MCP #5 (synced to `aad127b`, Night 11) follows #14; resync the MCP once
#15 and #16 are in. No PR opened for this branch.

# Night 14B session log

Branch `claude/cool-pascal-bl8imi`, started 12-01-2026 from PR #17
(`ccr-19b2d875-gdlrlf`, `81ea715`). Spec: `docs/NIGHT14_SPEC.md`. ADR-031 (draft).
MCP: PR #5's branch `night11/mcp-integration`, `be29a85` → `587f8d8` (synced from `860011d`).

## Work

| Part | Files |
|---|---|
| Integration review | #12–#16 are ancestors of #17; #18 is a second Night 13 player, not in #17 |
| Engine | `arrangement_end_offset`, `reset_noise` (`arrangement.rs`, `dsp.rs`, `lib.rs`); `render_tests.rs` (6); no_alloc +1 |
| Offline render | `frontend/lib/arrangement-renderer.ts`; `export-worker.ts`, `export.ts` stream chunks; `ArrangementWire` moved beside its compiler |
| Export UI | `frontend/ui/ExportSource.tsx` in `ProjectMenu.tsx`; `projects.ts` `exportArrangement`; `instrument.ts` exposes `fillLibrary`; styles |
| Shared runtime | `renderArrangement`, `estimateArrangement`, `compileForRender`, `renderContext`, `validateArrangement`, `openArrangementText` for the MCP |
| Checks | `tools/check-arrangement-render.mjs` (39, in the suite), `tools/verify-ui-export.mjs` (19, in verify-ui) |
| Docs | NIGHT14_SPEC, ADR-031, INDEX, this log, PARKING_LOT |

## Decisions

| Decision | Why |
|---|---|
| Build on #17, leave #18 out | #17 has #12–#16 and the playback the brief names; two players can't both ship |
| The engine reports the end sample | A TypeScript end-frame prediction would be a second clock, and wrong by the step clock's rounding |
| Tail = exactly 2 s, then a 20 ms fade | A stated, exact duration; the fade so no file ends on a click |
| `reset_noise` at render start, not a seeded per-engine noise | Repeatable to the byte without changing every existing render's bytes |
| Stream chunks out of the worker; cap 30 minutes | Constant worker memory; the main thread's Blob and the desktop's PHP hand-off still hold the whole file |
| Current mix stays the default source | The one-click mix export, the desktop menu and their checks don't change |
| No waveform | Nothing is rendered before Render; drawing one would be invented |
| MCP flags tied to Night 15 tool names | They stay false until the tools exist: nothing unsupported is advertised |

## Skipped or not claimed

| Item | Why |
|---|---|
| Listening | Nobody listened to an export. Timing, length, determinism and tails are measured |
| Installed native app, `verify:desktop`, browser/native render parity | No installed app or `NATIVE_CDP` in a cloud container |
| Full `verify-ui` run | Its playback stage and the new export stage ran on their own |
| npm publish, deploy, Netlify build | Not asked; not done |
| PRs | None opened. The app branch is #17 plus five commits; MCP PR #5 was fast-forwarded |

## MCP (Phase D)

| Gate | Result |
|---|---|
| sync-engine `--expect-commit 860011d` | Pass, after generating the variation catalog (a static-build output) |
| typecheck, lint | Pass |
| vitest | 87/87 (+3 arrangement runtime) |
| verify-parity `--baseline .vendor-previous` | 48/48 byte-identical |
| test:package | Pass |
| Capabilities | `arrangement_rendering`, `arrangement_editing` false (no tools); `engine_features.arrangement_version` 1, `arrangement_offline_render` true |
