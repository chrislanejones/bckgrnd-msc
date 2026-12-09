# Hosting

Where bckgrnd-msc runs for people who don't install it. Decision: ADR-034.

| Where | What runs there | PHP | Saved presets | Status |
|---|---|---|---|---|
| **Netlify** | The static build: frontend, wasm engine, track library as JSON | No | Not available | **The public site.** `netlify.toml` |
| **A container host** (Render, Fly.io, Railway) | The Laravel app from the `Dockerfile` | Yes | **Read-only** | Set up, not deployed |
| The phone | The NativePHP app (`mobile/`) | Inside the app | Yours, on the phone | APK; never on a web host |
| The desktop | The NativePHP desktop app | Inside the app | Yours, on the computer | Packaged build |

## Why presets are read-only on a web host

Presets are JSON files in one folder (`PresetController`). On the desktop and the phone
that folder belongs to one person. On a web server it would belong to everyone who
opens the site: with no accounts, visitors would see, overwrite and delete each other's
presets. So the image sets `BCKGRND_PRESETS_WRITABLE=false`: the list and a single
preset still load, while saving and deleting answer 403 with a plain reason.
`/api/health` reports `presetsWritable`.

Writable presets online need accounts first (PARKING_LOT.md).

The desktop project bridge (`/api/native/projects/...`) already answers 404 off the
desktop app, so nothing else on a web host writes files.

## The image

`Dockerfile`, two stages:

| Stage | Base | Does |
|---|---|---|
| build | `node:24-bookworm` + Rust 1.98.1, wasm-pack 0.15.0, binaryen 132 (npm; bookworm's 108 breaks the engine) | `pnpm run build:engine && pnpm run build` |
| run | `dunglas/frankenphp:1-php8.4-bookworm` | Composer without dev packages, the built `public/`, Caddy on **:8080**, as user `app` |

- **No `.git` in the build:** pass the commit as `BCKGRND_APP_COMMIT` (a build arg) for the
  build manifest. Left out, it reads `unknown`.
- **`APP_KEY`:** the app keeps no sessions or encrypted cookies, so `docker/start.sh` makes
  one at start when the host doesn't set one.
- **TLS:** the host's proxy does it; Caddy listens on plain HTTP.
- **The phone app (`mobile/`) is left out** (`.dockerignore`).

Try it locally (Docker must be running: `sudo systemctl start docker`):

```bash
docker build -t bckgrnd-msc --build-arg BCKGRND_APP_COMMIT=$(git rev-parse HEAD) .
docker run --rm -p 8080:8080 bckgrnd-msc
# http://localhost:8080, and http://localhost:8080/api/health
```

## Render (free)

`render.yaml` is a Blueprint for one free web service from the `Dockerfile`.

1. In the Render dashboard: **New → Blueprint**, pick this repo. Render reads `render.yaml`.
2. Leave `APP_KEY` empty, or paste the output of `php artisan key:generate --show`.
3. Deploy. The health check is `/api/health`.

| Free plan | |
|---|---|
| Sleeps | After 15 idle minutes; the next visit takes about a minute |
| Disk | None, which doesn't matter: nothing is written |
| Deploys | **Manual** (`autoDeployTrigger: 'off'`): merging to `main` deploys nothing |

## Fly.io or Railway

The same image. Point the service at the `Dockerfile`, send traffic to port **8080**,
health check `/api/health`. No volume is needed.

## Not here

- Koyeb: Mistral AI agreed to buy it in February 2026; not used.
- Laravel Cloud deploys from Git without a Dockerfile, and its build image has no Rust,
  so the wasm engine would have to be built elsewhere first. Revisit with accounts.
