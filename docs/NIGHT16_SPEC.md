# Night 16: chord editing and melodic controls

Night of 12-07/08-2026. Baseline: app `main` `ab4c281e` with PR #24 (`842c9ffa`) on top;
MCP `main` `5c2aded5` with MCP PR #6 (`1d00a969`); shared runtime as synced from
`159bacd`. Branch `claude/modest-planck-s94dej` (app), stacked on PR #24's branch
`claude/busy-brown-c1zyyb`. Results are recorded under each phase; "not run" means not
run, not passed.

## Constraints

- No production deploy, no npm publish, no native package publish.
- One shared app ([ADR-035](adr/035-one-shared-application-in-thin-nativephp-shells.md)):
  everything tonight is in the shared React/TS app, the Laravel contract code and the
  contracts. No platform code was added.
- The engine is not changed. Chords and melodies are pattern revisions, which the
  engine already applies at a bar boundary (ADR-016).
- Tests are not weakened. Every changed expectation is the project version (4 → 5) or a
  future-version refusal moved from 5 to 6; listed under "Changed expectations".

## A. Review of PR #24 and MCP PR #6

| Item | Result |
|---|---|
| PR #24 | Kept whole: the arrangement export, the mobile integration, the hosting files and ADR-035. Tonight's branch is stacked on it, not on `main` |
| MCP PR #6 | Kept whole; tonight's MCP branch is stacked on it |
| PRs #17 and #19 | **Superseded, verified.** #17's six commits are a subset of #19. #19's features exist in PR #24: arrangement playback and transport, the offline arrangement export, and the engine's end sample and noise reset. They're built on main's player (`arrange.rs`, ADR-030), not #19's `arrangement.rs`, which was deliberately left out. Only #19's own docs, screenshots and the tests of its own player aren't carried over. Recommend closing both; **not closed** |
| CodeRabbit on PR #24 | One **Critical**: `mobile/app/Http/Middleware/GuardNativeBridge.php:67`. `isBridgeCall` fails open when the HTTP method override is malformed, which reopens the bridge the guard exists to close. Not fixed tonight because it's PR #24's code and out of scope; it should be fixed before #24 merges. Parking lot. The other findings are Minor documentation and CSS points |
| Existing chord/voicing/variation code | Reused, not recreated: pattern revisions and `revise()` (`lib/patterns.ts`), the LaneChange history and preview (`lib/workspace.ts`), lane locks, `changeSummary`, the Vary panel. Before tonight no track recorded its harmony, so no code could know a chord |
| Night 15B checks the cloud couldn't run | Now run: PHPUnit (PHP 8.4.28 through `php:8.4-cli` in Docker, and 8.3 on the host), `verify:desktop` (see G) |

## B. Chord progression editor

The Pattern drawer gets a **Chords** panel next to Humanize and Vary. It isn't a new
workspace, it adds no full-screen view, and it uses the existing dark/green components
(`Segmented`, `.segment`, `.field`).

- Key (12, flat names except F#) and scale (Major / Natural minor).
- 4 or 8 bars. Going to 8 repeats the four; going back to 4 keeps the first four.
- One card per bar with the chord name and the Roman numeral (`i`, `VI`, `vii°`). The
  card of the bar being played is marked.
- "Choose a chord for bar N": the seven diatonic triads of the key and scale.
- Presets: Classic, Cinematic, Smooth and Minimal, each for major and minor
  (`contracts/harmony.json`).
- Copy progression copies, for example, `A minor · Am | Dm | F | Em (i iv VI v)`. If the
  clipboard refuses or never answers, the text is shown instead.
- Restore original puts back the track's own harmony and its factory lanes, exactly.
- Undo and Redo are the editor's own. A chord pick is one named step (`Bar 2 → Dm`) that
  holds the harmony and every lane it moved.
- While playing, a change goes in at the next bar, like any pattern edit. While stopped,
  it applies at once. The editor's Change line says which.
- On a phone (below 900 px or with a coarse pointer) every control is a 44 px target, and
  the seven chord choices wrap to four columns below 600 px.

### The harmony rule (`frontend/lib/harmony.ts`)

Each of the 20 tracks now records the harmony its notes were written in
(`contracts/harmony.json`, `tracks`). `tools/check-harmony.mjs` checks that every track's
bass roots fit its recorded chords. When the harmony changes, every note lane (bass, stab,
lead, pad, arp) moves:

1. Each pitch is read as a scale step plus an accidental in the harmony it is in now.
2. It moves by the difference between the chord's new and old degree (the nearest
   way, within ±3 steps). The tonic moves by the nearest way to the new key (within
   ±6 semitones), measured from the track's original key. Because both are measured
   from the original, A → B → C gives the same notes as A → C.
3. A chromatic note keeps its accidental only if that bar's chord and the scale didn't
   change. Otherwise it is snapped into the new scale.
4. A note in a bar's last two sixteenths follows the next bar's chord when it fits that
   chord better (the anticipations the tracks use).
5. A held note that crosses a bar line where the mapping changes is split there. If a
   note already starts on that line, the held note is shortened instead.
6. A pitch pushed out of its lane's range folds back by octaves, and duplicate pitches
   in one chord are removed.

The base a lane moves from:

- A lane that is still the factory lane, or that holds only harmony moves (origin
  `{kind: 'harmony', base: 'factory'}`), is recomputed from the factory lane each time.
  So Restore is exact.
- A lane edited by hand moves relative to the harmony recorded in its origin, or the
  current harmony. So hand edits follow the chords instead of being thrown away.

Drum lanes never move. Lane locks don't stop a harmony change: a locked bass in the old
key would clash. Locks keep their meaning for the generators, Variation and Melody.

## C. Melodic controls (bass and lead)

The Vary panel on the bass or lead lane gets a Melodic / Rhythm only switch. Rhythm only
is the existing Variation panel, unchanged; Melodic is new (`frontend/lib/melody.ts`):

- Density (0–100 %, 55 % by default). 50 % keeps each bar's note count. Above that,
  notes are added on free eighths, strongest beats first. Below it, the weakest notes go. An empty bar stays empty, and each bar's first note stays.
- Variation (0–100 %, 25 % by default): the share of notes whose pitch moves, to the
  neighbouring chord tone or one or two scale steps. The bar's first note doesn't move.
- Octave −2 to +2, folded into the lane's range.
- Lock notes to musical scale (on by default) snaps every pitch into the key. Follow the
  chords (on by default) puts added and moved notes on the bar's chord tones.
- Range: this bar, this part (4 bars) or the whole lane. Seed, and New seed. The same
  seed, source and settings give the same notes (mulberry32, seeded per bar).
- Generate variation previews the result, and the existing Keep or Revert applies or
  drops it. Moving a control while previewing regenerates from the same source.
- Reset lane puts back the track's own part, in the song's current chords.
- Locked notes keep their place. A locked lane can't be varied.

The result is an ordinary pattern revision with origin `{kind: 'melody', generator:
'ui-melody-1', seed, density, variation, octave, scaleLock, chordAware, scope,
sourceRevision}`. No piano roll was rewritten. The preview is a small read-only grid of
the bar being varied.

## D. Engine integration and the project format

- **No engine change.** A harmony change and a melody both compile to pattern lanes
  (`compileLanes`), which the engine queues and applies at the next bar while playing
  (`queue_patterns`, ADR-016). Voices whose note changed are released, so nothing sticks,
  and lanes are allocated in the message handler, never on the audio thread. Every pitch
  stays inside its lane's range, so none is invalid. The transport isn't restarted:
  `verify-ui-harmony.mjs` checks that the bar moves on from 1 to 2 and not back.
- **One state for every output.** Live playback, arrangement playback and the WAV export
  all read the project's pattern lanes. `check-harmony-render.mjs` renders warehouse,
  kettle and boulevard with the real WASM:
  - The original harmony gives identical bytes.
  - A changed harmony gives different bytes, the same on every render, from both the
    project renderer and the arrangement renderer.
  - Restore gives the original bytes again.
- **Unedited projects are unchanged.** A project whose harmony is the track's own
  doesn't write `harmony`. The tracks themselves didn't change (the PHP 8.4 library
  export is byte-identical to the committed one).
- **Project version 5** (schema change, documented in `contracts/README.md` and
  [ADR-036](adr/036-harmony-is-a-project-field-and-its-notes-are-pattern-revisions.md),
  draft):
  - New optional `harmony`: `{key: 0–11, scale: 'major' | 'minor', bars: 4 | 8, chords:
    [degree 1–7 × bars]}`. It's written after `scenes`, and only when it differs from
    the track's own.
  - Origin kinds gain `harmony` and `melody`.
  - Migration v4 → v5 changes only `version`.
  - A v4 document carrying `harmony` is refused, and so is a `harmony` on a track that
    records none. A bad degree, an unknown key or six bars is refused by name. The TS
    and PHP readers give the same messages (fixtures `v5-*`, `v4-carrying-harmony`).
  - A version 6 document is refused by name.
- **A determinism fix found on the way.** Two project renders in one process differed,
  because the noise generator carried over from the first. `renderProject` now calls
  the engine's existing `reset_noise()` before playing, which the arrangement renderer
  already did. The first render in a process is byte-identical to before (`7f632312…`);
  later renders now equal it.

## E. MCP

- Resynced from tonight's app commit: contracts (harmony, project v5), fixtures and the
  shared runtime. The engine bytes are the previous bundle's (`f52ef12c…`), because the
  engine source didn't change and this container's toolchain builds different wasm
  bytes from the same source.
- No new tool. The harmony is an optional field of the project that the existing
  project tools already take. The shared runtime exports `withHarmony`, `harmonyChange`,
  `generateMelody` and the harmony helpers, so a client can make a v5 project with the
  app's own rule.
- Results under G. One more check: the v5 file that the MCP's runtime wrote passes the
  app's PHP `ProjectFiles::validate` on 8.4.

## F. Architecture (ADR-035)

Everything is in the shared app: one React panel, one TS rule, one PHP reader that
matches it, and one contract. There's no `isMobileShell()` branch and no `data-shell`
rule. Phone sizing is a media query (`pointer: coarse`, `max-width: 899.98px`). Nothing
needs platform code.

## G. Verification

| Check | Result |
|---|---|
| `cargo test --release` (`engine-core/`) | 386 passed (baseline; the engine is unchanged tonight) |
| typecheck, lint | ok; lint shows the 5 warnings that were already there |
| `check-contract` | ok (58 checks: TS and PHP read every fixture the same, v5 fixtures included) |
| `check-harmony` (new) | 535 ok |
| `check-harmony-render` (new, real WASM) | 30 ok |
| scenes, recording, arrangement `--mutants`, editing, arrangement render | ok |
| PHPUnit | 331 passed, 1 skipped (the read-only-folder case, which can't run as root). Run on PHP **8.4.28** (Docker `php:8.4-cli`) and on the host's 8.3 |
| `verify-ui-harmony` (new, browser) | 44/44 on the static build: desktop flow, save and reopen, restore, playing (queued for the next bar, no restart), melody preview, keep, seed and reset, and the phone at 375 px (44 px targets, no sideways scroll) |
| `verify:web` | all 14 steps pass, `check:dist` included (static build with PHP 8.4) |
| `verify:desktop` | PHPUnit, editor, audio, projects, chords and melody pass. `verify-ui` failed 1 of 1,156 in the full run ("rise: a knob turned during the rise stays where the user put it", 0.500 vs 0.800) while the MCP parity renders loaded the CPU. Rerun alone twice on PHP 8.4: **1,156/1,156** both times. Load-sensitive (parking lot), not a regression: tonight touches no Rise or knob code |
| MCP (`f7cf878`, synced from `3f58721`) | vitest 105/105, `verify-parity` 58/58 byte-identical (new v5-harmony file included; track renders equal to the previous bundle), `test:package` pass. The app's PHP reader validates the MCP-written v5 file |

### Changed expectations

- `tools/check-contract.mjs`, `tests/Unit/ProjectFilesTest.php`, `tools/verify-projects.mjs`
  and `tools/verify-editor.mjs`: version 4 → 5 where a writer's output is checked.
- The two future-version refusals move from 5 to 6.
- The contract fixtures' expected outputs say version 5.
- `v3-origin-unknown-kind` lists the two new origin kinds.

### Not verified

- **No listening.** Nobody has heard a re-harmonised track or a generated melody. The
  byte checks prove that the change is deterministic and reaches every output. They
  don't prove it sounds musical.
- **No device.** Phone layout was checked in Chromium emulating 375 px. That's a
  regression check, not device evidence (AGENTS.md). No NativePHP build was installed
  or run.
- **No interactive MCP client** ran the tools with a v5 project. The MCP's own tests and
  parity did.
- The PHP side doesn't generate melodies, and the PHP variation catalog is still
  rhythm-only, which is how it was. Melody is a UI and runtime feature.
