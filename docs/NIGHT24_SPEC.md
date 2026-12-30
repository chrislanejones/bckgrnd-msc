# Night 24: kick sidechain ducking (1.1)

Date: 12-22-2026. Stacked on Night 23: app branch `claude/amazing-meitner-sh85o0` from PR #38's
head `4b66b77`; MCP branch of the same name from PR #13's head `fc78fc8`. Version 1.1
development only: nothing tagged, published, deployed or merged, and the 1.0 lane is untouched.

Decision record: [ADR-038](adr/038-kick-sidechain-and-project-version-7.md) (draft; ADR-037
still waits for its owner too). User guide: [GUIDE.md, Kick sidechain](GUIDE.md#kick-sidechain-version-11).
Contract: [`contracts/sidechain.json`](../contracts/sidechain.json).

## Baseline

| | |
|---|---|
| App | PR #38 `4b66b77`, open and mergeable, already containing `main` (`e921f0b`: rc.5 records and README PR #39, which had merged since the plan was written) |
| MCP | PR #13 `fc78fc8`: `fbbeed8` plus a README merge (PR #14) that landed during the night. No vendored file differs |
| Review findings | All answered or fixed on both PRs; the held-copy fix (`15af8dc`) and the rollback guard are in the base and untouched |
| Engine (Night 23, rebuilt from source) | `0a19961fb945c2f4a498e2d828f1758ba519d512fe293dfe6e2e72ff47c1f048`, the recorded bytes |
| Bypass reference | 24 renders plain and 24 through Gentle Glue, by Night 23's own renderer and engine: `tests/fixtures/sidechain/night23-renders.json`. The plain 24 equal rc.4's |

## Signal path, recorded before editing

voices → stem → fader × mute/solo glide × built-in pump → scratch fade →
**kick: key tap; target stems: sidechain gain** → echo send and stem sum → all-cut
gate → Beat Repeat capture → delay/throw/room → 28 Hz HP → glue compressor → trim →
saturator → EQ/filter → tape sweep → mix bus compressor → master gain → width → balance →
filter-hold trim → limiter. Each deck is one engine, so the crossfade is after all of it.

| Question | Answer |
|---|---|
| Is there ducking already? | Yes, two kinds, both left alone. The **built-in pump** (`mixer::Ducker`) dips stems on the sequencer's kick step and is part of 1.0's sound. The **MCP's narration ducking** works offline on finished music |
| What keys it? | The kick stem after fader, mute and solo. A cut or unsoloed kick ducks nothing |
| Sends | Taken after the duck. Returns are shared with the drums and not ducked; at stock settings they cost under 1 dB of a 12 dB duck (tested) |
| Not ducked | The drums, transition effects, backspin and scratch audio |
| Beat Repeat | Loops the ducked signal. The meters follow the live signal underneath |
| Pump and sidechain together | They multiply |
| Stop, Panic, track load | Readings clear and the gain releases by itself; the setting stays |

## Levels, and the presets

Every library kick, after its fader at the stock level, peaks from −10.5 dBFS (Tape) to
+0.5 (Tunnel). At −30 dB, 4:1, knee 6 dB, all reach a 12 dB ceiling, so Amount means the same on
every track.

| Preset | Target | Amount | Attack | Release |
|---|---|---|---|---|
| Subtle Space | Music | 3 dB | 5 ms | 100 ms |
| Kick Space (the default values) | Music | 6 dB | 2 ms | 180 ms |
| Deep Pump | Music | 12 dB | 2 ms | 250 ms |
| Tight Bass | Bass | 6 dB | 2 ms | 80 ms |

Measured, 8 s of the full mix, change against bypass (RMS / peak, dB). This is arithmetic,
not listening:

| Track | Subtle Space | Kick Space | Deep Pump | Tight Bass |
|---|---|---|---|---|
| Warehouse, 126 | −0.05 / −0.01 | −0.11 / −0.01 | −0.18 / −0.01 | −0.06 / 0.00 |
| Acid Line, 134 | −0.15 / −0.20 | −0.29 / −0.32 | −0.43 / −0.35 | −0.18 / −0.35 |
| Kettle, 78 | −0.21 / −0.15 | −0.47 / −0.25 | −0.79 / −0.38 | −0.28 / −0.44 |
| Southside, 132 | −0.17 / −0.03 | −0.39 / −0.06 | −0.67 / −0.09 | −0.22 / −0.06 |
| Lowtide, 172 | −0.28 / −0.04 | −0.74 / +0.03 | −1.34 / +0.11 | −0.39 / 0.00 |

- The overall level barely moves because the kick holds most of the energy and the tracks
  already pump. No makeup is added.
- **Recovery.** On four-to-the-floor tracks the gain returns to a median of 0.5–1 dB below unity
  with Kick Space and 1.5–3 dB with Deep Pump before the next kick; on Warehouse some
  gaps only get back to about −7.5 dB with Deep Pump. Slow or sparse kicks recover fully.
  Raising the threshold to −20 dB gains about half a dB of recovery and leaves Rain,
  Nightbus and Porch well short of 12 dB, so the threshold stays at −30.

## What changed

| Area | Change |
|---|---|
| Engine | `engine-core/src/sidechain.rs` (`KickDucker`), sharing the compressor's knee and ballistics. `set_sidechain`, `take_sidechain_reduction`, `take_sidechain_key` |
| Contract, projects | `contracts/sidechain.json`; project version 7 with optional `sidechain`; TS and PHP readers share one strict rule set with the compressor's (`project-setting.ts`, `ProjectSetting.php`); schemas; 11 fixtures |
| Host | One worklet message to both decks; telemetry slots 18 and 19; the mix and arrangement renderers apply it through `applyProject()` and refuse an engine without the stage |
| UI | Inspector **Side** tab beside Comp: switch, presets, reset, target, kick and reduction meters, Amount, Attack, Release, Mix; folded Threshold, Ratio, Knee, Key filter. The header row and meters are shared with Comp (`settingRack.tsx`) |
| Tab row | Four tabs. The word "Drag" beside the knob-drag icons is now for screen readers only; the icons and tooltips stay |
| Checks | `tools/check-sidechain-render.mjs`, `tools/verify-ui-sidechain.mjs`, both in `verify:web` and `verify:desktop`; `tools/render-set.mjs` holds the render set both byte checks use |

## Migration decision

Version 7, not an extended version 6. Night 23's code is unreleased but public, and one of
its two read paths would drop an unknown `sidechain` without a word. v6 → v7 changes only
`version`; a v6 file carrying `sidechain` is refused. The rollback guard compares against
each build's own version, so it needed no change and keeps v7 work from older builds. The owner
may still fold both fields into version 6 before 1.1 ships (ADR-038).

## Results

Rust 1.98.1, wasm-pack 0.15.0, binaryen 132, pnpm 10.26, Node 22.24, PHP 8.4.29 (Docker).
The suites' steps were run one by one rather than through `verify-suite.mjs`, two or three
at a time; every step of both suites ran.

| Gate | Result |
|---|---|
| `cargo test --release` | 439 passed, 0 failed, 1 ignored (Night 23: 416). New: 17 unit, 5 contract/engine, 1 no-allocation |
| clippy (`-D warnings`), `cargo fmt --check` | clean |
| `check-sidechain-render` | passed: 48/48 renders byte-identical to Night 23 with a custom setting switched off; presets deterministic; arrangements at 44.1 and 48 kHz deterministic at the exact plain length; scene lanes; cancel; old engine refused |
| `check-dynamics-render` | 24/24 rc.4 renders still byte-identical; compressor results unchanged |
| `verify:web` steps | 18/18 |
| `verify:desktop` steps | 20/20; ui 1,226; PHPUnit 379 (1 skipped) |
| `verify-ui-sidechain` / `verify-ui-dynamics` | 87/87 and 86/86, in both suites |
| Phone shell | PHPUnit 49/49; WebView emulation 55/55 |
| Engine | `0305369af7d9eb191a563ae9d76b84a7dedfdc71481c0919ba21651a8aad5b3f`, built twice, same bytes |
| Build | `2a2c158`, build `760642a5`, clean tree, project v7 |
| MCP `cb8ef90` | resync from `2a2c158`: typecheck, lint, vitest 111/111, parity 62/62 at both rates against the Night 23 bundle and again against rc.3's, packed stdio test passed |

Failures on the way, all fixed: two of the new checks were wrong, not the app (one read the
meter during the release; one used a fixture whose kick lane is empty), lint found an
unused name, and the first WebView run failed because the PHP wrapper of this container did not pass
`LARAVEL_STORAGE_PATH`.

## Not run

- **Listening: NOT RUN.** No speakers here. The matched-loudness comparison with the Night 23
  presets on three tracks (bass recovery, clicks, kick punch, pumping, limiter) is still open.
- **Hardware: NOT RUN.** No phone, no installed desktop app (`verify-native`).
- No voice-triggered ducking, multiband, automation or MCP input for the sidechain, by plan.
