# Mobile: NativePHP Mobile shell

> **Since 12-06-2026 there are no "Mobile Nights".** The phone app isn't a separate
> app. It's the shared app in a thin NativePHP Mobile shell (ADR-035). Phone work now
> happens as shared platform adapters (Night 17) and compatibility and packaging tests
> (Night 18). Platform code here is limited to file access, sharing, the audio
> lifecycle and packaging.

bckgrnd-msc on Android (and later iOS), from the same React UI, Rust/WASM engine and
PHP music library as the web and desktop builds. Decision record:
[ADR-031](../adr/031-the-mobile-shell-is-its-own-laravel-app-fed-by-a-sync-step.md).
Building and installing: [MOBILE_BUILD.md](MOBILE_BUILD.md). The phone workspace and
native files (Night 2): [MOBILE_NIGHT2_SPEC.md](MOBILE_NIGHT2_SPEC.md) and
[ADR-032](../adr/032-the-phone-app-fills-the-webviews-file-gaps-and-keeps-projects-in-php-storage.md).
The arrangement WAV export on the phone (Night 3):
[MOBILE_NIGHT3_SPEC.md](MOBILE_NIGHT3_SPEC.md) and ADR-033. Integration, the toolbar and
bridge fixes, and the hardware checklist (Night 4): [MOBILE_NIGHT4_SPEC.md](MOBILE_NIGHT4_SPEC.md),
[PIXEL5_ACCEPTANCE.md](PIXEL5_ACCEPTANCE.md). Open items: [MOBILE_PARKING_LOT.md](MOBILE_PARKING_LOT.md). Night 1's first build and
the device test: [NIGHT1.md](NIGHT1.md).

## Layout

```
bckgrnd-msc/
  app/ contracts/ frontend/ engine-core/ public/   shared sources (unchanged)
  mobile/                                           NativePHP Mobile 4.9 shell
    composer.json         Laravel 12, nativephp/mobile, mobile-ui, mobile-share, a document
                          picker plugin (both pinned); platform PHP 8.4.1
    config/nativephp.php  app id, version, orientation, appearance
    routes/               the shared API, the page, /diagnostics, the .wasm route,
                          /api/mobile/projects and /api/mobile/files
    app/Http/Controllers/ WasmAssetController, DiagnosticsController, MobileProjectController,
                          MobileFileController (mobile-only)
    app/Http/Middleware/  GuardNativeBridge: the page can't call native functions (Night 4)
    resources/views/      diagnostics.blade.php, platform-head.blade.php (app.blade.php is synced)
    public/diagnostics.js the diagnostics screen's WebView half
    public/mobile-shell.js    the WebView's file chooser and download stand-ins (ADR-032)
    scripts/sync-shared.mjs   copies shared code and built assets in (gitignored)
    tools/verify-webview.mjs  Pixel 5 browser check with Android request routing
    tests/                mobile tests; mobile/phpunit.xml also runs the root API tests
    nativephp/            generated Android/iOS projects (gitignored, native:install)
```

What `sync-shared.mjs` copies is listed at the top of the script; `mobile/.gitignore`
lists the same paths. Edit the originals at the root, never the copies.

## How a request is served on Android

The WebView loads `http://127.0.0.1/`, which Chromium treats as a secure context, so
`AudioWorklet` exists. NativePHP intercepts every 127.0.0.1 request
(`WebViewManager.shouldInterceptRequest`):

- URLs ending in `.js .css .png .jpg .jpeg .gif .svg .woff .woff2 .ttf .eot .ico .json .map`
  are read straight from `public/` (`PHPWebViewClient.handleAssetRequest`).
- Everything else goes to the embedded PHP 8.4 and Laravel.

`.wasm` is not on the static list, so the engine request reaches Laravel. On a stock
Laravel app that is a 404 and the app has a UI and no sound. The shell's
`WasmAssetController` serves any `.wasm` under `public/` as `application/wasm`, confined
to `public/`. (The engine reads the bytes with `fetch().arrayBuffer()` and checks their
SHA-256 against `build-manifest.json`, so the MIME type itself doesn't matter today.)

Storage (`storage/`) lives in a `persisted_data` folder that survives app updates, so
presets saved through the shared `PresetController` persist on the phone. The browser
project store (localStorage) persists in the WebView's profile.

## What the phone app adds

- The page includes `platform-head` (the shared page's `@includeIf`): a
  `bckgrnd-shell=mobile` mark, `viewport-fit=cover` and `mobile-shell.js`. The React app
  sees the mark and, on a phone-sized screen, shows the four workspaces (Mix, Pattern,
  Arrange, Projects) and saves projects through `/api/mobile/projects`.
- `mobile-shell.js` turns a file input's click into the system document picker and an
  `<a download>` into an upload plus a Save to device / Share sheet. Details in
  [MOBILE_NIGHT2_SPEC.md](MOBILE_NIGHT2_SPEC.md).

## Desktop-only pieces left out

- `/api/native/projects/{action}` and `NativeProjectController`: the desktop file bridge
  (native Open/Save dialogs, Reveal in folder), built on `nativephp/desktop`.
- The page's `bckgrnd-native-token`: NativePHP Mobile also sets
  `nativephp-internal.running`, so `resources/views/app.blade.php` now also requires
  `Native\Desktop\Dialog` to exist. Without that guard the phone UI would switch to the
  desktop project store and call the missing bridge.

On the phone, the picker, the Save dialog and the share sheet replace them (Night 2).

## Checks

| Command (from `mobile/`) | What it proves |
|---|---|
| `composer test` | Syncs, then mobile tests plus the root Track/Variation/Preset API tests against the mobile kernel |
| `node tools/verify-webview.mjs` | Pixel 5 profile, Android routing emulated: diagnostics pass, eight stems, the real app plays, no request leaves 127.0.0.1 |
| `/diagnostics` on the device | The same checks on the real WebView, audio output, PHP 8.4 and storage |

`verify-webview.mjs` cannot prove the real WebView build, Android audio output, the
POST body shim, or PHP 8.4 (it runs the local PHP CLI). That's the device checklist.

## Still untested on a real device

Device audio output, interruptions (calls, other apps), screen locking and
backgrounding, safe areas, two-finger gestures, the plugins' native pickers and share
sheet, and touch screen readers. The list is in
[MOBILE_PARKING_LOT.md](MOBILE_PARKING_LOT.md); Night 1's device test covers the audio
ones.

## iOS

Not built yet (needs a Mac with Xcode). The open risk is the origin: NativePHP's iOS
shell loads the app from a custom scheme, `php://127.0.0.1/`
(`setURLSchemeHandler(..., forURLScheme: "php")`), not `http://127.0.0.1`. `AudioWorklet`
only exists in a secure context, and whether WebKit counts a `WKURLSchemeHandler` scheme
as one is not established here. If `isSecureContext` is false on the diagnostics
screen, the engine cannot start on iOS, and that becomes the first iOS task (before
considering any other audio engine). Also: NativePHP's iOS icon wants 1024 px;
`public/icon.png` is 512 px.
