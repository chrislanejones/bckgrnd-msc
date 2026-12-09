# Pixel 5 acceptance (Android hardware)

A manual run on a real phone, written for Mobile Night 4 because no device could be
reached from the cloud session. Nothing on this list has been verified on hardware yet.
Chromium with a Pixel 5 profile (`mobile/tools/verify-webview.mjs`) is **not** evidence
for any row here. Its job is to catch regressions before the phone. It can't hear,
touch or time anything.

Record every row as **pass**, **fail** (with what happened) or **not run** (with why).
"Looked fine" isn't a result. Where a row asks for a number, write the number.

## Before you start

1. **Back up the projects on the phone.** A build signed by another machine (the
   cloud session's debug key, or a new laptop) can't update the installed app:
   Android refuses it, and the only way past is `adb uninstall`, which deletes the
   app's data. Projects live in the app's `storage/app/projects`. Open each one and
   use Projects → **Download project file** to copy it out first.
2. Build from the integration branch (see [MOBILE_BUILD.md](MOBILE_BUILD.md), "Every
   build"), or install the APK named in the session log. Write down:

   | Fact | Value |
   |---|---|
   | Source commit (`git rev-parse HEAD`) | |
   | APK SHA-256 (`sha256sum app-debug.apk`) | |
   | APK size (bytes) | |
   | Engine wasm SHA-256 (`public/wasm/bckgrnd_msc_engine_bg.wasm`) | |
   | PHP in the app (`/diagnostics`, Runtime) | |
   | Android version, security patch | |
   | WebView version (`/diagnostics`, WebView) | |

3. Install: `adb install -r mobile/nativephp/android/app/build/outputs/apk/debug/app-debug.apk`.
   If it fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, see step 1 before you
   uninstall.
4. Have wired headphones or a Bluetooth headset, a second app that plays audio, and
   a second app that accepts a shared WAV (Files, Drive or a messenger).

## 1. Diagnostics first

The app opens on Mix. Go to Projects and tap **App diagnostics** at the foot of the page.

- [ ] Every load check passes (secure context, AudioWorklet, local assets, wasm compile).
- [ ] **Run audio test**: the summary ends "diagnostics: pass", and all eight stems
      show a level.
- [ ] Record: audio-clock lag (ms), telemetry cadence, JS heap.
- [ ] **Save report to the app**, then pull it:
      `adb shell run-as com.chrislanejones.bckgrndmsc find . -name latest.json`.
      Attach the JSON to the session log.

## 2. Audio engine (by ear)

| # | Check | How |
|---|---|---|
| 2.1 | All eight stems play | Mix: mute and unmute each stem, one at a time. Each mute must be audible |
| 2.2 | Scenes | Full, Sparse, Build, Drop: each lands on the next bar line, without a click |
| 2.3 | Rise | Rise over 2, 4 and 8 bars: the build ramps and lands on the bar |
| 2.4 | Fills | A bar fill and a one-beat fill: each plays once and lands on the downbeat |
| 2.5 | Beat Repeat and held effects | Hold Beat Repeat; let go: it stops on release, with no stuck loop |
| 2.6 | Two fingers | Hold two effect pads with two fingers at once; release one, then the other |
| 2.7 | Arrangement playback | Arrange: make an arrangement from a take, Play. The playhead follows; it ends by itself |
| 2.8 | Ten minutes | Play for 10 minutes with the screen on. Record any dropout (time, what you were doing) and the phone's warmth |

## 3. Native functionality

| # | Check | How |
|---|---|---|
| 3.1 | Save and reopen | Save a project; force-stop the app; reopen it; the project is there and plays |
| 3.2 | Document picker | Projects → **Import project file**: the system picker opens; pick a saved `.json`; it loads |
| 3.3 | Export arrangement JSON | Arrange → Save: the Save dialog opens; save to Downloads; open it in Files |
| 3.4 | Render arrangement WAV | Projects → Export → Arrangement → Render. Record: length (bars, BPM), render time (s), file size |
| 3.5 | Share WAV | The share sheet opens after the render; send it to another app; it plays there |
| 3.6 | Offline | Airplane mode on, Wi-Fi off. Force-stop, launch, play, render. Nothing should need the network |

## 4. Phone behaviour

| # | Check | How |
|---|---|---|
| 4.1 | Rotation | Rotate on each of Mix, Pattern, Arrange and Projects: nothing is clipped, playback carries on |
| 4.2 | Back | Android back closes a sheet first, then leaves the workspace, then the app |
| 4.3 | Screen lock | Lock while playing: the deck stops (by design, ADR-032). Unlock: the page says why it stopped; Play works |
| 4.4 | Background | Home while playing: the deck stops. Return: same as 4.3 |
| 4.5 | Headphones | Unplug wired headphones, or switch a Bluetooth headset off, while playing. Record what happens (stop, route to speaker, silence) |
| 4.6 | Another app's audio | Start music in another app while playing. Record what happens |
| 4.7 | Status bar and gesture bar | Nothing sits under the status bar or the gesture bar, in portrait or landscape |
| 4.8 | Arrange toolbar | Arrange, editing, portrait: the Snap control (1/16, Beat or Bar) is in view without scrolling |

## 5. What to send back

The diagnostics JSON, the table in "Before you start", each row's result, and any
screenshot of a failure (`adb exec-out screencap -p > shot.png`). Add a "Mobile
Night 4 hardware run" entry to SESSION_LOG.md and move anything that failed into
[MOBILE_PARKING_LOT.md](MOBILE_PARKING_LOT.md).
