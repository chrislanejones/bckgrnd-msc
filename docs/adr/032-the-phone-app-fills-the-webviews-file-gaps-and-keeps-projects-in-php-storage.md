# ADR-032: The phone app fills the WebView's file gaps in its own shell, and keeps projects in PHP storage
Date: 2026-12-03   Status: draft

## Context
NativePHP Mobile 4.9's Android WebView has no file chooser (`onShowFileChooser` is not
implemented) and no download handler. So in the phone app the existing Import buttons
(project, take, arrangement) open nothing, and every Export (WAV, project file, take,
arrangement) is an `<a download>` click that saves nothing. NativePHP's core has no file
picker; its official `nativephp/mobile-share` plugin shares a file from app storage.
The WebView's request-body bridge caps one request at 16 MB, smaller than a WAV export.
The browser store keeps projects in IndexedDB, which the WebView may evict for space.

## Decision
- **Files in and out are the shell's job, not the shared UI's.** The mobile shell loads
  `mobile/public/mobile-shell.js` (from its own `platform-head` view, included by the
  shared page with `@includeIf`). It answers a click on a file input with the system
  document picker and hands the page a real `File` and a `change` event; it answers an
  `<a download>` of a blob with an upload to `storage/app/outbox` (4 MB chunks) and a
  sheet offering Save to device (the system Save dialog) or Share (the share sheet).
  The page's own readers and validators run unchanged.
- **Plugins, pinned to exact versions:** `nativephp/mobile-share` 1.1.1 (official) and
  `smronju/nativephp-document-picker` 1.1.2 (third party, MIT; its Kotlin and Swift
  were read before adoption: no permissions, picked files copied into the app cache,
  display names stripped of path separators).
- **Projects are saved through PHP** (`MobileProjectStore` → `/api/mobile/projects/*`
  → the shared `ProjectFiles`, as the desktop app does), in `storage/app/projects`,
  which NativePHP keeps in `persisted_data` across updates.
- The phone UI is `frontend/app.tsx` with `data-shell="mobile"`: four workspaces from
  the existing panels, not a second React app.

## Consequences
+ Web and desktop are untouched: the stand-ins and the store load only in the shell.
+ Every existing import and export works on the phone with its file format and
  validation unchanged; new ones will too, without a mobile branch in the UI.
+ One project-file implementation (ProjectFiles) serves desktop and phone.
- `mobile-shell.js` patches `HTMLInputElement.click`, `HTMLAnchorElement.click` and
  `URL.createObjectURL` in the WebView. A future UI that downloads some other way
  (a `fetch` + `showSaveFilePicker`, say) would bypass it.
- A third-party plugin's native code ships in the app; a version bump needs a re-read.
- Projects saved in a browser and on the phone live apart; the project file moves them.

## Alternatives rejected
- Branch each import/export in the shared UI for mobile: four call sites today, more
  later, and the shared bundle would learn mobile endpoints.
- Patch the generated Android project (`onShowFileChooser`, a `DownloadListener`):
  `native:install` regenerates it, and iOS would need its own.
- Keep projects in IndexedDB: works, but evictable and invisible to PHP.
- Write our own picker plugin: more native code to own; the one adopted is small.

## Pre-mortem
It is six months later and this was a mistake. Most likely reason: NativePHP added a
file chooser or download handling to its WebView, the native and the patched paths
both fired, and imports ran twice or downloads opened two sheets. Early warning sign:
a NativePHP release note mentioning `onShowFileChooser` or downloads; when one lands,
retire the matching half of `mobile-shell.js`.

## Amendment (Mobile Night 4, 12-05-2026): the page can't call the bridge itself
The re-read before adoption missed one thing. `DocumentPicker.Save` takes any
`source_path` that exists (Android) and joins `suggested_name` onto its staging path
unchecked (iOS). NativePHP exposes every bridge function to the WebView at
`POST /_native/api/call`, and its controller refuses only `AsyncTask.*` and `Ota.*`. So a
script in the page could offer `.env` or the database in a Save dialog: user-gated, but an
exfiltration path. `nativephp/mobile-share` confines its own paths. The picker doesn't.

- **Decision:** `mobile/app/Http/Middleware/GuardNativeBridge.php`, a global middleware,
  refuses every web-view bridge call (403 `NOT_FROM_THE_PAGE`) unless the method is in
  its `ALLOWED` list, which is empty. The app's native calls are all made by PHP, in
  process (`nativephp_call`), after `MobileFileController` has confined the path to the
  outbox, and they never pass through HTTP. The router decides whether a request reaches
  NativePHP's call controller, so no spelling of the URL gets round the check. Android's
  other JavaScript interfaces are a no-op `openDrawer` and the POST-body shim into this
  kernel.
- **Kept:** both plugins at their pinned versions. A patched fork would be native code to
  own; the gate closes the path the fix would close, for every plugin at once.
- **Tested:** `mobile/tests/Feature/NativeBridgeGuardTest.php`. The WebView check (55/55)
  shows the stand-ins never use `/_native/api/call`.
- **Consequence:** a future feature that wants a bridge call from JavaScript must name it
  in `ALLOWED`, which is the point at which its paths get reviewed.
- **Still open:** report upstream (smronju/nativephp-document-picker): confine
  `source_path` to the app cache and `storage/app`, as mobile-share does, and strip
  separators from `suggested_name` on iOS.
