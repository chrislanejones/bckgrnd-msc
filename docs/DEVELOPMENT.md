# Development

Building, checking and deploying bckgrnd-msc. Setup and the local servers are in the
[README's quick start](../README.md#quick-start); the Android/iOS shell has its own
guide in [mobile/](mobile/README.md).

- [Deploy](#deploy)
- [Scripts](#scripts)
- [Checks](#checks)
- [Mobile shell](#mobile-shell)

## Deploy

Netlify serves the static build. Its build image has no Rust or `wasm-pack`, so the site
is built here and uploaded:

```bash
pnpm run build:netlify
netlify deploy --dir dist --no-build --prod
```

`build:netlify` builds the engine, the app and the static export, then puts only what a
static host should serve into `dist/`. Saved presets need Laravel, so they aren't
available on the live site. Projects use browser IndexedDB on both Laravel and
static sites and the desktop's application-data folder through its native adapter.
Portable project files use the same format in all three runtimes.

The Netlify response headers block framing the app (clickjacking), embedded
plugin objects and cross-origin base URLs. The policy leaves JavaScript,
WebAssembly and AudioWorklet loading unchanged. The verified Night 6 deployment includes these headers; the local Laravel and static development servers do not
read `netlify.toml`.

## Scripts

| Command | What it does |
|---|---|
| `pnpm run build:engine` | Rust engine → `public/wasm/` via `wasm-pack`. |
| `pnpm run build` | Worklet and app → `public/build/`. |
| `pnpm run build:static` | The PHP-free shell, `public/index.html`, and the variation catalog. Needs the PHP CLI at build time only — no `composer install`, no NativePHP. |
| `pnpm run build:netlify` | Engine, app and static export, assembled into `dist/`. |
| `pnpm run dev` | Vite dev server with the worklet on watch. |
| `composer test` | PHPUnit, Rust tests, parity, arrangement, the contract, the scene and editing logic, `verify:audio`, `verify:ui` and `verify:editor`. The last three need the app running on `:8080`. |

## Checks

`verify:web`, `verify:desktop` and `check:loudness` need `ffmpeg` on the path: the loudness
meter is compared with its `ebur128`, and that check fails without it.
`node tools/check-loudness.mjs --no-ffmpeg` runs the rest and says what it left out.

| Command | What it checks |
|---|---|
| `cargo fmt --check --manifest-path engine-core/Cargo.toml` | Formatting. |
| `cargo clippy --all-targets --manifest-path engine-core/Cargo.toml -- -D warnings` | Must be clean. |
| `(cd engine-core && cargo test --release)` | The engine, on the Rust that `engine-core/rust-toolchain.toml` pins (rustup reads it from the current folder, not from `--manifest-path`). |
| `cargo bench --bench render --manifest-path engine-core/Cargo.toml` | 60 s of Warehouse, plain, under back-to-back builds, and with build lanes. Best of 7, in ms. Compare cases from the same run. |
| `pnpm run typecheck` | `tsc --noEmit`. |
| `pnpm run lint` | ESLint over the front end and the tools. Errors fail; hook-dependency warnings don't. |
| `composer test:php` | PHPUnit: the song form for every track, the API, the static export matching the API, presets, and the project contract. |
| `pnpm run check:contract` | The UI's project reader against the same fixtures as PHP's, scenes included. |
| `pnpm run check:scenes` | The scene logic: the vector order, captures copied and not shared, revisions, and a settled request staying settled. |
| `pnpm run check:editing` | Pattern editing: undo exactness, one revision per gesture, the velocity floor, paste and duplicate rules, chords, humanize determinism and locks. |
| `pnpm run verify:ui` | The layout at five widths, keyboard focus, the stem states, the inspector, the drawer and the phone views. `--only layout,rise` runs some of its parts; `verify:desktop` runs them in up to three lanes (`VERIFY_LANES`). |
| `pnpm run verify:editor` | The pattern editor in Chromium: edit bar 9 while bar 2 plays, undo, duplicate, a bass note, humanize and variation preview/keep/revert, scenes with lanes, the phone's eight-step view. |
| `pnpm run verify:audio` | Drives the real worklet in Chromium and asserts audio, pattern edits landing on the bar included. |
| `pnpm run verify:static` | The same, against the static build, plus no API calls and the variation catalog. |
| `pnpm run verify:projects` | Save/reopen/export, Cancel restoration, failure, recovery, migrations and preview exclusion. |
| `pnpm run check:dist` | Audits `dist/` without a browser: required assets, nothing PHP/env/vendor, manifest hashes, and the same engine/worklet/contracts/renderer/library as the desktop build. |
| `pnpm run verify:web` | The Netlify distribution end to end: shared gates (lint included), `check:dist`, then `verify:static` and `verify:projects` against `dist/` on a plain static server. Build with `build:netlify` first. |
| `pnpm run verify:desktop` | The desktop distribution: shared gates, PHPUnit, then the UI/editor/audio/project checks against `artisan serve`; `VERIFY_NATIVE=1` adds the installed-app check. |
| `node tools/verify-transitions.mjs` | Actual forward playback across Break and Drop, with bounded event conditions. |
| `node tools/verify-resume.mjs` | Simulated audio interruption and failed/successful resume. |
| `node tools/verify-native.mjs` | Installed Linux/X11 file dialogs, persistence, close failures and export cancellation. See release protocol for its test-only environment variables. |
| `NATIVE_CDP=http://127.0.0.1:9224 node tools/verify-render-parity.mjs` | Actual browser/native export workers against MCP at identical settings. |
| `php tools/check-arrangement.php` | The 16-bar form. |
| `php tools/compare-with-original.php tools/reference.json` | Parity with `old/`. |

`verify:audio` taps the worklet through an `AnalyserNode` into a zero-gain sink. It proves
correct samples leave the worklet. It does not prove audio reaches a speaker, and it can't
see the audio thread's console — a throw inside `process()` is swallowed by the browser,
which is why there's an explicit error channel to the UI. `verify-transitions`
now covers Break and Drop during actual forward playback; a seek would suppress
the transition sounds. The telemetry gate waits for signal/events within a bound.

The browser checks look for Chromium in Playwright's cache. Set
`PLAYWRIGHT_CHROMIUM=/path/to/chrome` to use another one.

`/probe.html` is the audio probe for a new shell (a NativePHP window, a packaged
build, a phone): it boots the engine, plays a moment of Warehouse, and reports
whether sound came out. See [docs/NIGHT6_INVENTORY.md](NIGHT6_INVENTORY.md).

`window.__BCKGRND_DIAG__()` prints context state, sample rate, worklet availability,
meters and the last error.

The engine's defects found and fixed during the port, and the audio notes behind them,
are recorded in [the current handoff](sessions/2026-11-06-night6-release.md). Open items are in
[PARKING_LOT.md](../PARKING_LOT.md).

## Mobile shell

The NativePHP Mobile app lives in `mobile/`, a separate Laravel app that copies the
shared code and built assets in before each build
([ADR-031](adr/031-the-mobile-shell-is-its-own-laravel-app-fed-by-a-sync-step.md)).
Build the shared app here first (`pnpm run build:engine && pnpm run build`), then:

| Command (from `mobile/`) | What it does |
|---|---|
| `composer sync` | Copies the shared PHP, contracts, page shell and built assets into the shell. |
| `composer test` | Sync, then the mobile tests and the root Track/Variation/Preset API tests against the mobile kernel. |
| `node tools/verify-webview.mjs` | Pixel 5 profile with Android's request routing emulated: diagnostics, all eight stems, the app playing, no request leaving 127.0.0.1. |
| `composer android:install` / `composer android:run` | `native:install android` / `native:run android` after a sync. |

Device steps and the test checklist: [mobile/NIGHT1.md](mobile/NIGHT1.md).
