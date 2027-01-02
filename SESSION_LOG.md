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

# Night 13B — arrangement playback (11-30-2026)

Branch `night13/playback` from `night12/parking` (`6c5577f`, PR #16). Brief: "Night 13B /
14 — Arrangement Audio Export". No Night 13 work existed (no branch on either remote, no
unpushed or uncommitted work in any worktree), so this session took the brief's own rule:
finish playback, defer the WAV export. The export is planned in `docs/NIGHT14_SPEC.md`.

## Work

| Item | Commit | Result |
|---|---|---|
| **Rust cue player** | `3a1a078` | `engine-core/src/arrange.rs`: every kind on its arrangement step, steps on the onset serial, end of score, ended by anything through `interrupt` |
| **Shared compiler** | `3a1a078` | `frontend/lib/arrangement-playback.ts`, no DOM: cues, scene vectors, start state, notes |
| Worklet, host | `3a1a078` | `arrangement` message, telemetry `[16]`, `inst.arrangement.play()`, `stopPlayback()`, `playback` |
| **Play / Stop and a playhead** | `e25a7c0` | First button of the edit toolbar; acid playhead across the lanes; how it ended on the status line |
| Docs | this commit | `docs/ARRANGEMENT_PLAYBACK.md`, `docs/NIGHT14_SPEC.md`, ADR-030 (draft, Dara), PARKING_LOT |

## Decisions

| Decision | Why |
|---|---|
| One scheduler, in Rust | Live, offline and MCP feed the same cues to the same engine; a JS scheduler can't be sample-accurate inside a 128-frame block |
| Requests asked one onset ahead through the public paths | Every existing rule and event (fills, Fill into, Rise + Fill, crash, refusals) applies unchanged |
| A missing start setting plays as the mix has it now | The performer hears what they were hearing, never a default they didn't choose (closes the 11B parking lot item) |
| Fills with no style and Rise fills: the take's style, else Classic | Random and Rotate would make one arrangement play differently each time |
| The end lets the tails ring | An end of score, not a Stop |
| Presses still play over an arrangement | Locking is Chris's call (PARKING_LOT) |
| ADR-030, not 029 | 029 is held for the take v2 split |

## Skipped or not claimed

| Item | Why |
|---|---|
| **WAV export, export UI** | Deferred by the brief's rule; plan in `docs/NIGHT14_SPEC.md` |
| A scene's pattern lanes in playback | Parked; said in the compiler's notes |
| MCP resync | Waits on the stack merging |
| Listening, installed native app | Not done; Chris's steps |
| Push, PR | Waiting for Chris |

## Final gates (`e25a7c0`)

| Gate | Result |
|---|---|
| cargo fmt, clippy -D warnings (native and wasm32) | Pass |
| cargo test --release | **381 pass**, 0 fail (was 370; 10 `arrange_tests`, 1 `no_alloc`) |
| PHPUnit | **OK** (318 tests) |
| typecheck, lint | Pass; lint has the same 5 warnings as before |
| build:netlify, verify:web | Pass |
| verify:desktop | **12 of 12** stages, **1,717** ok checks (was 1,709) |
| Mutants on the new Rust tests | 2 of 2 caught (lead one onset late; no lease renewal) |
| Wasm | **256,719 B** (was 251,517, **+5,202 B, +2.1%**) |

**12-01-2026:** Chris accepted ADR-030. Pushed as PR #18 (base `night12/parking`).

# Mobile Night 1 — make it run (12-02-2026)

Branch `claude/tender-hamilton-9pbizm` (cloud session; the plan named
`mobile/night1`), from main at `1c726ad`. Regular roadmap paused for two mobile
nights. Plan and device checklist: [docs/mobile/NIGHT1.md](docs/mobile/NIGHT1.md).

## Decisions

| Decision | Why |
|---|---|
| `mobile/` is its own Laravel 12 app, fed by `scripts/sync-shared.mjs` (ADR-031, draft) | NativePHP Mobile bundles only the app it runs in; desktop and mobile packages both want `config/nativephp.php`, a provider and `native:*` commands |
| `mobile/nativephp.lock` pins the phone's PHP to 8.4 | NativePHP otherwise follows the host PHP, and on 8.3 it shipped 8.3.37 |
| `.wasm` served by a Laravel route | Not on the Android WebView's static list; the engine 404'd |
| Desktop token needs `Native\Desktop\Dialog` | NativePHP Mobile sets `nativephp-internal.running` too |
| `/diagnostics` is the Night 1 start page | Measurements on the device before trusting the app there |
| `nativephp/mobile-ui` installed and registered, unused | The plan's documented workflow; Night 2 may use native chrome |
| Portrait and landscape allowed on phones | Night 2 decides which the workspace keeps |
| README split into README, docs/GUIDE.md, docs/DEVELOPMENT.md | Chris asked for a neater, better-divided README; sections moved unchanged |

## Gates

| Gate | Result |
|---|---|
| Mobile PHPUnit (PHP 8.4.11) | **OK, 30 tests**: 11 mobile, 19 root API tests against the mobile kernel |
| Root PHPUnit (PHP 8.4.11) | 319 of 320; `ProjectFilesTest::test_failed_write_keeps_previous_bytes` fails only because the container runs as root |
| Root PHPUnit before/after the Blade change (PHP 8.3) | Identical: the same 3 environment failures, nothing new |
| `mobile/tools/verify-webview.mjs` (Pixel 5, Android routing) | **31/31**: all eight stems, 0 ms clock drift, 0 late telemetry frames, wasm via PHP as `application/wasm`, no request off 127.0.0.1 |
| typecheck, lint | Pass; lint has the same 5 warnings as before (`mobile/vendor` now ignored) |
| Android debug APK | **Built**: `native:run android` (Gradle `assembleDebug`, 4 m 10 s), 110 MB, `com.chrislanejones.bckgrndmsc`, target SDK 36, arm64-v8a, embedded PHP **8.4.28**. Bundle checked: engine wasm, worklet, app, library, shared PHP, contracts, diagnostics; no `APP_KEY` in the shipped `.env`. Install step failed as expected (no device) |
| Device (Pixel 5) | Not run: no phone attached to the cloud session. Chris's steps |

## Environment notes

The cloud container had PHP 8.3 and no Android SDK. A personal environment
`bckgrnd-msc` adds `dl.google.com`, `bin.nativephp.com` and `jitpack.io`. PHP 8.4.11 was
built from Ubuntu's source tarball into `/opt/php84`; SDK platform 36, build-tools 36,
NDK 27.0.12077973 and CMake 3.22.1 into `/opt/android-sdk`. None of that is in the repo.

# Mobile Night 2 — mobile workspace and native files (12-03-2026)

Branch `claude/tender-hamilton-9pbizm`, continuing Night 1. Plan and results:
[docs/mobile/MOBILE_NIGHT2_SPEC.md](docs/mobile/MOBILE_NIGHT2_SPEC.md); open items:
[docs/mobile/MOBILE_PARKING_LOT.md](docs/mobile/MOBILE_PARKING_LOT.md). No phone was
attached: everything below ran in the cloud container.

## Decisions

| Decision | Why |
|---|---|
| Phone workspaces (Mix, Pattern, Arrange, Projects) are `frontend/app.tsx` with `data-shell="mobile"` | The plan: no second React app. Gated on the shell's page mark and a phone-sized screen, so web and desktop phones keep Perform, Mix and Edit |
| `mobile-shell.js` stands in for the WebView's missing file chooser and download handler (ADR-032, draft) | NativePHP 4.9's Android WebView implements neither; every Import and Export was dead on the phone. The page's readers and validators run unchanged |
| `nativephp/mobile-share` 1.1.1 and `smronju/nativephp-document-picker` 1.1.2, pinned exactly | NativePHP has no official picker; the third-party one's Kotlin and Swift were read first (no permissions, copies into the app cache) |
| Projects saved through PHP's `ProjectFiles` in `storage/app/projects` | Same store as desktop; IndexedDB in the WebView is evictable and invisible to PHP |
| Exports upload in 4 MB chunks to `storage/app/outbox` | The WebView's request-body bridge caps a request at 16 MB; a WAV is larger |
| The deck stops when the app goes to the background, and says so | NativePHP never pauses the WebView; with no foreground service Android could kill it mid-song. Background audio stays deferred |
| Rotation releases held effects and the tempo bend | A finger mid-gesture during a layout swap could otherwise leave one held |
| Diagnostics record frame rate, slow frames and JS heap | So the Pixel 5 run gives the device's numbers, not the desktop's |
| `verify-projects.mjs` honours `PLAYWRIGHT_CHROMIUM` | It never launched in the cloud container; its siblings already did this |

## Gates

| Gate | Result |
|---|---|
| `mobile/tools/verify-webview.mjs` (Pixel 5 profile, Android routing, native UI stubbed) | **51/51**: four workspaces, eight stem rows without overflow, touch slider and Cut, drum step by tap, save/reload/reopen, project file out and in, WAV out (5.6 MB, two chunks) and shared, arrangement JSON out and in, back through sheet and workspace, background stop, landscape with eight faders, nothing off 127.0.0.1. 60 fps while playing, p95 frame 16.8 ms, JS heap 18.8 MB (desktop CPU) |
| Mobile PHPUnit (PHP 8.4.11) | **OK, 36 tests, 501 assertions** (7 new: page mark, project store, chunked outbox, picked-copy confinement, picker type, safe names) |
| Root PHPUnit (PHP 8.4.11) | 320 of 321: the root-uid `ProjectFilesTest` case, as Night 1 |
| `verify:desktop` | contract, scenes, recording, arrangement, editing, typecheck, lint, ui, editor, audio: **ok**. phpunit: the root-uid case. projects: stops at line 272 (a library-changed import is ignored); the pre-Night-2 build (`2bc3aa1`) stops at the same line. Root PARKING_LOT.md |
| Android debug APK | **Built**: `native:run android build-only-no-device` (Gradle `assembleDebug` 1 m 27 s), 124 MB (124,252,103 bytes), SHA-256 `0b261fbb571bf8709f4dd76c977357553fb326d0161e15302da2447529a9fb4a`, `com.chrislanejones.bckgrndmsc`, target SDK 36, arm64-v8a, PHP **8.4.28**, `nativephp.lock` unchanged. Plugins compiled in (`DocumentPicker.Pick`, `DocumentPicker.Save`, `Share.File` in the dex); permissions are NativePHP's own (internet, network state, vibrate, flashlight), none from the plugins; bundle 14.5 MB carries `mobile-shell.js` (byte-identical), the controllers and `platform-head`; no `APP_KEY` in the shipped `.env`; start page still `/diagnostics`. Install failed as expected (no device) |
| Device (Pixel 5) | **Not run.** Night 1's checklist plus the picker, Save dialog, share sheet, touch on glass, back, backgrounding and insets |
| iOS | Not built (no Mac). Reviewed only; no compatibility claimed |

## Environment notes

Same personal environment and toolchain as Night 1 (`/opt/php84`, `/opt/android-sdk`).
GitHub's zip downloads return 403 here, so the plugins were installed with
`composer install --prefer-source`. `native:run` needs `adb` on `PATH` even without a
device. The root browser checks need `PLAYWRIGHT_CHROMIUM=/opt/pw-browsers/chromium`.

## Next

The Pixel 5 run (`/diagnostics` first, then the workspaces and files). Then the regular
roadmap resumes.

# Mobile Night 3: the arrangement export, on the phone (12-03-2026)

Branch `claude/clever-franklin-9sjuqd` from main `43ff4ae`. Spec and results:
[docs/mobile/MOBILE_NIGHT3_SPEC.md](docs/mobile/MOBILE_NIGHT3_SPEC.md). No phone was
attached: everything below ran in the cloud container.

The brief was a NativePHP Mobile proof of concept ("Mobile Night 1"). Mobile Nights 1 and
2 are already on main (PR #20, #21), so the session didn't repeat them. What wasn't on the
phone was PR #19's Night 14 WAV export, and #19 can't merge: its Night 13 (`arrangement.rs`)
conflicts with the merged one (PR #18, `arrange.rs`) in 14 files. Chris chose to port
Night 14 onto main's player.

## Decisions

| Decision | Why |
|---|---|
| Port Night 14 onto `arrange.rs`; don't merge #19 | #18's player is merged and its ADR-030 accepted; #19 would replace it |
| `ended_at` set where `arrangement_ends_here` fires in `process()` | The render cuts on the engine's own end sample, as #19 did; main has no end modes, and its end is already #19's TAIL |
| The start folded into the project before `applyProject` (`startProject`), then `set_loop`, `set_repeat_division` | Live Play sends the same values (`instrument.ts` `play`); the master level stays the project's, as live |
| Scenes render without their lanes | That is what main's live playback plays (ADR-030); the export plays what Play plays |
| ExportGroup inside the shared `ProjectPanel` | The phone's Projects page is that panel, so the phone gets it with no mobile code |
| ADR-033, not 031 | 031 and 032 are the mobile shell's on main |
| A `MOBILE_NIGHT3_SPEC.md`, not a second Night 1 spec | `NIGHT1.md` and `MOBILE_NIGHT2_SPEC.md` exist; tonight is the third mobile session |

## Gates

| Gate | Result |
|---|---|
| `cargo test --release` (engine-core) | **OK**: 334 lib tests (5 new `render_tests`) and every integration suite, `no_alloc` included |
| `tools/check-arrangement-render.mjs` (built wasm, Warehouse) | **35/35**: render context = live context (cues, scenes, start); every cue on its step; 731,520 frames at 48 kHz against 731,429 nominal; header and size exact; start tempo honoured; same bytes twice and after a mix export; tail on/off identical before the fade; ≤ 64 Ki-frame chunks; cancel; four refusals |
| `verify:web` | **11/11 ok** (contract, scenes, recording, arrangement, editing, arrangement render, typecheck, lint, dist audit, static library/audio, static projects/export) |
| `verify:desktop` | contract, scenes, recording, arrangement, editing, arrangement render, typecheck, lint, editor, audio, projects: **ok**. ui: first run **failed one check**, "390x844: project dialog buttons are at least 44px" (the new export segments were 32 px); fixed (`3e4e90e`), then `verify-ui.mjs` alone **1,115/1,115**, the 19 export checks among them. phpunit: the root-uid case |
| Mobile PHPUnit (PHP 8.4.11) | **OK, 36 tests, 579 assertions** |
| Root PHPUnit (PHP 8.4.11) | 320 of 321: the root-uid `ProjectFilesTest` case, as Nights 1 and 2 |
| `mobile/tools/verify-webview.mjs` | **52/52** (one new): a 16-bar arrangement at 126 BPM rendered from the phone's Projects page, 1,559,040 frames against 1,558,857 nominal, 5.9 MB, out through the chunked upload and the share sheet; wasm through PHP as on Android; nothing off 127.0.0.1 |
| Android debug APK | **Built** from `3e4e90e` (first build 5 m 43 s with Gradle at one worker after Maven Central's 429; rebuilt after the touch-target fix through `native:run`, 3 s with the cache), 110,787,352 bytes, SHA-256 `8700a9a45fbcf7c5c4d24b7eff051d563d0f3c3c296dab067fa95be9a29de796`, `com.chrislanejones.bckgrndmsc`, target SDK 36, arm64-v8a, PHP **8.4.28**, `nativephp.lock` unchanged. Bundle 15.5 MB: engine wasm byte-identical to `public/wasm` (`7e2d6780…f931fa`), the export worker with the arrangement renderer, `app.js` with Render arrangement, `mobile-shell.js`; no `APP_KEY` in the shipped `.env`; start page `/diagnostics`. Permissions NativePHP's own |
| Device (Pixel 5) | **Not run.** Nothing was heard, touched or timed on a phone |
| iOS | Not built (no Mac) |

## Environment notes

This container started with PHP 8.3, no Android SDK and no wasm-pack. A background agent
built PHP 8.4.11 into `/opt/php84` (GD added afterwards: `native:run` needs it for the
launcher icon) and installed SDK 36, build-tools 36, NDK 27.0.12077973 and CMake 3.22.1
into `/opt/android-sdk`, plus wasm-pack and binaryen. JDK 21 was already there. Composer
fell back to git clones (GitHub's zip API refused it). Composer won't run scripts as root
here, so `composer test` was run as its two steps. `native:run` first failed for want of
`native:install android`, then GD, then Maven Central's 429; Gradle with one worker built
on the first try. A `build:static` under PHP 8.3 rewrote `public/library/basement.json`
(one rounding) and failed the API tests until it was put back; MOBILE_BUILD.md now says so.

## Next

The Pixel 5: install the APK (or build it with `composer android:run`), run
`/diagnostics`, then render an arrangement on the phone and time it. Then close PR #19
and PR #17 as superseded, and the regular roadmap resumes with Night 15.

# Mobile Night 4: hardware acceptance and integration (12-05-2026)

Branch `claude/funny-heisenberg-pa7ojs`, from Mobile Night 3's `7273d8b`. Spec and
results: [docs/mobile/MOBILE_NIGHT4_SPEC.md](docs/mobile/MOBILE_NIGHT4_SPEC.md). **No phone
was attached** (the cloud session had no computer connected): nothing was heard,
touched or timed on a device, and Phase C is a checklist,
[docs/mobile/PIXEL5_ACCEPTANCE.md](docs/mobile/PIXEL5_ACCEPTANCE.md).

## Decisions

| Decision | Why |
|---|---|
| Mobile Night 3's branch is the base; nothing merged from PR #17 or #19 | Checked file by file: their only changes main lacks are their own Night 13 player and its UI, which lost to #18 |
| The page can't call native bridge functions (`GuardNativeBridge`, allowlist empty) | `DocumentPicker.Save` takes any existing path. The app calls the bridge only from PHP, in process, after confining paths. Plugins stay pinned (ADR-032 amendment) |
| The phone's arrange tools are two rows; Snap is a native picker | One scrolling row put Snap, Undo and Redo off a 393 px screen; three free-wrapped rows covered the lanes |
| The web phone bar's count moves to the top row; chips show initials below 380 px | Both drew under the out-of-flow events toggle. The phone app's transport is untouched |
| The app opens on `/`; diagnostics from Projects | The brief; `/diagnostics` stays available as a start URL for test builds |
| The root-UID test skips with its reason rather than failing | Its premise can't hold for root; the assertions are unchanged and pass as `nobody` |
| The rise knob check waits for the store, and asserts the user's value | It raced under load; the new assert also catches a rise overriding the knob |
| MCP: verified, not resynced | The brief: tools wait for the integration to merge. The resync is the first step of Night 15 |

## Gates

| Gate | Result |
|---|---|
| `cargo test --release` (engine-core) | **OK**: 334 lib tests (1 ignored) and all 12 integration suites, `no_alloc` included |
| Mobile PHPUnit (PHP 8.4.28) | **OK, 40 tests, 538 assertions** (4 new: `NativeBridgeGuardTest`) |
| Root PHPUnit (PHP 8.4.28) | **320 passed, 1 skipped** (the root-UID case, now with its reason; as `nobody` it passes, 2 assertions) |
| `mobile/tools/verify-webview.mjs` | **55/55** (3 new: App diagnostics link; two-row tools at 393 px, Snap beside Play, none off the edge; the Snap picker sets the snap). The stand-ins never use `/_native/api/call` |
| `verify:web` | **11/11 ok** (contract, scenes, recording, arrangement, editing, arrangement render 35/35, typecheck, lint, dist audit, static library/audio, static projects/export) |
| `verify:desktop` | contract, scenes, recording, arrangement, editing, arrangement render, typecheck, lint, editor, audio, **projects (the Night 2 line-272 stop didn't reproduce)**: ok. phpunit: the root-UID case (fixed after). ui: **2 failures** on the first run, the rise race and 320 px chips under the events toggle (the second found by tonight's new overflow check); both fixed. `verify-ui.mjs` alone after the fixes: **1,156/1,156**, twice (before and after the rise check's fix; it read 0.800 vs 0.800 both times) |
| MCP parity (`bckgrnd-msc-mcp` `5c2aded`, `scripts/verify-parity.mjs`) | **48/48 WAVs byte-identical**: every library track at 44.1 and 48 kHz plus the saved-project fixtures, app `7273d8b` engine against the MCP's `860011d` bundle. Contracts byte-identical. Engine arrangement API differs (PR #19's player in the MCP): resync before Night 15 |
| Android debug APK | **Built** from `35e5ca7`: 110,573,852 bytes, SHA-256 `6b0a808c633186c6bbc3bcf7472b0c53c55c29cb464f76a0c7fddd741e236ae7`, `com.chrislanejones.bckgrndmsc`, target SDK 36, arm64-v8a, PHP 8.4.28, `nativephp.lock` unchanged. Engine wasm in the bundle `5764e4de…69d9cf`, byte-identical to `public/wasm`. Start URL `/`, no `APP_KEY` in the shipped `.env`, the bridge guard in the bundle. Signed with this container's debug key (cert SHA-256 `2f73b695…dbce2204`): a phone with a laptop-built install must uninstall first, which deletes its projects. First build 6 m 24 s; rebuilds 6–11 s |
| Device (Pixel 5) | **Not run.** No device reachable |
| iOS | Not built (no Mac). A 1024 px icon source is ready |

**The APK's size swings with Gradle, not the app.** An incremental repackage left
13.9 MB of holes (124,377,667 bytes: Night 2's "124 MB"); a full repackage is 110.6 MB
with 0.1 MB of slack. The payload is the same: 82.7 MB debug dex, 13.8 MB app bundle
(about 20 MB raw of it dev packages), 11.5 MB native libraries.

## Environment notes

The container started with PHP 8.3 and no Android SDK, wasm-pack or wasm-opt. php.net,
the ondrej PPA and GitHub release downloads were blocked, so a background agent built
PHP 8.4.28 from the `php:8.4-cli` Docker image's source tarball (checksum checked),
`cargo install`ed wasm-opt 133, wasm-pack 0.15.1 and wasm-bindgen-cli 0.2.129 (the
Cargo.lock version), and installed SDK 36, build-tools 36.0.0, NDK 27.0.12077973 and
CMake 3.22.1 from dl.google.com. MOBILE_BUILD.md has the recipe. Composer cloned from
git (about 10 minutes for `mobile/`).

## Next

1. Review and merge this branch's PR; close #17 and #19 as superseded.
2. The Pixel 5 run: [PIXEL5_ACCEPTANCE.md](docs/mobile/PIXEL5_ACCEPTANCE.md), on a
   computer with the phone attached (build there, or install this APK after backing up).
3. File the upstream issue on smronju/nativephp-document-picker.
4. Night 15: resync the MCP from the merge commit, then the arrangement tools.

# Architecture: one shared app in thin NativePHP shells (12-06-2026)

Chris's direction: NativePHP delivers one shared application; no separate Android or
iOS apps. Recorded as ADR-034 (draft; renumbered ADR-035 on Night 15B because hosting took 034), with an audit of every piece of platform code,
and as `AGENTS.md` (imported by `CLAUDE.md`) so every session starts from it. The audit
found no Kotlin, Swift or Java of our own; the shells and adapters are listed with why
each is needed. The one duplication is the phone app's own phone layout, parked for
Night 17 along with the `isDesktop()` branches. The roadmap is now 15 (AI/MCP
arrangements, `docs/NIGHT15_SPEC.md` with the constraints applied), 16 (chords and
melody), 17 (NativePHP integration, shared adapters), 18 (compatibility and packaging),
19 (release). No dedicated mobile nights. No code changed.

# Night 15B: finish the MCP and lock down the release (12-07-2026)

Branch `claude/busy-brown-c1zyyb` in both repositories, from app `main` `ab4c281e` and
MCP `main` `5c2aded5`. Spec and full results: [NIGHT15B_SPEC.md](docs/NIGHT15B_SPEC.md).

| Commit | What |
|---|---|
| `b459b06` | PR #22 merged onto main; the shared-app ADR renumbered 034 → 035 (hosting keeps 034) |
| `159bacd` | `ArrangementEditor` inserts Rises and Beat Repeats; `shared.ts` exports the editor. The MCP syncs from here |
| `e6a0c0c` | The Events drawer's take download uses the shared helper; the ADR-035 re-audit |
| `61e07b9` | ADR-035 accepted (separate, revertible) |
| MCP `22c7cd8` | Sync from `159bacd`, engine `f52ef12c…` |
| MCP `343e5f3`, `5d5887c`, `1d00a96` | The five arrangement tools; arrangement parity and the app round trip; docs |

## Decisions

| Decision | Why |
|---|---|
| Merge #22 here, not a new arrangement engine | Main's player is accepted (ADR-030); #19's would replace it |
| Hosting keeps ADR-034 | It was on main first; the shared-app ADR was a PR draft |
| Export the app's `ArrangementEditor` from the runtime rather than extract new pure functions | It already is pure (no DOM, no store); exporting it is the smaller change and keeps one implementation |
| Templates, not generation, for create | Deterministic, testable, and can't write a conflict because every event goes through the editor |
| Render writes chunks to disk in the worker | A 30-minute render would otherwise hold ~346 MB |

## Results

- MCP: vitest 102/102, lint and typecheck clean, `test:package` pass (fifteen tools),
  `verify-parity` 56/56 byte-identical, app round trip pass for the 30 s intro, 3 min
  corporate and 5 min podcast briefs (app export byte-identical to the MCP render).
- App: Rust 386 passed, typecheck, lint, contract 52, scenes, recording, editing, arrangement (+12),
  arrangement render, `check:dist`, `verify-static` 12/12, `verify-projects` pass, web UI
  suites (arrangement 130, export 19, drawer 115, recording 47).
- Not run: PHPUnit, `verify:desktop`, the hosting endpoint checks (no Composer: GitHub
  403), the Docker image (no Debian mirror through the proxy), the WebView check, any
  device, an interactive MCP client, listening.

## Fixed in tests, not code

Three of tonight's new `check-arrangement` expectations were wrong (a Rise that
overlapped its neighbour, an undo count, a repeat that snaps to 102 not 100); the
editor was right each time. One MCP length tolerance compared rounded seconds; it now
allows the rounding (`+0.001`). No existing check was changed.

## Environment

PHP 8.4 through `php:8.4-cli` in Docker (the host has 8.3); wasm-pack 0.15.1, wasm-opt
132, rustc 1.97.0 + wasm32 installed. `api.github.com` and `codeload.github.com` added to
the environment's allowlist for Composer; downloads still returned 403.

## Next

1. Run PHPUnit, `verify:desktop` and the hosting checks on the laptop for this branch;
   build the Docker image on a normal network.
2. Review and merge both PRs; close #17, #19 and MCP #4 as superseded.
3. Night 16: musical controls (chords, melody). Night 19 is the feature cutoff; anything
   later is 1.1.

# Night 16: chord editing and melodic controls (12-08-2026)

Branch `claude/modest-planck-s94dej`, stacked on PR #24 (`claude/busy-brown-c1zyyb`,
`842c9ff`). MCP branch of the same name, stacked on MCP PR #6. Spec and full results:
[NIGHT16_SPEC.md](docs/NIGHT16_SPEC.md). Nothing published or deployed.

| Commit | What |
|---|---|
| `56ba6bd` | A project render resets the engine's noise first: repeated renders in one process now match (the first is byte-identical to before) |
| `2dfecf9` | Every track records its harmony (`contracts/harmony.json`); project v5 carries the song's; `lib/harmony.ts` is the rule; PHP and TS readers agree |
| `6a9dd15` | The Chords panel and Melodic variation in the Pattern drawer |
| `fe4f492` | `check-harmony` (535), `check-harmony-render` (30, real WASM), `verify-ui-harmony` (44), wired into both suites |
| `3f58721` | Spec, draft ADR-036, parking lot, release checklist. **The MCP is synced from here** |
| MCP `f7cf878` | Sync from `3f58721`; v5 tests, fixtures and docs |

## Decisions

| Decision | Why |
|---|---|
| A chord change writes pattern revisions; the engine is unchanged | The engine already applies a lane at the next bar with no stuck notes (ADR-016). One state for live, arrangement and export (ADR-036, draft) |
| Lanes that hold only harmony moves are recomputed from the factory lane | Restore and any sequence of changes are exact and path-independent |
| Project v5 instead of an optional field in v4 | A v4 reader would refuse the field as unknown, so v4 would mean two shapes (as ADR-023) |
| Melody in the shared runtime, not PHP | It needs the harmony; the runtime gives the static build, both NativePHP shells and the MCP the same notes from the same seed |
| No new MCP tool | The harmony is a project field; the existing project tools take v5 files |
| PRs #17 and #19: superseded, not closed | Verified: every feature is in PR #24 on main's player. Chris's call |

## Results

- Rust `cargo test --release` 386 (baseline; engine unchanged).
- `verify:web`: all 14 steps pass (contract, scenes, recording, arrangement `--mutants`,
  editing, harmony 535, arrangement render, harmony render 30, typecheck, lint,
  `check:dist`, static library/catalog/audio, static projects, static chords and melody 44).
- `verify:desktop`: PHPUnit 331 (1 skipped: root can write a 0500 folder), editor, audio,
  projects, chords and melody 44 pass. `verify-ui`: one Rise knob check failed under load (MCP parity running
  alongside); rerun alone twice, 1,156/1,156 both times.
- PHPUnit on PHP 8.4.28 (Docker `php:8.4-cli`) and on the host's 8.3.
- MCP: vitest 105/105, `verify-parity` 58/58 byte-identical (with the new v5 file),
  `test:package` pass; the app's PHP reader validates the MCP-written v5 file.
- Not done: listening, any device, an installed NativePHP build, an interactive MCP client.

## Environment

PHP 8.3 on the host; 8.4.28 through Docker for PHPUnit, `build:static`'s library export and
`php artisan serve` (a `php` shim on `PATH`). Under 8.3, `build:static` rewrites
`public/library/basement.json` (the rounding AGENTS.md describes) and `check:dist` fails.
Composer installed tonight with `--ignore-platform-req=php`. The app's `public/wasm` was set
to the MCP's vendored engine (`f52ef12c…`, same source) before the build the MCP synced from,
because this container's toolchain builds different bytes.

## Next

1. Fix the bridge-guard finding on PR #24, then merge #24 and MCP #6, then these two.
2. Close #17 and #19.
3. Listening pass on the presets and generated melodies.
4. Night 17: NativePHP adapters; the chord editor on the phone and installed desktop.

# Night 17: NativePHP integration, security and release consolidation (12-09-2026)

Branch `claude/intelligent-babbage-3cl0xt`: PR #26's head `d680361` (which holds #24), plus
#27, plus tonight. MCP: no new commits; MCP PR #7 `f7cf8781` stays the MCP candidate.
Spec and full results: [NIGHT17_SPEC.md](docs/NIGHT17_SPEC.md). Nothing merged, closed,
published or deployed.

| Commit | What |
|---|---|
| `956b68a` | Merge #27 (`a9239d1`): the phone's `/api/health` reports `presetsWritable` |
| `84a457e` | **The bridge guard fails closed** on a malformed method override (CodeRabbit Critical on #24, reproduced with `FakeBridge`); 7 regression tests |
| `340a353` | The guard also recognises NativePHP's bridge URI (from the independent review); 1 more test |
| `78569cf` | One platform adapter (`frontend/lib/platform.ts`) for storage, file access and export; ADR-035's four `isDesktop()` branches gone from `projects.ts` |
| `14a6640` | **The hosting image shipped an engine that doesn't load** (bookworm binaryen 108). Dockerfile takes binaryen 132 from npm; `build-engine.mjs` refuses an engine that doesn't instantiate |
| docs | Spec, this log, parking lots, release checklist, ADR-035 re-audit, HOSTING.md |

## Decisions

| Decision | Why |
|---|---|
| One candidate branch instead of fixing #24 in place | Only this session's branch can be pushed. Merging it lands #24, #26 and #27 together, so `main` never holds the open guard |
| The guard ignores the HTTP method when it matches the bridge path | Method overrides, other verbs and router-answered OPTIONS can't be told apart safely; refusing them all costs nothing (the page never calls the bridge) |
| An unreadable request is 400, on every route | The guard can't decide on it, and Laravel would refuse it anyway |
| Keep `ALLOWED` empty | No legitimate page-side bridge call exists |
| #25, #22, #17, #19, MCP #4: recommend closing, not closed | Verified redundant or superseded; closing is the owner's call |
| No MCP resync | Since `3f58721` only docs and `mobile/` changed; parity 58/58 against the candidate |
| Phone layout convergence deferred | A design choice for the owner (what phone-browser users see), not a refactor |
| Installed desktop build deferred to Night 18 | No desktop session or OS menu here; an unexecuted package proves nothing |
| ADR-036 stays draft | The owner accepts ADRs |

## Results

- Rust 386 passed (1 ignored). PHPUnit root 331 (1 skipped, root), mobile 49, on PHP 8.4.28.
- `verify:desktop` 16/16 steps (ui 1,156/1,156 alone, Rise knob included).
- MCP: typecheck, lint, vitest 105/105, `verify-parity` 58/58 byte-identical against the
  candidate.
- Hosting image: 23/23 checks on `14a6640`; the engine loads in Chromium.
- Responsive emulation at 375/393/412/landscape/1440 in both shells.
- Independent review of the guard: 6,930 requests through `BridgeDispatcher`, 0 bridge calls.
- `verify:web` 14/14 steps after a PHP 8.4 `build:static`; no library drift.
- MCP `test:package` pass.
- Not done: installed NativePHP desktop, Pixel 5, listening, an interactive MCP client,
  the MCP app round trip.

## Environment

The host has PHP 8.3; every PHP run used `php:8.4-cli` (8.4.28) through Docker, with a `php`
shim on `PATH` for the suites. The engine was built from source with Rust 1.98.1 and
binaryen 132 (npm); Ubuntu's binaryen 108 builds an engine that doesn't load (that's how
F1 was found). Browser checks used `/opt/pw-browsers/chromium` (`PLAYWRIGHT_CHROMIUM`).
The container restarted twice; no work was lost (everything committed was pushed first).
The environment's allowlist gained `deb.debian.org` and `sh.rustup.rs`, approved by the owner.

## Next

1. Owner: merge the candidate PR, then MCP #6 → #7; close #25, #22, #19, #17, MCP #4.
2. Owner: ADR-036, and the phone-layout choice (ADR-035).
3. Night 18: `native:build linux x64` and the installed checks, the Pixel 5 pass with
   `NATIVEPHP_EVENTS_SIGNED=1`, a listening pass, `wasm-opt --version` before any `dist/`.

# Night 19: 1.0 release candidate and final polish (12-09-2026)

Branch `claude/intelligent-babbage-3cl0xt`, from `main` `f78532c`. MCP branch of the same
name, from MCP `main` `ea4f95c`. Spec and results: [NIGHT19_SPEC.md](docs/NIGHT19_SPEC.md).
**Release candidate `1.0.0-rc.1`, not 1.0.** Nothing published, deployed or tagged.

| Commit | What |
|---|---|
| `d0d6cf5` | Merge Night 18 (`claude/modest-planck-s94dej`): the engine toolchain pins |
| `b1b3480` | Polish: the Projects footer's "project v3", plainer export/storage/recovery notices, an empty timeline that explains itself; desktop version `1.0.0-rc.1` |
| `08329d3` | The desktop package stops shipping `mobile/` and repo-only files (found by tonight's package audit) |
| docs | Spec, release notes and record, checklist, this log, parking lot, README |
| MCP `38eb6b3` | The skill: validate and render a project arrangement with its `project_path` |
| MCP `68c4969` | Sync from `08329d3` (engine bytes only; audio unchanged) |
| MCP release | Version `1.0.0-rc.1`, docs, `Release-1.0.md` |

## Decisions

| Decision | Why |
|---|---|
| Merge Night 18's two commits into the candidate | Reviewed; a reproducible engine is release evidence, and it held on a second machine |
| Defer dynamics (Night 17B) | Never started; the brief forbids shipping partial DSP |
| Candidate, not 1.0 | No listening pass or OS-menu install was possible here; the brief says don't force 1.0 |
| App and MCP both `1.0.0-rc.1` | MCP 0.4.0 never shipped; matching majors make the pairing plain. The owner can renumber |
| Build the native package in a scratch container and worktree | No laptop here; a separate tree keeps the evidence tree clean. The recipe isn't committed |
| Rebuild everything at `08329d3` | One commit and build id across web, desktop and MCP |
| Leave the Rise-knob display race | App logic in the Rise follower; not a freeze-night change. Parked with the diagnosis |

## Results

- Rust 392 passed (1 ignored), fmt and Clippy clean. PHPUnit root 331 (1 skipped), phone 49/49.
- `verify:desktop` 16/16 (ui 1,156/1,156) on `b1b3480`; `verify:web` 14/14 on `08329d3`.
  The first full run (on a tree I was editing) had two failures, both explained: the dist
  audit saw my mid-run edit, and the Rise-knob check flaked (see the parking lot).
- Linux tar and `.deb` built; installed tar driven by `verify-native` in Xvfb 3/3 (one offline);
  reinstall keeps projects.
- Hosting image 22/22 locally; its engine is byte-identical to the host's.
- MCP: vitest 105/105, parity 58/58, `test:package`, a Claude Code client round trip.
- Not done: listening, an OS-menu or apt install, Windows/macOS, a phone.

## Environment

PHP 8.4.28 through Docker; Rust 1.98.1 from `rust-toolchain.toml`; binaryen 132 from npm;
Chromium at `/opt/pw-browsers/chromium`. Docker had to be restarted in the container.
The native build image added PHP's zip extension and Composer, both missing on the first
two tries (the build stopped cleanly each time). A throwaway user `tester` ran the
installed app.

## Review fixes (PR #32, 12-10-2026)

CodeRabbit's findings, each checked against the code before fixing:

- The list failure no longer reads as a failed Save. After a Save it keeps "Saved …" and adds
  that the project list couldn't be loaded. On first load it says saved projects couldn't be
  loaded, not that projects can't be saved: one unreadable record also fails the list.
- `composer test:rust` runs in `engine-core/`. From the root, rustup picked 1.97.0, not the
  pinned 1.98.1. DEVELOPMENT.md uses a subshell.
- The laptop recipe clears the ignored `public/library/variations/`, which is never pruned,
  and builds twice, so the desktop build id includes the catalog. It runs the 1.0 gates on
  merged `main`: the Save notice fix is app code that rc.1 (`08329d3`) doesn't have.

## Next

1. Chris: the listening pass and the `.deb`/menu checks (RELEASE_CHECKLIST, Night 19).
2. Owner: go or no-go on 1.0.0; merge the app and MCP PRs; then tag, deploy and publish.
3. After 1.0: the Rise follower race, phone fader width, the Pixel 5 pass, dynamics.

# Night 20: release candidate acceptance and hardware verification (12-10-2026)

Branch `claude/intelligent-babbage-3cl0xt`, from merged `main` `a48264e`. MCP branch of the
same name, from MCP `main` `fe43a6f`. Spec and results: [NIGHT20_SPEC.md](docs/NIGHT20_SPEC.md).
**Release candidate `1.0.0-rc.3`, not 1.0** (rc.2, then rc.3 after PR review). Nothing
published, deployed or tagged.

| Commit | What |
|---|---|
| `9111596` | The Rise follower keeps knob writes made during a Rise; "rise late telemetry" regression; verify-ui's wait fails loudly |
| `36a576d` | Desktop version `1.0.0-rc.2` |
| `7310383` | The desktop package leaves out `.pnpm-store` and `*/test_files`; `DesktopPackageExclusionsTest` |
| docs | Spec, rc.2 notes and record, hands-on list, checklist, this log, parking lot, README, rc.1 marked superseded |
| MCP `91a98dd` | `1.0.0-rc.2` (version, skill, docs) |
| MCP `faba6e5` | Sync from `7310383` (`SOURCE.json` only) |
| MCP docs | Changelog, release notes, session log |
| `94b9353` | After review (PR #33): keep a knob turned after Panic while the cancelled Rise closes; "rise panic late write" regression |
| `8def751` | Desktop version `1.0.0-rc.3` |
| `0b84910`, `3018880` | Hands-on list fixes from review |
| docs | rc.3 notes and record; spec R; checklist, parking lot, README, rc.2 marked superseded |
| MCP `6519400`, `611c74d`, `487c846` | `1.0.0-rc.3`, the tools table's build; sync from `8def751`; changelog |

## Decisions

| Decision | Why |
|---|---|
| Treat the Rise flake as an app bug and fix it on a freeze night | Reproduced deterministically; the store (and a Save) could hold the wrong value. The brief calls uncertain user-facing correctness a blocker |
| Record user writes, don't tune the diff | The follower can't tell a stale base from a user's turn by values alone; the engine already knows which slots are touched |
| Fix the package exclusions inside rc.2 | rc.2 wasn't recorded or published yet; the `36a576d` packages were discarded and every gate reran on `7310383` |
| Leave `*/Tests` for later | Excluding it needs its own check that nothing loads from a `Tests` folder; the fixtures aren't secrets |
| MCP to `1.0.0-rc.2` | Its archive changes (`SOURCE.json`); a new version keeps rc.1's name for rc.1's bytes |
| NO-GO for 1.0.0 | No real-desktop install or listening pass was possible; the brief makes them GO conditions |
| rc.3 for the Panic case CodeRabbit found | A real data-integrity bug in rc.2's fix (reproduced 3/3); a code change needs a new identifier and every gate it reaches again |
| MCP to `1.0.0-rc.3` with it | Its archive changes (`SOURCE.json`); paired versions keep the records simple |

## Results

- Rise: unfixed 0.500, 0.500 (3/3 and in the new check); fixed 0.800, 0.800.
- Rust 392 (1 ignored), fmt, Clippy. PHPUnit 346 (1 skipped) and phone 49/49.
- `verify:desktop` 16/16 (ui 1,161), `verify:web` 14/14, phone WebView 55/55, hosting 22/22.
- Linux tar (install-linux.sh) and `.deb` (apt, container) driven by `verify-native` in Xvfb;
  remove + reinstall keeps projects. Build id reproduced in a fresh worktree.
- MCP: vitest 105/105, parity 58/58, `test:package`, the client workflow with one `project_path`.
- rc.3 (`8def751`): the Panic check failed 3/3 (0.800 for 0.600) before `94b9353`, passes after.
  PHPUnit 346/49, `verify:desktop` 16/16 (ui 1,164), `verify:web` 14/14, WebView 55/55,
  hosting 22/22, tar 3/3 and `.deb` in Xvfb, MCP 105/105 and 58/58, client run, checksums.
  Rust not rerun (`engine-core` unchanged; engine rebuilt byte-identical).
- Not done: a real desktop, listening, a phone, Windows/macOS/iOS.

## Environment

As Night 19, plus: the PHP 8.4 Docker wrapper now passes `LARAVEL_STORAGE_PATH` (the WebView
check needs it); the `.deb` was installed with apt in this container; the first native build
hit an Electron download crash and the retry built.

## Next

1. Chris: [docs/releases/1.0-hands-on.md](docs/releases/1.0-hands-on.md) B and C on rc.3.
2. Owner: review and merge tonight's two PRs; GO or keep rc; then tag, deploy and publish.
3. After 1.0: `*/Tests` exclusion, the `.deb` menu category, phone fader width, the Pixel 5 pass, dynamics (1.1).

# Night 21: deck controls, mixer refinement and release acceptance (12-13-2026)

Branch `claude/intelligent-babbage-3cl0xt`, from merged `main` `dad30f1`. The MCP branch is at
MCP `main` `2c8e564`, unchanged. Spec and results: [NIGHT21_SPEC.md](docs/NIGHT21_SPEC.md).
**Release candidate `1.0.0-rc.4`, not 1.0.** Nothing published, deployed, tagged or merged.

| Commit | What |
|---|---|
| `51c1035` | Echo leads the Loop row; Release FX ends the Hold FX row; the phone fader's input box spans its grab area; verify-ui deck-row, target and Echo-over-loop checks |
| `1f6f614` | `.deb` menu category Audio/Music (`prepare-native` patches NativePHP's Utility) |
| `15c173f` | Desktop version `1.0.0-rc.4` |
| docs | Spec, rc.4 notes and record, hands-on list (rc.4, Fedora tar route, Echo/Loop listening), checklist, this log, parking lot, README, rc.3 marked superseded |

## Decisions

| Decision | Why |
|---|---|
| Release FX to the end of the Hold FX row | On a phone (three columns) Loop needs a full row; Release FX next to Echo either sat above Loop (reading and Tab order disagreed) or alone. With the held effects it releases, order holds at every width |
| Move the one Echo pad, same props | Its momentary handling lives in `PerformancePad`; moving the element can't change it. The probe confirms it |
| Fader: widen the input box, not the layout | The finger's grab area was already 44.8 px; only the screen-reader box was 35 px. No layout change needed |
| `.deb` category via `prepare-native` | NativePHP 2.4 hard-codes Utility; the vendored-file patch fails closed like the others |
| Defer native Save for takes and arrangements | The desktop's save bridge takes WAV only; JSON needs a new bridge action, which the brief defers |
| rc.4 | Code changed; rc.3's evidence doesn't cover new binaries. Every gate reran on `15c173f` |
| MCP stays rc.3 | Its 150 vendored files are byte-identical to rc.4's; a resync would only change `SOURCE.json`. Chris confirmed it on 12-14-2026 |
| NO-GO for 1.0.0 | No desktop, speakers or phone attached; the hands-on gates are GO conditions |

## Results

- Gesture probe (29 steps) identical on rc.3 and rc.4; deck heights 249/249/711→719/312 px, no overflow.
- PHPUnit 346 (1 skipped) and phone 49/49. `verify:desktop` 16/16 (ui 1,226), `verify:web` 14/14,
  phone WebView 55/55. Rise and Panic regressions pass. Typecheck and lint clean (5 old hook warnings).
- Engine rebuilt from source: `9fa823f3…`, same bytes. Build id `e9de15620955` in `public/` and `dist/`.
- Hosting image 22/22. Linux tar (install-linux.sh over rc.3) 3/3 in Xvfb, one offline; `.deb`
  apt upgrade from rc.3, `verify-native` in Xvfb; remove + reinstall keep projects. `.deb` menu
  category Audio/Music checked installed. Build id reproduced in a fresh worktree (after the
  short-sha slip in the spec, caught by the build-id check). Checksums for five files.
- Not done: a real desktop, listening, a phone, Windows/macOS/iOS, native Save (deferred).

## Environment

As Night 20, plus: the image's binaryen 108 is refused by `build-engine`, so binaryen 132 from npm
went on `PATH`; one pre-check build ran `build:static` on PHP 8.3 and rewrote `basement.json`
(restored; the candidate built on PHP 8.4.28); disk was cleared of old images and the build
worktree's vendored `.git` folders.

## Next

1. Chris: [docs/releases/1.0-hands-on.md](docs/releases/1.0-hands-on.md) B (or B2 on Fedora) and C on rc.4.
2. Owner: GO or keep rc; then tag, deploy, publish. (Done: PRs #34 and #35 merged; MCP stays rc.3 and ADR-036 accepted, Chris, 12-14-2026.)
3. After 1.0: `*/Tests` exclusion, native Save for JSON (new bridge action), phone mixer convergence,
   the Pixel 5 pass, dynamics (1.1).

# Night 23: mix bus compressor, 1.1 (12-16-2026)

Version 1.1 work on `claude/night23-mix-bus-compression` (app, from rc.4 `007b503`) and the
MCP branch of the same name (from rc.3 `2c8e564`). Nothing tagged, published, deployed or
merged; 1.0 and Night 22's hardware acceptance are untouched. Details:
[docs/NIGHT23_SPEC.md](docs/NIGHT23_SPEC.md); decision: ADR-037 (draft).

| Commit | What |
|---|---|
| `a3c4cd3` | Engine: the mix bus compressor stage, `contracts/dynamics.json`, Rust tests, the rc.4 bypass render record |
| `281b8d2` | Project v6, TS/PHP readers, worklet and renderer wiring, the inspector's Comp tab, knob stepping and Reset hit area, browser and render checks, schema and contract docs, ADR-037, guide |
| MCP `2aa4689` | Resync from `281b8d2`; tests to v6; a v6 compressor fixture in tests and parity |
| `79c88f3` | Review fixes: Stop transient, meter while bypassed, both decks drained, readout precision, switch and Reset styles, renderer always sets the stage, check stops by its button |
| `bc49f44` | Second review pass: Stop during the fade to bypass keeps the level; a knob unmounted mid-drag closes its edit (rc.4 bug) |
| `71dede5` | Check only: exactly one edit for a cut-short drag; engine-message checks wait a frame |
| MCP resync | From `71dede5`; parity 60/60 against the previous and rc.3 bundles |
| docs | Spec, this log, parking lot, checklist |

## Decisions

| Decision | Why |
|---|---|
| New stage after the sweep, sharing the glue compressor's knee | No duplicate design; the fixed glue compressor and 1.0's sound stay as they are |
| Off and settled is skipped | 24 rc.4 renders byte-identical, not approximately equal |
| Project v6 | rc.4 readers drop or refuse unknown keys, depending on the path |
| Comp tab, not a rack group | A folded group broke two 1.0 fit checks in `verify-ui` (1366×640; 1024×768 with Output open) |
| Makeup 0 on presets | The plan's values; level-matching needs real speakers |

## Results

- Rust 416 passed / 1 ignored; clippy and fmt clean. Engine `0a19961f…` after the review fixes (`382ca5bb…` before; rc.4 `9fa823f3…`), reproducible.
- `verify:web` 16/16, `verify:desktop` 18/18 (ui 1,226; PHPUnit 359, 1 skipped), `verify-ui-dynamics` 86/86,
  phone PHPUnit 49/49, phone WebView 55/55 (emulation).
- MCP: vitest 108/108, parity 60/60 byte-identical (with the compressor on), `test:package` passed.
- Not done: any listening or hardware check (none attached); level-matched makeup; sidechain.

## Environment

As Night 21 (binaryen 132 from npm, PHP 8.4.28 in Docker), plus: Composer fetched packages
by `git clone` (archive downloads are refused here), so `vendor/` took about an hour; a
`build:static` on the image's PHP 8.3 rewrote `public/library/basement.json` again
(restored, and every later build ran PHP 8.4 through a Docker shim); the repository's
Playwright wants a newer headless shell than the image has, so the checks ran with
`PLAYWRIGHT_CHROMIUM=/opt/pw-browsers/chromium`.

## Next

1. Chris: review the two PRs and ADR-037 (draft).
2. Listening on real speakers: each preset at matched level, and makeup values to suit.
3. Keep 1.0 (Night 22 hardware acceptance) separate; merge 1.1 only after 1.0 ships.

# 1.0 rollback guard (12-19-2026)

The owner chose to guard 1.0 against the two rollback findings on 1.1's PR #38 (Chris,
12-19-2026). Branch `claude/1.0-keep-newer-project-records` from rc.4 `007b503`. Details and
gates: [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md), "1.0 rollback guard". The MCP has
no project store and is unchanged.

| Decision | Why |
|---|---|
| Keep, don't migrate or hide, a revision from a newer app | This build can't read it, so it can't tell whether the work was carried forward. |
| Save refuses rather than writing a new identity itself | Save As already does that, with the person's say. |
| Autosave refuses loudly | Writing nowhere quietly would claim a recovery copy that doesn't exist. |
| Delete still deletes | An explicit, confirmed choice; unchanged from rc.4. |

Run `verify-projects` through `verify:web` or `verify:desktop`. The suite sets
`LANG=C.UTF-8` when the locale is empty. Run directly in a container without one, Chromium
can't use the check's `é` temp path, and the file import never fires (main too).

# 1.0.0-rc.5 (12-20-2026)

Chris asked for rc.5 (12-19-2026): rc.4 plus the rollback guard. Candidate `148f81a` on
`claude/1.0-keep-newer-project-records` (PR #40). Release note:
[docs/releases/1.0.0-rc.5.md](docs/releases/1.0.0-rc.5.md). Record:
[2026-12-20-1.0.0-rc.5.json](docs/releases/2026-12-20-1.0.0-rc.5.json). Nothing tagged,
published, deployed or merged.

| Commit | What |
|---|---|
| `c0273e0` | Desktop version `1.0.0-rc.5` |
| `4c081cf` | `build-shared` empties `public/shared` first |
| `148f81a` | Vite empties its assets folder first |

**Two build-hygiene bugs, found while packaging.** Both folders are git-ignored, so the
manifest said `dirty: false` both times.

- **`public/shared`:** comparing the build with the MCP's vendored files turned up a
  `dynamics.d.ts` that 1.1's branch had left there. It was in the 1.0 build id. A fresh
  worktree at the same commit built `ebc87828…`, and the main checkout built `3e7d1f8c…`.
- **`public/build/assets`:** it held five engine `.wasm` files and three export workers.
  The desktop package copies `public/`, so a 1.1 engine would have shipped inside the 1.0
  packages. The static `dist/` was clean: it copies only what the app references.

Both fixes went in before any artifact was kept. The package audit now checks that the
assets folder holds one engine.

## How it was built here

| | |
|---|---|
| Network | The session moved onto the `bckgrnd-msc` environment, which allows `bin.nativephp.com` (NativePHP's PHP binary), `sh.rustup.rs` and `deb.debian.org`. |
| PHP + Node | `native:build` needs PHP 8.4 and Node together. Used a local image `FROM php:8.4-cli` with `zip`, `xz-utils`, `fakeroot`, `binutils` and Composer 2. The host's Node 22.23.5 and Rust 1.98.1 were mounted in. |
| Composer dists | api.github.com and codeload.github.com zipballs are refused for repositories not attached to this session; anonymous git reads are allowed. Each of the 80 production packages was fetched over git at its locked commit and `git archive`d: the same export-ignore-aware archive GitHub's zipball is made from. These went into Composer's cache under its own key (`sha1(dist url)`; GitHub dists carry no checksum). Checked: 79 are strict subsets of the installed `vendor/` (which came from source), with every file identical. `nativephp/desktop` differs only in the files `prepare-native` and `native:install` patch in the host copy. |
| Hosting image | Built from `git archive 148f81a` with a local copy of the `Dockerfile`. The copy adds the session proxy's CA and HTTPS Debian sources (plain HTTP is refused) to both stages, and bind-mounts the Composer cache for `composer install`. Nothing else changed, and the cache isn't in the image. So the image isn't byte-identical to one built elsewhere. |
| Installs | A throwaway user `rc5tester`. The tar went through `install-linux.sh`; the `.deb` went through apt on this Ubuntu 24.04 container. `xdotool`, `xclip` and `iproute2` were installed for `verify-native`, and the offline run used `unshare -n` with only loopback up. |

No rc.4 package was at hand, so both installs were fresh. **The rc.4 → rc.5 upgrade was not
run.**

# 1.1 branch: rollback guard merged in (12-21-2026)

The 1.0 guard and rc.5 (`claude/1.0-keep-newer-project-records`, `eb2753b`, PR #40) were merged
into `claude/night23-mix-bus-compression` as `c6b2059`. Main hadn't moved from `007b503` (PR #40
is still open, and merging it is the owner's call), so merging main would have done nothing.

- The guard compares against the build's own project version, so on 1.1 it keeps v7 and later
  with no code change. Its PHPUnit and `verify-projects` cases already use `version + 1`.
- Conflicts were only in `tools/verify-projects.mjs` (kept the guard's checks, with the 1.1
  "v3/v1 → v6" label), `docs/RELEASE_CHECKLIST.md` and this log (both sections kept, by date).
- Gates on `c6b2059`: `verify:web` 16/16, `verify:desktop` 18/18 (PHPUnit 365 tests, 31,712
  assertions, 1 skipped; the late-edit quit case passes), phone PHPUnit 49 tests / 831
  assertions, WebView 55/55 (emulation), typecheck clean, lint 0 errors and 5 old warnings.
  Rust not rerun: `engine-core` is unchanged by the merge.
- MCP: the 173 vendored files (engine, library, contracts, shared runtime, fixtures) are
  byte-identical to this build, so the MCP branch (`fbbeed8`) needs no resync.

# rc.5 review fixes (12-21-2026)

CodeRabbit reviewed the guard as merged into the 1.1 PR (#38). Its findings, checked against
the code and fixed on the guard branch (PR #40), after the rc.5 candidate:

| Commit | What |
|---|---|
| `15af8dc` | Recovery writes compare an older version's stored copy after migrating it (PHP: `Contract::migrate`, as the request; browser: `asCurrentVersion`). Open asks before editing a saved copy that lacks a readable recovery copy, at any revision. |
| `924ed35`, `953b314` | The return case's test names and dialog handling. |

- **Held copy (inline, in rc.5).** `recover()` reported false for an older app's recovery
  copy opened and written back unchanged, so the desktop quit dialog said quitting loses
  the work. The copy was kept. The new PHPUnit case fails without the fix. The browser store
  changed only to match the PHP one: its result is used only by the desktop quit dialog,
  which goes through PHP.
- **Return from a rollback (Major).** The guarded older build can save past a newer app's
  unsaved work. Back on the newer app, Open warned only for unsaved work above the saved
  revision, so editing replaced that work without asking. Normally a readable recovery copy
  is always above the saved one, so the wider check changes nothing outside this state.
  The new `verify-projects` case fails on the old warning (run against a static build with
  `ProjectMenu.tsx` from `eb2753b`).
- **Switching projects during a rollback (Minor).** Not changed. Switching with unsaved
  edits always writes a recovery copy first, and never discards. When the store refuses
  the copy, the notice names Save As, which always works and unblocks the switch.
- Gates on `953b314`: `verify:web` 14/14, `verify:desktop` 16/16 (PHPUnit 353 tests, 31,687
  assertions, 1 skipped), phone PHPUnit 49 tests / 822 assertions, WebView 55/55
  (emulation), typecheck clean, lint 5 old warnings. Rust not rerun (`engine-core`
  unchanged).
- Owner decision (Chris, 12-21-2026): rc.5 stays at `148f81a`; the held-copy bug is a known
  issue, fixed after the candidate.

# rc.5 merged and tagged (12-21-2026)

- PR #40 (the 1.0 guard, rc.5 and the fixes after it) merged into main as `fc2df04`, with a
  merge commit, so `148f81a` is on main. Main then merged into the 1.1 branch as `2f92fad`
  with no file changes.
- Tag `v1.0.0-rc.5`: this session's git remote dropped the tag push ("unexpected disconnect"),
  and the GitHub API refused tag writes (HTTP 403), so Chris pushed it. It is annotated (tag
  object `70b133b`) and points at `148f81a`, checked with `git ls-remote`.
- Nothing published or deployed. The packages are still only in this session's scratch
  folder.

# Night 24: kick sidechain ducking, 1.1 (12-22-2026)

Version 1.1 work, stacked on Night 23 (PR #38 `4b66b77`, MCP PR #13 `fc78fc8`), on
`claude/amazing-meitner-sh85o0` in both repositories. Nothing tagged, published, deployed or
merged. Details: [docs/NIGHT24_SPEC.md](docs/NIGHT24_SPEC.md); decision: ADR-038 (draft).

| Commit | What |
|---|---|
| `3573119` | Engine: the kick sidechain stage, `contracts/sidechain.json`, Rust tests |
| `2a2c158` | Project v7, TS/PHP readers, worklet and renderers, the Side tab, checks, ADR-038, guide |
| MCP `cb8ef90` | Resync from `2a2c158`; tests to v7; a v7 sidechain fixture in tests and parity |
| docs | Spec, this log, parking lot, checklist |

## Decisions

| Decision | Why |
|---|---|
| Key from the kick you hear (post-fader, mute, solo) | A kick nobody hears should not move the music |
| Leave the built-in pump alone; the two multiply | It is part of how every 1.0 project sounds |
| Project v7, not an extended v6 | A Night 23 reader would drop the setting silently on one path |
| Threshold −30 dB on every preset | All 20 kicks reach 12 dB; a higher one costs the lofi kicks and barely helps recovery |
| "Side" tab; the word "Drag" now for screen readers only | Four tabs did not fit a 1024 px window |

## Results

- Rust 439 passed / 1 ignored. Engine `0305369a…` (Night 23 `0a19961f…`), reproducible.
- Off: 48 renders byte-identical to Night 23, 24 to rc.4.
- Web steps 18/18, desktop steps 20/20 (ui 1,226; PHPUnit 379, 1 skipped), sidechain UI 87/87, phone 49/49 and
  WebView 55/55 (emulation). MCP: vitest 111/111, parity 62/62, packed test passed.
- NOT RUN: listening, phone or desktop hardware.

## Next

1. Chris: ADR-037 and ADR-038, and whether 1.1 keeps v7 or folds both fields into v6.
2. Listen to the sidechain and compressor presets at matched loudness on three tracks.
3. Night 25: loudness metering and export normalization (audit the MCP's loudness first).
   Night 26: arrangement automation. Night 27: synchronized stem export.

# Night 25: loudness metering and export normalization, 1.1 (12-22-2026)

Version 1.1 work, stacked on Night 24 (app `77cf397`, MCP `cb8ef90`). Nothing tagged, published,
deployed or merged. Details and the audit: [docs/NIGHT25_SPEC.md](docs/NIGHT25_SPEC.md);
decision: ADR-039 (draft).

| Commit | What |
|---|---|
| `17e8046` | Engine meter, two-pass normalization, the Comp tab reading, the export menu, checks |
| `e26e1fb` | Contract docs, guide, ADR-039; the commit the MCP is synced from |
| MCP `5571906` | Resync; `normalize_lufs` and `loudness` on WAV renders; `mastering_mode` |
| docs | Spec, this log, parking lot, checklist |

## Decisions

| Decision | Why |
|---|---|
| One constant gain, never a limiter | The mix stays as made; a limiter is mastering, and nobody has listened to one |
| Not project data; the format stays at 7 | It describes a file being made, not the music |
| Report the MCP's mastering mode, don't change it | Changing it changes what narration users hear |
| The live reading goes in the Comp tab | Comparing a compressor by ear needs matched loudness |

## Results

- The MCP's measuring is sound. Its `final_lufs` can leave linear mode silently; now it says so.
- Rust 449 / 1 ignored; web steps 20/20, desktop steps 22/22; phone 49/49 and WebView 55/55
  (emulation); MCP vitest 117/117, parity 68/68.
- NOT RUN: listening, phone or desktop hardware.

## Next

1. Chris: ADR-037, ADR-038 and ADR-039.
2. Listen to the presets at matched loudness, which the new reading makes possible.
3. Night 26: arrangement automation. Night 27: synchronized stem export.

# Night 26: arrangement automation, 1.1 (12-22-2026)

Version 1.1 work, stacked on Night 25 (app `8f0f69b`, MCP `5571906`). Nothing tagged, published,
deployed or merged. Details: [docs/NIGHT26_SPEC.md](docs/NIGHT26_SPEC.md); decision: ADR-040
(draft).

| Commit | What |
|---|---|
| `b9c6dce` | Sweeps: contract, engine, editor, drawer, checks, docs; the commit the MCP is synced from |
| `713cc20` | A check that what an arrangement moves reaches the idle deck |
| MCP `d6e0645` | Resync; sweeps in `bckgrnd_edit_arrangement`; baseline parity for arrangements |
| docs | Spec, this log, parking lot, checklist |

## Decisions

| Decision | Why |
|---|---|
| An event in the arrangement, not a separate automation file | It moves, copies, undoes and exports with the rest |
| Version 2 only while there is a sweep | 1.0 refuses what it can't play, and still opens everything else |
| The engine's player moves it, one value a sixteenth | Live, export and MCP are the same bytes |
| A hand on the control wins | You can always take over |

## Results

- Rust 459 / 1 ignored; web steps 20/20, desktop steps 22/22; phone 49/49 and WebView 55/55
  (emulation); MCP vitest 120/120, parity 70/70.
- NOT RUN: listening, phone or desktop hardware.

## Next

1. Chris: ADR-037 to ADR-040.
2. Listen to sweeps, with the presets still waiting from Nights 23 and 24.
3. Night 27: synchronized stem export.

# Night 27: synchronized stem export, 1.1 (12-22-2026)

Version 1.1 work, stacked on Night 26 (app `9d3efde`, MCP `d6e0645`). Nothing tagged, published,
deployed or merged. Details: [docs/NIGHT27_SPEC.md](docs/NIGHT27_SPEC.md); decision: ADR-041
(draft).

| Commit | What |
|---|---|
| `db86121` | Stems: engine, contract, renderer, ZIP, export panel, desktop saving, checks, docs; the commit the MCP is synced from |
| `fce07fd` | The Export panel back under its height limit |
| MCP `50448ec` | Resync; `bckgrnd_render_stems`; stem parity |
| docs | Spec, this log, parking lot, checklist |

## Decisions

| Decision | Why |
|---|---|
| Apply the mix's own gains to each stem, in one pass | Soloed renders don't add up to the mix |
| Wet stems, with a Transitions file | Together they have to be everything you hear |
| One ZIP in the app, a folder from the MCP | One Save on every shell; files where a program wants them |
| Silent stems left out | An empty file says nothing |

## Results

- Rust 470 / 1 ignored; web steps 22/22, desktop steps 24/24; phone 50/50 and WebView 56/56
  (emulation); MCP vitest 125/125, parity 74/74, packed stdio test passed.
- NOT RUN: listening, phone or desktop hardware, the stems in a music program.

## Next

1. Chris: ADR-037 to ADR-041.
2. Open a set of stems in a music program and listen, with the presets and sweeps still waiting.

# Night 28: 1.1 brought together, refined and measured (12-24-2026)

Nights 23 to 27 on one branch, from app `f83506c` and MCP `50448ec`. `main` hadn't moved, so there
was nothing to merge. Nothing tagged, published, deployed or merged; the stacked pull requests stay
open. Details: [docs/NIGHT28_SPEC.md](docs/NIGHT28_SPEC.md).

| Commit | What |
|---|---|
| `2694843` | What the review of Nights 24 to 27 found: sweeps and Undo, recovery, full disks, Cancel, ZIP names |
| `99a6fc0` | Measuring tools, a check of everything at once, the loudness heading; the commit the packages and the MCP come from |
| MCP | Resync; ordinary permissions on the stems folder |
| docs | Spec, guide, this log, parking lot, checklist; the installed-app check now exports stems |

## Decisions

| Decision | Why |
|---|---|
| No preset tuned, engine untouched | The numbers raise questions only listening can answer |
| What a sweep moves isn't an edit until the arrangement stops | Undo, revisions and recovery are for what a person did |
| Check disk space before rendering | A full disk found after two minutes of work is too late |
| Keep ten minutes and 768 MB | Ten minutes works, with memory to match. No phone evidence to change the other |
| Test packages say `1.1.0-dev.28` | The repository still says rc.5, and these aren't it |

## Results

- Rust 470 / 1 ignored; PHPUnit 392 / 1 skipped; web steps 23/23, desktop steps 25/25; phone 51/51
  and WebView 56/56 (emulation); MCP vitest 125/125, parity 74/74, packed stdio test passed.
- Linux tar and `.deb` installed and driven in Xvfb; hosting image checked locally.
- NOT RUN: listening, a real desktop session, phone, Windows, macOS, iOS, stems in a music program.

## Next

1. Chris: listen to the 27 matched files, then ADR-037 to ADR-041.
2. Review the two integration pull requests. Close the stacked ones only after that.
3. 1.0 first. A 1.1 release candidate comes after it.

# Review of Nights 23 to 28 (12-30-2026)

CodeRabbit read the eight stacked pull requests. What was real is fixed on the integration branch only;
the stacked branches are as they were. Nothing merged, tagged, published or deployed.

| Commit | What |
|---|---|
| `79891d3` | An arrangement without sweeps saves as version 1 |
| `86c6e16`, `19eb5df` | Rack menus; finer loudness gate, the last samples' true peak, an honest missed-target note |
| `46ec9d3` | Engine: a scene that starts during a sweep, a sweep that is stopped. Sweep keys and touch sizes |
| `73e72c0` | Shared types resolve under Node's rules |
| `d63e6f5` | Long names in any script, touch sizes in Projects, stems still on their loudness target |
| MCP `8b5532a` | Resync from `d63e6f5`; the right renderer name; lengths checked by event kind; loudnorm's report |

- Rust 474 / 1 ignored; PHPUnit 393 / 2 skipped (they need an ordinary user; both passed without root's
  override); web steps 23/23, desktop steps 25/25; phone 51/51 and WebView 56/56 (emulation); MCP
  vitest 128/128, parity 74/74, packed stdio test passed.
- New Linux test packages from `9e1b9e9`, version `1.1.0-dev.28.1`; the Night 28 ones are older than
  these fixes. Both pass the installed-app check in Xvfb, the tar with no network. SHA-256: tar
  `5c49db76952a175c09f22434aa74b0386b2cd341d0c72b8611c5ffba3e9b8ff0`, `.deb`
  `4cabb4c9ab131e4dc93c59f086c3a769e528e6603f26f94b1668aee0eab850b2`.
- NOT RUN: listening, a real desktop session, phone, tablet, Windows, macOS, iOS.

# Night 29: 1.1's open items (12-30-2026)

Five of Night 28's findings, on top of app `cc11163` and MCP `48f636d`, with the
review fixes made there since (up to `16bdcae` and `8b5532a`). Nothing tagged, published,
deployed or merged. Details: [docs/NIGHT29_OPEN_ITEMS.md](docs/NIGHT29_OPEN_ITEMS.md).

| Commit | What |
|---|---|
| `71eaeb6` | First kick, build id, link type |
| `1426f50` | The Gentle Glue renders recorded again |
| `28cbd36`, `0b98f27` | Merges of Night 28's review fixes; the second is the commit the MCP is synced from |
| MCP | Resync; scratch folders cleaned up after a stopped or killed server; test time limit |
| docs | Spec, this log, parking lot, checklist |

## Decisions

| Decision | Why |
|---|---|
| Start settled only before an engine's first sample | Nothing is sounding, so there is nothing to click. Any later change still fades |
| Leave the built-in glue's starting level | It would change every 1.0 export |
| Leave old hidden folders alone | They don't say whose they are, and one could be in use |

## Results

- Rust 477 / 1 ignored; PHPUnit 393 / 2 skipped; app, web and desktop checks 33/33; phone 51/51 and
  WebView 56/56 (emulation); MCP vitest 135/135, parity 74/74, packed stdio test passed.
- NOT RUN: listening, devices, the full desktop package and Docker image from this commit.

## Next

1. Chris: listen, then ADR-037 to ADR-041.
2. 1.0 first, then a 1.1 release candidate.

---

# Night 29: performance controls and the mix matrix (12-30-2026)

From Night 28's `cc11163`. Nothing tagged, published, deployed or merged. Details:
[docs/NIGHT29_SPEC.md](docs/NIGHT29_SPEC.md).

| Commit | What |
|---|---|
| `d18ed06` | Knobs / Matrix in Comp and Side; the Repeat pad keeps its size; `tools/verify-ui-matrix.mjs` in both suites |
| `a1cb418`, `90663f4` | PR #46's review fixes merged in as they landed, and the matrix checks updated for them |
| docs | Spec with before and after pictures, this log, parking lot, checklist |

## Decisions

| Decision | Why |
|---|---|
| No deck control moved | Night 21's placement holds at all six sizes |
| A switch inside Comp and Side, not a new workspace | The matrix is another way to set the same two values |
| Cells disabled while bypassed | The knobs are; a pick must not turn a stage on |
| Enter picks, Space doesn't | Space is play and stop everywhere |
| No Echo matrix, no Meters view | Echo has no 1/2 and its time is its off switch; loudness already fits |
| Nothing pushed to the MCP | `8b5532a` already matches `90663f4`; an older resync prepared here would have put back an older engine |

## Results

On `90663f4`: Rust 474, PHPUnit 393 (2 skipped) and 51, every shared check, web 9 of 9 and desktop 11 of 11 browser and PHP steps,
the new matrix suite 140, phone WebView 56 of 56 (emulated). Engine bytes the same as PR #46's.

Two false starts, both in the testing. One desktop run was thrown away: an old PHP server had been left on
the port and was writing its own errors into every page. And one new check pressed the wrong key.

**Not run:** listening, an installed or packaged app, a real desktop, upgrade from rc.5, Pixel 5, Windows,
macOS, iOS, stems in a music program.

## Next

1. Chris: the listening pass, now with the matrix cells, then ADR-037 to ADR-041.
2. Night 30: hardware acceptance and release readiness.

---

# Night 30: release readiness (12-30-2026)

PR #47 and PR #48 tested as one build, and rc.5 → 1.1 → rc.5 → 1.1 on installed apps: nothing lost.
Details: [docs/NIGHT30_SPEC.md](docs/NIGHT30_SPEC.md).

- `208afc6`: Rust 478, PHPUnit 393 (2 skipped) and 51, web 9 of 9, desktop 11 of 11, WebView 56 of 56
  (emulated), the installed `.deb` on a virtual display.
- Two false alarms in the upgrade test, both in the test: a killed app's child kept the debug port, and it
  compared whole files where a project and its recovery copy share one.
- **Not run:** listening, a real desktop, Pixel 5, Windows, macOS, iOS, stems in a music program.
- **Next:** Chris, rc.5 first ([1.0-hands-on.md](docs/releases/1.0-hands-on.md)), then
  [1.1-hands-on.md](docs/releases/1.1-hands-on.md).

---

# Night 31: known small bugs (12-30-2026)

Details: [docs/NIGHT31_SPEC.md](docs/NIGHT31_SPEC.md). Nothing tagged, published, deployed or merged.

- `4aee400`: the top bar fits at 1180–1439 px on touch and with a take; `build:static` needs PHP 8.4; the
  interface check runs in parallel; the suite stops the servers it starts.
- The parked bug was the small half. With a mouse and a take, the bar was also too wide.
- `verify:desktop` 33 of 33 and `verify:web` 24 of 24, each as one command; phone 51 and WebView 56 of 56
  (emulated).
- **Not run:** listening, a real touch screen or desktop, Pixel 5, Windows, macOS, iOS.
- **Next:** still the two hands-on lists from Night 30.

---

# Stem export memory (12-31-2026)

Details: [docs/STEM_EXPORT_MEMORY.md](docs/STEM_EXPORT_MEMORY.md). Nothing tagged, published, deployed or merged.

- Ten minutes of stems peaked at 1,995 MB of browser memory and now peaks at 447 MB. The set waits on disk.
  The ZIP is the same to the byte.
- App and web checks 35 of 35, PHPUnit 393 (2 skipped) and 51, WebView 56 of 56 (emulated).
- **Not run:** a real phone, an installed desktop app, Safari, Firefox, Windows, macOS, iOS, listening.

---

# Night 32: prepare 1.0.0 (12-31-2026)

Details: [docs/NIGHT32_SPEC.md](docs/NIGHT32_SPEC.md). Nothing tagged, published, deployed or merged.

- 1.0.0 is `main` plus the version number (`05e4e88`, build `16d8cef4e928`), packaged, and checked as an upgrade from
  rc.5 and as a rollback from 1.1.
- The MCP's 1.0.0 is prepared on its own branch (`d6a9da7`).
- New: the 1.0.0 release notes and a runbook with the undo steps. The hands-on list is now for this build.
- **Next:** Chris's hands-on list, then the runbook.

# Night 34: a close review of 1.0.0 (12-31-2026)

Details: [docs/NIGHT34_SPEC.md](docs/NIGHT34_SPEC.md). Nothing tagged, published, deployed or merged.

- Five bugs that could lose work or a long export, each reproduced on the Night 32 build, are fixed. 1.0.0 is now
  `9c69dd4`, build `b644ba037b66`; the Night 32 packages must not be released.
- The MCP's 1.0.0 is paired with the new build.
- **Next:** Chris's hands-on list with the Night 34 release folder, then the runbook.

---

# Night 35: five more bugs in 1.1 (12-31-2026)

Details: [docs/NIGHT35_BUGS.md](docs/NIGHT35_BUGS.md). Nothing tagged, published, deployed or merged.

- Night 34's fixes are in 1.1. Five more bugs are fixed, the worst a hand edit during a sweep that Save left out.
- Three small ones are in 1.0.0 as well, which was not changed.
- **Not run:** listening, a packaged app, any real device.
- **Next:** Chris's hands-on list for 1.0.0. The `1.1.0-dev.33` and `dev.35` test builds have none of these five fixes.

# Night 35: the 1.0 fixes in 1.1, and a review of 1.1 (12-31-2026)

Details: [docs/NIGHT35_SPEC.md](docs/NIGHT35_SPEC.md). Nothing tagged, published, deployed or merged into `main`.

- 1.1 had the same save bugs Night 34 fixed in 1.0.0. The 1.0 branch is merged in (`4c784b2`).
- The review of 1.1's new code found no new bug that loses work. The web suite never ran the new save checks; it does now.
- New test build: `1.1.0-dev.35`, with PR #49. Installed upgrade and rollback: nothing lost.
- **Not run:** listening, a real desktop, any phone, Safari, Firefox, Windows, macOS, iOS.
- **Next:** Chris's hands-on lists, 1.0.0 first.

# Night 36: the last save gaps in 1.1 (12-31-2026)

Details: [docs/NIGHT36_SPEC.md](docs/NIGHT36_SPEC.md). Nothing tagged, published, deployed or merged into `main`.

- Work is kept when its track is replaced: just before a switch, during a mix, and when the same track is picked again. Quitting asks
  about a recorded take that isn't in a file (`2be594e`).
- New test build: `1.1.0-dev.36`, with PR #49.
- **1.0.0 has the first three problems too.** Fixed there on Night 37.
- **Not run:** listening, a real desktop, any phone, Safari, Firefox, Windows, macOS, iOS.

# Night 37: 1.1 brought up to date (01-01-2027)

Details: [docs/NIGHT37_TEST_BUILD.md](docs/NIGHT37_TEST_BUILD.md). Nothing tagged, published, deployed or merged into `main`.

- Every 1.1 fix is on one branch (PR #52), and in one test build, `1.1.0-dev.38`. `dev.36` and `dev.37` each lacked some.
  Installed, upgraded and rolled back: nothing lost.
- The MCP's 1.1 has 1.0.0's Night 36 fixes (its PR #23).
- **Not run:** listening, a real desktop, any phone, Safari, Firefox, Windows, macOS, iOS.
- **Next:** Chris's hands-on lists, 1.0.0 first.

# Night 37: the save fixes in 1.0.0 (01-01-2027)

Details: [docs/NIGHT37_SPEC.md](docs/NIGHT37_SPEC.md). Nothing tagged, published, deployed or merged.

- 1.0.0 now keeps work when its track is replaced, and asks about a recorded take on quit.
- A 30-minute desktop export could still run out of memory after the whole render (Night 34's fix wasn't enough). The
  file is now copied straight to disk.
- 1.0.0 is now `b445d9e`, build
  `0d8c218892b3`; the Night 32 and Night 34 packages must not be released.
- The MCP's 1.0.0 is paired with the new build.
- **Next:** Chris's hands-on list with the Night 37 release folder, then the runbook.

## The MCP's 1.0.0 repacked (01-01-2027)

- Seven fixes to the MCP server's own code, from its Night 36 review (chrislanejones/bckgrnd-msc-mcp#22), are in its 1.0.0
  (`91d6e5f`). Only the MCP package changed: `e6cf2d8d…` is now `410a3cbf…`. The app's files are the same.

## The runbook rehearsed (Night 40, 01-02-2027)

- Every command of the [1.0 runbook](docs/releases/1.0-runbook.md) was run on throwaway copies, with a local npm registry. Four things
  would have stopped it: both pull requests are drafts, step 3 needs the app's packages installed, a leftover build in `public/` fails
  the web check, and a new clone isn't linked to the Netlify site. The runbook covers them now. The packages didn't change.

# Night 38: recorded takes, and the small leftovers in 1.1 (01-01-2027)

Details: [docs/NIGHT38_SPEC.md](docs/NIGHT38_SPEC.md). Nothing tagged, published, deployed or merged into `main`.

- Recording over a take that is in no file asks first. A take made into an arrangement is asked about once, and not at all when that is
  saved (`aebd267`).
- New test build: `1.1.0-dev.38`, with PR #49. 1.0.0 isn't touched.
- 1.1's MCP needs a resync before 1.1 is released.
- **Not run:** listening, a real desktop, any phone, Safari, Firefox, Windows, macOS, iOS.

# Night 39: 1.1 on one branch again (01-01-2027)

Details: [docs/NIGHT39_SPEC.md](docs/NIGHT39_SPEC.md). Nothing tagged, published, deployed or merged into `main`.

- #47 now has every 1.1 fix: #49, #51 and #52 are merged into its branch (`fc506ec`). 1.1 work goes there only.
- New test build: `1.1.0-dev.39`. It replaces both builds called `dev.38`, which each lacked some fixes.
- The MCP's 1.1 is resynced on its own branch.
- **Not run:** listening, a real desktop, any phone, Safari, Firefox, Windows, macOS, iOS.
- **Next:** Chris's hands-on lists, 1.0.0 first.

# Night 40: the release rehearsed (01-02-2027)

Details: [docs/NIGHT40_SPEC.md](docs/NIGHT40_SPEC.md). Nothing tagged, published, deployed or merged into `main`.

- The 1.0 runbook ran from start to finish on throwaway copies, after corrections. The 1.0.0 packages didn't change.
- 1.1 lands on a released 1.0 without conflicts, in both repos. The order is in the record.
- **Next:** Chris's 1.0 hands-on list, then the runbook.

# Night 41: a new take while an arrangement is open (01-02-2027)

Details: [docs/NIGHT41_SPEC.md](docs/NIGHT41_SPEC.md). Nothing tagged, published, deployed or merged into `main`.

- A new take can be arranged while an arrangement is open, and an arrangement can be closed. Both ask before unsaved work goes.
- Closing or replacing an arrangement that plays stops the music (`898aed0`).
- New test build: `1.1.0-dev.40`. It replaces `dev.39`. 1.0.0 and the MCP aren't touched.
- **Not run:** listening, a real desktop, any phone, Safari, Firefox, Windows, macOS, iOS.
- **Next:** Chris's hands-on lists, 1.0.0 first.

# Night 42: 1.1's release papers (01-02-2027)

Details: [docs/NIGHT42_SPEC.md](docs/NIGHT42_SPEC.md). Documents only. Nothing tagged, published, deployed or merged into `main`.

- Drafts of 1.1's release notes and runbook, and the MCP's 1.1 record. What needs the real build says `FILL-IN`.
- New check: a website that goes back from 1.1 to 1.0.0 loses no work.
- `1.1.0-dev.40` is still the test build.
- **Next:** Chris's hands-on lists, 1.0.0 first.

## Sidechain listening kit (Night 43, 01-02-2027)

`tools/make-sidechain-listening.mjs` makes one offline page for choosing the sidechain's presets
by ear: three tracks, Off, the four presets and three Deep Pump candidates, equally loud. The
first version used a stretch where Warehouse has no kick for half the clip; the tool now refuses
such a stretch. No change to the app, engine or presets. Not listened to yet.
[NIGHT43_SPEC.md](docs/NIGHT43_SPEC.md).

## The sidechain's dip, drawn (Night 44, 01-02-2027)

The Side tab has a Dip row: one bar of the gain the engine reports, and how far the music is still
down when the next kick lands (3.0 dB for Deep Pump on Warehouse, as measured offline). The audio
thread sends four readings a frame instead of one; the engine is the same, so the MCP needs nothing.
Test build `1.1.0-dev.41` replaces `dev.40`. Presets wait for the owner's picks.
[NIGHT44_SPEC.md](docs/NIGHT44_SPEC.md).
