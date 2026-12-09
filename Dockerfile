# bckgrnd-msc as a web server: the Laravel app, the React frontend and the Rust/WASM
# engine in one image (ADR-034, docs/HOSTING.md). The same image runs on Render, Fly.io,
# Railway or any host that runs a container; render.yaml describes the Render service.
#
# Netlify stays the main public site (static, no PHP). This image is for when the PHP
# side has to be online. Presets are read-only here: with no accounts, every visitor
# would share one presets folder.

# ---- 1. Build the engine and the frontend --------------------------------------------
FROM node:24-bookworm AS build

# Rust at the version the engine is tested with (engine-core/rust-toolchain.toml), the wasm
# target, wasm-pack, and binaryen for wasm-opt (scripts/build-engine.mjs refuses to build
# without it). binaryen comes from npm, pinned: bookworm's apt package is version 108,
# whose wasm-opt emits an engine that doesn't instantiate (Night 17). 132 is the version
# the parity checks used.
# scripts/build-engine.mjs refuses any other wasm-opt, wasm-pack or Rust (Night 18).
ENV RUSTUP_HOME=/usr/local/rustup CARGO_HOME=/usr/local/cargo PATH=/usr/local/cargo/bin:$PATH
RUN npm install --global binaryen@132.0.0 \
    && wasm-opt --version \
    && curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
       | sh -s -- -y --profile minimal --default-toolchain 1.98.1 --target wasm32-unknown-unknown \
    && cargo install wasm-pack --version 0.15.0 --locked

WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
# No .git in the build context: the build manifest takes the commit from here instead.
ARG BCKGRND_APP_COMMIT=unknown
ENV BCKGRND_APP_COMMIT=$BCKGRND_APP_COMMIT
RUN pnpm run build:engine && pnpm run build

# ---- 2. Run it -------------------------------------------------------------------------
FROM dunglas/frankenphp:1-php8.4-bookworm

RUN install-php-extensions zip
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --no-interaction --no-progress

COPY . .
COPY --from=build /app/public /app/public
RUN composer dump-autoload --optimize --no-dev \
    && php artisan package:discover --ansi

# A web host is shared by everyone who opens it: presets are read-only (ADR-034).
# Caddy listens on plain HTTP; the host's proxy does TLS.
ENV APP_ENV=production \
    APP_DEBUG=false \
    LOG_CHANNEL=stderr \
    BCKGRND_PRESETS_WRITABLE=false \
    SERVER_NAME=:8080

COPY docker/start.sh /usr/local/bin/bckgrnd-start

# Not root: Laravel writes only to storage/ and bootstrap/cache, Caddy to its own dirs.
RUN chmod 755 /usr/local/bin/bckgrnd-start \
    && useradd --create-home app \
    && chown -R app:app storage bootstrap/cache /data/caddy /config/caddy
USER app

EXPOSE 8080
CMD ["bckgrnd-start"]
