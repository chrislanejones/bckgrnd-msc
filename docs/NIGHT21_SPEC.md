# Night 21: deck controls, mixer refinement and release acceptance

Night of 12-13-2026. Timebox 2–3 hours. **Result: `1.0.0-rc.4`, not 1.0.** One layout change
(Echo moves to the Loop row), one accessibility fix (the phone fader's touch box) and one
packaging fix (the `.deb`'s menu category). Every software gate passes on the rc.4 commit.
The hands-on gates (a real Linux desktop, listening, a phone) could not run: no computer or
phone was attached to this session. **Not run**, not passed. Nothing published, deployed,
tagged or merged tonight.

| | |
|---|---|
| Candidate (app) | `15c173ff46b6` on `claude/intelligent-babbage-3cl0xt` (from `main` `dad30f1` + three commits) |
| Candidate (MCP) | `bckgrnd-msc-mcp` `1.0.0-rc.3` (`487c846`, tag `v1.0.0-rc.3`), **unchanged**: its 150 vendored files are byte-identical to rc.4's (engine, contracts, shared runtime, library, fixtures). Only the frontend changed, which the MCP doesn't carry. See E |
| Build id (web and desktop) | ``e9de15620955e4d698aa22ed1acd841e47ecf1500f4283c82d35a4cefa5a506b` (reproduced in a fresh worktree at the commit)` |
| Engine | `9fa823f332f46033ae9bc8cb6c424391a936a4ed46ef36b09bcc5104cff6bec6` (unchanged since rc.1; rebuilt from source tonight, same bytes) |
| Project / snapshot | v5 / v1, `project-renderer-1` (unchanged) |
| Release notes | [releases/1.0.0-rc.4.md](releases/1.0.0-rc.4.md); record [releases/2026-12-13-1.0.0-rc.4.json](releases/2026-12-13-1.0.0-rc.4.json); hands-on list [releases/1.0-hands-on.md](releases/1.0-hands-on.md) |

## Preflight

| Item | Finding |
|---|---|
| Remotes | App `main` `dad30f1` (PR #33 merged), MCP `main` `2c8e564` (PR #12 merged). No open PRs. Tags `v1.0.0-rc.3` (app `8def751`, MCP `487c846`) pushed by Chris; no GitHub release objects |
| Local state | Both branches fast-forwarded to `main`; no uncommitted work |
| Dynamics | Deferred to 1.1 (unchanged). Not touched |
| ADR-036 (draft) | Unchanged since Night 20's review: implemented as written; **recommend accept**. Status left draft for Chris |
| Security | No change to the bridge, its guard or any server route. The bridge guard suites pass in the phone suite (below) |
| Hardware attached | None (`list_computer_folders` empty): no desktop, speakers or phone |
| Toolchain | Rust 1.98.1, wasm-pack 0.15.0, wasm-opt 132 (npm binaryen; the image's own 108 is refused by `build-engine`), PHP 8.4.28 (Docker `php:8.4-cli`), Node 22.23.5, pnpm 10.26.0 |

## A. Deck: Echo leads the Loop row

**Done.** `frontend/app.tsx`, `frontend/styles.css`, `frontend/ui/HoldFx.tsx` (`51c1035`).

| Row | rc.3 | rc.4 |
|---|---|---|
| Deck gestures | Cue, Brake, Backspin, Bend −, Bend + | unchanged |
| Hold FX | Echo, Filter, Repeat, division (2 columns) | Filter, Repeat, division (2 columns), **Release FX** |
| Loop | Loop 1·2·4·8·16 (4 columns), Release FX | **Echo**, Loop 1·2·4·8·16 (4 columns) |

- **One Echo pad**, moved, not duplicated: the same `PerformancePad` with the same props, so
  momentary hold, pointer capture, key release, cancel, lost capture, window blur, a hidden
  tab, Stop, Panic and a track change behave exactly as before. Loop stays latched and
  keeps its four columns (no segment got narrower). Labels, accessible names, shortcuts,
  latched/queued/held states unchanged.
- **Release FX** moved to the end of the Hold FX row, after the Repeat division. Why not leave it
  at the end of the Loop row: on a phone (three columns) Loop needs a full row, and keeping
  Echo, Loop and Release FX in one row there put Release FX either above Loop (Tab order
  and reading order disagree) or alone on a row. At the end of the Hold FX row it sits
  with the held effects it releases, past the division, away from the pads, and reading
  order equals Tab order at every width.
- Phones (container ≤ 30rem): Filter, Repeat; then the division across two columns with Release
  FX in the third; then Echo; then Loop as a full row. No control shrank: every deck
  control is ≥ 44 px on a phone.
- No DSP, scheduling, project schema or audio contract change. The engine rebuilds to the
  same bytes.

**Before/after (rc.3 `dist` vs the new build, Chromium):**

| View | Deck height | Page overflow | Controls |
|---|---|---|---|
| 1440 × 900 | 249 → 249 px | 0 → 0 | 17 → 17 |
| 1280 × 720 | 249 → 249 px | 0 → 0 | 17 → 17 |
| Phone portrait 390 × 844 | 711 → 719 px (+8: Echo's 52 px row replaces Release FX's 44 px row) | 0 → 0 | 17 → 17 |
| Phone landscape 844 × 390 | 312 → 312 px | 0 → 0 | 17 → 17 |

Screenshots were taken at each size (deck and page), not committed.

**Gesture probe, rc.3 vs rc.4** (the same 29-step script on both builds: mouse hold with
capture, sliding off, touch hold while the mouse picks a loop length, loop toggled off,
Space and Enter holds, Enter held then Tab away, lost capture, touch cancel, a hidden tab,
window blur, Release FX, Stop, Panic then Play, a track change while held): **identical
observations on every step**, no page errors.

New regression checks in `tools/verify-ui.mjs`:
- deck rows at 1440 × 900, 1280 × 720, 1024 × 768, 900 × 800, 390 × 844, 360 × 780 and 844 × 390:
  one Echo pad, in the Loop row; the Hold FX row is exactly Filter, Repeat, three divisions,
  Release FX; all five loop lengths; Echo beside the lengths (bottoms level) or right above
  them on a phone; reading order = Tab order; nothing clipped or wider than the page;
  ≥ 44 px on phones, ≥ 24 px on desktop; no page errors;
- Echo held by a finger while the mouse picks a loop length: both on; letting go of Echo
  leaves the loop latched; picking the latched length again turns it off.

## B. Mixer and quick fixes

| Item | Result |
|---|---|
| Phone fader "35 px" | **Fixed, and the record corrected.** The finger's grab area (`.vfader-body`, which owns the pointer handlers) was already 2.8rem = 44.8 px wide × 170 px at every phone width. The 35 px was the invisible range input's box (the rail column, 2.2rem), which is what a screen reader's touch exploration hits. That box now spans the whole grab area (44.8 px). Layout unchanged, page not widened. verify-ui now checks both boxes ≥ 44 px on a phone. The phone app's portrait mixer already uses `StemRow` rows; the browser's phone layout keeps its two rows of four faders (converging the two is the owner decision parked in Night 17) |
| Loop and FX alignment | Release FX, the Repeat divisions and the Loop lengths share `--button-sm-h` (32 px; 44 px on the phone tier); Echo's bottom edge is level with the loop lengths. No new panel or border |
| `.deb` menu category | **Fixed** (`1f6f614`): `prepare-native` patches NativePHP's `category: 'Utility'` to `AudioVideo;Audio;Music;` (freedesktop: AudioVideo is the required main category), the same entry `install-linux.sh` writes. Checked in the built package: the rc.4 `.deb`'s `/usr/share/applications/com.chrislanejones.bckgrndmsc.desktop` says `Categories=AudioVideo;Audio;Music;`; an apt upgrade over rc.3 here changed it from `Categories=Utility;` |
| Stretch: native Save for takes and arrangements | **Deferred.** The desktop's only export action (`NativeProjectController` `export`) accepts a WAV and nothing else (it checks the RIFF/WAVE header and offers a `.wav` filter). Saving take or arrangement JSON natively needs a new bridge action with its own validation: a new bridge permission, which the brief says to defer. Browser downloads keep working in every shell |

## C. Regression verification

On `15c173f`, clean tree, one suite at a time.

| Gate | Result |
|---|---|
| Rust | **not rerun**: `engine-core` unchanged since rc.2 (PASS: 392 passed, 1 ignored). The engine rebuilt from source is byte-identical (`9fa823f3…`) |
| PHPUnit, app / phone shell | PASS: 346 tests, 31,662 assertions, 1 skipped (root user) / phone shell 49 tests, 837 assertions |
| TypeScript | PASS (`tsc --noEmit`) |
| `verify:desktop` | PASS: 16/16 steps; ui 1,226 checks, 0 failures (the new deck, target and Echo-over-loop checks included). Lint: 0 errors, 5 `exhaustive-deps` warnings, all in files not touched tonight |
| `verify:web` | PASS: 14/14 steps (dist audit, library, audio, projects, save/reopen, export, chords) |
| Phone WebView (`mobile/tools/verify-webview.mjs`) | PASS: 55/55 (Chromium emulation, not device evidence) |
| Rise and Panic regressions | PASS: `rise late telemetry` (0.800, 0.800) and `rise panic late write` (0.600 kept, 11 messages held), plus the Rise timing checks |
| Build id | `e9de1562…` in `public/` and `dist/`, `dirty: false`, commit `15c173f`; a fresh worktree at the full commit (engine rebuilt from source) built the same id and engine |
| Hosting image | PASS: 22/22 local checks on 127.0.0.1 (health, read-only presets, bridges off, non-root, no `.env`/`APP_KEY`, engine `9fa823f3…` loads, `BCKGRND_APP_COMMIT=15c173f`); image `sha256:96359f9eb5d0a13dd365be9b891fd4772d7162c969f668af369ffbd7fb277edc`. Not pushed or deployed |
| Native packages | PASS: tar and `.deb` built on the first try. Both carry build `e9de1562…`, commit `15c173f`, `dirty: false`, engine `9fa823f3…`, the 20 variation files; no `.pnpm-store` or `test_files`; `.env` holds only `LOG_*`. `.deb` control: `1.0.0~rc.4`, amd64 |
| Tar via `install-linux.sh` (Xvfb) | PASS: `install-linux.sh` as a normal user over rc.3; `verify-native` drove the new launcher (named by the tar's sha256 `78a2bd1d…`) 3/3: once online, once with no network (`unshare -n`), once after removing and reinstalling (30 project files unchanged). Menu entry `Categories=AudioVideo;Audio;Music;`. Xvfb, not a real desktop |
| `.deb` via apt (container, Xvfb) | PASS: `apt-get install` upgraded rc.3 to `1.0.0~rc.4`; the installed manifest has build `e9de1562…`; `verify-native` on `/opt/bckgrnd-msc/bckgrnd-msc` passed; `apt remove` + install kept the projects; the installed file is the release file. Container and Xvfb, not a real desktop |
| MCP | No resync needed: all 150 vendored files byte-identical to rc.4's build (checked file by file against `SOURCE.json`), so render parity is unchanged by construction. Not rebuilt or repacked |
| Checksums | PASS: `sha256sum -c SHA256SUMS` OK for all five files |

**A gate-script slip, caught before it counted.** The first packaging pass fetched the
candidate into the build worktree by its short sha, which `git fetch` can't resolve from a
local path. The script went on and built the worktree's previous checkout (rc.3, `8def751`).
The build-id check caught it (`34f3249c…`, commit `8def751`). Packaging was stopped before
any package was written, and the pass was rerun with the full sha. This time the script
fails closed: it refuses to build unless the worktree is at the candidate, and refuses to
package unless the build id is `e9de1562…`. The hosting image wasn't affected: it is built
from `git archive 15c173f` of the main checkout, and the image's own `BCKGRND_APP_COMMIT`
check says `15c173f`.

## D. Hands-on release acceptance: **NOT RUN (blocked)**

No computer folder or phone was attached (`list_computer_folders` returned none), so nothing in
[releases/1.0-hands-on.md](releases/1.0-hands-on.md) could run: no real menu launch, no
listening, no Pixel 5. Nothing is ticked. The list is updated for rc.4: the `.deb` now
files the app under Audio/Music; a **Fedora/tar** route (no apt claims there); listening
steps for Echo from the Loop row, Echo over a loop, Repeat divisions, and Play after Panic.

## E. Candidate and release decision

- **rc.4**, because code changed (`51c1035`, `1f6f614`); `15c173f` sets `1.0.0-rc.4`. rc.3's evidence
  isn't reused for rc.4's binaries: every gate that the change can reach ran on `15c173f`
  (PHPUnit, the browser suites, the hosting image, the packages and their installs). Two were
  carried forward, for the reasons in C: Rust (`engine-core` unchanged; the engine rebuilt
  byte-identical) and the MCP (its vendored files byte-identical to rc.4's).
- **MCP stays `1.0.0-rc.3`.** Its vendored bundle is byte-identical to rc.4's, so its
  renders can't differ. Only its `SOURCE.json` would change (app commit and build id).
  A resync would make an MCP 1.0.0-rc.4 whose package differs from the tagged rc.3 only
  in that record. **Decided by Chris (12-14-2026): keep rc.3.** Resync to the final app commit when 1.0 is cut.
- Security: no change to the bridge, its guard, server routes or permissions; no open
  critical finding. ADR-036: **accepted by Chris (12-14-2026)**.

| Gate | Status |
|---|---|
| Security | **PASS** (no change; guard suites pass) |
| Data integrity | **PASS** (automated and Xvfb); `.bak`/moved file on a real desktop **NOT RUN** |
| Deck layout and gestures | **PASS** (probe identical to rc.3; new checks) |
| Web | **PASS** (not deployed) |
| Linux desktop | software **PASS**; real desktop **NOT RUN** |
| Listening | **NOT RUN** |
| Android | **NOT RUN** (preview) |
| Windows, macOS, iOS | not built |

**Recommendation: NO-GO for 1.0.0 tonight; `1.0.0-rc.4` is the candidate.** When Chris runs
the hands-on list B and C on rc.4 and they pass, rc.4's commit can become 1.0.0 with only
the version strings changed. Publishing needs the owner's approval.

## Artifacts

Built from `15c173f`, not uploaded anywhere (`SHA256SUMS` alongside, in the session's scratch folder `release-1.0.0-rc.4/`, which is not durable):

| File | SHA-256 | Bytes |
|---|---|---|
| `bckgrnd-msc-1.0.0-rc.4.tar.xz` | `78a2bd1d866a299bd6143ad94e02e94d7319a3a4a0ef82a0fc5f4921132feab8` | 110,055,040 |
| `bckgrnd-msc_1.0.0-rc.4_amd64.deb` | `43dfa9c0b19f4fe4da21634593db58a93d657684907846d78f0e3b998e3535d4` | 126,597,192 |
| `bckgrnd-msc-static-e9de15620955.tar.xz` | `2999efd4d61e45a0906028303dbd4a9a8bc1f25b01dff7be145634c47fa0704c` | 600,204 |
| `build-manifest.json` | `92d23e3967d73a03812c1e42f01a923dcf09dba168f3028191dd012eb0a92a80` | 14,712 |
| `install-linux.sh` | `f03285c8695580d1c84b5ce5e232cc0aa57e4ea09e3ca33bd41c43a6c8123be8` (unchanged since rc.3) | 2,077 |

The MCP archive is rc.3's (`bckgrnd-msc-mcp-1.0.0-rc.3.tgz`, `1bf3352c…`), not rebuilt. Package hashes change on every build; the build id and engine inside them don't.

## Commits

| Repo | Commit | What |
|---|---|---|
| app | `51c1035` | Echo leads the Loop row; Release FX ends the Hold FX row; the fader's touch box; verify-ui deck and target checks |
| app | `1f6f614` | `.deb` menu category Audio/Music |
| app | `15c173f` | Desktop version `1.0.0-rc.4` |
| app | docs | This spec, rc.4 notes and record, hands-on list, checklist, session log, parking lot, README |
