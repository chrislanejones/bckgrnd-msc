# Contracts

The data shapes that more than one program reads. The UI, saved projects, exports and
the MCP companion ([bckgrnd-msc-mcp](https://github.com/chrislanejones/bckgrnd-msc-mcp))
should all agree on these files. None of them should keep a private copy.

| File | What it is | Read by |
|---|---|---|
| [`parameters.json`](parameters.json) | Every engine parameter: id, range, default, unit, scope, and the worklet message that sets it. | `frontend/lib/contract.ts`, `App\Support\Project\Contract`, and the MCP from Night 6 |
| [`project.schema.json`](project.schema.json) | A saved project, version 7. | The same, plus anything that writes a project file |
| [`snapshot.schema.json`](snapshot.schema.json) | Portable snapshot v1: project identity/revision, renderer version, source dependency SHA256 and complete project v7 (v3 to v6 inside are migrated on read). | Browser, native storage and MCP shared runtime |
| [`patterns.json`](patterns.json) | The nine lanes a project may override (kind, stem, engine index, id prefix, editable or not), the musical unit, and pattern limits. | `frontend/lib/patterns.ts`, `App\Support\Project\Patterns`, the engine's tests |
| [`scenes.json`](scenes.json) | The four scene slots, the parameters a scene holds (`sceneVector`, also the engine's vector order) and the factory recipes. | The same, plus `engine-core/tests` |
| [`dynamics.json`](dynamics.json) | The mix bus compressor (version 6, project-global): the engine vector order, each value's range, step and default, the four presets and the telemetry rule. | `frontend/lib/dynamics.ts`, `App\Support\Project\Dynamics`, `engine-core/tests/dynamics_contract.rs`, the MCP |
| [`sidechain.json`](sidechain.json) | The kick sidechain (version 7, project-global): the engine vector order, what it keys from, the two target groups, each value's range, step and default, the four presets and the telemetry rule. | `frontend/lib/sidechain.ts`, `App\Support\Project\Sidechain`, `engine-core/tests/sidechain_contract.rs`, the MCP |
| [`loudness.json`](loudness.json) | Loudness (version 1.1), not project data: the meter's reading order, the export targets and ceiling, and the one-gain normalizing rule. | `frontend/lib/loudness.ts`, `engine-core/tests/loudness_contract.rs`, the MCP's shared runtime |
| [`stems.json`](stems.json) | Stem export (version 1.1), not project data: the nine lanes in order, the file format, the ten-minute limit, and the rules for silent, normalized and clipping stems. | `frontend/lib/stem-writer.ts`, `frontend/lib/stem-renderer.ts`, `engine-core/tests/stems.rs`, the MCP's shared runtime |
| [`performance.json`](performance.json) | A performance recording, version 1: the scenes, fills, Rises and Fill intos the engine applied, at engine steps. Not part of a project. Details: [`docs/PERFORMANCE_EVENTS.md`](../docs/PERFORMANCE_EVENTS.md). | `frontend/lib/recording.ts`, `tools/check-recording.mjs` |

## Saved data vs. telemetry

Two kinds of state, never mixed.

| | **Project (saved musical data)** | **Telemetry (transient playback)** |
|---|---|---|
| What | Track, tempo, swing, stem levels, cuts and solos, master/effects, accepted patterns, locks and alternative scenes. | Meters, playhead, transport/deck, fills, held gestures, comparison captures and unaccepted auditions. |
| Where it comes from | The user's intent. | The audio thread, about 30 times a second. |
| Shape | `project.schema.json` | The worklet's `Float32Array` frame, laid out in `frontend/worklets/engine-processor.ts` |
| Saved, undone, exported? | Yes | **Never** |

A parameter's `scope` says which side it is on:

- `project`: part of the song as the user has shaped it. Saved.
- `performance`: a gesture in the moment (loop, echo throw). Not saved, and never
  part of a scene. A project never reopens mid-gesture.

## Parameters

```jsonc
{
  "id": "fx.filter",         // stable forever; projects key on it
  "kind": "continuous",      // continuous | enum | toggle
  "min": 0, "max": 1,        // what the engine accepts
  "control": { ... },        // optional narrower range the UI offers
  "default": 1,              // a number; "track" for the track's own value; "stem"
                             // for each stem's own (listed in "defaults")
  "taper": "engine",         // how a control spreads the range: linear, log, db, or
                             // the engine's own curve
  "scope": "project",
  "engine": "filter"         // the worklet message type
}
```

Ids never change meaning. To change a parameter's meaning, add a new id and migrate.

## Projects

Night 6 portable files use `bckgrnd-msc/snapshot` version 1 and renderer
`project-renderer-1`. Its `project` is a complete canonical v7 document. Unlike
legacy import, reading a current snapshot refuses repaired/clamped/unknown data.
Every snapshot written before Night 8 holds a v3 project, and every one written before
Night 16 a v4 project: readers migrate it on read (v3: each scene gains `crash: false`;
v4: only `version` changes) and hold it to the same canonical check after that. The envelope stays version 1. Nothing rewrites the stored copy until
the user saves; the native store keeps older revisions byte for byte, and Save over a
project file keeps the old file as `.bak`. A snapshot can't hold a v1 or v2 project:
none was ever written.
The source hash identifies the original arrangement, not the resolved edited one.
Readers validate it before changing memory or rendering. A source-root kick stays
tuned to that original arrangement; moving a bass note does not retune the kick.

Browser IndexedDB and native application storage retain current, previous and
recovery snapshots. A compare-and-swap write names its identity and expected
revision. Exports clone the snapshot and source before awaiting any work; fresh
WASM instances keep their noise stream independent of live playback. The shared
runtime in `public/shared` is generated from `frontend/lib/shared.ts` and vendored
atomically with contracts, fixtures, engine and library into the MCP package.
Stored scenes are never interpreted as a timeline. Narration processing is outside
this format. Original imported documents and migrated MCP preset backups remain
untouched; newer unsupported formats are rejected rather than rewritten.

The abbreviated example below illustrates the older musical v2 shape, which
migrates to v3 on import; it is not a current portable snapshot.

```json
{
  "format": "bckgrnd-msc/project",
  "version": 2,
  "name": "Warehouse, no drums",
  "trackId": "warehouse",
  "params": { "transport.bpm": 124, "fx.filter": 0.6 },
  "stems": { "kick": { "volume": 0.9, "send": 0, "muted": true, "solo": false } },
  "patterns": {},
  "scenes": { "slots": [ { "slot": "full", "name": "Full", "factory": "full", "revision": 1, "params": {}, "stems": {}, "patterns": {} } ] }
}
```

(The `scenes` above is abbreviated: on disk there are always four slots, each
complete.)

- A missing `params` key or stem field means its default. A project only needs to
  carry what differs, but writers may write everything.
- In version 2, `patterns` is reserved and must be empty. Version 3 fills it: see
  [Patterns (version 3)](#patterns-version-3).
- `scenes` holds four complete snapshots: every stem, every scene parameter. Unlike
  `params`, a scene is never clamped or filled: a malformed one refuses the whole
  set, so a bad scene cannot reach the mix. Which scene is active is not saved.
  Details: [`docs/NIGHT3_PROTOCOL.md`](../docs/NIGHT3_PROTOCOL.md).
- Readers **reject** an unknown `format` or a newer `version`. They never guess.
  Readers **upgrade** older versions through a migration, and a migration never drops
  data it doesn't understand silently.

## Patterns (version 3)

```json
"patterns": {
  "hat": {
    "id": "p-hat", "revision": 3, "lane": "hat", "length": 256,
    "events": [{ "id": "h2", "step": 2, "vel": 0.45 }],
    "origin": { "kind": "variation", "generator": "php-variation-1", "seed": 42, "strength": "moderate",
                "scope": { "from": 128, "to": 191 }, "sourceRevision": 2, "sourceHash": "9c1e04d2", "mode": "drums" }
  },
  "kick": { "id": "p-kick", "revision": 2, "lane": "kick", "length": 256, "events": [] }
},
"locks": { "lanes": ["bass"], "events": { "hat": ["h2"] } }
```

- **Unchanged and silent are different.** A lane absent from `patterns` plays the
  factory lane. A lane present with no events plays nothing. So clearing a bar never
  brings the factory pattern back.
- **Unit:** sixteenths of the 16-bar song. `step` is 0..255, and a note's `len` is in
  sixteenths and must end by step 256. Nothing on screen (selection, scroll,
  playhead) is ever stored here.
- **Identity:** every pattern has an `id` and a `revision` that goes up with every
  accepted edit. Every event has an `id`, unique in its pattern. The factory's ids
  come from the lane prefix and the step (`k0`, `h12`, `b64`), so a project and the
  factory agree on them.
- **Nothing is flattened:** a note keeps every pitch (chords of up to six), its
  length, velocity and accent. A drum event is `{id, step, vel}`. The extra
  percussion on the hats stem is not a lane here and is never touched.
- **Provenance** (`origin`) records how a pattern was made. For a variation or a
  humanize, that's the generator and its version, the seed, the settings and the
  source revision. The resulting events are stored too, so a later generator update
  never changes a saved pattern.
- **Crash on launch (version 4).** Every scene states `crash`, `true` or `false`.
  When a scene with `crash: true` commits during playback (a pad, a Rise's landing,
  a Fill into), the track's transition crash plays once on that onset (ADR-022,
  [`docs/NIGHT8_PROTOCOL.md`](../docs/NIGHT8_PROTOCOL.md)). Off by default, set only
  by the user. A capture or a reset keeps it. The name is `crash`, not `accent`:
  `accent` already means a louder note in a pattern.
- **Scenes pin patterns.** A v3 scene's `patterns` maps the lanes it sets to a copy
  of the pattern as captured, or to `{"factory": true}`. A lane the scene leaves out
  is left alone when it launches. Editing the working pattern never rewrites a
  scene: the scene shows as modified until you capture it again.
- **Malformed is refused whole**, with the same error text from both readers.

### Migrations

| From | To | How |
|---|---|---|
| v6 | v7 | Only `version` changes. `sidechain` is optional and absent means the kick sidechain is off, so nothing that plays changes (48 renders held byte-identical to Night 23, with and without the compressor: `tools/check-sidechain-render.mjs`). A v6 document carrying `sidechain` is refused. |
| v5 | v6 | Only `version` changes. `dynamics` is optional and absent means the compressor is off, so nothing that plays changes (24 renders held byte-identical: `tools/check-dynamics-render.mjs`). A v5 document carrying `dynamics` is refused. |
| v4 | v5 | Only `version` changes. `harmony` is optional and absent means the track's own, so nothing that plays changes. A v4 document carrying `harmony` is refused. |
| v3 | v4 | Every scene gains `crash: false`, stated, not left to a default. Nothing that plays changes. A v3 scene that already carries `crash` is refused, and so is a v4 scene without it. |
| Legacy preset (`PresetController`, no `format`) | v1 | `trackId`, `bpm`, `swing` → `transport.*`; `mix`/`muted`/`solo` → `stems`. Effects take their defaults, because legacy presets never stored them. |
| v2 | v3 | Adds empty `locks`. Patterns stay empty and scenes set no lanes, so nothing that plays changes. A v1 or v2 document carrying patterns or locks is refused rather than silently dropped. |
| v1 | v2 | Adds the track's four factory scenes. Nothing else changes, and no scene is applied: the working mix stays what was saved. A v1 document that already carries `scenes` is refused. |
| MCP `MixSettings` (bckgrnd-msc-mcp `src/settings.ts`) | v1 (Night 6) | `track` → `trackId`; `cut[]` → `stems.*.muted`. Its loudness, ducking and fades are render settings for mixing under a voice, not musical data. They stay in the MCP's own presets. |

The engine's own defaults and ranges are held against the registry too
(`engine-core/tests/contract.rs`), so "default" on a knob is the engine's default.

Both implementations live next to their readers: `migrateProject()` in
`frontend/lib/contract.ts` and `Contract::migrate()` in
`app/Support/Project/Contract.php`. `tests/Unit/ContractTest.php` keeps them honest.

## Harmony (version 5)

`contracts/harmony.json` holds the key names, the two scales (major and natural minor:
steps and triad qualities), the progression lengths (4, 8), the note lanes a chord change
moves (`bass`, `stab`, `lead`, `pad`, `arp`), the four presets (Classic, Cinematic,
Smooth, Minimal; each eight degrees, for major and for minor) and, per track, the harmony
its notes were written in.

A v5 project may carry the song's harmony, after `scenes`:

```json
"harmony": { "key": 2, "scale": "minor", "bars": 4, "chords": [1, 4, 6, 5] }
```

- `key` 0–11 (C = 0), `scale` `major` | `minor`, `bars` 4 | 8, and `chords` exactly
  `bars` scale degrees 1–7. No other keys.
- Absent means the track's own harmony. Writers omit it when it equals the track's.
- A track with no recorded harmony can't carry one (none does today: all 20 record one).
- It names the harmony the lanes are in. It doesn't drive the engine: the moved notes
  are stored as ordinary pattern revisions with origin `{kind: "harmony", base,
  key, scale, bars, chords}` (the harmony the lane is in; `base: "factory"` when it holds
  only harmony moves). Generated melodies are revisions with origin `{kind: "melody", generator:
  "ui-melody-1", seed, …}`. The rule is in `frontend/lib/harmony.ts` and the decision in
  [ADR-036](../docs/adr/036-harmony-is-a-project-field-and-its-notes-are-pattern-revisions.md).
- `Harmony::read()` (PHP) and `readHarmony()` (TS) refuse a malformed harmony with the
  same message. Fixtures: `tests/fixtures/contract/v5-*`, `v4-carrying-harmony`.

## Mix bus compressor (version 6)

`contracts/dynamics.json` holds the compressor's engine vector (`enabled`, `thresholdDb`,
`ratio`, `attackMs`, `releaseMs`, `kneeDb`, `makeupDb`, `mix`), each value's range, step
and default, and the four presets (Gentle Glue, Punch, Parallel, Podcast Bed).

A v6 project may carry it, after `harmony`, only when it differs from the default:

```json
"dynamics": { "enabled": true, "thresholdDb": -18, "ratio": 2, "attackMs": 12, "releaseMs": 140, "kneeDb": 6, "makeupDb": 0, "mix": 1 }
```

- Every key, no other; `enabled` a boolean; each value a number in its range. Anything
  else refuses the project, with the same message from `Dynamics::read()` (PHP) and
  `readDynamics()` (TS). Values are kept as written, never clamped or rounded.
- Absent means off with the default values. A setting that is off but not default is
  kept, so turning the compressor back on returns to it.
- Project-global: no scene, take, arrangement or automation event carries it, and a
  track change keeps it (like `master.level`).
- The stage sits after the tape sweep and before master gain, width and the limiter. Off
  and settled, it is skipped: the output is bit-identical to version 1.0.
- Fixtures: `tests/fixtures/contract/v6-*`, `v5-carrying-dynamics`. The decision is
  [ADR-037](../docs/adr/037-mix-bus-compressor-and-project-version-6.md) (draft).

## Kick sidechain (version 7)

`contracts/sidechain.json` holds the sidechain's engine vector (`enabled`, `target`,
`amountDb`, `attackMs`, `releaseMs`, `mix`, `thresholdDb`, `ratio`, `kneeDb`,
`keyHpfHz`), each value's range, step and default, the target groups and the four presets
(Subtle Space, Kick Space, Deep Pump, Tight Bass).

A v7 project may carry it, after `dynamics`, only when it differs from the default:

```json
"sidechain": { "enabled": true, "target": "music", "amountDb": 6, "attackMs": 2, "releaseMs": 180, "mix": 1, "thresholdDb": -30, "ratio": 4, "kneeDb": 6, "keyHpfHz": 20 }
```

- `target` is `bass`, or `music` (bass, stab, lead, pad, arp). In the engine's vector it is
  its index in the contract's list. The kick keys it, after its fader, mute and solo; there
  is no other trigger, so the project doesn't name one.
- `amountDb` is the most reduction, not a promise of it: the threshold, ratio and knee
  decide how much of it a kick reaches.
- Every key, no other, each in its range, or the project is refused with the same message
  from `Sidechain::read()` (PHP) and `readSidechain()` (TS). Nothing is clamped. Both share
  their rules with the compressor's (`ProjectSetting`, `projectSetting()`).
- Project-global, like `dynamics`: no scene, take, arrangement or automation event carries it.
- The gains apply to the target stems before their echo sends and before the sum. Off and
  settled, the stage is skipped and the output is bit-identical.
- It is separate from the tracks' built-in pump and from the MCP's ducking under a voice.
- Fixtures: `tests/fixtures/contract/v7-*`, `v6-carrying-sidechain`. The decision is
  [ADR-038](../docs/adr/038-kick-sidechain-and-project-version-7.md) (draft).

## Arrangement sweeps (arrangement version 2)

`contracts/arrangement.json` is its own document, not part of a project. Version 2 adds the
`sweep` event: one continuous control, from `at` to `to` over `length` steps.

- A writer writes `"version": 2` only when there is a sweep, else 1. A reader takes both, and
  refuses a version 1 file that carries one.
- The schema bounds `from` and `to` loosely (0 to 6). A reader also checks them against the
  target's range in `contracts/parameters.json`. Nothing is clamped.
- `target` names 27 controls: each stem's `volume` and `send`, and the 11 continuous effects in
  the scene vector. It never names the echo time, a mute, a solo, the master level, the tempo,
  `dynamics` or `sidechain`.
- Meaning and wire format: [ARRANGEMENT.md](../docs/ARRANGEMENT.md),
  [ARRANGEMENT_PLAYBACK.md](../docs/ARRANGEMENT_PLAYBACK.md). The decision is
  [ADR-040](../docs/adr/040-arrangement-sweeps-and-document-version-2.md) (draft).
