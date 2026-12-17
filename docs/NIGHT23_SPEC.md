# Night 23: mix bus compressor (1.1)

Date: 12-16-2026. Branch `claude/night23-mix-bus-compression` from `main` at `007b503`
(1.0.0-rc.4). MCP branch `claude/night23-mix-bus-compression` from MCP `main` at `2c8e564`
(1.0.0-rc.3). The 1.0 release path is untouched: no tag, publish, deploy or merge. Night 22's
hardware acceptance stays separate, and this work is not a 1.0 blocker.

Decision record: [ADR-037](adr/037-mix-bus-compressor-and-project-version-6.md) (draft).
User guide: [GUIDE.md, Compressor](GUIDE.md#compressor-version-11). Contract:
[`contracts/dynamics.json`](../contracts/dynamics.json).

## Baseline

| | |
|---|---|
| App | `007b503c45a6aef502872a520f2b14f620161a06` (rc.4), no open PRs; rechecked before the MCP resync, unchanged |
| MCP | `2c8e564b176a15e1a36451af0fc09e3d5a6acd98` (rc.3), no open PRs; rechecked, unchanged |
| Engine (rc.4, rebuilt from source in a clean worktree) | `9fa823f332f46033ae9bc8cb6c424391a936a4ed46ef36b09bcc5104cff6bec6`, the recorded bytes |
| Bypass reference | 24 renders recorded by rc.4's own renderer and engine: `tests/fixtures/dynamics/bypass-renders.json` |

## Audit

- **Existing dynamics.** The master chain already has a fixed glue compressor
  (`dsp::Compressor`: −12 dB, 2.6:1, knee 8 dB, 8/200 ms, stereo-linked), before the
  saturator, and a limiter (−0.3 dBFS) at the end. Neither has a control, and every 1.0
  project depends on the glue setting. So the new stage doesn't replace or expose it. It
  reuses its soft-knee curve: `dsp::knee_reduction_db` is now shared, and the glue
  compressor calls it with the same arithmetic (its tests and every 1.0 render unchanged).
- **Chain.** stems + returns → 28 Hz HP → glue compressor → dry trim → 2x saturator →
  low/mid/high → tape sweep → **mix bus compressor** → master gain → width → balance →
  filter-hold trim → limiter.
- **Paths.** Live (two decks in the worklet), the mix export, the arrangement export and
  the MCP all go through `applyProject()` and the same engine. No second implementation.
- **Schema.** rc.4's readers copy known keys only. An optional field in v5 would be dropped
  by one path and refused by another, so the project goes to v6 (as ADR-023 and ADR-036 did).

## What changed

| Area | Change |
|---|---|
| Engine | `engine-core/src/dynamics.rs`: `BusCompressor` (stereo-linked, feed-forward, zero lookahead, peak detector, ballistics in dB, 10 ms bypass crossfade, 20 ms glides). Skipped when off and settled. `Engine::set_dynamics(&[f32]) -> bool`, `Engine::take_dynamics_reduction() -> f32` (deepest since the last read, NaN when it didn't run). Stop and Panic clear the detector, keep the setting; a track load keeps it |
| Contract | `contracts/dynamics.json`: vector order, ranges, steps, defaults, presets. Read by TS, PHP, the engine's tests and the MCP |
| Projects | Version 6, optional project-global `dynamics` after `harmony`, written only when not default, read strictly with the same messages in TS and PHP; v5 → v6 changes only `version`; a v5 file carrying it is refused. Schema, snapshot schema, contracts README, 12 new contract fixtures |
| Worklet | One `dynamics` message to both decks; `telemetry[17]` is the reading |
| UI | Inspector **Comp** tab: On/Bypassed switch, preset menu (Custom when moved), reset, GR meter, threshold/ratio/attack/release, folded Advanced (knee, makeup, mix). Undo, redo, save, reopen, recovery and both exports carry it |
| Knob | Arrow keys always move at least one held step (Makeup and Knee didn't move at all with 0.5 dB steps over 12 dB); Reset has a 24 px hit area with a mouse |
| Checks | `tools/check-dynamics-render.mjs`, `tools/verify-ui-dynamics.mjs`, both in `verify:web` and `verify:desktop`; version-5 assertions in older checks now read 6 |

Ranges and defaults are the plan's: threshold −60–0 dB, ratio 1–20, attack 0.1–100 ms,
release 20–1000 ms, knee 0–12 dB, makeup 0–12 dB, mix 0–100 %. Default: bypassed, −18 dB,
2:1, 12 ms, 140 ms, knee 6 dB, makeup 0 dB, mix 100 %.

| Preset | Threshold | Ratio | Attack | Release | Mix | Warehouse RMS change (makeup 0) |
|---|---|---|---|---|---|---|
| Gentle Glue | −18 dB | 2:1 | 12 ms | 140 ms | 100 % | −3.82 dB |
| Punch | −20 dB | 4:1 | 25 ms | 100 ms | 100 % | −4.72 dB |
| Parallel | −24 dB | 4:1 | 8 ms | 120 ms | 35 % | −2.40 dB |
| Podcast Bed | −20 dB | 2.5:1 | 15 ms | 200 ms | 100 % | −5.43 dB |

All have knee 6 dB and makeup 0 dB. Podcast Bed is a steadier music level; it doesn't
duck to speech, and the UI and guide say so. There's no sidechain UI.

## Decisions

| Decision | Why |
|---|---|
| A new stage, sharing the glue compressor's knee | The glue one is fixed, sits before the saturator, and 1.0 depends on it. One curve, no duplicate compressor design |
| After the sweep, before master gain and the limiter | The limiter still holds −0.3 dBFS with +12 dB makeup (checked) |
| Off and settled = not processed | Bit-identical 1.0 output, not "close enough" |
| Project v6 | rc.4 readers drop or refuse unknown fields, depending on the path |
| Project-global, not automated | The plan: no new automation events. Scenes, takes, arrangements and fills leave it alone |
| Persists across a track change | Like `master.level`; the engine keeps it across `load_track` |
| A Comp tab, not a group in the master rack | A folded group's heading row broke the 1.0 rack's fit at 1366 × 640 and at 1024 × 768 with Output open (two `verify-ui` checks failed). A tab keeps the 1.0 rack byte-for-byte in layout |
| Makeup 0 on every preset | The plan's values. The level drop is documented; tuning makeup waits for level-matched listening on real speakers |
| Meter: deepest reading per telemetry frame, bar falling at 24 dB/s | A real engine value, readable. While bypassed: "—" and "no reading", never 0 dB |

## Results

Toolchain: Rust 1.98.1, wasm-pack 0.15.0, wasm-opt (binaryen) 132, pnpm 10.26.0, Node
22.23.5, PHP 8.4.28 (Docker; the image's PHP 8.3 is not used for builds or tests).

| Gate | Result |
|---|---|
| `cargo test --release` | 416 passed, 0 failed, 1 ignored (rc.4: 392). New: 18 DSP unit tests, 5 contract/engine tests, 1 no-allocation test |
| clippy (`-D warnings`), `cargo fmt --check` | clean |
| `check-dynamics-render` | 24/24 rc.4 renders byte-identical with the compressor off (and off-but-set); presets deterministic; limiter holds with +12 dB makeup; −60 dB / 20:1 finite; arrangement path deterministic; old engine refused |
| `verify:web` | 16/16 steps (on the `build:netlify` of the review-fix tree, `bc49f44`) |
| `verify:desktop` | 18/18 steps; ui 1,226 checks; PHPUnit 359 (1 skipped) |
| `verify-ui-dynamics` | 86/86 (in both suites): flow, undo/redo, save/reopen, six sizes |
| Phone shell | PHPUnit 49/49; WebView emulation 55/55 |
| Typecheck, lint | clean (the 5 old hook warnings, as Night 21) |
| Engine | `0a19961fb945c2f4a498e2d828f1758ba519d512fe293dfe6e2e72ff47c1f048`, rebuilt twice, same bytes (`382ca5bb…` before the review fixes) |
| Build | `71dede5`, build `dee4e607`, clean tree, project v6 (`71dede5` changes only the browser check) |
| MCP resync | `pnpm run resync <app> --expect-commit 71dede5` (first from `281b8d2`, when the version-5 test expectations moved to 6): sync ok and gates passed: typecheck, lint, vitest 108/108, `verify-parity` 60/60 byte-identical (includes the v6 compressor fixture, app = MCP) against the `281b8d2` bundle and again against the rc.3 bundle, `test:package` passed |

### Review round (12-17-2026)

CodeRabbit's review of the two PRs, fixed in `79c88f3` and `bc49f44` and rechecked with every gate above:

| Finding | Fix |
|---|---|
| Stop and Panic stepped the gain up mid-tail, also during the fade to bypass | `reset()` only clears the reading; reduction, fades and glides carry on |
| A knob unmounted mid-drag left project undo blocked (since rc.4) | The knob ends the drag on unmount and records it as one edit; the check asserts exactly one edit |
| "Reached the engine" checks read a value posted a frame later | They wait for the engine message to match (one run had failed on it) |
| The meter could show a frame while bypassed | It shows no reading whenever the switch is off |
| A deck promoted by auto mix carried an old reading | Both decks drained every interval; only the live deck's shown |
| Ratio and attack readouts lost precision | Each value shows its own step's decimals; every grid value round-trips |
| Switch and Reset styles | Acid-filled engaged track; Reset is a raised pressable (design rules) |
| A reused render engine kept an earlier compressor | An engine with the stage always gets the project's setting, bypassed by default |
| The browser check stopped with a keyboard fallback | It uses the real Stop button and waits for Play |

The MCP comment on the vendored ADR-037 link was answered, not changed: the file is a
synced copy, and the same relative link has been there for ADR-036 since rc.3. The
`0.4rem` radius on the switch and Advanced toggle was kept: the design doc names no small-control
radius, and `0.4rem` is what rc.4's other small toggles use.

UI at 1440×900, 1280×720, 1024×768 (mouse) and 390×844, 360×780, 844×390 (touch): no
sideways scroll; switch, menu, reset, tabs and Advanced ≥ 24 px with a mouse and ≥ 44 px
on touch; knob value and Reset hit areas likewise; the Comp tab fits without scrolling on
all three desktop sizes; Echo and the Loop row have the same size and place before and
after using the compressor. Screenshots were taken at each size, not committed.

## Not done

- **No listening.** No speakers, desktop or phone are attached to this session. Nothing
  here is a hardware or listening result; the renders and the emulation are not.
- Makeup is not level-matched (presets are 2.4–5.4 dB quieter on Warehouse).
- No sidechain, no ducking to speech, no MCP tool input for the compressor.
- The Night 22 hardware acceptance for 1.0 is separate and still open.
