# Architecture Decision Records

Why the load-bearing, hard-to-reverse decisions in bckgrnd-msc were made the
way they were. One decision per file, one screen each. Copy
[000-template.md](000-template.md) to start a new one.

New ADRs land as **draft** and are flipped to **accepted** by Chris. Numbers
are sequential and permanent: a superseded ADR keeps its number and gains a
`superseded by NNN` status. It is never renumbered or deleted.

ADRs 001-011 were backfilled on 10-05-2026 from the code, the commit bodies,
HANDOFF.md and PARKING_LOT.md. Each one keeps the date the decision was made
and is marked `(backfilled)`.

| # | Decision | Status | Date |
|---|---|---|---|
| [001](001-php-owns-the-music-rust-owns-the-dsp-react-only-renders.md) | PHP owns the music, Rust/WASM owns all DSP in an AudioWorklet, React only draws and sends intent | accepted | 2026-10-02 (backfilled) |
| [002](002-laravel-runs-stateless.md) | Laravel runs stateless: no sessions, no CSRF, no database; presets are JSON on disk, so `APP_KEY` protects nothing | accepted | 2026-10-02 (backfilled) |
| [003](003-two-decks-are-two-engines-in-one-worklet.md) | The two decks are two engines in one worklet, each rendering into its own buffers | accepted | 2026-10-03 (backfilled) |
| [004](004-ladder-filter-for-acid-bass-and-lead-only.md) | A ZDF four-pole ladder filter, for the acid bass and lead only | accepted | 2026-10-05 (backfilled) |
| [005](005-library-sections-are-display-data-not-voicing.md) | Section and style live in `Library::GROUPS` as display data, separate from the engine's `kind` | accepted | 2026-10-05 (backfilled) |
| [006](006-static-build-for-netlify-built-locally.md) | The public site is a static `dist/` built locally and uploaded to Netlify; no presets there | accepted | 2026-10-05 (backfilled) |
| [007](007-scratch-replays-the-capture-ring.md) | A scratch replays the engine's recent output from a frozen 4 s capture ring, with the transport held | accepted | 2026-10-05 (backfilled) |
| [008](008-transition-sounds-sit-outside-the-stems.md) | Riser, crash and downsweep sum into the master outside the stems and fire only on a natural crossing | accepted | 2026-10-05 (backfilled) |
| [009](009-percussion-rides-the-hats-stem.md) | Shaker, rim and congas are voices on the hats stem; the app stays at eight stems | accepted | 2026-10-05 (backfilled) |
| [010](010-fixed-asset-names-with-query-cache-busting.md) | Assets keep fixed names and are cache-busted with `?v=` (file date, build stamp, `__BUILD_ID__`) | accepted | 2026-10-05 (backfilled) |
| [011](011-no-vinyl-crackle-or-tape-hiss-under-lofi.md) | No synthesized vinyl crackle or tape hiss under lo-fi: built, read as rain, removed | accepted | 2026-10-05 (backfilled) |
| [012](012-one-parameter-registry-and-a-versioned-project-format.md) | One parameter registry and a versioned project format, shared by UI, PHP and MCP; telemetry is never saved | draft | 2026-11-03 |
| [013](013-parameter-smoothing-lives-in-the-engine.md) | Parameter smoothing lives in the engine, per parameter, with control-rate filter/EQ and a snap on silence | draft | 2026-11-03 |
| [014](014-scenes-are-complete-snapshots-in-project-version-2.md) | Scenes are four complete snapshots in project version 2; the active scene is never saved | draft | 2026-11-04 |
| [015](015-the-engine-schedules-musical-changes-gestures-are-overrides.md) | The engine commits scenes at an onset from musical intent; held effects are tokened overrides on the base | draft | 2026-11-04 |
| [016](016-pattern-edits-are-whole-lane-revisions-applied-at-a-boundary.md) | Pattern edits are whole-lane revisions (project v3), swapped in by the engine at a bar boundary; undo is one entry per gesture | draft | 2026-11-04 |
| [017](017-php-writes-variations-static-build-uses-a-hash-matched-catalog.md) | PHP writes variations; the static build serves a catalog matched by source hash and never substitutes | draft | 2026-11-04 |
| [018](018-library-updates-warn-and-save-as-links-the-file.md) | A library update warns instead of locking a project out (no-callback readers still refuse); desktop Save As ties a project to its file | accepted | 2026-11-07 |
| [019](019-timed-builds-are-engine-requests-over-2-4-or-8-bars.md) | A timed build is one engine request that moves the base over 2, 4 or 8 bars from the next bar line, lands exactly with its linked lanes, and restores the starting base on cancel; the UI calls it Rise | draft | 2026-11-17 |
| [020](020-fills-can-end-on-a-phrase-line-passed-per-request.md) | A fill can end on a phrase line of 2, 4, 8 or 16 bars from step 0, passed with each request; the loop wrap counts and a late press rolls to the next phrase; phrase length is an app preference, not project data | draft | 2026-11-19 |
| [021](021-a-fill-and-its-landing-are-one-atomic-linked-request.md) | A fill and the scene or Rise it leads into are one atomic request with a shared deadline: both queued or neither, and a cancel never leaves half | draft | 2026-11-19 |
| [022](022-a-scene-may-carry-an-explicit-crash-accent.md) | A scene may carry a crash accent, off by default and never automatic, fired when it commits during playback (amends ADR-008) | draft | 2026-11-19 |
| [023](023-scene-accents-bump-the-project-to-version-4.md) | The scene accent bumps the project to version 4 with a v3 → v4 migration, not an optional v3 field | draft | 2026-11-19 |
| [024](024-fill-styles-ship-beside-the-track-not-inside-it.md) | Four fill styles ship as `fillStyles` beside the track, not in `track.fills` (a project's hashed source); the host picks one by style key, and Fill Style is an app preference | draft | 2026-11-24 |
| [025](025-beat-repeat-is-gesture-kind-3-looping-the-pre-master-feed.md) | Beat Repeat is held-gesture kind 3: it loops the five-channel pre-master feed from the next grid line, releases at once, and its division is an app preference, not project data | draft | 2026-11-25 |
| [026](026-a-performance-take-is-its-own-v1-contract-of-applied-events-at-song-steps.md) | A performance take is its own versioned contract (`bckgrnd-msc/performance` v1), held in memory and outside the project format: only applied scenes, fills and Rises, at engine song steps; elapsed position and replay are deferred. **Amended 2026-11-26 (v2, draft):** every event has an engine `onset` from the take's first event, Beat Repeat is one `repeat` event, fills record the length that played, a take exports as its own file, and v2 readers refuse v1. **Extended 2026-11-27:** `initial` (the state at Record) joins v2 without a bump, and a take file opens view only | draft | 2026-11-25 |
| [027](027-one-beat-fills-are-dedicated-recipes-beside-the-track-played-as-fill-length-1.md) | One-beat fills are four dedicated PHP recipes shipped as `beatFillStyles` beside the track, played as engine fill length 1 (steps 12-15) at index 4-7; Bar stays the default and a library without them plays the bar; Fill length is an app preference | draft | 2026-11-26 |
| [028](028-a-working-arrangement-is-its-own-v1-document-made-from-a-take-never-the-take.md) | A working arrangement is its own document (`bckgrnd-msc/arrangement` v1), made from a take and never the take, outside the project format: positions are `at` steps that never wrap, linked pairs are one event, an edit that adds a conflict is refused, and replay (Night 13) reads arrangements | draft | 2026-11-28 |
| [030](030-arrangement-playback-is-one-rust-cue-player-on-the-onset-serial.md) | Arrangement playback is one Rust cue player on the onset serial, fed by a compiler that only flattens: live, offline and MCP play the same cues; fills, Rises and repeats go through the press paths; anything through `interrupt()` ends it; a missing `initial.mix` id plays as the live mix has it (settles ADR-028's open question) | accepted | 2026-11-30 |
| [031](031-the-mobile-shell-is-its-own-laravel-app-fed-by-a-sync-step.md) | The mobile shell is its own Laravel 12 app in `mobile/` (NativePHP Mobile 4.9, PHP 8.4), fed the shared PHP, contracts, Blade page and built assets by `mobile/scripts/sync-shared.mjs` into gitignored paths; a test fails on stale copies or a missing shared API route | draft | 2026-12-02 |
| [032](032-the-phone-app-fills-the-webviews-file-gaps-and-keeps-projects-in-php-storage.md) | The phone app fills the Android WebView's missing file chooser and downloads in its own shell script (system picker, Save dialog, share sheet via two pinned plugins) and saves projects through PHP's ProjectFiles; the shared UI's readers and validators are unchanged | draft | 2026-12-03 |
| [033](033-an-arrangement-renders-offline-by-the-live-cue-player.md) | An arrangement exports as a WAV through the live compiler and the Rust cue player in a fresh engine, cut on the engine's own end sample (`arrangement_end_offset`), a 2 s tail optional, a 20 ms fade, streamed in 64 Ki-frame chunks, 30 minutes at most; ported from PR #19's draft ADR-031 onto main's Night 13 | draft | 2026-12-03 |
| [034](034-the-php-side-goes-online-as-one-container-with-read-only-presets.md) | Netlify stays the public site; when the PHP side must be online it runs as one portable container image (`Dockerfile`, `render.yaml`), with presets read-only (`BCKGRND_PRESETS_WRITABLE=false`) because there are no accounts to keep visitors apart | accepted | 2026-12-05 |
| [035](035-one-shared-application-in-thin-nativephp-shells.md) | One shared React frontend, Laravel backend, Rust/WASM engine, design system and contracts, delivered by thin NativePHP Desktop and Mobile shells and Netlify; platform code only for files, sharing, audio lifecycle and packaging, behind shared adapters; no separate Android/iOS apps or native re-implementations. Audit: the phone app's own phone layout is the one duplication; re-audited Night 15B | accepted | 2026-12-07 |
| [036](036-harmony-is-a-project-field-and-its-notes-are-pattern-revisions.md) | Each track records its harmony in `contracts/harmony.json`; the song's harmony is an optional project field (project version 5), and a chord change moves every note lane by one shared rule into ordinary pattern revisions (origin `harmony`), so the engine is unchanged; melodic variation is a seeded shared-runtime generator (origin `melody`) | accepted | 2026-12-14 |
| [037](037-mix-bus-compressor-and-project-version-6.md) | One mix bus compressor stage (stereo-linked, feed-forward, zero lookahead, sharing the glue compressor's knee curve) after the tape sweep and before master gain and the limiter, skipped while bypassed so 1.0 output is bit-identical; its setting is an optional project-global field `dynamics` (project version 6) read strictly from `contracts/dynamics.json`; never automated; a Comp tab in the inspector (1.1) | draft | 2026-12-16 |
| [038](038-kick-sidechain-and-project-version-7.md) | One kick-keyed ducking stage per deck, keyed by the audible kick (post-fader), on the bass or all music stems before their sends and the sum, skipped while off; it multiplies with the built-in pump. The setting is an optional project field (project version 7), because a version 6 reader could drop it silently | draft | 2026-12-22 |
| [039](039-loudness-meter-and-export-normalization.md) | One BS.1770-4 loudness meter in the engine crate for the live reading, exports and the MCP; an export is normalized by one constant gain under a true-peak ceiling, never a limiter, as a choice for that export and not project data (format stays at 7). The MCP's narration mastering is unchanged but reports when ffmpeg moved the gain | draft | 2026-12-22 |
| [040](040-arrangement-sweeps-and-document-version-2.md) | Arrangement automation is one more event, a `sweep`: one of 27 continuous controls in a straight line to a value, played by the engine's cue player. The document is version 2 only while it has one, so 1.0 still opens the rest; project and take formats are unchanged. No breakpoint lanes, curves, master level or tempo | draft | 2026-12-22 |
| [041](041-stems-by-the-mixs-own-gains.md) | Stem export is one engine pass: the mix's own per-sample gains are applied to nine lanes (eight stems and Transitions), so the stems line up and add up to the mix. 24-bit WAVs in a ZIP; one gain for the set; silent stems left out. Desktop exports reach PHP in pieces | draft | 2026-12-22 |

Night 8's new event numbers (51 and up) and reason 11 (`linked`) are protocol, not
decisions. They belong in a Night 8 protocol doc, alongside `docs/NIGHT7_PROTOCOL.md`,
not in an ADR.

Night 9 amended three drafts instead of adding ADRs for bug fixes: ADR-015 (the host
keeps one record per request id), ADR-019 (a Rise keeps its own record and is followed
in exact values) and ADR-016 (tone notes no longer allocate on the audio path).

Night 11's events drawer (`frontend/ui/EventsDrawer.tsx`) and Night 11B's Arrangement
drawer don't get ADRs. Both are fixed sheets, like the pattern drawer (`.drawer.is-open`,
since `44a19e2`), so neither is a new pattern. They're UI only: they read the take and
change no data shape, storage or boundary. Each stores only an open/closed app
preference (`bckgrnd-msc:events-open`, `bckgrnd-msc:arrangement-open`).

ADR-026 is proposed for a split (Night 12 review): v1 stays in 026, and its v2 amendment
would move to a new ADR. ADR-028 is taken by the arrangement and ADR-030 by arrangement
playback. **ADR-029 stays reserved** for that split: if Chris accepts it, the take v2 ADR
becomes ADR-029. If he turns it down, 029 is left unused rather than renumbered.

ADR-033 is the offline render ADR (PR #22). The hosting decision merged first as ADR-034,
so PR #22's shared-application ADR, drafted as a second 034, was renumbered ADR-035 when
Night 15B integrated it (12-07-2026).
