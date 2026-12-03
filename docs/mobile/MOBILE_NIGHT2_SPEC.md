# Mobile Night 2: the mobile workspace and native files

The plan: make the phone app usable. Four workspaces, touch controls, native files,
WAV export and sharing, audio that survives the phone's lifecycle, an honest iOS
position, and a new debug APK. Built 12-03-2026 in a cloud session with no phone
attached, so **nothing here has run on a Pixel 5 yet**: everything marked "emulated"
ran in Chromium with a Pixel 5 profile and Android's request routing
(`mobile/tools/verify-webview.mjs`).

Night 1's gate ("don't start UI work if the engine is unreliable"): the engine has
passed every emulated check both nights, and has never been tried on hardware. No
evidence of unreliability, but no device evidence either. The UI work was kept inside
the shell so it can be backed out without touching web or desktop.

## A. The mobile workspace

`frontend/app.tsx` with `data-shell="mobile"`, set only when the page carries the
mobile shell's mark (`<meta name="bckgrnd-shell" content="mobile">`, from
`mobile/resources/views/platform-head.blade.php`) and the screen is phone-sized. Same
React app, same panels, same state. Web and desktop phones keep Perform, Mix and Edit.

| Workspace | What it holds |
|---|---|
| **Mix** | Portrait: eight stem rows (name, level slider with its meter, S, Cut), All/Drums/Music, scenes with Fill and Rise, the deck's pads, Hold FX and Loop, then Mix to the next track. Landscape: the eight vertical channel strips in one row |
| **Pattern** | The pattern editor as a page (the existing phone Edit view) |
| **Arrange** | Take events and the arrangement editor as one page |
| **Projects** | The Projects dialog's contents as a page: name, Save, Save As, New, Import, project file, Export WAV, saved list with Recover and Previous |

- **Compact transport**, fixed: library, play, track name over "Bar 05/16" or
  "Stopped", record, projects status (goes to Projects), inspector. 56 px plus the top
  inset in portrait, 48 px in landscape. No part chips and no meter, so the Night 1
  "02/16" overlap can't happen here.
- **Tabs**: a bottom bar in portrait, a rail down the left in landscape, Panic apart at
  the end of either.
- **Safe areas**: Android hands the system-bar insets to the page as `--inset-*` CSS
  variables (NativePHP's `MainActivity`), iOS as `env(safe-area-inset-*)`; the larger
  wins. The shell's viewport has `viewport-fit=cover`.
- **Back**: Android's back button walks the WebView history (NativePHP: `goBack`, else
  close). One history entry stands above the page while a sheet or a non-Mix workspace
  shows: back closes the sheet, then returns to Mix, then leaves the app. The Save /
  Share sheet adds its own entry, so back closes it first.
- **Rotation**: portrait swaps to landscape without reloading (NativePHP handles the
  configuration change); held effects and bends are released on the swap.

## B. Native files

NativePHP 4.9's Android WebView has no file chooser and no download handler: the
existing Import buttons open nothing and every export saves nothing. ADR-032 (draft).

| Need | How, on the phone |
|---|---|
| Project persistence | `MobileProjectStore` → `POST /api/mobile/projects/{list,write,recover,remove}` → the shared `ProjectFiles` (as desktop), in `storage/app/projects`, kept by NativePHP across updates. Same compare-and-swap, previous revision and recovery copies |
| Save / Save As | Unchanged UI and logic; the store is PHP's |
| Recovery | Unchanged: recovery copies on edit, flushed when the app is hidden |
| Import (project, take, arrangement) | `mobile-shell.js` answers the file input's click with the system document picker (`DocumentPicker.Pick`); the chosen file's copy comes back through `GET /api/mobile/files/picked` (only the picker's copy directory, 16 MB, UTF-8) and is handed to the input as a `File`. The page's readers and validators run unchanged |
| Export (project file, take, arrangement JSON, WAV) | `mobile-shell.js` catches the `<a download>`, uploads the bytes in 4 MB chunks to `storage/app/outbox/<id>/`, and shows a sheet: **Save to device** (`DocumentPicker.Save`, the system Save dialog) or **Share** (`Share.File`, the share sheet) |

Plugins (pinned): `nativephp/mobile-share` 1.1.1, official; `smronju/nativephp-document-picker`
1.1.2, third party, MIT, native code read before adoption. NativePHP has no official
picker. Browser IndexedDB and the desktop file bridge are unchanged.

## C. Audio reliability

| Case | Behaviour |
|---|---|
| App to the background (home, app switch, lock, a full-screen call) | The deck stops (`visibilitychange` / `pagehide`), which releases held effects and cancels a pending fill; on return: "Stopped when the app went to the background." NativePHP doesn't pause the WebView, so without this the music played on with nothing keeping the app alive |
| AudioContext suspended or interrupted by the system | Existing: "Audio is interrupted … Resume Audio" |
| A finger lifted elsewhere, a cancelled touch, a lost capture | Existing: pads release on pointer up, cancel, lost capture, blur and hidden |
| Rotation | Releases held effects and the tempo bend |
| A held effect the page forgot | Existing: the engine drops a gesture after 3 s without a renewal |

Measured, emulated (desktop CPU): 60 fps while playing on Mix, p95 frame 16.8 ms, JS
heap 18.8 MB. The diagnostics screen now records frame rate, slow frames and JS heap
during its audio test, so the Pixel 5 run will give the device's numbers.

Deferred, as planned: continuous background audio and lock-screen controls (a
foreground service and a MediaSession).

## D. iOS

Reviewed, not built (no Mac). Details in [MOBILE_PARKING_LOT.md](MOBILE_PARKING_LOT.md):
the `php://` origin's secure context is the open question; the picker's iOS copy path
and the `native-event` dispatch were read in the sources; the back history is
harmless without a back button. Requirements in [MOBILE_BUILD.md](MOBILE_BUILD.md).
**No iOS compatibility is claimed.**

## E. Verification

| Check | Result |
|---|---|
| Physical Android playback | **Not run** (no phone attached) |
| Eight stems and scene transitions | Emulated: diagnostics, all eight stems, 0 late frames |
| Touch mixer | Emulated: slider sets a level (50%), Cut and Bring in by tap |
| Pattern editing | Emulated: a drum step toggles by tap |
| Project save and reopen | Emulated: Save writes `storage/app/projects`, survives a reload, reopens |
| JSON import/export (project, arrangement) | Emulated: out through the sheet, in through a picked copy; the picked copy is removed; other paths refused |
| WAV export and sharing | Emulated: 5.6 MB WAV, two chunks, RIFF/WAVE in the outbox, share sheet called |
| Offline | Emulated: no request leaves 127.0.0.1 |
| Audio interruption recovery | Emulated: background stops the deck and says so |
| Back, landscape | Emulated: back closes the sheet, then Pattern → Mix; eight faders in one row with the rail |
| Mobile PHPUnit (PHP 8.4.11) | OK, 36 tests, 501 assertions |
| Desktop and browser regressions | `verify:desktop`: contract, scenes, recording, arrangement, editing, typecheck, lint, ui, editor, audio ok. PHPUnit 320 of 321 (the root-uid case). Projects stops at a check that fails the same way on the pre-Night-2 build (root PARKING_LOT.md) |
| Debug APK | Built: 124 MB, PHP 8.4.28, both plugins compiled in, no permissions from them. Details in SESSION_LOG.md, "Mobile Night 2" |

## Not verified, and blockers

- **Everything on hardware.** The Pixel 5 checklist in [NIGHT1.md](NIGHT1.md) section 4
  still stands, plus: the picker, Save dialog and share sheet; touch on glass; back;
  backgrounding; insets.
- The plugins' Kotlin has been compiled into the APK, never run.
- iOS: no Mac, so no build and no device.
