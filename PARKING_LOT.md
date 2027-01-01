# Parking lot

## Night 6 disposition — 2026-11-06

The dated reports below remain history. Current release evidence is in
[the Night 6 protocol](docs/NIGHT6_PROTOCOL.md); an implemented fix is not a
claim of speaker listening or production deployment.

| Report | Release disposition and evidence |
|---|---|
| ADSR release (#2), kick click (#3), clap offset/deep decay (#4/#5), brake floor (#7) | Correctness defects reproduced and fixed. Targeted Rust tests run at multiple sample rates; complete engine suite passes. |
| Hat attack (#6), highpass Q (#8), delay damping (#9), saturation order (#10) | Intentional sound differences retained for this release. No speculative reference-matching changes; listening approval remains open. |
| Solo echo residue | Reproduced excluded stems refilling shared returns during gain glide. Delay/reverb/throw input eligibility now follows solo; isolated regression passes. Speaker listening remains open. |
| Waveforms and silent-bar labels | Resolved edited lanes now drive visuals, using the acknowledged sounding revision; pending edits remain distinct. Editor/audio checks pass. |
| Separate undo; repeated velocity key entries | Unified project history, coherent scene restoration, one held-key gesture per undo; editor regressions pass. |
| Held FX refusal; competing scene/fill messages | Explicit available-after-mix feedback and combined cancellation status; UI regressions cover both. |
| Drawer/scene/held-pad overlap | November 5 stable layout supersedes older layout notes. Current five-width UI/editor checks pass; no redesign. Real two-finger touch remains untested. |
| Kick root after bass edits | Policy: kick sub remains tied to the defined source arrangement root. Bass edits do not silently retune it. |
| Legacy echo latch | Deprecated compatibility wrapper retained after consumer audit: worklet promotion/reset and engine/audio tests still use it. Never serialized. See NIGHT3_PROTOCOL. |
| Short telemetry test; missing forward boundaries | Event readiness with bounded timeout; separate actual forward-playback Break/Drop worklet fixture passes. |
| Native provider, package migration and PHP mismatch | NativePHP Desktop 2.4, real provider, PHP ≥8.4.1, packaged PHP 8.4.27; platform checks pass without bypass. |
| Night 4 unoptimized WASM | Release build requires wasm-opt; measure each final artifact in the release manifest, not historical figures. |
| Scene reverb decay stepping | Known limitation retained: feedback changes on the boundary; no delay-length jump. |

Post-release creative scope: timing humanization and pitch variation need harmonic
metadata; chord entry needs a chord editor; timed builds, phrase-ending fills,
Drop + Crash, stutter, randomize mix and alternate mixer modes are deferred, not
implemented. Existing velocity-only/rhythm-only/static/read-only labels stay.
Sound-selection groups apply immediately and are labeled accordingly.

Real-device iOS/Android startup, interruptions, locking, safe areas, two-finger
gestures and touch screen readers remain untested. Old environment relocation
and historical build notes below stay closed.

## Historical reports

Originally found against `old/src/lib/engine.ts`; see current dispositions above. Ordered by how much
each one is likely to be heard.

| # | Where | What's wrong | Audible effect |
|---|---|---|---|
| ~~1~~ | `mixer.rs`, `lib.rs` | ~~No gain smoothing on mute, solo, faders, master or EQ.~~ **Fixed 11-03-2026 (Night 2):** every user-moved gain glides in the engine (12 ms channels, 15–30 ms master, filter and EQ), tested in `engine-core/tests/smoothing.rs`. | — |
| 2 | `dsp.rs` `Adsr` | Release starts `attack` seconds late. `hold_end` is measured from note-on, but `elapsed` is re-based when the attack ends. | Pads sustain up to 0.7 s too long. `release_starts_at()` disagrees, so the filter sweep closes early. |
| 3 | `drums.rs:141` | Kick click decays with `*= 0.86` per sample, not over 15 ms. | About 13x too short, and it changes with the sample rate. The kick loses its beater. |
| 4 | `drums.rs:200,206` | The clap tail's 18 ms offset is counted twice, as a delay and as an attack. | The clap peaks at 36 ms instead of 18, and smears behind the backbeat. |
| 5 | `drums.rs:189-197` | Deep clap branch tests `kind_freq < 1000.0`, but deep passes 1250. It never runs. | Deep gets the house clap decay (0.13 s) instead of 0.2 s. |
| 6 | `dsp.rs:185` | `Adsr` clamps attack to 4 ms. Pitched voices want that. The drums in the reference don't use it. | Hats get a 4 ms fade-in and lose their tick. |
| 7 | `transport.rs:172` | Brake floor is applied before the power, not after. `0.12^1.7` instead of `0.12`. | The brake drags about 4x slower at the end. |
| 8 | `dsp.rs` highpass Q | Six highpasses use Q 0.707. The reference leaves Q at Web Audio's default of 1.0. | Slightly less edge on hats and the kick click. |
| 9 | `dsp.rs` delay damping | One-pole at 2.4 kHz. The reference is a two-pole lowpass. | Echo repeats stay a little brighter. |
| 10 | `mixer.rs` | `dry` is applied before the saturator. The reference applies it after. | Only with Echo on. Less glue when the mix is wettest. |

Also left alone: the 15% duck attack glide was the one judgment call, and it now matches
the reference (instant drop, linear return).

## Still open from the restructure

- ~~`.env` and `.env.static` are still in `floor-desktop/`~~ — stale, closed 11-03-2026.
  `floor-desktop/` no longer exists, and `verify:static` passes without `.env.static`
  because `build:app:static` sets `VITE_STATIC=1` itself.
- ~~The Laravel `APP_KEY` was committed~~ — closed 10-05-2026. The app is stateless
  (no sessions, no encryption), so the key protected nothing; `floor-desktop/.env`
  and `.env.static` were also scrubbed from history on both remotes.

## Found 10-05-2026

- ~~`start.sh` only builds missing outputs~~ — fixed 10-05-2026, it now rebuilds
  anything older than its source.
- `verify:audio` failed once in about ten runs on "telemetry arrives at ~30 Hz" and
  "playhead advances", then passed on rerun. It times a 1.2 s window, so it is
  sensitive to load on the machine.
- ~~The top section of this file ("backspin fix, uncommitted") is stale~~ — moved to
  [docs/archive/](docs/archive/README.md) 10-05-2026. The fix is `e6fcd0d`.

## Sound work (approved 10-05-2026) — DONE

Landed as transition sounds, lo-fi texture and percussion (hashes changed in the
10-05 history scrub). The lo-fi texture was later **removed**: it read as rain.
The original brief is kept below for reference.

- ~~CPU check on other filters~~ — fixed 10-05-2026. The master chain (reverb combs
  and allpasses, the echo lines, every biquad) sank into subnormal floats in silence and
  got slower the longer it sat: 30 s after Stop, 681 → 12,426 ns/sample. A shared
  `dsp::flush` now zeroes state below -400 dB; Stop stays flat at ~500. Leftover,
  cosmetic: the stem meter level (`Channel::level`) can sit subnormal; costs nothing.
- `verify:audio` can't jump the playhead, so the browser gate never reaches the
  Break/Drop transitions or most percussion. Only the Rust tests cover them.

### Original brief

Run in this order, after the waveform scratch lands. None needs a 9th stem.

1. **Transition FX.** A noise riser into the Drop, a crash on the Drop's downbeat, a
   downsweep into the Break. Played outside the stems, the way backspin is, so the
   `[ ]` song sections sound like sections. Effort: medium.
2. **Lofi texture.** Vinyl crackle and tape hiss on the master, Lofi tracks only.
   Effort: small.
3. **Percussion in the hats stem.** Shakers, rimshots and congas as extra voices on
   the existing hats stem, for the garage, breaks and lofi grooves. Effort: medium.

## Found with the waveform scratch (10-05-2026)

- ~~Auto mix during a held scratch~~ — fixed 10-05-2026: the mix releases the
  scratch first (`scratch_release`), and the UI no longer messages the new deck.
- ~~The scratch reader and the ladder filter are worth an ADR~~ — drafted 10-05-2026
  as [ADR-007](docs/adr/007-scratch-replays-the-capture-ring.md) and
  [ADR-004](docs/adr/004-ladder-filter-for-acid-bass-and-lead-only.md).

## Found in the README audit (10-05-2026)

- ~~Tempo fader stops at 150 bpm~~ — fixed 10-05-2026, the fader is 60–180.
- ~~Cue always plays deck A~~ — fixed 10-05-2026, Cue plays the live deck.
- `HANDOFF.md` is partly stale ("12 tracks", layout missing `scratch.rs`,
  `transition.rs`, the Breaks section; British spellings on lines 5 and 119). Worth a
  targeted update rather than archiving.


## Planned: NativePHP mobile app (target: week of 10-05-2026)

Package the app for iOS and Android with NativePHP's mobile package. The desktop
packages (`nativephp/laravel`, `nativephp/electron`) are already installed; mobile is
not. Things to settle before or while building it:

- **AudioWorklet in the app's webview.** The whole engine runs in an `AudioWorklet`,
  which only exists in a secure context. Check that the mobile webview serves the app
  from an origin that counts as secure, on both iOS and Android, before anything else.
- **Audio session behavior.** Silent switch on iOS, playing with the screen locked or the
  app in the background, and interruptions (calls, other apps' audio).
- **Touch.** The jog wheel and the waveform scratch are pointer gestures; check them on a
  real phone, including that the page doesn't scroll under a drag.
- **CPU and battery.** Two engines render in one worklet at all times. Measure on a mid-range
  phone. The filter CPU check is done (silence no longer gets slower); full-mix
  cost on desktop is about 550–640 ns per sample per engine.
- **Presets.** Saved presets are JSON on disk through Laravel. On mobile that disk is the
  app's own storage, so they could work there even though the Netlify build lacks them.
- **Leftovers from the desktop setup.** `config/nativephp.php` still has the old app id
  `dev.floor.stemmachine` (the app was called FLOOR), and `floor-desktop/` still holds the
  desktop `.env` files. Rename and move as part of this work.
- **Layout.** The phone layout works in a narrow browser; recheck it at real phone sizes
  with the system's safe areas (notch, home bar).


## Found in the package update (10-21-2026)

- ~~**`php artisan test` can't run.**~~ — fixed 11-03-2026: `phpunit.xml.dist` plus
  186 tests covering the song form for every track, the API, the static export, presets
  and the project contract.
- **`nativephp/electron` and `nativephp/laravel` are abandoned.** Composer says to move to
  `nativephp/desktop`. This matters for the mobile app plan above.
- **Major versions held back:** TypeScript 7, Vite 8 (plus `@vitejs/plugin-react` 6),
  esbuild 0.28, lucide-react 1.x, concurrently 10, Laravel 13, tinker 3, PHPUnit 13.
  Each one is its own session.


## Found on Night 1 (11-03-2026)

- **`composer.json` says PHP `^8.3`, but `composer.lock` needs ≥ 8.4.1.** The 10-21
  update resolved symfony 8.x, which requires PHP 8.4. On 8.3, `composer install`
  refuses. (It does run with `--ignore-platform-req=php`, which is how Night 1 was
  tested.) Settle on 8.4 in `composer.json` before packaging (see
  [docs/NIGHT6_INVENTORY.md](docs/NIGHT6_INVENTORY.md)).
- ~~**`composer test` was red on every run.**~~ — fixed: the parity check failed on
  Kettle (rewritten on purpose 10-05) and on the six Breaks tracks (which have no
  original). It now lists both as deliberate departures and still checks the other
  eleven tracks exactly.
- ~~**The API and the static export disagreed on `parts`.**~~ — fixed: the API repeated
  it inside every track. It is now once at the top level, as the export and
  `LibraryResponse` have it. A test compares the two.
- ~~**A fresh clone serves a 500 on `/`.**~~ — fixed in `start.sh`: Laravel's gitignored
  `storage/framework/views` didn't exist. The API still worked, so it looked like a
  frontend problem.
- ~~**Space on the focused jog wheel did two things**~~ — fixed: a backspin *and*
  play/stop. Controls that use Space themselves now opt out of the global key.
- **`wasm-pack` downloads `wasm-opt` from GitHub at build time.** Where that is
  blocked the build stops after writing an unoptimized wasm (238 KB, against 201 KB
  optimized). Release builds must come from a machine where `wasm-opt` runs.
- **NativePHP can't open a window:** `config/nativephp.php` names
  `App\Providers\NativeAppServiceProvider`, which doesn't exist. Night 6, first item.

## Found on Night 2 (11-03-2026)

- ~~**The filter's Q jumped from 0.85 to 0.45 as the cutoff passed 97%.**~~ — fixed: it
  now blends over the last tenth of the travel, so a sweep through the top is smooth.
- ~~**The filter recomputed its coefficients every sample**~~ (a `powf`, a `sin` and a
  `cos` per sample, for a glide that moves far slower than that) — fixed: the filter
  and EQ step at control rate, every 16 samples, and only while they are moving.
- ~~**A cut sent just before Play let the first hit through.**~~ — found while adding
  the smoothing, fixed before it shipped: a stem's gain jumps to its target while its
  bus is silent, so a stem cut before anything sounds is silent from the first sample.
- **Touch screen readers have not been tried on a device.** The knobs are built on a
  native range input so VoiceOver and TalkBack can adjust them as platform sliders,
  and the touch-drag path is tested with real touch events in Chromium, but nobody
  has run the checklist in [docs/DESIGN_PHILOSOPHY.md](docs/DESIGN_PHILOSOPHY.md) on
  an iPhone or an Android phone yet. Do it with the mobile compatibility check.


## Found on Night 3 (11-04-2026)

- **Reverb decay changes instantly on a scene change.** `Reverb::set_rt60` retunes the
  combs' feedback at once instead of gliding, so a scene that moves `fx.reverbDecay`
  steps the tail's decay rate on the boundary. Nothing clicks (delay lengths don't
  move), but it is the one scene parameter outside ADR-013's smoothing.
- **Remove the old `set_echo(bool)` latch.** The UI now holds Echo through gesture
  tokens and no longer sends `{type: 'echo'}`. The worklet message, `Engine::set_echo`
  and `Mixer::set_echo` are still there (and Release FX and Panic still clear the
  latch), and `docs/NIGHT3_PROTOCOL.md` still says it works "until the UI moves to
  tokens". Delete all three together and update the protocol.
- **The solo flush leaves a −46 dB echo residue for about 100 ms.** Entering solo ducks
  and clears the echo and room (16 ms out, 48 ms hold, 16 ms back), but a little of
  the other stems' echo is still audible after it comes back.
- **"Stem groups" (Full mix / No drums / No music) overlaps the scenes.** The group
  buttons sit next to the new **Full** scene, also set cuts, and apply at once rather
  than on the bar (Night 3's "group pads on the next bar" wasn't built). Decide the
  naming and whether groups become scenes, quantized pads, or go.
- **Filter Hold and the solo flush were tuned by measurement only.** Filter Hold is
  0.3 of the travel (about 880 Hz), Q 3.0, −1.5 dB trim; the flush is 16/48/16 ms.
  Nobody has listened to either on speakers yet. Do a listening pass before release.
- **Touch screen readers haven't been tried on the new controls** either: the scene
  pads and their menu, Fill, Compare A/B, the held Echo and Filter pads, Release FX
  and Panic. Add them to the device checklist from Night 2.
- **The wasm grew 203 KB → 223 KB over Night 3 (+9.7%):** 203,016 → 222,709 bytes
  across the two engine commits. The fill parser is about 3.5 KB of it.
- **One status line for two outcomes:** Stop with a scene and a fill both queued ends
  on "Fill cancelled: playback stopped"; the scene's cancel message is overwritten.
  Both are true, but only one is announced.
- **A held effect refused during an auto-mix gives no feedback.** The scene pads say
  "Available after mix"; the Echo and Filter pads just don't latch.
- **On a 1440×900 screen the Echo and Filter pads sit below the fold** while the scene
  pads are near the top, so "hold Filter, tap Drop" on a touchscreen means scrolling.
  A layout pass (Lacey) on where the held pads live relative to the scene strip.
- **Two-finger touch (hold one pad, tap another) has only been emulated.** The fix
  that keeps a touch hold alive when focus moves is pinned by verify-ui, but a real
  device should try hold Filter → tap Drop → release.

## Found during Night 4 (11-04-2026)

- **The kick sub isn't retuned after a bass edit.** The engine tunes the kick's sub
  to the track's root once, at load (`kick_root_hz`). Editing the bass so that it
  centers on another note leaves the kick on the written root. Recompute it from the
  live bass lane at a revision boundary, or decide that the kick follows the track's
  key, not the bassline.
- **The deck waveforms and the "silent this bar" stem states still describe the
  track as written.** `soundingMap` and the deck drawing read the arrangement, not
  the working patterns. Clear the kick in bar 9 and the kick still says it plays
  there. Derive both from the working lanes.
- **The editor drawer covers the scene strip on desktop.** At 1440×1000 the drawer
  (up to 78% of the height) sits over the scene pads and Fill, so "edit, then launch
  Drop" means Escape, launch, reopen. The verify-editor walk does exactly that. A
  layout pass: dock the drawer, or keep the scene pads reachable above it.
- **Keyboard velocity changes are one undo step per key press.** A drag is one step.
  Holding an arrow on a velocity bar fills the history. Coalesce key repeats into one
  entry, as the knobs do (`editHistory` on key-up).
- **Pattern undo and the mix's edit log are separate.** Revert keeps a fader moved
  during a preview, as the brief asks. But Ctrl+Z in the editor only steps through
  pattern edits, and fader moves are still only recorded, never undone, until
  Night 5's history.
- **Static variations are coarse.** Three seeds per part and strength, whole parts
  only, and none around event locks or for edited phrases (each says why). The
  desktop app has no such limit.
- **Melodic variation is rhythm-only, and humanize is velocity-only.** No track
  records its key or chords as data. Pitch variation and timing humanize both wait
  for harmonic metadata from PHP.
- **Touch screen readers haven't been tried on the editor.** That covers the drum
  cells (toggle buttons with roving focus), the velocity sliders, the notes (focusable
  buttons with arrow keys) and the vertical faders. Add them to the device checklist.
- **Stab, pad and arp are read-only.** The engine and the contract accept edits to
  them already (`editable: false` in `contracts/patterns.json` is the only gate). The
  piano roll needs chord entry first.
- **The wasm here is a `--no-opt` build (270,638 bytes)** because wasm-opt can't be
  downloaded in this environment. It isn't comparable to Night 3's 222,709-byte
  optimized size. Measure the optimized build before release.
- **Project menu leftovers from the 11-06-2026 audit.** ~~Recovery rows have no date and
  no order.~~ ~~Exported files are written at mode 0600.~~ ~~An aborted open can show a blank
  "Open failed:".~~ (Dates, order and the blank message fixed 11-17-2026, `7c78240`; 0600 in rc.3.) A queued scene blocks Save if audio dies, because the confirmation
  never arrives. Nothing yet proves the web and desktop builds hash a track the same
  way, so a project may open with the library-changed warning when it moves between
  them, and the MCP would refuse it.
- **The last edit can still miss the recovery copy on a hard close.** Recovery waits
  400 ms and is written when the page hides or goes away, but the write hashes first,
  so a browser that closes at once can cut it short. A browser crash inside the 400 ms
  loses that one edit. Saved work isn't affected.
- **`verify-suite.mjs` leaves its PHP server running.** `artisan serve` starts a child that outlives it and keeps port
  8080, so the next desktop run tests through that old server, with its errors printed into the page (Night 37). Stop it
  first: `pkill -f 127.0.0.1:8080`.
- **Left from the Night 34 review** (the track switch and the recorded take were fixed on Night 36 in 1.1 and Night 37 in 1.0.0). Recording
  a new take still replaces the last one without asking. With one project in two windows, the
  recovery copy belongs to whichever has the higher revision, and the other window is only told while it is behind. Two
  projects saved as the same file both keep updating it (the last one is kept as `.bak`). An
  arrangement export's note says "2 start settings this app doesn't know were left out" for the live loop length and
  echo hold: harmless, but the wording misleads.
- **Left from the Night 36 work.** Recording a new take replaces the last one without asking (the button's name says there is
  one). A take that was arranged is still asked about on quit until it is exported itself, and an arrangement made from a take
  but not changed isn't asked about, so clearing the take and quitting loses both.
- **Left from the Night 35 review.** With PR #49, a stem export's leftover files after a desktop crash are only cleaned up when
  the app gets the same local port again (it normally does). In `engine-core/src/loudness.rs`, the comment for `read_into` sits
  on `finish`; moving it would change nothing but the engine's hashes, so it waits for the next engine change.
- **A file opened on desktop isn't tied to Save.** Save keeps a file current only after
  Save As. A project brought in with Import stays an app copy, and its original file is
  left alone. That matches the "Import" label, but the desktop File menu calls the same
  action "Open", where people may expect Save to write back. The reverse also holds: a
  copy of a file already saved with Save As shares its project ID, so Save updates the
  original Save As file (with a `.bak`) and never the copy. The notice names the path.
- ~~**The phone bar's second row overflows below about 370px.**~~ Fixed 11-12-2026: below 380px the readout hides. The part chips plus the
  "Stopped" / bar readout need about 210px, but the song-position cell is capped by the
  first row's columns (168px at 320). The readout runs under the meter's L/R labels. This
  predates the 11-11 compact pass (old 8px chips overflowed by 68px at 320, now 50px), and
  verify-ui's bar-overlap check compares element boxes, so it doesn't see text spilling out.
  The fix is a content decision: drop the readout below 380px, or move the meter. (Lacey, 11-11-2026)
- ~~**README still puts Panic "under the pads"**~~ Fixed 11-17-2026 (`2157559`).

## Found in the rc.2 acceptance run (11-13-2026)

- ~~**The MCP's shared renderer is one change behind the app.**~~ Resynced 11-17-2026 in bckgrnd-msc-mcp PR #1. It's still versioned `0.4.0-rc.1`; rc.2 is Chris's call.
- ~~**`bckgrnd_render_project` gives a raw `ENOENT … mkdtemp` when the output folder
  doesn't exist.**~~ Fixed 11-17-2026 in bckgrnd-msc-mcp PR #1: "The folder … doesn't exist."
- **Narration under a hot voice peaks at -0.4 dBTP** when `final_lufs` isn't set (voice
  raised +5 dB to -16 LUFS). Fine for MP3 at that level, but close to the line; a
  default ceiling of about -1 dBTP would be safer. (MCP repo.)
- **verify-ui can time out under heavy machine load.** Inside `verify:desktop` on
  11-13-2026, the wait for playback after "Bring in Clap" + Space (verify-ui.mjs line
  218) hit its 30 s limit while another session ran Playwright. Five standalone runs
  passed 301/301 right after. If it repeats on a quiet machine, look at it then.

## Found in Night 6H (11-15-2026)

- **Fixed in rc.3 (`7e2b8a5`).** ~~An exported WAV is private (`-rw-------`).~~ `NativeProjectController` (line 57)
  calls `ProjectFiles::atomicWrite($path, $wav)` without a mode, so a new WAV keeps
  `tempnam`'s 0600. Project files got this fix in `5297ca6`; the WAV path didn't. One-line
  fix: pass `0666 & ~umask()` for a new file, plus a PHPUnit case. A runtime change, so it
  means an rc.3 build; Chris decides whether it goes in this release.
- **Fixed in rc.3 (`70a2d23`).** ~~`verify-native` never closes its second app launch.~~ After the PASS line, Node
  waits on the still-open window, so the run looks hung until someone closes it. Close
  the window (the same `close-window` helper) at the end of the test.

## Found while adding the hip-hop tracks (11-16-2026)

- ~~**The MCP companion doesn't have Cipher or Boulevard.**~~ In review 11-17-2026: bckgrnd-msc-mcp PR #1 syncs the library from `59995c1` (20 tracks, a Hip-hop section). Merge it after this repo's PR #5.

## Found in Night 7 (11-16-2026)

- ~~**The pattern drawer leaves room unused under its toolbar.**~~ Fixed 11-17-2026 (`5d85754`): the body is fixed to the tallest lane; 608 → 523 px at 1440 × 900, and the tabs still don't move.
- ~~**The docked inspector still scrolls at 1440 × 900.**~~ Fixed 11-17-2026 (`5fdecaf`): Output folds, Echo's divisions share its knob row, and dials are 48 px with a mouse. Content 1007 → 811 px in an 813 px box.
- ~~**The stems toolbar `title` now covers the Level / Solo / Cut legend.**~~ Fixed 11-17-2026 (`0a63bc2`).
- **The Switch on toolbar sits just under the fold at 1440 × 900.** The four scene cards are now in the first screen; the timing row starts about 900 px down. Getting it in would mean a shorter fader travel (11rem today) or folding the stems footer line. Left for Chris to weigh, because both touch performance controls.
- ~~**`verify:desktop` fails in a fresh worktree until Laravel's runtime folders exist.**~~ Fixed 11-17-2026 (`a503b5a`): the three folders carry a `.gitkeep`.

## Found in Night 7 (11-17-2026)

- ~~**A landing scene can't carry pattern lanes.**~~ Fixed 11-17-2026 (`21973fd`): a build takes linked lanes that commit on its end onset, after the landing.
- **Builds step once per sixteenth.** Each onset sets the next value and the ADR-013
  glides fill in between. At slow tempos a deep filter build could step audibly (the
  30 ms filter glide finishes well inside a 214 ms step at 70 BPM). If anyone hears
  it, move the progress inside the step at control rate (`to_next / step_len`). The
  end points stay on onsets.
- ~~**`engine-core` has no `cargo bench` harness.**~~ Fixed 11-17-2026 (`0a2c60a`): `cargo bench --bench render`, with no new dependencies.
- ~~**No eslint in this repo.**~~ Fixed 11-17-2026 (`bd91868`): `pnpm run lint`, also a step in both verify suites. 0 errors; 5 warnings are parked below.
- ~~**`ENGINE_EVENT` in `frontend/lib/engine.ts` has no pattern kinds (31-35).**~~ Fixed 11-17-2026 (`9988dfa`).
- ~~**Rise wraps the scene toolbar under 1440px.**~~ Fixed 11-17-2026 (`f842533`): short Switch on names whenever the scenes panel is 45rem or narrower; 1280 × 800 stays at 74 px.
- ~~**A rise into a scene with captured patterns lands its lanes a bar late.**~~ Fixed 11-17-2026 (`897223d`): they land on the end bar line with the build.

## Found in the Night 7 follow-ups (11-17-2026)

- ~~**Around 1180px the scenes panel stacks, and Rise still adds a row there**~~ Fixed 11-19-2026 (`ccf3ece`): 108 → 108 px with Rise on; 1200 px no longer wraps.
- ~~**The inspector still scrolls at 1280 × 800 and 1024 × 768**~~ Fixed 11-19-2026 (`ccf3ece`): 686 px of content in 722 and 690.
- ~~**The Output fold isn't remembered**~~ Fixed 11-19-2026 (`ccf3ece`): saved as `bckgrnd-msc:output-open`.
- ~~**`--knob-size` is a new density token**~~ Fixed 11-17-2026 (`8673480`).
- ~~**At 1366 × 640 the drawer body scrolls 23 px at rest**~~ Fixed 11-19-2026 (`ccf3ece`).
- ~~**Lanes staged for a refused request can strip a pending scene's**~~ Fixed 11-19-2026 (`2e29170`): linked lanes wait in a staging slot until their request is accepted.
- ~~**NIGHT4_PROTOCOL.md's message table lists only `scene` as carrying `patterns?`.**~~ Fixed 11-17-2026 (`8673480`).
- **Bench numbers drift about 4% run to run on this shared machine.** Compare the
  `build` and `lanes` cases against `plain` from the same run, not across runs. (Silas)
- **Five `react-hooks/exhaustive-deps` warnings:** `instrument.ts` (idleDeck), `projects.ts`
  (list), `Deck.tsx` (silenced), `Knob.tsx` and `VerticalFader.tsx` (historyId). Before
  "fixing" each one, check whether leaving the dependency out was deliberate.
- **Narration's default true-peak ceiling** (the rc.2 note above) changes what users hear,
  so it waits for Chris.

## Found on Night 8 (11-19-2026)

- ~~**The host tracks one scene request at a time.**~~ Fixed 11-24-2026 (`49f896b`): one
  record per request id (`RequestBook`). It was reachable: a scene canceled over a running
  Rise blanked Drop and stopped the knobs following.
- **Linked-lane event sequence changed.** A pending scene with lanes replaced by a request
  carrying its own lanes now sends `scene replaced` then `patterns cancelled` (33, reason
  10), not `patterns replaced` (34). NIGHT4_PROTOCOL should say what 33 vs 34 mean for
  linked lanes. (Silas, for Dara)
- **`queue_scene`'s doc comment sits above `queue_patterns`** in `engine-core/src/lib.rs`. (Silas)
- **Slow Rise is a staircase.** The build base moves once per 16th; smoothing glides each
  step in 30 ms. At 70 bpm the cutoff then sits still up to 141 ms per 16th (58-cent steps
  on a full sweep, 22 on Full → Build). At 140 bpm it's near continuous. Listen before
  changing DSP. (Silas, for Chris)
- **The "held arrow is one undoable gesture" editor check flakes under load.** Second time it
  failed `verify:desktop` while other heavy jobs ran; passes standalone. (Silas, Tara)
- **"cancelled" vs US "canceled"** in Rise status lines and the protocol. Kept because the
  checks pin it; a rename touches UI copy, docs and tests together. (Tara)
- **`verify:web` doesn't run `verify-ui`**, so the Rise browser checks run only under
  `verify:desktop`. (Tara)
- ~~**At 1366 × 640 the inspector scrolls**~~ Fixed 11-24-2026 (`c5d9385`): 559 in 559.
- ~~**With Output open, the inspector scrolls at 1280 × 800 and 1024 × 768**~~ Fixed
  11-24-2026 (`c5d9385`): 686 in 686 at both.
- ~~**The scenes toolbar is 108 px at every mouse width.**~~ Fixed 11-24-2026 (`3a04c94`):
  Compare A/B folded, approved by Chris.
- **On the phone, Rise on still adds a row** below Switch on; controls below shift down. (Lacey)
- ~~**Phone inspector sheet targets under 44 px**~~ Fixed 11-24-2026 (`3a04c94`): knob value,
  Reset, Echo time and inspector buttons take a 44 px tap. The pattern editor's step grid
  still wasn't audited. (Lacey)
- **The MCP needs a resync before rc.2** from the same commit as the next desktop build.
  Done on MCP branch `night9/mcp-v4` (11-24-2026); ships when Chris releases both.
  Audio is byte-identical to `main`, but four engine files differ, so the render-parity
  file check would fail. (Phase 5 audit)
- **The Linux candidate needs a rebuild** before the .deb checks count: rc.3 (`19c93c5`)
  predates Night 7. Checklist: `docs/releases/RC_MANUAL_CHECKLIST_11-19-2026.md`.

## Found building Night 8 transitions (11-19-2026)

- ~~**`process()` already allocates on every tone note**~~ Fixed 11-24-2026 (`473d13c`):
  voices hold oscillators inline; `no_alloc.rs` covers tone stems; 80 renders bit-identical.
- **The MCP refuses every v4 project** until it vendors the v4 contracts. Fixed on MCP
  branch `night9/mcp-v4` (11-24-2026), not released. Ship the MCP
  resync with the desktop build: `scripts/sync-engine.mjs:27` hard-codes
  `projectVersion: 3`; `src/projects.ts:87` `schema_version` and `project_sha256` change
  for migrated v3 files; recorded hashes need regenerating. npm publish is Chris's. (Vivek)
- ~~**Touch users can't see why Fill is unavailable**~~ Fixed 11-24-2026 (`3a04c94`): a press
  on an unavailable Fill or Fill → Drop shows the reason in the status line.
- ~~**The scenes toolbar is three 32 px rows (108 px) on desktop.**~~ Fixed 11-24-2026
  (`3a04c94`): Compare A/B folds into the header; 70 px by default, 108 while comparing. One control row needs
  950 px; getting there means moving Compare A/B out of the toolbar. At 1440×900 the
  scenes panel starts around y 785, set by the panels above. (Lacey)
- ~~**Phone sheet targets still under 44 px**~~ Fixed 11-24-2026 (`3a04c94`).
- **Scene pads and Cancel still use native `disabled`**; the fill buttons moved to
  `aria-disabled` so keyboard users can reach the reason. (Lacey)
- **Mixed "cancelled" / "canceled"** can now appear in one status line. (fill UI)
- **Crash level** when it plays alone and when it merges with step 192 is for Chris's ears. (Vivek)
- **ADR-008 says solo doesn't affect transition sounds, but since Night 3 none start under
  a solo.** The code is right; the ADR is stale. **ADR-015 says the latest fill wins, but the
  engine refuses a second one (8).** (Dara)
- **Judgment calls made in the build, for Chris to confirm by use:** Reset to factory keeps
  a scene's crash; Duplicate keeps the target's own; a Rise + Fill withdraws a waiting
  plain Fill or Fill → Drop first; Fill → Drop still fires when Drop is already active; a
  scene launched over a pending Fill → Drop keeps its own timing and the fill plays on plain.

## Found on Night 9 (11-24-2026)

- **Listen to the four fill styles** (Classic, Simple, Busy, Syncopated) on each track kind,
  with Fill, Fill → Drop and Rise + Fill. Not listened to. (Chris)
- **The MCP plays Classic only.** It doesn't read `fillStyles`; renders never play fills,
  so nothing is lost today. (ADR-024)
- **A project doesn't record which fill style was played.** By design (app preference);
  revisit if styles become part of a song. (ADR-024)
- **Classic's open hat (0.55) on deep tracks is louder than some tracks' own open-hat peak**
  (glass 0.4, cipher 0.26). On main before Night 9; Classic was kept byte for byte.
- **Fill Style menu placement.** It sits in the Scenes header because the Fill row was full
  at 900–1280 px; a native select styled like Next song, since controls.tsx has no select.
  Worth a Lacey pass with the Compare fold. (Lacey)
- **At 1366 × 640 with Output open the inspector still scrolls** (638 px in 562). Output is
  opt-in; fixing it needs another fold or smaller knobs. (Lacey)
- **Compare listens share the pending scene request with launches** (`requestLaunch`); check
  any Compare move against the per-request book. (Lacey, Silas)
- **The swapped-out-lanes list holds two lane sets.** A third swap before the next pattern
  message would grow it on the audio path. Unconfirmed; needs a no-alloc test that lands
  three lane sets in a row. (Silas)
- **A chord over 6 notes now plays its first 6.** Patterns cap at 6 and the library peaks at
  4; consider checking at track load. (Silas)
- **The browser/installed-native render-parity leg** (`tools/verify-render-parity.mjs`,
  needs `NATIVE_CDP`) wasn't run for the MCP sync; the Node parity was 48/48. (MCP)

## Found in Night 9B (11-24-2026)

- **Listen to Random and Rotate** in use, with Fill, Fill → Drop and Rise + Fill. (Chris)
- **"Synco" on the Fill button.** "Syncopated · Next phrase" doesn't fit the Fill row at
  1180 px, so the button alone says "Synco"; the menu, tooltip and screen-reader name say
  Syncopated. Chris: keep it, or drop the style from late labels. (fill UI)
- **The Fill style menu is 172 px wide** ("Random · next Syncopated") beside Compare A/B in
  the header. At 1280 the status line has about 140 px left and long lines truncate (full
  text in a tooltip). (Lacey)
- **Random/Rotate sequences live only in the app**; another client can't reproduce them.
  (ADR-024)
- **No browser test covers a Rise under a queued scene through an auto-mix handover**;
  the fix (`bookCancelAll`) covers it, the test covers Panic only. (Silas)
- **Scene pads and Cancel still use native `disabled`**, so a press can't show a reason; if
  they move to `aria-disabled` they can reuse `useSceneNotice` in `SceneStrip.tsx`. (Lacey)
- **On touch, a knob value's tap area covers the dial's bottom 7 px** (dial tappable over
  49 of 56 px). Watch for missed drags on the phone. (Lacey, Chris by use)
- **On the phone the scenes status line keeps its own row when empty** (about 19 px).
  Collapsing it would make the header jump. (Lacey)

## Found in Night 10 performance layout, round 1 (11-24-2026)

- **No "Queued:" readout yet (checked in round 2: not cheap).** The scenes header has
  about 0 px to spare at 1440 and 1280; the status line only takes room when it has
  text. A permanent "Queued: none" would wrap the header to a second row. The brief's "Queued: none" line has no home of its own: the
  scenes status line reports the last outcome ("Drop queued"), not what is waiting. A
  derived "Queued: Drop · Bar 9 / none" from `sceneRequest` and the fill job would fit the
  status line's slot without a new row. Wording and priority (scene vs fill vs Rise) are
  open. (Lacey, Chris)
- **The Fill length control has little header room at 1280.** The Fill style menu and
  Compare A/B already leave the status line about 140 px there. A Beat · Bar pair (about
  80 px) would squeeze it further. Dropping the Shift 1–4 tag at mouse widths (the pads keep
  `aria-keyshortcuts` and their tooltips) would win that room back. (Lacey, fills agent)
- ~~**Release FX's disabled check names Echo and Filter only.**~~ Done in the Night 10 merge. When Beat Repeat lands, it
  needs `!inst.repeatHeld` too, or Release FX stays disabled while only Repeat is held.
  (Silas)

## Found in Night 10 Beat Repeat (11-24-2026)

- **Listen to Beat Repeat** at 1/4, 1/8 and 1/16, its seams (2.5 ms dips) and the 8 ms release,
  with Filter Hold and Echo Throw over it. (Chris)
- **The transport rounds every step up to a whole sample.** `Transport::tick` sets
  `to_next = step_len - 1` and drops the fraction, so steps are `ceil(step_len)` long and
  the tempo runs a little slow (about 0.02% at 123 BPM, 44.1 kHz). Beat Repeat matches the
  clock as it is. Fixing the clock changes every render. (Silas, ADR if fixed)
- **Picking a track doesn't clear a held Echo or Filter on screen.** `selectTrack` stops
  the deck, which ends every gesture in the engine, but only Beat Repeat's pad is cleared
  there; the others show held until the finger lifts. (Lacey/Silas)
- **A tempo change or bend while a repeat is held** keeps the captured slice length, so
  the stutter drifts off the new grid until release. It could capture again on a tempo
  change, but a tempo glide would then capture again on every grid line. (Silas)
- ~~**The temporary Repeat pad and division picker**~~ replaced by Lacey's `RepeatSlot` in the
  Hold FX row at the Night 10 merge.

## Found in Night 10B (11-25-2026)

- **One-beat fills are parked for Night 11** on `night10/beat-fills` at `db3a946`, untested.
  Its bypass hash check must be rerun: Silas's Beat Repeat harness overwrote the scratch
  hash files it used in `~/ai-repo/bckgrnd-night10-hash` (restored; his own harness now
  lives in `~/ai-repo/bckgrnd-night10-repeat-hash`). (fills agent, Silas)
- **A take has no elapsed position.** v1 records song steps (0–255), which wrap at the top
  and jump on cue, seek and loops; `seq` gives order, not time. A timeline needs either a
  monotonic onset counter on the event ring (shared with the MCP, so a contract change) or
  host-side counting from telemetry. (Night 12, ADR-026)
- **Repeat, Filter, Echo and gesture events aren't recorded.** The kinds are reserved in
  `contracts/performance.json` and refused by `recording.ts`. (Night 12)
- **`buildApplied.b` is 0 when the host's Rise lands**, because the host sends no separate
  landing vector. The recorder treats any `buildApplied` as landed. If a Rise ever sends
  one, check the `landed` rule. (recording, Silas)
- **A seek isn't noted in the developer log.** It would need a hook in `app.tsx`. The take
  itself is right; only the log is quieter. (recording)
- **A pattern-editor velocity check was flaky once** in verify:desktop (Lacey round 2) and
  passed on rerun. Watch it. (Tara)
- **MCP PR #2's base is `night6/linux-release-candidate`,** which is 8 commits ahead of
  main and was never merged; the latest release is v0.3.1. Chris: rebase onto main, or
  merge the release-candidate branch first. (Chris, MCP)
- **A packaged build copies `.env`.** NativePHP strips only `cleanup_env_keys`; Night 10
  widened that deny-list (`*_PASSWORD`, `*_TOKEN`, `*_API_KEY`, provider prefixes) and
  pinned it in `NativeEnvCleanupTest`. Build Linux rc.4 from a secret-free `.env`. (Chris)
- **The take's Rise outcome is spelled `cancelled`** (`contracts/performance.json`), matching
  the existing status words in `frontend/lib/scenes.ts` (`RequestStatus`, `FillStatus`).
  House style is `canceled`. Renaming the v1 value is free until takes are saved, but
  doing it alone would split it from `scenes.ts`. Rename both or neither. (Chris, Silas)
- **The Record dot uses `--color-danger`,** which DESIGN_PHILOSOPHY reserves for errors.
  It's the usual record red and appears only on the dot. If the rule stays strict, the dot
  needs its own token. (Chris, Lacey)
- **On the phone, a stopped take squeezes the track name.** The Record dot and its Clear
  button take 92 px in the save cell; the phone's second transport row has about 49 px to
  spare, so "Warehouse" shows as "W…" until the take is cleared or re-recorded. Idle and
  recording (the dot alone) fit. A fix moves the take controls into the Perform view or a
  menu, or gives the phone transport another row (`--transport-h`). (Lacey)
- **The Repeat pad is 54 px, its row's pads 52.** It is not the icon (54 with and without
  the glyph's layout fixes) and not the hint's line box. The row is bottom-aligned, so its
  top sits 2 px high. (Lacey)
- ~~**verify-ui-repeat's "losing pointer capture releases it" is intermittent.**~~ Fixed in
  the test. Chrome makes a capture active only on the next pointer event, and releasing a
  capture that is still pending fires no `lostpointercapture`; the check now moves once
  and waits for `gotpointercapture`. 23 of 24 standalone runs passed after the fix. The one
  failure was before the Panic check was split, so it isn't named; the Panic check now
  also waits for the engine's Stop. (Tara)

## Found in Night 11 recording (11-26-2026)

- **A take's onsets start at its first event, not at the Record press.** Telemetry carries
  the song step only, so the host has no onset serial for the press. A timeline can't show
  the empty bars between Record and the first event by onset (`startedAtStep` still says
  where Record was pressed). Fix: the live deck's serial on the telemetry frame (Silas),
  then fix the origin at the press. A change to v2's meaning of `onset`, so before takes
  are imported anywhere. (recording)
- **A repeat held when the take stops ends at an estimate.** `endOnset` counts forward
  from the last engine event to the last playing frame's step. Right unless a loop, a cue
  or a seek came after that event. The same telemetry serial would make it exact. (recording)
- ~~**Events drawer, at the merge with `night11/recording`:** stand-ins for `describeEvent` /
  `describePosition`.~~ **Done at the merge (171bad6):** the drawer imports `describeEvent` from
  `lib/recording`. The `downloadOf` fallback stays only for a source with no `downloadTake`.
- **The phone's stopped-take Clear can now go.** The events drawer offers Clear, so the
  Record cell's × (which squeezes the phone's track name, above) could live only in the
  drawer on the phone. Needs `verify-ui-recording.mjs`'s "stopped shows ... a Clear
  button" check to look in the drawer there. (Lacey, Tara)
- **The stopped-take × at 1180-1279 px is unmeasured with the Events toggle beside it.**
  Idle and recording fit (measured: the meter gives way, CLIP drops its word); the
  stopped state adds 36 px more and may push the track name to its 8rem floor and past
  it. Measure, and if it overflows, take the same fix as the phone note above. (Lacey)
- **Events drawer is a new overlay pattern** (non-modal, fixed under the transport, Esc
  and focus handled in the component). If it becomes the pattern for other inspectors,
  it may want an ADR. (Dara)

## Found in Night 11 session (11-26-2026)

- **The morning ran past its 110-minute timebox.** Both agents hit a usage limit
  mid-task and resumed hours later. Integration order and the beat fills came first,
  as the brief asked.
- **ADR-026 is about 140 lines with the v2 amendment.** If v3 adds more, split the
  take format into its own ADR-028 and leave ADR-026 the recording contract. (Dara)
- **3 review threads on PR #12 are still unresolved on GitHub.** The code fixes landed
  (c57013d, 224a7fb, 9611412); the threads need resolving by Chris or with a reply. (Chris)
- **MCP PRs #2 and #4 are superseded.** #3 contains #2, and the Night 11 MCP resync
  replaces #4's engine sync. Close both once #3 and the resync PR merge. (Chris)


## Found in Night 11 engine events (11-26-2026)

- **The engine's noise is one stream per thread, shared by every engine on it.**
  `dsp::noise()` is a thread-local xorshift, so two engines on one thread (both decks in
  the worklet, or one render after another in a test binary) draw from the same stream,
  and a render depends on every noise draw before it. Audio is fine. But a bypass hash
  harness that runs renders in sequence on one thread only compares fairly when both
  binaries run exactly the same sequence (the Night 11 harness now gives each render its
  own thread). And replaying a take (Nights 12–14) can't be bit-exact unless the noise
  is per engine and seeded, which would change every render's bytes once. (Silas, Felix)
- The serial column (`EVENT_WIDTH` 5, `docs/NIGHT3_PROTOCOL.md` § The onset serial)
  answers "a take has no elapsed position" above on the engine side. The recorder's use
  of it is the recording agent's. (Silas, recording)

## Night 11 — beat fills QA (11-26-2026)

- **The engine can't tell a beat fill's index from a bar fill's.** `queue_fill_at`,
  `queue_fill_into` and `queue_build_with_length` accept any loaded index at either
  length: index 0-3 at length 1 plays a bar fill's last beat, 4-7 at length 0 plays three
  silent beats and then the beat fill. The track's `fills` carry no kind, so the engine
  has nothing to check against. The app host is pinned by `check-scenes` (every library
  shape, choice, cursor and preference sends an index of the length it sends). Any other
  host (the MCP, a future one) is unguarded. A fix gives the engine the bar-fill count
  at load, or a per-fill length. (Silas)
- **`php artisan test` under-counts in a worktree without `.env`.** The 19 tests that boot
  the app warn (or raise a notice) reading the missing `.env`, and artisan's summary
  counts them as warnings, not passed: 299 passed of 318 here, while `vendor/bin/phpunit`
  says OK (318 tests). That is the "298 vs 308" in the recorder's notes: 316 − 18 tonight
  before the QA tests, 308 all green at night10/run in a checkout with `.env`. Read the
  phpunit total, or give the test bootstrap its own env. (Scotty)
- **"repeat: Panic stops the transport" is intermittent in the full desktop suite only.**
  Failed 1 of 2 suite runs tonight; 0 of 16 standalone runs (12 with diagnostics armed),
  and not with the track fetch delayed 1.5 s (the step before does wait for the new
  track). Not touched by the beat-fills work. Telemetry posts at ~30 Hz, so 5 s still
  "playing" after Panic is not a slow repaint: something kept or restarted playback. The
  check now prints the transport state and status line on failure; read that on the
  next occurrence before changing any timing. (Tara)
- **Night 11B: "mixing: Panic abandons the mix and the pads come back" did the same**
  (verify:desktop on 13752e0, 1 run). Not reproduced in 48 replays of its steps
  (main thread throttled 4-6x, 12 busy CPU threads, track fetch +800 ms, Panic swept
  across the whole handover from before the downbeat to after `mixEnd`) or in 2 full
  verify:ui runs. Ruled out by reading: no host path posts `play` or `mix` after Panic
  in this flow (`autoMix` posts `mix` before the pads go disabled; its `mixEnd`
  callback sets state but never plays); the worklet's Panic clears the mix and stops
  both decks; telemetry posts every block at ~30 Hz; continuous mix is off; the only
  other pad gate (`sceneRestoring`) needs a pending restore this flow never sends.
  The check now keeps a trail of the worklet port (messages sent, telemetry changes,
  `mixEnd`) and prints it with `data-playing`, each pad's state, the lines and the
  status when it fails, so the next failure names the half that failed and what
  crossed the port after Panic. Not a fix to make: guarding the `mixEnd` callback
  against Panic with a token. A `mixEnd` already in flight when Panic lands means the
  worklet has made the incoming deck live; the callback following it is what keeps the
  host's live deck the worklet's. Dropping it would send the next Play to the wrong
  deck. (Tara)

## Found in Night 11B (11-27-2026)

- **ADR-026 is 164 lines.** Dara proposes moving take v2 into its own ADR (now **029**: 028 is the arrangement, 030 arrangement playback) ("Performance
  take v2: onsets, repeat, export, initial state and view-only open") and leaving ADR-026 at
  its v1 text with a pointer. A proposal only; Chris decides. (Dara, Chris)
- ~~**Replay needs a rule for a missing `initial.mix` id.**~~ **Done** on `night13/playback`:
  a missing id plays as the mix has it now, unknown ids are ignored, and both are counted
  in a note (`docs/ARRANGEMENT_PLAYBACK.md`, ADR-030).
- ~~**The timeline inspector doesn't show `initial` yet.**~~ **Done** on `night12/parking`:
  with nothing selected, the take view's inspector shows "At Record": tempo and swing, the
  scene, the fill, the repeat division and the loop. (Lacey)
- **Two Panic checks fail now and then, only in the full suite.** "repeat: Panic stops the
  transport" (Night 11) and "mixing: Panic abandons the mix and the pads come back" (Night 11B,
  base gates on 13752e0). Not reproduced in 48 load runs or 4 standalone `verify:ui` runs;
  no host race found in the code. Both checks now print the transport, pads and the worklet
  port's traffic when they fail, so the next failure names the cause. (Tara)


## Night 12 — Panic and stale telemetry (11-28-2026)

- **Fixed: a telemetry frame from before Panic could say "playing" after it.** The worklet
  posts telemetry from its render loop; one posted just before it handled Panic is read
  on the page just after the host applied Panic, and set the transport back to playing.
  The next frame corrected it about 33 ms later, unless the audio thread stalled. Forced
  in a test (hold the last frame before Panic, drop every later one, deliver it after
  Panic), `data-playing` stayed `yes`. Transport commands (Play, Stop, Panic, Cue, a
  mix) now carry a serial that the worklet echoes in telemetry `[15]`, and the host drops
  a frame older than its newest transport command. verify-ui "stale telemetry" pins it.
- **Is that what failed in the suite?** It fits: both checks wait for `data-playing` to
  read `no`, and only the full suite is loaded enough to stall. But it needs the render
  thread to stall for the check's whole wait (5 s, 8 s) with the context still
  `running`, and no run has shown that stall. (A suspended context can't cause it: the
  host reads playing as `t.playing && engine.running`.) The port trail in the mixing
  check now shows, on the next failure, whether frames stopped arriving after Panic. If
  they did not, look elsewhere. (Tara)
- **A stalled audio thread says nothing to the user.** `onstatechange` reports a context
  that leaves `running`, but a render thread that stops calling `process` while the
  context still reads `running` shows nothing: the meters freeze and the playhead stops
  with no message. A host watchdog (no telemetry for, say, 1 s while playing) could say
  "Audio has stalled". ~~Not built.~~ **Built** on `night12/parking`: 1.5 s with no
  telemetry while playing, context `running`, tab visible. An alert with no button, said
  and not acted on (the transport is left alone); the next frame clears it. verify-ui
  "stall". Chris: the 1.5 s and the wording are yours to change. (Chris, Felix)

## Found in Night 12 (11-28-2026)

- ~~**An arrangement's length can't be changed.**~~ **Done** on `night12/parking`:
  `setLength(bars)`, refused under `minLength()`; with nothing selected the inspector has
  a Length field (- and + by 4 bars, or typed). (Lacey, recording agent)
- ~~**Clicking a conflict selects only its first event.**~~ **Done** on `night12/parking`:
  the selection is a list. Shift or Ctrl/⌘ click adds or takes out, a conflict selects all
  its events, and Delete and the arrows act on them together (by the coarsest grid among
  them). Drag still moves one event. (Lacey)
- **One commit message isn't conventional:** `58b725d wip(ui): ...` sits under a merge on
  `night12/run`. Left as is rather than rewriting history under a merge. (Lacey)
- **The MCP resync for `contracts/arrangement.json` is deferred.** No engine file changed,
  and the MCP doesn't read arrangements; resync when PR #15 merges. (main session)
- **`docs/ARRANGEMENT.md` hasn't had a chris-voice pass.** It is a developer contract, like
  PERFORMANCE_EVENTS.md. Left as is on the parking lot pass: chris-voice is for prose a
  stranger reads (README, changelog), and neither contract has had one. (recording agent)

## Found in the Night 12 parking lot pass (11-28-2026)

- **Dragging a group moves one event.** Delete and the arrows act on the whole selection;
  a drag moves the one under the pointer and selects only it. Group drag needs a ghost per
  event. (Lacey)
- **No range select.** Shift click adds one event, not everything between. (Lacey)
- **The stall alert can show during the stale-telemetry check.** That check drops frames
  for over a second on purpose; the alert comes and goes with them. Harmless, and the
  check doesn't read it. (Tara)

## Found in Night 13B — arrangement playback (11-30-2026)

- **WAV export of an arrangement is deferred to Night 14.** Playback came first, as the
  brief asked. The plan, Chris's mockup and the memory cap are in `docs/NIGHT14_SPEC.md`.
  (Night 14)
- ~~**A scene's pattern lanes don't play in an arrangement.**~~ Fixed 12-09-2026 (Night 17):
  each landing cue gets its own copy at Play (ADR-030 addendum).
- **An arrangement names slots, not mixes.** It plays this session's slots as they are
  now, so the same file can sound different in another session or headless (ADR-030's
  pre-mortem). A Night 15 headless render must say whose slots it used. (Dara, Night 15)
- **The performer can still play over an arrangement.** Pads, fills and effects aren't
  locked; a press takes the one request slot (latest wins), and an arrangement request
  the engine then refuses (a fill already queued) is skipped without a word on screen.
  Decide whether to lock, warn, or keep it. (Chris)
- **Recording while an arrangement plays is untested.** The take would record the
  arrangement's own requests (ids from `0xA0000000`). Unknown whether the take timeline
  and `fromTake` read them well. (Tara)
- **Starting from a bar other than 1, and following the playhead while editing.** Play
  always starts at bar 1; the lanes don't scroll to the playhead. (Lacey)
- **A mix during an arrangement** ends it (reason 6) in the engine tests, but no browser
  check covers the host side. (Tara)
- **`renderProject` holds the whole WAV in memory.** Fine at its 10-minute cap; the
  arrangement export must stream instead (Night 14 spec). (Night 14)


## Found on Mobile Night 1 (12-02-2026)

Mobile items now live in [docs/mobile/MOBILE_PARKING_LOT.md](docs/mobile/MOBILE_PARKING_LOT.md);
the open ones below are carried there.

The "Planned: NativePHP mobile app" section above is partly answered: the Android
WebView serves the app from `http://127.0.0.1`, a secure context, so `AudioWorklet`
exists there; the old app id and `floor-desktop/` were already gone. Device audio,
interruptions, locking and touch remain open until the Pixel 5 run.

- ~~**`.wasm` 404s in the Android shell.**~~ Fixed in `mobile/` (`WasmAssetController`).
  NativePHP Mobile 4.9 serves only `.js .css .png .jpg .jpeg .gif .svg .woff .woff2 .ttf
  .eot .ico .json .map` from `public/`; everything else goes to PHP. Worth reporting
  upstream: `.wasm` (and `.mjs`) belong on that list.
- ~~**The phone would get the desktop file-bridge token.**~~ Fixed in
  `resources/views/app.blade.php`: NativePHP Mobile also sets `nativephp-internal.running`.
- **NativePHP picks the phone's PHP from the host PHP.** Without `mobile/nativephp.lock`
  it installs the host's version; with it, `native:run` on a different host PHP offers
  to (and non-interactively does) re-install the host's version and rewrite the lock.
  Build with PHP 8.4, and watch `git diff mobile/nativephp.lock`.
- **iOS loads from `php://127.0.0.1`,** a `WKURLSchemeHandler` scheme. Whether WebKit
  counts it as a secure context (and so exposes `AudioWorklet`) is unverified. First
  iOS check: `isSecureContext` on `/diagnostics`.
- **The bar counter overlaps its neighbour at 393 px** (Pixel 5 width): "02/16" sits
  over the round control beside the song-part buttons. Mobile Night 2 layout.
- **NativePHP's iOS icon wants 1024 px;** `public/icon.png` is 512 px.
- **NativePHP needs `rsync` on the build machine** (it copies the app bundle with it).
- **Two root PHPUnit tests fail on PHP 8.3** (`TrackApiTest`: the static export
  matches the API, the beat fills). The library in `public/library` was exported under
  PHP 8.4, whose `round()` differs at a few velocities (0.25 against 0.24). Both pass on
  8.4. Another reason the build environment says PHP ≥ 8.4.1.
- **`ProjectFilesTest::test_failed_write_keeps_previous_bytes` fails as root.** It makes
  a file unwritable with permissions, which uid 0 ignores. Passes as a normal user;
  CI containers that run as root will see it.

## Found on Mobile Night 2 (12-03-2026)

- **`verify-projects.mjs` stops at its library-changed import (line 272).** The check
  imports a project file whose source hash was changed and waits for the "track has
  changed in the library" warning. Nothing happens: no warning, no error, and the
  status still reads "Opened Recovery café", so `open()` returned early or never ran.
  Everything before it passes (save, Save As, reopen, recovery, rows newest first). The
  pre-Night-2 build (`2bc3aa1`) stops at the same line, so it predates the phone work.
  The script had never launched in the cloud container before tonight: it now honours
  `PLAYWRIGHT_CHROMIUM` like verify-ui, -editor and -audio. First suspect: `blocked`
  (the Humanize preview earlier in the script) after the reload.

## Found 12-05-2026 (hosting)

- **Accounts before writable presets online (ADR-034).** A web host keeps presets
  read-only (`BCKGRND_PRESETS_WRITABLE=false`) because one presets folder would be
  shared by every visitor. Saving presets online needs accounts first.
- **The Docker image hasn't been built yet.** Docker isn't running on this machine, so
  the `Dockerfile` is untested. Build and run it once Docker runs (docs/HOSTING.md,
  "Try it locally"), before any Render deploy.
- **Laravel Cloud needs a prebuilt wasm.** It deploys from Git and its build image has
  no Rust, so the engine would have to be built elsewhere and shipped in. Revisit with
  accounts.

## Found porting Night 14 onto main (Mobile Night 3, 12-03-2026)

- **PR #19 and PR #17 are superseded.** Their Night 13 (`arrangement.rs`) lost to the
  merged PR #18 (`arrange.rs`); Night 14's export is now on `claude/clever-franklin-9sjuqd`
  against main's player (ADR-033). Recommend closing both once that merges. PR #19's
  Night 10–12 work already reached main through #12–#16. (process)
- **The step clock rounds every step up to a whole sample** (carried from PR #19's
  Night 14B notes). `Transport::tick` doesn't carry the fraction, so songs run about
  0.01–0.03 % slow: the 8-bar check renders 731,520 frames against 731,429 nominal at
  48 kHz. The export's length is exact (the engine's); its estimate is nominal. Carrying
  the fraction fixes the tempo but changes every render's bytes once. (engine)
- **`reset_noise` is render-only.** It resets the thread's stream; beside a live engine on
  the same thread it would shift that engine's hats. Only the export worker and Node
  renders call it. (engine)
- **The end event carries the last step's serial.** `arrangement ended` is raised on the
  end onset before the serial counts it, so its serial is step `length - 1`'s, not
  `length`'s. The render cuts on the end sample, so the WAV is right. A reader that maps
  serials to steps should know. (engine, docs)
- **Not ported from PR #19:** a live-against-offline event comparison (main's player has no
  stop end mode to run "live" in Node; the check compares compiled cues, scenes and start
  instead) and `engine-core/examples/render_hashes.rs`. (QA)
- **A real waveform after the render.** Nothing is drawn because nothing is rendered
  before Render; peaks could come back with the result. (UI)
- **The desktop sends the whole WAV to PHP.** `nativeAction('export', buffer)` holds the
  file in memory twice; the 30-minute cap bounds it (~346 MB). (desktop)

## Found on Mobile Night 4: integration and hardware prep (12-05-2026)

- **Close PR #17 and PR #19 as superseded** once this branch's PR merges. Checked file by
  file tonight: everything they change outside their own Night 13 player
  (`arrangement.rs`) is either on main (#12–#16) or ported (Night 14, ADR-033). (process)
- **PR #17's player had features main's doesn't:** loop playback, end modes, the
  working lanes during playback, and live scene/fill/Rise commands refused (reason 12)
  while arranging. Main plays scenes without their lanes (ADR-030). Worth a decision
  before arrangement editing grows; none is merge debt. (engine, arrangement)
- **The MCP vendors PR #19's engine.** `bckgrnd-msc-mcp` main `5c2aded` stamps app
  commit `860011d`. Contracts are identical and project renders match (48/48 WAVs
  byte-identical), but its arrangement API is PR #19's (`arrangement_active`, `_lanes`,
  `_pass`, `_position`, `_set_loop`, `_stop`), not main's (`arrangement_playing`,
  `_step`). The MCP calls none of them yet. **Resync it from this branch's merge commit
  before Night 15's arrangement tools** (`pnpm run resync <app> --expect-commit <sha>`).
  (MCP)
- ~~**`verify-projects.mjs` stops at line 272**~~ (Mobile Night 2) didn't reproduce: the
  whole script passed in tonight's desktop suite. No cause was found, so it isn't called
  fixed; if it comes back, start with Night 2's suspect (`blocked` after the reload).
  (QA)
- ~~**Root-UID `ProjectFilesTest` case**~~ Its premise (a 0500 folder can't be written)
  is false for root. It now probes the folder and skips with the reason when it can
  still write it, and passes as a normal user. CI that runs as root no longer covers
  the failed-write path: run the suite as a normal user somewhere. (QA)
- **The rise knob check raced under load.** It read the cutoff before the store had the
  user's turn (0.500 then 0.800). Fixed in the test: it waits for the turn, and now
  also asserts the value is the user's. (QA)
- **The events toggle's spot in the phone bar is fragile.** It's out of flow, "under the
  Record dot", and two things drew under it (the bar count, then the part chips at
  320 px). It's fixed by moving them; giving the toggle a grid cell would stop the next
  one. (UI)
- ~~**Engine wasm bytes depend on the toolchain.**~~ *Fixed by Night 18 (`d6bcbd3`, in the
  Night 19 candidate): `rust-toolchain.toml` pins Rust 1.98.1, `build-engine.mjs` refuses
  any wasm-opt but 132 and wasm-pack but 0.15.0, maps Cargo's home, and prints the hash.*
  Night 3's `7e2d6780…` and tonight's
  `5764e4de…` come from the same source with different rustc and wasm-opt. Pin the
  toolchain (rust-toolchain.toml, a wasm-opt version) if release builds should be
  byte-reproducible. Renders are already identical. (build)

## Architecture: one shared app in thin NativePHP shells (12-06-2026)

- **ADR-035 (accepted 12-07; was 034 on PR #22): no separate Android or iOS apps.** Platform code only for files,
  sharing, the audio lifecycle and packaging, behind shared adapters. `AGENTS.md`
  (imported by `CLAUDE.md`) carries the rules for every session.
  (process)
- **Two phone layouts** (the phone app's workspaces against the browser's phone views):
  the one duplication the audit found. Converge on Night 17
  (`docs/mobile/MOBILE_PARKING_LOT.md`). (UI, architecture)
- **`isDesktop()` in `frontend/lib/projects.ts`** (4 call sites) belongs behind
  `ProjectStore`. (Night 17)

## Found on Night 15B: MCP arrangements and release lockdown (12-07-2026)

- **Docker image not built here.** `apt-get` inside the build can't reach
  `deb.debian.org` through the cloud container's proxy, and `composer install` would hit
  the GitHub 403 below. Build it on a normal network before Night 19 and record the image
  digest. (release)
- **Composer can't download from GitHub in the cloud container** (403 on
  `api.github.com` and `codeload.github.com`, also with both allowlisted). Blocks
  PHPUnit, `verify:desktop` and the hosting endpoint checks there. Run them on the
  laptop for this branch before merging. (QA, environment)
- ~~**Toolchain drift.**~~ *Fixed with the pins above (Night 18).* Tonight's engine was built with rustc 1.97.0 and wasm-pack 0.15.1;
  the Dockerfile pins 1.98.1 and 0.15.0. Renders are identical; the wasm bytes may not
  be. Same item as "Engine wasm bytes depend on the toolchain" above. (build)
- **Two save paths** (`<a download>` in the browser, the desktop bridge in
  `projects.ts`): one `FileSaver`/`ProjectStore` adapter on Night 17. (architecture)
- **`nativephp/mobile-ui` is compiled into the phone app but unused.** A removal
  candidate; check with an APK build (Night 17). (architecture)
- **The step clock rounds up**, so music runs about 0.01–0.03 % past
  `bars × 16 × 15 / BPM` (a 5-minute bed is 20 ms long). Exact to the sample per step,
  identical everywhere; documented in the MCP tool docs. Only matters if a brief ever
  needs frame-exact nominal length. (audio)
- **PRs #17, #19 and MCP #4 are superseded** by PR #22 and tonight's resync. Close them.
  (process)
- **An interactive MCP client** (Claude Code or Codex) hasn't run the arrangement tools;
  the packed stdio smoke test has. (QA)

## Found on Night 16: chord editing and melodic controls (12-08-2026)

- **Bridge guard fails open (CodeRabbit, Critical, on PR #24).** *Fixed on Night 17
  (`84a457e`, `340a353`) with regression tests and an independent review; see below.*
  `mobile/app/Http/Middleware/GuardNativeBridge.php:67`: `isBridgeCall` fails open when
  the HTTP method override is malformed, which reopens the bridge the guard exists to
  close. Fix before PR #24 merges. Not touched tonight because it's PR #24's code.
  (security, mobile)
- **Scenes capture lanes in the chords they were captured in.** Change the chords, recall
  a scene captured before, and its lanes play in the old harmony. Options: move a scene's
  lanes with the harmony when it's recalled, or warn on a mismatch. Needs listening first.
  (music, ADR-036)
- **A hand-edited file can hold lanes that disagree with its `harmony`.** The app takes the
  lanes as the truth and the chord editor as the label. A mismatch indicator would need
  the harmony each lane revision records (already in its origin). (music)
- **`harmony: []` is refused by both readers with different messages.** TS says "expected
  an object"; PHP decodes `[]` and `{}` alike and says "must have exactly key, scale, bars
  and chords". Both refuse, so it's cosmetic, and no fixture covers it. (contract)
- **The PHP variation catalog is still rhythm-only.** Melody is a shared-runtime generator
  (`frontend/lib/melody.ts`). If the static catalog should ever offer melodic variations,
  they'd come from the runtime, not a second PHP implementation. (music, architecture)
- **Lane locks don't stop a chord change.** That's deliberate (a locked bass in the old key
  would clash), and the editor's hint says every note lane follows. If users expect a
  lock to freeze pitches, a "keep this lane out of chord changes" option is the smaller
  change. (UX)
- **No listening pass on the harmony rule.** The anticipation and held-note rules come
  from reading the tracks' notes, not from listening. Listen to a few tracks in their four
  presets before release. (music, QA)
- **PRs #17 and #19 are superseded** (verified tonight: every feature is in PR #24, built
  on main's player). Close them. (process)
- **This container's PHP is 8.3.** `pnpm run build:static` regenerates
  `public/library/basement.json` with the 8.3 rounding (`hat` 0.24 → 0.25), which then
  fails `check:dist` ("desktop and web share the track library"). Tonight's gates ran the
  PHP steps on 8.4.28 through Docker. The PHP 8.4 export is byte-identical to the
  committed library. (environment)
- ~~**`verify-ui`'s "a knob turned during the rise stays where the user put it" is
  load-sensitive.**~~ *Fixed on Night 20 (`9111596`): an app bug, reproduced deterministically
  by holding the worklet's Rise bases (`verify-ui-rise` "rise late telemetry"), fixed by
  recording knob writes during a Rise; the test's wait fails loudly now. NIGHT20_SPEC D.* It read 0.500 instead of 0.800 once, while MCP parity renders ran on the
  same machine, and passed twice when rerun alone. Its wait for the store
  (`tools/verify-ui.mjs`, the `.catch(() => {})` after `fill('800')`) swallows a timeout, so
  a slow machine reads the knob too early. Make that wait fail loudly, or wait on the
  rendered knob. (QA)
  *Night 19: failed again (0.500 vs 0.800) on a run with nothing heavy beside it, then
  passed 1,156/1,156 on the clean rerun. It may be the app, not only the test:
  `followBuild` (`frontend/lib/instrument.ts`) only counts a knob as the user's once React
  has rendered the previous base snapshot (`renders.current > state.shownAt`). A turn that
  lands before that render is overwritten by the next base, so the store shows the old
  value until the engine's own base carries the user's. The end value is right. Fix the
  follower (remember the user's last write directly) and make the test's wait fail loudly.
  Not touched on a freeze night.* (UI, QA)

## Found on Night 17: integration, security and release consolidation (12-09-2026)

- **`/_native/api/events` accepts unsigned events unless `NATIVEPHP_EVENTS_SIGNED=1`.**
  Found by the independent review of the bridge guard. A page script could post a forged
  device event. The app registers no listeners for them today, so nothing acts on one.
  Set the flag in the phone build and check `mobile-shell.js` still gets its events, on
  the Pixel 5. (security, mobile)
- **An old binaryen builds an engine that doesn't load.** *Fixed on Night 17
  (`14a6640`): the hosting image had shipped one.* binaryen 108 (Ubuntu 24.04, Debian
  bookworm) turns wasm-bindgen 0.2.129's output into a module that fails
  `WebAssembly.Table.grow()`. The Dockerfile now takes binaryen 132 from npm, and
  `build-engine.mjs` refuses an engine that doesn't load. Still open: check the laptop's
  `wasm-opt --version` before the next Netlify `dist/`. (build)
- **The phone app's own phone layout** (`workspaces = mobileShell && phone`, the
  `[data-shell="mobile"]` rules) is still a second layout. Converging is a design choice:
  it changes what phone-browser users see. Owner decision before any code. (ADR-035, UI)
- **Takes and arrangement documents still leave through `<a download>`**, not the new
  `Platform.saveFile`. They work on every shell. Move them when the installed desktop app
  can be tested in the same session. *Night 21: deferred again, for a firmer reason: the
  desktop's `export` bridge action accepts only a WAV (RIFF/WAVE header, `.wav` filter), so
  JSON needs a new bridge action with its own validation, not a frontend change.* (adapters)
- **`nativephp/mobile-ui` is still compiled into the phone build and unused.** Removing it
  needs an APK build and the WebView check before and after. (mobile, packaging)
- **The lockfile's Playwright wants a newer headless shell than this cloud image has.**
  The browser checks take `PLAYWRIGHT_CHROMIUM`; tonight they ran on
  `/opt/pw-browsers/chromium`. (environment)
- ~~**PRs to close once the owner agrees.**~~ Done 12-09-2026 with the owner's approval:
  app #28 merged (`c31627cb`; GitHub marked #24, #27 and #22 merged with it), #26 and
  #19 closed, #25 and #17 closed by the owner; MCP #6 (`d6556f28`) and #7 (`db3e33ac`)
  merged, MCP #4 closed. (process)
- ~~**Mixer faders are 35 px wide on phones**~~ *Corrected and fixed on Night 21 (`51c1035`):*
  the finger's grab area (`.vfader-body`, which owns the pointer handlers) was already
  44.8 px × 170 px; the 35 px was the invisible range input's box, the target of a screen
  reader's touch exploration. It now spans the grab area. verify-ui checks both on a
  phone. (UI, mobile)
- **CodeRabbit's three Major findings on MCP #6**, merged without a fix (none critical; two
  are in the shared runtime the MCP vendors, so the fix belongs in the app, then a resync):
  - ~~Arrangement playback applies a scene slot's mix vector but not its custom lane
    patterns.~~ Fixed 12-09-2026 in the app's shared player and engine (ADR-030
    addendum), then resynced to the MCP. (music, runtime)
  - ~~Duplicating in a very long arrangement revalidates every pair for each candidate
    position.~~ Fixed 12-09-2026: each place is an indexed check (`clashTester`), O(log n);
    1,024 bars of eight-step repeats now take 66 ms where 256 bars took 7.8 s. (performance)
  - ~~`skills/background-music/SKILL.md:180` (MCP)~~ Fixed 12-09-2026 on the MCP release
    branch: the skill says to validate and render with the same `project_path`, and to
    report `slots_from`. Render with the same `project_path` the
    arrangement was created with, or it renders against the factory scenes. (MCP docs)
- ~~**MCP #6's CI**~~ *Fixed: the measured-grid test has a 30 s timeout (MCP `0fb7162`),
  and MCP `main`'s CI has passed on every merge since.* It failed once on a timeout (`test/beats.test.ts` took 6.3 s against
  vitest's 5 s default on Node 22); #7, which contains it, passed on Node 22 and 24, and
  all 105 tests pass locally. After the merges, MCP `main`'s CI failed the same way on
  `db3e33ac` (5,009 ms, Node 24; Node 22 cancelled) while `d6556f28` passed. It needs a
  re-run, and that test needs an explicit timeout so `main` stops flaking. (QA, MCP)

## Found on Night 19: the 1.0 release candidate (12-09-2026)

- **Post-release backlog (the brief's cut line):** dynamics (Night 17B never started:
  external voice ducking, multiband compression), automation, additional instruments,
  advanced mastering, nonessential platform work. (roadmap)
- ~~**The desktop package shipped `mobile/` and repo-only files.**~~ *Fixed (`08329d3`):
  `cleanup_exclude_files` lists `mobile`, `AGENTS.md`, `CLAUDE.md`, `Dockerfile`, `docker`,
  `render.yaml`, `eslint.config.js`.* On a laptop `mobile/` also holds its `vendor/` and the
  Android build tree. (packaging)
- **The build manifest hashes `public/library/variations/` when it's there.** That folder is
  generated by `build:static`, so `pnpm run build` alone and `build:netlify` give different
  build ids for the same commit. The desktop and web builds only match when the static
  catalog was generated before `pnpm run build`; `build:netlify` runs `build` first, so on
  a clean checkout run `pnpm run build` once more after it. Document it, or have
  `build-manifest.mjs` leave the static catalog to the web manifest. (build)
- **Upstream test fixtures ship in the desktop package** (`vendor/symfony/*/Tests/_data/*.key`,
  `vendor/league/flysystem/test_files`). Not secrets, but `'*/tests'` is lowercase and
  misses `Tests`. Add `'*/Tests'` and `'*/test_files'`, then re-audit the package. (packaging)
  *Night 20: `'*/test_files'` added (`7310383`, with `DesktopPackageExclusionsTest`).
  `'*/Tests'` is still open: it needs its own test that nothing a vendor loads at run time
  lives under a `Tests` folder.*
- **No listening pass, no OS-menu or apt install, no phone** for 1.0.0-rc.1. The release
  checklist's Night 19 list. (QA, hardware) *Night 20: still open for rc.2, now as
  [docs/releases/1.0-hands-on.md](docs/releases/1.0-hands-on.md). The `.deb` went through apt
  in a container only.*
- **The native build recipe for a cloud session** (PHP 8.4 + Node 24 + pnpm + zip +
  Composer + fpm's deps, a `--no-dev` vendor, a separate worktree) lives only in the Night
  19 scratch notes. Worth a `docs/` page if cloud builds become routine. (build)
- **Old branches with unmerged commits** (`ccr-19b2d875-gdlrlf`, `claude/cool-pascal-bl8imi`,
  `claude/tender-sagan-stmwjt`, MCP `night10/mcp-v5`, `claude/modest-planck-s94dej` once
  merged): superseded; the owner may delete them. (process)

## Found on Night 20: release candidate acceptance (12-10-2026)

- ~~**A 263 MB pnpm store shipped in the desktop package.**~~ *Fixed in `7310383`:* rc.1's tar
  and `.deb` carried `resources/build/app/.pnpm-store` (pnpm keeps its store inside the
  project when the project is on another filesystem than the home folder, as in the build
  container). Night 19's audit listed the folder without hidden entries. Audit with
  `ls -a` from now on. (packaging)
- ~~**The `.deb` files the app under Utility; the tar installer under Audio/Music.**~~ *Fixed
  on Night 21 (`1f6f614`, rc.4):* `prepare-native` sets electron-builder's `linux.category`
  to `AudioVideo;Audio;Music;`, the installer's entry. (packaging)
- **The `.deb` sandbox on Ubuntu 24.04+ is unverified.** The postinst installs an AppArmor
  profile and sets `chrome-sandbox` SUID only without user namespaces. In the container it
  ran with namespaces. Check it on a real 24.04 desktop (hands-on list B). (packaging, hardware)
- **This session's PHP 8.4 wrapper didn't pass environment variables into Docker**, so the
  phone WebView check's save landed in `mobile/storage` (38/39). Passing
  `LARAVEL_STORAGE_PATH` fixed it (55/55). Any Docker wrapper for PHP has to pass the
  variables the tools set. (environment)
- **Electron's downloader crashed inside the native build** (an internal Node assertion
  through the session proxy) on the first try for rc.2 and again for rc.3; each retry built.
  It recurs: pre-seed the Electron cache in the build image. (build)
- ~~**A knob turned right after Panic during a Rise was overwritten.**~~ *Fixed in
  `94b9353` (rc.3):* rc.2's Rise fix stopped recording writes once Panic cancelled the
  request, while the Rise's last base was still on its way. Found by CodeRabbit on PR #33;
  regression "rise panic late write". (app)
- **A worktree build without `build:static` gets another build id** (no variation catalog),
  and a native package built from it would ship without the catalog. The rc.3 chain did this
  once; caught by comparing build ids before any check. The rebuild recipe in
  `docs/releases/1.0-hands-on.md` (and `build:netlify` then `build`) is the one to use. (build)
- **PR #32 and MCP #11 merged without CodeRabbit re-reviewing their last heads** (its
  hourly limit). The changes were local-suite and CI green; tonight's PRs get a normal
  review. (process)

## Found on Night 21: deck controls and rc.4 (12-13-2026)

- **The cloud image's own `wasm-opt` is binaryen 108**, which `build-engine` refuses (it
  emits an engine that doesn't load). Builds here take binaryen 132 from npm on `PATH`. The
  guard worked as designed; noted so nobody "fixes" it by setting
  `BCKGRND_UNPINNED_TOOLCHAIN`. (environment)
- **`build:static` without PHP 8.4 rewrites `public/library/basement.json`.** A first
  pre-check build here ran the static export on the image's PHP 8.3.6 (Docker, which runs
  PHP 8.4, wasn't up yet) and changed one rounded value: the known 8.3 difference. The file
  was restored and the candidate built on PHP 8.4.28; `build-static` could refuse PHP < 8.4
  the way `build-engine` refuses an old binaryen. (build)
- **The browser's phone mixer is still two rows of four vertical faders; the phone app's is
  `StemRow` rows.** Converging them is the owner decision from Night 17 (it changes what
  phone-browser users see). The touch targets are fine either way now. (UI, mobile)
- **On a phone, Echo sits alone on its row above Loop** (Loop's five lengths need a full
  row at three columns). Two cells stay empty, as on the Bend row. Worth a look on a real
  phone before 1.0's layout is frozen. (UI)

## Found on Night 23: mix bus compressor, 1.1 (12-16-2026)

- **Preset makeup is 0 dB, so every preset makes the mix quieter** (Warehouse: Gentle Glue
  −3.8 dB RMS, Punch −4.7, Parallel −2.4, Podcast Bed −5.4). Set makeup per preset after
  level-matched listening on real speakers; changing the contract's presets changes no saved
  project (values are stored). (sound)
- **A 1.0 project saved in 1.1 becomes version 6**, which 1.0 refuses by name, even with the
  compressor off. Same trade as v4 and v5; worth a line in the 1.1 release notes for people
  sharing files with 1.0 users. (release)
- **The MCP has no input for the compressor.** It renders a project's `dynamics` exactly,
  but its own mix and voice tools can't set one. A deliberate gap; an input would be a new
  tool decision. (MCP)
- **Sidechain / ducking to a voice** is not implemented in the app. Podcast Bed says so.
  (sound, UI)
- **The knob's arrow-key step now walks to the next value a mapping can hold.** It fixes
  Makeup and Knee (they never moved) and Shift-fine steps held at a snap point (Balance at
  centre, Width at 100 %). Every other knob steps exactly as before (`verify-ui` 1,226
  passed). (UI)
- **Knob Reset was 20 px with a mouse.** It now has a 24 px hit area everywhere (invisible
  `::before`), the WCAG 2.2 minimum the 1.1 plan asks for. Its look is unchanged. (UI)
- **The repository's Playwright pins a newer headless shell than the cloud image ships.**
  The checks ran with `PLAYWRIGHT_CHROMIUM=/opt/pw-browsers/chromium`; the suite already
  honours it. (environment)

## Found on Night 24: kick sidechain, 1.1 (12-22-2026)

- **The sidechain presets have not been listened to.** They are the plan's values with a
  measured threshold. On four-to-the-floor tracks Deep Pump doesn't fully recover between kicks
  (median 1.5–3 dB down; Warehouse at times about 7.5). If that sounds held down rather than pumping,
  shorten its release first. (sound)
- **1.1 has moved the project format twice before release** (v6, v7). The owner can fold
  both into v6 while no 1.1 file matters; after release it's too late. (release)
- **The built-in pump has no control** and adds to the sidechain. A listener who wants only the
  sidechain can't turn the pump off without changing 1.0's voicing rules. (sound)
- **During a Beat Repeat the meters show the music underneath**, not the loop you hear. In the
  guide; a meter on the captured loop would need its own capture. (UI)
- **The MCP has no input for the sidechain**, as for the compressor. (MCP)
- **`acid`, `kettle` and `warehouse`** are good tracks for the listening pass: fast, sparse and
  long-tailed kicks. (sound)

## Found on Night 25: loudness, 1.1 (12-22-2026)

- **Narration mastering can move the gain without being asked to.** `final_lufs` asks ffmpeg for
  one linear gain; past the peak ceiling ffmpeg switches to a moving gain and a limiter. It is
  reported now (`mastering_mode`). Keep it, or stop at one gain as the app does? (MCP, owner)
- **Most stock tracks stop short of −14 LUFS** with one gain, by up to about 2.4 LU. A true-peak
  limiter would get them there and would need listening. (sound, owner)
- **The narration mix's last limiter holds sample peaks, not true peaks.** A −9 LUFS voice target
  reached −0.4 dBTP. The rc.2 note about a default ceiling still stands. (MCP)
- **A short narration reads below its target** because of the quiet music around it: 8 s aimed at
  −16 reads −17.4. The voice is on target. Documented, not changed. (MCP)
- **The meter's cost on a phone is unmeasured.** Here it is 16 µs of each 2,667 µs block. (performance)

## Found on Night 26: arrangement automation, 1.1 (12-22-2026)

- **A sweep moves in sixteenths**, smoothed by the engine. A fast one on a resonant filter needs
  listening. (sound)
- **No fade-out of the whole mix.** The master level isn't in the engine's scene values, so a sweep
  can't reach it. (feature)
- **Only straight lines.** Curves can come if ears ask for them. (feature)
- **Low, Mid and High let go together** when one is moved by hand: they share one setter. (behavior)
- **A knob can flicker for up to 30 ms** when a scene lands during its sweep. The sound doesn't. (UI)
- **`create_arrangement` doesn't write sweeps**, so its files still open in 1.0. (MCP, owner)

## Found on Night 27: stem export, 1.1 (12-22-2026)

- **The ducking stays in the stems.** Mute the kick's file and the bass still dips for it. Dry stems,
  before the master chain, could be a second choice. (feature, owner)
- **A long set needs room.** Ten minutes is up to 1.6 GB, twice that on the desktop while it saves.
  Whether a phone's WebView can hold its largest set is untested. (hardware)
- **No tempo or bar markers in the files**, and the mix isn't in the ZIP. (feature)
- **The lowest filters round in 32-bit floats**, which is all that keeps the sum from being exact.
  (sound, no action)
- **A new stage in the master chain must be modelled in `stems.rs`** too; the null tests catch it if
  it isn't. (engine)

## Found on Night 28: 1.1 brought together (12-24-2026)

- **Every compressor preset is quieter than Off**, by 2 to 5 LU, so a quick on/off comparison flatters
  Off. Makeup gain would change every project that uses them. (sound, owner)
- **Deep Pump holds the bass down between kicks** on fast tracks: about −3 dB on Ravetape, Acid Line,
  Tunnel and Warehouse. Listen before changing the release. (sound, owner)
- Fixed 12-31-2026: ten minutes of stems took about 2 GB of browser memory. It waits on disk now
  ([STEM_EXPORT_MEMORY.md](docs/STEM_EXPORT_MEMORY.md)). A phone still has to be tried. (hardware)
- **A long arrangement's single WAV still waits in memory**, about 12 MB a minute. The same storage
  would do; it was left alone. (export)
- **`native:build` ends with an electron-builder error and still exits 0**: it writes auto-update info,
  which is off here. Both Linux files are finished by then. Read its log, not its exit code. (packaging)
- **Two copies started in the same second can pick the same PHP port**, and one stays closed. Seen only
  with two users in a test. (desktop)
- Fixed on Night 29: the first kick of an export, the empty link type in the `.deb`, the hosting
  image's build id, the MCP's leftover folder and its test timeouts.

## Found on Night 29: the open items (12-30-2026)

- **A new engine's first kick isn't quite a long-idle one's**, by up to 0.03 of full scale, with
  every effect off. The built-in glue starts at −120 dB and silence settles it at −180. It is 1.0's
  sound, and changing it changes every export. (sound, no action)
- **A fade never quite arrives.** In 32-bit numbers a glide to −30 dB stops about 0.001 dB short.
  Fades to zero do arrive, so Off is exact. Inaudible. (engine, no action)
- **The MCP carries the variation catalog without using or checking it.** `sync-engine` copies the
  whole library folder, and the manifest no longer lists that part. Leave it out at a later sync.
  (tools)

## Found on Night 29: the mix matrix, 1.1 (12-30-2026)

- **The matrix cells were chosen on paper.** Each is a valid setting; none was picked by ear. (sound, owner)
- **On phones the matrix view scrolls in its sheet**, by 20 px at 390×844 and 84 px at 360×780. Smaller
  cells would fit but miss 44 px. (UI)
- **An Echo matrix** needs a 1/2 time in the contract, or a grid of the times that exist, and a rule for
  Echo being off. (feature, owner)
- **A preset's one-line note is hidden in the matrix view**, where the exact values stand instead. It is
  back under Knobs. (UI)

## Found on Night 31: small bugs (12-30-2026)

- Fixed: the top bar past the right edge at 1180–1439 px (touch, or any take), `build:static` on PHP 8.3,
  the 12-minute interface check, and PHP servers left behind by the test suite.
- **At 900 px on a touch screen with a take, the track name is cut short.** The same squeeze as on the
  phone. (layout)

## Found on Night 35: the review of 1.1 (12-31-2026)

- **Choosing another track in the middle of a sweep can leave an effect knob one sixteenth-note behind the
  sound.** The next touch corrects it. (UI, small)
- **Three small bugs fixed in 1.1 are still in 1.0.0**: a false "no recovery copy" warning after opening a revision
  with the same music as the unsaved work; a name cut through an emoji at 80 characters, which the desktop refuses
  to save; and on the phone, a long name in wide characters losing its `.wav`. (1.0, owner)
