# Mobile parking lot

Open items for the phone app, newest first. Mobile Night 1's list started in the root
[PARKING_LOT.md](../../PARKING_LOT.md) ("Found on Mobile Night 1"); what is still open
from it is carried here so the mobile work has one list.

## Not verified yet (needs the Pixel 5, or an iPhone)

Everything below passed in Chromium with a Pixel 5 profile and Android's request
routing emulated (`mobile/tools/verify-webview.mjs`, 55 checks since Mobile Night 4), and
nowhere else.

- Physical Android playback: eight stems, scene transitions, Rise, Fill, Beat Repeat,
  arrangement playback, by ear and on the diagnostics screen.
- The two plugins' native halves: the document picker, the Save dialog, the share
  sheet. The routes, uploads and events behind them are tested; the Kotlin is not.
- Touch on glass: the stem sliders, the drum grid, held pads with two fingers, the
  vertical faders in landscape.
- The safe-area insets (`--inset-*`) on the Pixel 5's status and gesture bars.
- Back: Android's back button through sheets, workspaces and out of the app.
- Backgrounding, screen lock, an incoming call, another app's audio: the deck stops and
  the page says why. Unverified on a real lifecycle.
- WAV export time and memory on the phone. Desktop Chromium: 18.8 MB JS heap while
  playing on Mix, 60 fps. The diagnostics screen now reports both on the device.
- Arrangement export on the phone (Mobile Night 3): render time, memory and heat for a
  long arrangement. A 16-bar render took seconds on desktop Chromium; the Pixel 5's
  worker is slower, and the finished WAV is held as Blob parts then uploaded whole
  (30-minute cap, about 346 MB at 48 kHz).
- Offline (airplane mode) with the plugins in the build.
- Everything on iOS (see below).

## Under ADR-035: one shared app (12-06-2026)

Read every item here through [ADR-035](../adr/035-one-shared-application-in-thin-nativephp-shells.md):
a fix belongs in the shared app or behind a shared adapter, not in phone-only code.

- **The phone app has its own phone layout.** `workspaces = mobileShell && phone`
  (`frontend/app.tsx`) gives the app Mix, Pattern, Arrange and Projects, while the
  browser on the same phone gets Perform, Mix and Edit. About 85 `[data-shell="mobile"]`
  rules style it. Pick one responsive phone layout, chosen by screen and input, and keep
  `data-shell` for what only the shell has (insets, file sheets). (Night 17)
- **Continuous background audio and lock-screen controls** would need a foreground
  service and a MediaSession: native code. Only if it proves strictly necessary, and
  then as one adapter (the audio lifecycle) with its own ADR, probably as a NativePHP
  plugin. Not a phone-app feature. (Night 17 decision)
- **iOS** is a packaging and compatibility target of the same shell (Night 18), not an
  app to build. The items under "iOS" below are its checklist.

## Found on Mobile Night 4 (12-05-2026)

- **Still no hardware run.** No computer, so no phone, was attached to the session.
  [PIXEL5_ACCEPTANCE.md](PIXEL5_ACCEPTANCE.md) is the checklist; every row in "Not
  verified yet" above is still open. (blocker for an Android release)
- **The APK ships dev packages.** About 20 MB raw of faker, phpunit, psysh and a
  `.phpunit.result.cache` in `laravel_bundle.zip`: NativePHP packages `mobile/vendor` as it
  is. Build release APKs from a `--no-dev` vendor. (size, release)
- **Debug dex is 83 MB of the 110 MB.** No R8 in a debug build. Measure a release build
  (`native:package`) before deciding anything else about size. (size)
- **The public/icon.png launcher icon is soft** (a 512 px upscale). Re-rendering it from
  `public/favicon.svg` would sharpen Android and desktop; it changes a shipped asset, so
  not tonight. (polish)
- **Snap on the phone is a native picker**, not the segmented control: one tap more
  than before to change it. If a tester finds that slow, a cycle button is the
  alternative. (UI)
- **Two `.env` files can disagree.** `mobile/.env` is gitignored and wins over
  `.env.example`; a checkout from Night 1–3 still opens on `/diagnostics`. (build)

## Found on Mobile Night 3 (12-03-2026)

- **The phone holds a whole arrangement WAV twice.** The export worker streams 64 Ki-frame
  chunks, but the page keeps them as Blob parts, then `mobile-shell.js` reads the Blob to
  upload it in 4 MB chunks. A 30-minute export is ~346 MB at 48 kHz, which a Pixel 5
  WebView may not survive. Streaming the worker's chunks straight to the outbox upload
  would hold one chunk at a time. Measure on the device first. (mobile, export)
- **No progress on the phone's share sheet while uploading.** The render shows progress;
  the upload that follows it doesn't. (mobile UI)
- **The cloud container's PHP 8.4 lacked GD**, which `native:run` needs for the launcher
  icon. Now in MOBILE_BUILD.md's setup table. (toolchain)

## Found on Mobile Night 2 (12-03-2026)

- **Background audio is deferred, so the deck stops in the background.** NativePHP
  never pauses the WebView, so audio kept playing behind the home screen with nothing
  holding the process (no foreground service, no media session): Android could kill it
  mid-song. The phone app now stops on `visibilitychange`/`pagehide`, which also
  releases held effects and cancels a pending fill. Continuous playback needs a
  foreground service and a MediaSession (lock-screen controls): a plugin of our own.
- ~~**The arrangement toolbar clips "Snap" at 393 px**~~ Fixed on Mobile Night 4: two rows
  below 900 px, Snap one native picker in the first (MOBILE_NIGHT4_SPEC.md).
- **"Mix to the next track" scrolls** below the scene and pad panels on Mix in portrait.
  Kept rather than dropped; a fifth home for it is a design question.
- ~~**The web build's phone layout still has the "02/16" overlap**~~ Fixed on Mobile
  Night 4: the bar count sits at the top row's right end; below 380 px the part chips
  show initials (they ran under the events toggle at 320 px too).
- **Projects saved in a browser and on the phone live apart** (IndexedDB against
  `storage/app/projects`). The project file moves them, as between browser and desktop.
- ~~**`DocumentPicker.Save` takes any source path** from the page~~ Closed on Mobile
  Night 4: `GuardNativeBridge` refuses every web-view bridge call (ADR-032 amendment).
  **Still to do:** the upstream issue on smronju/nativephp-document-picker (confine
  `source_path`; strip separators from iOS's `suggested_name`).
- **Plugin bumps need a re-read.** Both are pinned to exact versions in
  `mobile/composer.json`; the picker is third-party native code.
- **The stand-ins patch three browser APIs** (`HTMLInputElement.click`,
  `HTMLAnchorElement.click`, `URL.createObjectURL`). If NativePHP ships a file chooser
  or a download handler, retire the matching half (ADR-032's pre-mortem).
- **Root `verify-projects.mjs` ignored `PLAYWRIGHT_CHROMIUM`;** fixed tonight. It then
  stopped at a check that also fails on the pre-Night-2 build: root
  [PARKING_LOT.md](../../PARKING_LOT.md), "Found on Mobile Night 2".
- **Under `native:jump`, `nativephp_call` exists and relays to the phone,** so PHP can't
  tell "on a device" from "on the dev machine" by that function. The file routes call the
  bridge unconditionally; off a device with no Jump session the call fails.

## iOS

- **Origin and secure context.** NativePHP's iOS app loads `php://127.0.0.1`
  (a `WKURLSchemeHandler`). Whether WebKit treats it as a secure context, and so exposes
  `AudioWorklet`, is unverified. First iOS check: `isSecureContext` on `/diagnostics`.
- **Picked files** arrive as the system's copy in `tmp/<bundle>-Inbox/`
  (`asCopy: true`); `MobileFileController::isPickedCopy` allows that path. Unverified.
- iOS raises the same `native-event` the stand-ins listen for (NativePHP.swift).
- No back button: the history entries the workspaces push are harmless there.
- The icon wants 1024 px. A source is ready: `mobile/resources/icons/icon-ios-1024.png`
  (opaque, full-bleed, from `public/favicon.svg`). Wire it in when the iOS project exists.
- Builds need a Mac (see [MOBILE_BUILD.md](MOBILE_BUILD.md)).

## Carried from Mobile Night 1

- `.wasm` is not on NativePHP's static list (served by `WasmAssetController`); worth
  reporting upstream with `.mjs`.
- NativePHP installs the host's PHP on the phone unless `mobile/nativephp.lock` holds,
  and rewrites the lock on a mismatch. Build with PHP 8.4; watch `git diff`.
- NativePHP needs `rsync` on the build machine.
- Two root `TrackApiTest` cases fail on PHP 8.3 (rounding); both pass on 8.4.
- ~~`ProjectFilesTest::test_failed_write_keeps_previous_bytes` fails when run as root.~~
  Mobile Night 4: it skips with the reason under root, and passes as a normal user.

## Night 17 (12-09-2026)

- **Bridge guard fixed fail-closed** (`84a457e`, `340a353`): a malformed method override
  (`?_method=POST1`) no longer reaches `NativeCallController`. Any verb on
  `_native/api/call` is 403; an unreadable method is 400 `AMBIGUOUS_REQUEST`. On the
  Pixel 5, confirm the picker, Save to device and Share still work (they're in-process
  PHP calls, which the guard doesn't see) and `/diagnostics` still loads.
- **Unsigned device events**: `/_native/api/events` checks signatures only with
  `NATIVEPHP_EVENTS_SIGNED=1`. Set it in the phone build and confirm `mobile-shell.js`
  still receives its events on the device.
- The phone's `/api/health` now reports `presetsWritable: true` (#27).
- Not run tonight: any APK build, the WebView check on a device, `PIXEL5_ACCEPTANCE.md`.
  No device was attached to the cloud session.
