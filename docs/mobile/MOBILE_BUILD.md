# Building the phone app

How to build and install bckgrnd-msc for Android, and what an iOS build needs. The
architecture is in [README.md](README.md); what's still open in
[MOBILE_PARKING_LOT.md](MOBILE_PARKING_LOT.md). Night 1's first build and device test:
[NIGHT1.md](NIGHT1.md).

## Android

### Once, on the build machine

| Need | Version | Notes |
|---|---|---|
| PHP CLI | **8.4**, with **GD** | Must match the phone's PHP (`mobile/nativephp.lock`); see below. `native:run` resizes `public/icon.png` into the launcher icons with GD (`imagecreatefrompng`) and stops without it |
| rsync | any | NativePHP copies the app bundle with it |
| Composer, Node 22, pnpm 10 | as root project | |
| Rust + `wasm-pack` + `wasm-opt` | as root project | `pnpm run build:engine` |
| JDK | 17 or 21 | Android Studio's bundled JBR works |
| Android SDK | platform 36, build-tools 36, platform-tools | Android Studio, or `sdkmanager` |
| NDK + CMake | NDK `27.0.12077973`, CMake `3.22.1` | NativePHP compiles its PHP bridge with them |
| Network (first build) | `bin.nativephp.com`, `dl.google.com`, Maven Central, `jitpack.io`, github.com (git) | PHP for Android, Gradle dependencies, the plugins |

```bash
sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0" "ndk;27.0.12077973" "cmake;3.22.1"
```

**The host PHP decides the phone's PHP.** NativePHP compares the PHP running
`native:run` with `mobile/nativephp.lock` and, on a mismatch, re-installs the host's
version and rewrites the lock. On PHP 8.3 that silently ships 8.3. Use PHP 8.4, and if
`git diff mobile/nativephp.lock` shows a change after a build, put it back.

**Build the web assets with PHP 8.4 too.** `pnpm run build:static` re-exports
`public/library` with whatever `php` is on `PATH`. PHP 8.3 rounds one Basement value
differently (0.25 against 8.4's 0.24), and the mobile and root API tests then fail with
"public/library/basement.json is stale". Put 8.4 first on `PATH`, or `git checkout
public/library` after a build with another PHP.

**The first build needs `native:install android`.** On a fresh checkout
`native:run android` stops with "No Android project found at [nativephp/android]";
`composer android:install` (or `php artisan native:install android --no-interaction`)
writes it first.

**Composer refuses scripts as root** where plugins are disabled (some CI and cloud
containers): `composer test` then aborts before running anything. Run its two steps
yourself, `node scripts/sync-shared.mjs` then `php vendor/bin/phpunit`.

**The plugins come from git.** `mobile/composer.lock` pins `nativephp/mobile-share`
1.1.1 and `smronju/nativephp-document-picker` 1.1.2 (ADR-032). Where GitHub's zip
downloads are blocked, `composer install --prefer-source` clones them instead.

### Every build

From the repository root, the shared app and engine:

```bash
pnpm install && pnpm run build:engine && pnpm run build
```

From `mobile/`:

```bash
composer install
```

```bash
cp .env.example .env && php artisan key:generate
```

```bash
composer test
```

```bash
composer android:run
```

`composer test` syncs the shared files and runs the mobile and shared API tests.
`composer android:run` syncs, then `php artisan native:run android`: it installs the
Android project into `mobile/nativephp/android` on first use, compiles the plugins in,
builds a debug APK and installs it on the phone plugged in over USB (Settings, About
phone, tap Build number seven times; Developer options, USB debugging on).

The APK is at `mobile/nativephp/android/app/build/outputs/apk/debug/app-debug.apk`. To
install it by hand:

```bash
adb install -r nativephp/android/app/build/outputs/apk/debug/app-debug.apk
```

A build signed on another machine (the cloud session's) has another debug key; Android
refuses it as an update, so uninstall first. That deletes the app's saved projects.

```bash
adb uninstall com.chrislanejones.bckgrndmsc
```

**Without a phone** (CI, a cloud session), name a device that isn't there: the APK
builds, then the install step fails, which is expected. `adb` must still be on
`PATH` (`$ANDROID_HOME/platform-tools`): NativePHP checks for it before building.

```bash
php artisan native:run android build-only-no-device --no-tty -v
```

**Start page.** Since Mobile Night 4, `.env.example` sets `NATIVEPHP_START_URL=/`: the app
opens on the instrument, and the diagnostics screen is **App diagnostics** at the foot of
Projects. For a device-test build that should open straight on it, set
`NATIVEPHP_START_URL=/diagnostics` ("Open bckgrnd-msc" there goes to the app). An
existing `mobile/.env` keeps whatever it says: check it before a build.

**What to record for a build.** Source commit, `sha256sum` and size of the APK, the
engine's `sha256sum public/wasm/bckgrnd_msc_engine_bg.wasm`, the PHP version from
`/diagnostics`, and `git diff mobile/nativephp.lock` (empty). The engine hash depends
on the toolchain (rustc, wasm-bindgen, wasm-opt), not only the source; compare renders,
not wasm bytes, across machines.

**APK size.** A debug APK is about 110 MB, and three quarters of it is unminified dex
(no R8). The bundled app is about 14 MB, of which about 20 MB raw is dev packages
(faker, phpunit, psysh), because NativePHP packages whatever `mobile/vendor` holds. For a
smaller test APK, run `composer install --no-dev` before `android:run`, then
`composer install` again to get the tests back. The breakdown is in
[MOBILE_NIGHT4_SPEC.md](MOBILE_NIGHT4_SPEC.md).

**Hardware acceptance.** After installing, follow [PIXEL5_ACCEPTANCE.md](PIXEL5_ACCEPTANCE.md).
Chromium emulation (`verify-webview.mjs`) is not device evidence.

### Checks before a build

| Command (from `mobile/`) | What it proves |
|---|---|
| `composer test` | Mobile tests (project store, file routes, page marks, `.wasm`), and the root Track/Variation/Preset API tests against the mobile kernel |
| `node tools/verify-webview.mjs` | Pixel 5 profile, Android routing: diagnostics, the four workspaces, touch mixer and pattern, save and reopen, project/WAV/arrangement files through the stand-ins (native UI stubbed), back, background stop, landscape, nothing off 127.0.0.1 |

`verify-webview.mjs` needs Chromium: it uses `/opt/pw-browsers/chromium` when present,
or `PLAYWRIGHT_CHROMIUM`.

### Building in a locked-down container

Cloud containers may block php.net, the ondrej PPA and GitHub release downloads
(Mobile Night 4). What worked there:

- **PHP 8.4:** the source tarball from the official `php:8.4-cli` Docker image
  (`/usr/src/php.tar.xz`, checked against the image's `PHP_SHA256`), built into
  `/opt/php84` with GD (PNG, JPEG, FreeType), intl, sodium, zip, pdo_sqlite. Its
  php.ini needs `openssl.cafile` and `curl.cainfo` pointed at the proxy's CA bundle.
- **wasm-opt:** `cargo install wasm-opt` builds binaryen from source (apt's is too old).
- **wasm-bindgen:** wasm-pack downloads the CLI from GitHub releases; install the
  version in `engine-core/Cargo.lock` instead:
  `cargo install wasm-bindgen-cli --version 0.2.129 --locked`.
- **Android SDK:** `dl.google.com` works; `sdkmanager` as above.
- **Composer** as root needs `COMPOSER_ALLOW_SUPERUSER=1`, and falls back to git clones
  (slow: about 10 minutes for `mobile/`).
- **Gradle:** one worker (`GRADLE_OPTS=-Dorg.gradle.workers.max=1`) avoids Maven
  Central's 429; the first build took 6.5 minutes.

### Getting a report off the phone

The diagnostics screen's "Copy report", or after "Save report to the app":

```bash
adb shell run-as com.chrislanejones.bckgrndmsc find . -name latest.json
```

## iOS

Not built yet. What a packaged build needs, from NativePHP Mobile 4.9's sources:

- **A Mac.** `native:install ios`, `native:run ios` and `native:build` refuse to run
  elsewhere ("building iOS apps needs Xcode and its command-line tools").
- **Xcode with the iOS 18.2 SDK or later** (Xcode 16.2+) and its command-line tools.
  The generated project's deployment target is iOS 18.2, and `nativephp/mobile-share`
  needs 18.2.
- **CocoaPods**, when a plugin adds pods (NativePHP runs `pod install` after plugins).
  Neither plugin adds any today.
- **An Apple ID in Xcode** to sign for a device. A free account installs 7-day
  development builds; TestFlight and the App Store need a paid Developer Program
  membership.
- PHP 8.4 on the Mac, as for Android.
- A 1024 px app icon (`public/icon.png` is 512 px).

```bash
php artisan native:install ios
```

```bash
php artisan native:run ios
```

`composer android:jump` has an iOS twin, `php artisan native:jump`, which previews the
app from the Mac over Wi-Fi in NativePHP's preview app on an iPhone. That checks
layout and touch, not the packaged app: Jump runs PHP on the computer and serves over
the network, so it proves neither offline use nor the bundled PHP, and its origin
differs from the packaged `php://127.0.0.1`.

**Do not claim iOS works** until `/diagnostics` has passed on an iPhone. The first
thing to read there is "secure context": if it fails, `AudioWorklet` doesn't exist and
the engine can't start ([MOBILE_PARKING_LOT.md](MOBILE_PARKING_LOT.md), iOS).
