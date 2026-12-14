# ADR-036: The harmony is a project field, and its notes are pattern revisions
Date: 2026-12-08   Status: accepted (2026-12-14)

## Context
Night 16 adds chord editing: a key, a scale and a 4- or 8-bar progression per song, with
every note lane following the chords, plus pitch-aware variation for the bass and lead.
Until now no track recorded the harmony its notes were written in, so nothing could know
which chord a bar was. The engine plays pattern lanes, and it already applies a new lane
at the next bar while playing (ADR-016). The project format is version 4 (ADR-023).
Readers outside the app (the MCP companion, older desktop builds, a stale tab) refuse
unknown fields, as ADR-012 requires.

## Decision
- Each track records its original harmony in `contracts/harmony.json` (key, scale,
  chords), next to the presets and the scale tables.
- The song's harmony is an optional project field `harmony`. That bumps the project to
  **version 5**. Migration v4 → v5 changes only `version`, and the field is written only
  when it differs from the track's own. A v4 document carrying it is refused, and so is
  a harmony on a track that records none.
- A harmony change is **not** an engine feature. The app moves the notes of every note
  lane by one shared, deterministic rule (`frontend/lib/harmony.ts`) and stores the result
  as ordinary pattern revisions with origin kind `harmony`. Live playback, arrangement
  playback, the WAV export, the phone and the MCP all play those lanes as they play any
  edit. The engine is unchanged.
- A lane that holds only harmony moves records `base: 'factory'` and is recomputed from
  the factory lane each time. So Restore, and any sequence of changes, is exact and
  path-independent. A hand-edited lane moves relative to the harmony it was edited in.
- Melodic variation is a generator in the shared runtime (`frontend/lib/melody.ts`, origin
  kind `melody`, seeded), not a PHP export. It needs the harmony, and running it in the
  shared runtime gives every shell and the MCP the same notes from the same seed.

## Consequences
+ No engine change, no new audio-thread path, and no new boundary logic. A chord change
  is as safe as any pattern edit already is.
+ One state for every output: there's nothing for the renderers to re-derive.
+ An unedited project is byte-for-byte what it was, apart from `version`.
- The notes are stored, not derived. A project carries the moved lanes as well as
  `harmony`, so a file edited by hand can hold lanes that disagree with its `harmony`.
  The app treats the lanes as the truth.
- Scenes capture lanes. A scene captured before a chord change recalls the lanes in the
  old chords (parking lot).
- **Cross-repo:** the MCP refuses every v5 project until it vendors these contracts.
  Tonight's MCP branch does that, and the two have to release together.
- Lane locks don't stop a harmony change, because a locked bass in the old key would
  clash. Locks keep their meaning for the generators.

## Alternatives rejected
- **Transpose in the engine** (a per-bar pitch map applied at note-on): the stored notes
  would stay as they are, but every renderer, the MCP and the arrangement player would
  have to agree on a new engine message. A held note crossing a chord change would need
  audio-thread logic. And the piano roll would show notes that aren't the ones played.
- **Harmony as an app preference, outside the project:** it wouldn't travel with the
  file or reach the MCP.
- **An optional field in v4:** an old v4 reader would refuse such a file as having
  unknown fields, so v4 would mean two shapes (the reason ADR-023 bumped for `crash`).

## Pre-mortem
It is six months later and this was a mistake. Most likely reason: storing moved notes
made the harmony and the lanes drift apart. Hand edits, scenes, or a lane restored from
an old revision left notes in one key under a `harmony` that says another, and users saw
chords that didn't match what played. Early warning sign: bug reports of "wrong chord"
on files with scenes, or a request to change the harmony per scene. In that case, record
the harmony on each lane revision (it already sits in the origin) and show a mismatch in
the editor.
