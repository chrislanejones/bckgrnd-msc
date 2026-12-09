# bckgrnd-msc

![bckgrnd-msc: the transport with song parts and the master meter across the top, the library on the left, two decks and the eight stems with their states in the middle, and the master inspector on the right](screenshots/bckgrnd-msc.webp)

A stem machine. Twenty tracks, eight stems each. Cut any stem and the rest of the
instrumental keeps playing, so you build the track yourself while it runs.

**Live:** https://bckgrnd-msc.netlify.app

The DSP is Rust compiled to WebAssembly, running inside an `AudioWorklet`. The music —
song form, note grid, swing, stem mix — is PHP. React draws the meters and sends intent,
and holds no audio state of its own.

- [Platforms](#platforms)
- [Status](#status)
- [Quick start](#quick-start)
- [How it's split](#how-its-split)
- [Documentation](#documentation)

## Platforms

One React UI, one Rust/WASM engine and one PHP music library, in every shell.

| Platform | Shell | Status |
|---|---|---|
| Web | Static build on Netlify, no PHP at runtime | Live |
| Desktop | NativePHP Desktop 2.4 (Linux) | Night 6 release candidate |
| Android | NativePHP Mobile 4.9, embedded PHP 8.4 (`mobile/`) | Mobile Night 2: four phone workspaces, native file open/save/share; debug APK builds. Checked in an emulated Pixel 5 browser only; the phone test is pending. See [docs/mobile/](docs/mobile/README.md) |
| iOS | NativePHP Mobile (`mobile/`) | Not built yet; secure-context question open ([why](docs/mobile/README.md#ios)) |
| MCP companion | Renders saved projects with the same engine | Saved-project rendering |

## Status

**Night 6 candidate:** browser projects, recovery, unified undo and WAV export;
NativePHP Desktop 2.4 on Linux; saved-project rendering in MCP. Release evidence
and remaining acceptance gates are in [NIGHT6_PROTOCOL.md](docs/NIGHT6_PROTOCOL.md)
and the [release checklist](docs/RELEASE_CHECKLIST.md). Production build `885e516519d1`
was verified in fresh and previously cached sessions. Windows, macOS and real
phones are untested. Pushed source is not deployment evidence.

Two mobile nights ran on a branch: Mobile Night 1 (make it run on an Android phone)
and Mobile Night 2 (make it usable there). Building it:
[docs/mobile/MOBILE_BUILD.md](docs/mobile/MOBILE_BUILD.md); what Night 2 added and what
is still unverified: [docs/mobile/MOBILE_NIGHT2_SPEC.md](docs/mobile/MOBILE_NIGHT2_SPEC.md).
The regular roadmap resumes after the Pixel 5 test.

## Quick start

Build environment: PHP ≥8.4.1, Node ≥22, pnpm 10.26, and the pinned engine toolchain:
Rust 1.98.1 (`engine-core/rust-toolchain.toml`; rustup installs it), wasm-pack 0.15.0
(`cargo install wasm-pack --version 0.15.0 --locked`) and wasm-opt 132
(`npm install --global binaryen@132.0.0`). `pnpm run build:engine` refuses other versions
and prints the engine's sha256: the same source and toolchain give the same bytes on any
machine.
The installed desktop app includes PHP and all audio assets; playback and WAV
export need none of these developer tools.

```bash
./start.sh          # build what's stale, start what isn't running
./start.sh --stop   # stop both servers
```

| URL | What it is |
|---|---|
| `http://localhost:8080` | Laravel. The app plus a live `/api` that computes the library and song form per request. |
| `http://localhost:8090` | Static files only. No PHP in the request path. The same shape as the Netlify site. |

What `start.sh` does:

| Step | When it runs |
|---|---|
| `composer install`, `pnpm install` | The lockfile or manifest is newer than the install. |
| Rust engine (`build:engine`) | Anything in `engine-core/src` or `Cargo.toml` is newer than the `.wasm`. |
| App and worklet (`build`) | The frontend, the wasm or the build config changed. |
| Track library export | Anything in `app/Support/Music` changed. |
| The two servers | Only the ones that aren't already answering. They run detached, so closing the terminal doesn't stop them. |
| `--stop` | Stops whatever is listening on `:8080` and `:8090`, and nothing else. |

Logs go to `/tmp/floor-laravel.log` and `/tmp/floor-static.log`.

**Use `localhost`, not the machine's IP address.** `AudioWorklet` only exists in a secure
context, and plain HTTP on a LAN address is not one. Over the IP the page renders fine and
then never makes a sound.

## How it's split

The line between the three languages is the one architectural decision worth knowing
([ADR-001](docs/adr/001-php-owns-the-music-rust-owns-the-dsp-react-only-renders.md)):

| Layer | Owns | Where |
|---|---|---|
| PHP | The music: song form, note grid, swing, tempo, stem mix. The API serves arranged JSON. | `app/Support/Music/` |
| Rust → wasm | All DSP: oscillators, envelopes, filters, drums, the master bus, scratch and transitions. Renders events it's handed and never decides a note sequence. | `engine-core/` |
| React | Draws meters and sends intent. No audio state, no DSP, no musical clock. | `frontend/` |

Saved musical data and playback telemetry are kept apart. The parameters and the
project format that the UI, PHP and the MCP companion share are in
**[contracts/](contracts/README.md)**.

The DSP runs in an `AudioWorklet` rather than a `ScriptProcessorNode`, so the timing is
sample-accurate and nothing depends on the main thread keeping up. The worklet holds two
engines, one per deck.

Laravel is deliberately stateless: no sessions, no CSRF, no database. Presets are JSON
files on disk ([ADR-002](docs/adr/002-laravel-runs-stateless.md)).

The phone app is a thin shell in `mobile/` around the same three layers
([ADR-031](docs/adr/031-the-mobile-shell-is-its-own-laravel-app-fed-by-a-sync-step.md)).

## Documentation

| Read | For |
|---|---|
| [docs/GUIDE.md](docs/GUIDE.md) | Using it: the screen, library, stems, scenes, pattern editing, projects, decks, controls, mixing and sound |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Deploying, the build scripts, every check, and the audio diagnostics |
| [docs/mobile/](docs/mobile/README.md) | The Android/iOS shell: how it's built, how requests are served, the device checklist |
| [docs/DESIGN_PHILOSOPHY.md](docs/DESIGN_PHILOSOPHY.md) | The design rules every screen follows: music first, tactile controls, clear feedback, progressive complexity |
| [docs/ROADMAP.md](docs/ROADMAP.md) | The night-by-night plan |
| [docs/adr/](docs/adr/INDEX.md) | Design decisions, one per record |
| [contracts/](contracts/README.md) | The parameters and project format shared by the UI, PHP and the MCP companion |
| [PARKING_LOT.md](PARKING_LOT.md) / [SESSION_LOG.md](SESSION_LOG.md) | Open items, and what each night did |
| [docs/archive/](docs/archive/README.md) | Superseded notes, kept with what went stale about each |

## `old/`

`old/` is the first version of this: a TanStack Start app running the engine in Web
Audio and TypeScript, deployed at `bckgrndmsc.grok.me`. It's the reference for how this
should sound and for the musical content of the original twelve tracks —
`tools/compare-with-original.php` checks the arrangement against a dump of its source, so
the comparison is against something independent rather than against this port's own
output.

It still runs on its own, nothing here reads from it at runtime, and it doesn't need to be
started to use this app.

## License

MIT. See [LICENSE](LICENSE).
