# ADR-031: The mobile shell is its own Laravel app in `mobile/`, fed shared code by a sync step
Date: 2026-12-02   Status: draft

## Context
NativePHP Mobile (4.9) bundles the Laravel app it runs in, and only that directory,
into the APK. The root app already depends on `nativephp/desktop`, whose providers,
menus and Electron shell mean nothing on a phone, and the two packages want different
service providers and `config/nativephp.php` files. The music library, contracts,
Blade page and built React/WASM assets must not be duplicated.

## Decision
`mobile/` is a separate Laravel 12 app with its own `composer.json`/lock (PHP pinned to
the device's 8.4, `nativephp/mobile`, `nativephp/mobile-ui`), routes, bootstrap and
NativePHP config. `mobile/scripts/sync-shared.mjs` copies the shared PHP
(`app/Support`, three controllers, `config/bckgrnd.php`, `contracts/`), the page shell
and the built `public/` assets into gitignored paths before each build. Mobile owns only
its routes, the `.wasm` route and the diagnostics screen. A test fails if a synced copy
is stale or a root API route is missing from the shell without being listed desktop-only.

## Consequences
+ One engine, one library, one UI: desktop and web are unchanged except one Blade guard.
+ Desktop and mobile Composer dependencies can move independently.
+ The root API tests run unchanged against the mobile kernel (`mobile/phpunit.xml`).
- A build has an extra step (`composer sync`); forgetting it ships stale assets, which
  the sync test and the diagnostics screen's build id are there to catch.
- Two `vendor/` trees and two Laravel bootstraps to keep on the same major versions.

## Alternatives rejected
- Add `nativephp/mobile` to the root app: both packages register `native:*` commands,
  `config/nativephp.php` and a service provider, and the desktop code would ship to phones.
- Symlink shared paths into `mobile/`: the bundle is a copy of `mobile/`, and links
  that point outside it don't survive packaging.

## Pre-mortem
It is six months later and this decision was a mistake. Most likely reason: the shell
grew its own PHP (mobile-only routes, controllers, providers) until it was a second
backend, and changes to shared behaviour had to be made twice. Early warning sign to
watch for: a mobile commit that edits a synced path's behaviour by adding a parallel
class in `mobile/app/` instead of changing the root original.
