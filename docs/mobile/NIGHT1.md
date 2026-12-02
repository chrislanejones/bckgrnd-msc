# Mobile Night 1: make it run

Goal: bckgrnd-msc installed on the Pixel 5, playing music from its own bundled files,
in airplane mode. Background: [README.md](README.md).

## 1. One-time setup (your machine)

| Need | Version | Notes |
|---|---|---|
| PHP CLI | **8.4** | Must match the phone's PHP; see below |
| rsync | any | NativePHP copies the app bundle with it |
| Composer, Node 22, pnpm 10 | as root project | |
| Rust + `wasm-pack` + `wasm-opt` | as root project | for `pnpm run build:engine` |
| JDK | 17 or 21 | Android Studio's bundled JBR works |
| Android SDK | platform 36, build-tools 36, platform-tools | Android Studio, or `sdkmanager` |
| NDK + CMake | NDK `27.0.12077973`, CMake `3.22.1` | NativePHP compiles its PHP bridge with them |

```bash
sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0" "ndk;27.0.12077973" "cmake;3.22.1"
```

**Why the host PHP matters.** `mobile/nativephp.lock` pins the phone's PHP to 8.4.
NativePHP checks the PHP running `native:run` against it, and on a mismatch it offers to
re-install the *host's* version instead, rewriting the lock. On PHP 8.3 that silently
ships PHP 8.3 to the phone. Run the mobile commands with PHP 8.4, and if `nativephp.lock`
shows a change in `git diff`, put it back.

On the phone: Settings, About phone, tap Build number seven times, then Developer
options, USB debugging on. Plug it in and accept the prompt.

```bash
adb devices
```

## 2. Build the shared app, then the shell

From the repository root:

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
composer android:install
```

`composer android:install` syncs the shared files and runs
`php artisan native:install android`, which writes the Android project to
`mobile/nativephp/android` and downloads NativePHP's PHP 8.4 for Android from
bin.nativephp.com. If the SDK isn't found, set `NATIVEPHP_ANDROID_SDK_LOCATION` in `.env`.

## 3. Run it on the Pixel 5

Packaged debug build, installed over USB (this is the one that proves offline):

```bash
composer android:run
```

Or build only, then install the APK yourself. NativePHP's documented output path:

```bash
adb install -r nativephp/android/app/build/outputs/apk/debug/app-debug.apk
```

`composer android:jump` (`native:jump`) previews over Wi-Fi from your computer. It's quick
for layout, but it is not the packaged app: it doesn't prove offline operation or the
embedded PHP.

`.env` sets `NATIVEPHP_START_URL=/diagnostics`, so the app opens on the diagnostics
screen; its "Open bckgrnd-msc" button goes to the app. Set it to `/` when Night 1 is done.
`NATIVEPHP_APP_VERSION=DEBUG` re-extracts the bundle on every launch, so a reinstall
always runs the new build.

## 4. Device test

Record results in the session log. Run the diagnostics first; it measures most of this.

| Test | How | Target |
|---|---|---|
| WebAssembly initialization | Diagnostics: "engine compiles" | Pass |
| AudioWorklet initialization | Diagnostics: "AudioWorklet available", "worklet module loads" | Pass |
| Secure context | Diagnostics: "secure context" | Pass (origin `http://127.0.0.1`) |
| WASM and asset loading | Diagnostics: Local assets, hashes match | All local, 200 |
| Eight-stem playback | Diagnostics: "all eight stems play"; then by ear in the app | All stems |
| Dropped audio | Diagnostics: "dropped audio (clock drift)", "no late telemetry frames" | 0 ms behind, 0 late |
| Scene transitions | App: trigger scenes while playing | No audible interruption |
| Rise and Fill | App: Rise over 2/4/8 bars; a Fill into a scene | Lands on the bar |
| Beat Repeat | App: hold, release | Starts on the grid, releases at once |
| Arrangement playback | App: record a take, make an arrangement, Play | Plays as recorded |
| Audio interruption | Play, then: home button and back; lock and unlock; incoming call; another app's audio | Stops or resumes safely; "Resume Audio" works. The diagnostics event log records each event |
| Airplane mode | Airplane mode on, force-stop the app, relaunch, run diagnostics and play | Everything passes; event log shows "offline" |
| POST to PHP | Diagnostics: "Save report to the app" | "POST body reaches PHP" passes |

Getting the report off the phone: "Copy report" (clipboard), or after "Save report":

```bash
php artisan native:tail
```

```bash
adb shell run-as com.chrislanejones.bckgrndmsc find . -name latest.json
```

then `adb shell run-as com.chrislanejones.bckgrndmsc cat <that path>`.

If AudioWorklet fails: check `isSecureContext` and the origin on the diagnostics screen,
then the asset rows (a 404 or a hash mismatch), then whether `/build/engine-worklet.js`
loads, before considering any other audio engine.

## 5. Acceptance checklist

Ticked only where proven; the rest need the Pixel 5.

- [x] NativePHP Mobile shell created
- [ ] Android application launches
- [ ] React application loads (in the emulated WebView: yes)
- [ ] Rust/WASM engine initializes (in the emulated WebView: yes)
- [ ] All eight stems play (in the emulated WebView: yes, measured)
- [ ] Scene controls work
- [ ] Packaged app works in airplane mode (emulated: no request leaves 127.0.0.1)
- [x] Debug APK produced (cloud session, 12-02-2026: 110 MB, arm64-v8a, PHP 8.4.28)
- [x] Desktop and web builds remain unaffected (root PHPUnit unchanged, typecheck, lint)

## What was verified before the device (12-02-2026, cloud session)

See the session log entry "Mobile Night 1". In short: the mobile tests and the shared
API tests pass against the mobile kernel on PHP 8.4; `tools/verify-webview.mjs` (Pixel 5
profile, Android routing emulated) passes 31/31; the root suites are unchanged; and
`native:run android` built a 110 MB arm64 debug APK with PHP 8.4.28. Nothing has run on
a real phone yet.

### Installing that APK without building it yourself

The APK from the cloud session can be sideloaded: copy `app-debug.apk` to the phone,
open it, and allow "Install unknown apps" for the app you opened it from when asked.
It's signed with a throwaway debug key, so a later build from your machine needs
`adb uninstall com.chrislanejones.bckgrndmsc` first (Android refuses an update signed
by a different key).
