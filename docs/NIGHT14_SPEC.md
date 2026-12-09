# Night 14 — Arrangement audio export

> **Shipped 12-03-2026 (Mobile Night 3), on main's Night 13.** PR #19 built this export on
> its own Night 13 player (`arrangement.rs`, end modes), which conflicts with the merged
> one (PR #18, `arrange.rs`) in 14 files. The export was ported onto `arrange.rs` instead
> of merging #19: see **Results** at the end and ADR-033. Phase B and C below are what
> was built, with the differences listed there.

Written 11-30-2026, at the end of Night 13B. **Night 13 playback shipped first** (branch
`night13/playback`, `docs/ARRANGEMENT_PLAYBACK.md`, ADR-030, accepted 12-01-2026). Following the brief's
own rule ("if playback is unfinished, spend the session completing Night 13 and defer
WAV export"), the export below is a plan, not code. Everything it needs from the engine
is in place.

## What Night 13 already gives the export

| Need | Where it is |
|---|---|
| One scheduler for live and offline | `Engine::arrangement_load` / `arrangement_play` (`engine-core/src/arrange.rs`) |
| Deterministic timing | Arrangement steps on the onset serial; the same render twice is identical, and 128- and 37-frame blocks give the same samples (`arrange_tests`) |
| Continuous positions across loops | Steps never wrap (`steps_keep_counting_around_a_loop`) |
| Initial mixer state | `compileArrangement(...).start`, with the missing-id rule |
| A defined end | End of score on the length's onset: notes release, tails ring (`arrangement ended`, `a` = 0) |
| No allocation while rendering | `tests/no_alloc.rs`, a whole arrangement |
| A DOM-free compiler | `frontend/lib/arrangement-playback.ts` |

## Phase B — offline render

`renderArrangement(EngineClass, compiled, settings, signal, progress)` beside
`renderProject` in `frontend/lib/project-renderer.ts`, run in `export-worker.ts`:

1. New engine at the chosen rate, `load_track_wasm` (with `withFillStyles`), the start
   (bpm, swing, loop, division, `set_scene` of the start mix), then
   `arrangement_load(cues, scenes, lengthSteps)` and `arrangement_play()`.
2. `process` in 128-frame blocks until `arrangement_playing()` is false, then the tail.
   No second scheduler: the export never reads `at`.
3. Progress is `arrangement_step() / lengthSteps`; cancel is the existing `AbortSignal`
   (checked every 16,384 frames, as now).

| Rule | Decision to make or keep |
|---|---|
| Sample count | The end onset's sample (known only by rendering; estimated as `stepsToSeconds × rate`, exact within one step) + the tail |
| Tail | Default on, 2 s, then a 20 ms fade so it never clicks. Off: the file ends on the end onset |
| Formats | What exists: 44.1 or 48 kHz, 16-bit PCM stereo. More bit depths wait |
| Memory | `renderProject` allocates the whole file (frames × 4 bytes). 1024 bars at 60 BPM is 68 minutes, about 786 MB at 48 kHz. Write 1-second `Blob` parts instead, and cap an export at **30 minutes** with a plain refusal |
| Compatibility | `renderProject` and the project export stay as they are; the MCP's `render_project` is untouched |

Checks to write: the sample count against the end event's serial; two renders
byte-identical; a loop arrangement's events on the same steps as without the loop;
cancel at 50% leaves no file and frees the worker; tail on and off differ only after
the end sample; the event log of an offline render equals the live run's (same kinds,
ids and arrangement steps).

## Phase C — export UI (from Chris's mockup, 11-30-2026)

Extend the existing export panel; no new permanent panel.

| Element | Current mix | Arrangement |
|---|---|---|
| Source | Segmented control: **Current mix** · **Arrangement** (disabled with a reason when no arrangement is open or it has conflicts) | |
| Length | The existing seconds | **Bars**, read only: the arrangement's `lengthBars` |
| Tempo | The project's | Read only: the start's BPM |
| Sample rate | 44.1 / 48 kHz | Same |
| Bit depth | 16-bit PCM | Same |
| Effect tail | Existing tail seconds | Checkbox, "Include effect tail (2 s)" |
| Readout | Duration and size | **Estimated duration** (acid green) and **estimated WAV size** |
| Action | Export WAV (acid button) | Same; becomes a progress bar with **Cancel** |

The mockup's waveform is labeled illustrative. Don't draw a fake one: either leave it out,
or draw the real peaks after a render. The compact dark acid-green system stays: 32 px
rows, no extra whitespace, the dashed disabled style.

## Phase D — verification

Rust (`arrange_tests`, `no_alloc`), PHP, typecheck, lint, `verify:web`,
`verify:desktop`, and a render-parity check (offline events vs live events). No claims
of listening or of the installed native app unless they were done.

## Night 14C / 15 — AI-made arrangements

The arrangement document **is** the interface an agent writes. Chris's example: "a
three-minute background track for a tech conference video: start sparse, build, full
after 30 s, smooth ending."

| Step | What it needs | Exists? |
|---|---|---|
| Words → an energy curve | Slots ranked sparse < full < build < drop; Rise for "gradually build" | Model only |
| Curve → arrangement v1 | Seconds to bars at the BPM (30 s at 124 BPM is 15.5 bars, so bar 16), events on their grids, `validate` clean | `arrangement.ts` validate and snapping |
| Arrangement → cues | `compileArrangement` with a headless context: scenes from a project file or the track's factory scenes, fill styles from the library | Compiler yes; **headless context builder no** |
| Cues → WAV | `renderArrangement` | Phase B |
| A smooth ending | No fade event exists; use the export's fade-out over the last bars | Export setting exists |

To prepare (no MCP tools yet): a `playbackContextFor(project | track, library)` helper
with no DOM, then the MCP's `sync-engine` picks up `arrangement.ts`,
`arrangement-playback.ts`, `contracts/arrangement.json` and the new engine API. ADR-030's
pre-mortem is the risk to watch: an arrangement names scene **slots**, so a headless
render must say whose slots it used.

## Integration plan for the stacked PRs

| Order | PR | Base now | Note |
|---|---|---|---|
| 1 | **#12** night9/run | main | Merge |
| 2 | #13 night10/run | night9/run | Retarget to main, merge |
| 3 | #14 night11/run | night10/run | Retarget, merge |
| 4 | #15 night12/run | night11/run | Retarget, merge |
| 5 | #16 night12/parking | night12/run | Retarget, merge |
| 6 | Night 13 PR (night13/playback) | night12/parking | Retarget, merge |
| 7 | MCP #5 | — | Then close MCP #2, #3, #4, then resync the engine (`arrange.rs` adds API; nothing existing changed) |

Merge commits, not squash or rebase: the stack is linear and pushed, and rewriting it
would break the next PR's base. Each step's checks should rerun on main before the next.


## Results (12-03-2026, ported onto main)

| Piece | Where | Difference from PR #19 |
|---|---|---|
| End sample, noise reset | `arrange.rs` (`ended_at`, `arrangement_end_offset`), `dsp.rs` (`reset_noise`), `render_tests.rs` | `ended_at` is set where `arrangement_ends_here` fires in `process()`. No end modes: main's player always ends with an end of score, which is TAIL |
| Renderer | `frontend/lib/arrangement-renderer.ts` | Compiles with main's `compileArrangement`; the start (tempo, swing, mix) is folded into the project before `applyProject` (`startProject`), then `set_loop` and `set_repeat_division`, as live Play sends them. Scenes without their lanes, as live playback |
| Worker, streaming, Blob | `export-worker.ts`, `lib/export.ts` | Same |
| UI | `ui/ExportSource.tsx` in `ProjectPanel` | Inside the shared panel, so the phone's Projects page has it too; the track comes from `useProjects` |
| Shared runtime | `lib/shared.ts` | Also exports `compileArrangement` and `startProject` |
| ADR | ADR-033 | PR #19 called it ADR-031, now the mobile shell's |

Checks: `render_tests` (5), `tools/check-arrangement-render.mjs` (35, on the built
engine and the Warehouse track), `tools/verify-ui-export.mjs` (browser, in
`verify-ui`), and the phone check `mobile/tools/verify-webview.mjs` ("export: the
arrangement renders on the phone"). Not ported: PR #19's live-against-offline event
comparison (main's player has no stop end mode to compare against; the context check
compares the compiled cues, scenes and start instead) and `examples/render_hashes.rs`.
