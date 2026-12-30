# bckgrnd-msc

![bckgrnd-msc: the transport with song parts and the master meter across the top, the library on the left, two decks and the eight stems with their states in the middle, and the master inspector on the right](screenshots/bckgrnd-msc.webp)

A stem machine. Twenty tracks, eight stems each. Cut any stem and the rest of the
instrumental keeps playing, so you build the track yourself while it runs.

**Live:** https://bckgrnd-msc.netlify.app

The DSP is Rust compiled to WebAssembly, running inside an `AudioWorklet`. The music —
song form, note grid, swing, stem mix — is PHP. React draws the meters and sends intent,
and holds no audio state of its own.

- [Who is this for?](#who-is-this-for)
- [Platforms](#platforms)
- [Status](#status)
- [Quick start](#quick-start)
- [How it's split](#how-its-split)
- [Documentation](#documentation)

## Who is this for?

bckgrnd-msc is a beat machine for people who want music that keeps running while they do
something else, and who like to shape it by hand without learning a DAW.

- **Streamers and video makers** can play it between YouTube clips or under a stream, and
  cut the drums while they talk. The music is synthesized on your device by the app's own
  engine: no samples and no streaming service.
- **Anyone who likes light mixing** can work it like a small DJ setup: cut and solo stems,
  switch scenes on the bar, hold Echo, Filter or Repeat, loop a few bars, and mix into the
  next track.
- **Podcasters and narrators** who need a music bed under a voice can use the
  [MCP companion](https://github.com/chrislanejones/bckgrnd-msc-mcp), which renders a track
  to the right length and dips it while the voice talks.
- **People who just want background music** can pick one of the twenty tracks, press Play
  and leave it going. On a computer it keeps playing behind other windows;
  the phone app stops the music when it goes to the background or the screen locks.

**No account and no upload.** Projects are saved in your browser or, on the desktop, in the
app's own folder.

[Open bckgrnd-msc](https://bckgrnd-msc.netlify.app) · [Read the player's guide](docs/GUIDE.md)

## Platforms

One React UI, one Rust/WASM engine and one PHP music library, in every shell.

| Platform | Shell | Status |
|---|---|---|
| Web | Static build on Netlify, no PHP at runtime | Live; the 1.0 candidate is built and checked, not deployed |
| Linux desktop | NativePHP Desktop 2.4 | **1.0.0-rc.5 candidate**: tar and `.deb` built, installed (`.deb` through apt, in a container) and driven in a virtual display; a real-desktop install and the listening pass are pending |
| PHP hosting | `Dockerfile` (FrankenPHP, PHP 8.4), presets read-only | Image built and checked locally; not deployed ([HOSTING.md](docs/HOSTING.md)) |
| Android | NativePHP Mobile 4.9, embedded PHP 8.4 (`mobile/`) | **Preview.** Debug APK builds; checked only in an emulated Pixel 5 browser, never on a phone ([docs/mobile/](docs/mobile/README.md)) |
| iOS | NativePHP Mobile (`mobile/`) | Not built ([why](docs/mobile/README.md#ios)) |
| Windows, macOS | NativePHP Desktop | Not built or tested |
| MCP companion | [bckgrnd-msc-mcp](https://github.com/chrislanejones/bckgrnd-msc-mcp) 1.0.0-rc.3, the same engine in Node (its bundle is byte-identical to app rc.5's) | Candidate: saved projects, beat maps and arrangements; not on npm yet |

## Status

**1.0.0-rc.5, a release candidate (12-20-2026).** Features are frozen. rc.5 adds the
rollback guard: 1.0 keeps any project revision a newer app (1.1) wrote. The automated
gates pass on every layer: Rust, PHP, the browser suites, the hosting image, the
installed Linux package in a virtual display, and the MCP companion, whose renders match
the app's byte for byte. Version 1.0 waits on an install on a real Linux desktop, a
listening pass ([the hands-on list](docs/releases/1.0-hands-on.md)) and the owner's
approval. What's in it, how to install it, project migration, known issues and rollback:
**[docs/releases/1.0.0-rc.5.md](docs/releases/1.0.0-rc.5.md)**. Evidence: the
[release checklist](docs/RELEASE_CHECKLIST.md) and, for the rest of 1.0,
[NIGHT21_SPEC.md](docs/NIGHT21_SPEC.md).
Pushed source is not deployment evidence, and no platform counts as verified until it
has run there.

## Quick start

Build environment: PHP ≥8.4.1, Node ≥22, pnpm 10.26, and the pinned engine toolchain:
Rust 1.98.1 (`engine-core/rust-toolchain.toml`; rustup installs it), wasm-pack 0.15.0
(`cargo install wasm-pack --version 0.15.0 --locked`) and wasm-opt 132
(`npm install --global binaryen@132.0.0`). `pnpm run build:engine` refuses other versions
and prints the engine's sha256: the same source and toolchain give the same bytes on any
machine. The test suites (`verify:web`, `verify:desktop`) also need `ffmpeg` on the path.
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
