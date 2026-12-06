# ADR-034: When the PHP side goes online, it runs as one container image with read-only presets
Date: 2026-12-05   Status: accepted (12-05-2026)

## Context
Netlify serves the static build and runs no PHP (ADR-006, `netlify.toml`). Some uses
need the Laravel side online. The app has no accounts and keeps presets as JSON files in
one folder (ADR-002), so a writable folder on a public server would be shared by every
visitor: anyone could read, overwrite or delete anyone's presets.

## Decision
- **Netlify stays the public site.** The PHP side, when it has to be online, is one
  portable image: `Dockerfile` (build stage `node:24-bookworm` + Rust 1.98.1, wasm-pack
  0.15.0, binaryen; run stage `dunglas/frankenphp:1-php8.4-bookworm`, Caddy on :8080,
  non-root user `app`), `docker/start.sh`, `.dockerignore`. `render.yaml` describes a
  free Render web service (`autoDeployTrigger: 'off'`, health `/api/health`); the same
  image runs on Fly.io or Railway. Setup: [docs/HOSTING.md](../HOSTING.md).
- **Presets are read-only on a web host.** New config `bckgrnd.presets_writable`
  (`BCKGRND_PRESETS_WRITABLE`, default true for desktop and `serve`; the Dockerfile sets
  false). `PresetController` store and destroy answer 403; list and show still work;
  `/api/health` reports `presetsWritable`. The desktop bridge already 404s off the
  desktop app (`NativeProjectController`), so nothing else writes.
- `scripts/build-manifest.mjs` takes the commit from `BCKGRND_APP_COMMIT` when set (no
  `.git` in a Docker build). `start.sh` makes an `APP_KEY` if empty (ADR-002: it
  protects nothing). The phone app (`mobile/`, ADR-031/032) never goes on a web host.

## Consequences
+ One image, any container host; no host-specific build steps to own.
+ No visitor can see or wreck another's presets; tested in `PresetApiTest`.
- Free Render sleeps after 15 idle minutes (about a minute to wake), and deploys are
  manual: merging to `main` deploys nothing.
- **The image has never been built.** Docker isn't running on this machine yet, so the
  Dockerfile is untested until it is.
- Saving presets online needs accounts first, a bigger decision that is parked.

## Alternatives rejected
- Koyeb: Mistral AI agreed to buy it in February 2026; Chris reports it isn't usable.
- Laravel Cloud: deploys from Git and its build image has no Rust, so the wasm would be
  built elsewhere. Revisit with accounts.
- Writable shared presets: privacy and vandalism. Accounts now: too big for this step.

## Pre-mortem
It is six months later and this was a mistake. Most likely reason: the image builds
here but not on Render (BuildKit differences, an arm64 builder, or rustup/wasm-pack
drift breaking the toolchain install), and nobody noticed because deploys are manual
and nothing builds the image in CI. Or someone set `BCKGRND_PRESETS_WRITABLE=true` on a
public host to "fix" the 403 and reopened the shared folder.
Early warning sign: `/api/health` on a deployed host shows `presetsWritable: true`, or
the first Render deploy log fails before the `pnpm run build` step.
