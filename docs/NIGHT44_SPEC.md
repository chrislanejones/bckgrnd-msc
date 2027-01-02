# Night 44: see the sidechain working (1.1)

The **Side** tab's GR meter shows the deepest dip of the moment. It can't show whether the
music gets back up before the next kick, which is the open question about Deep Pump.

## What's new

A **Dip** row under GR, in every layout:

- **One bar of the real gain**, hanging from the top: deeper is further down. It writes over
  itself every bar, so steady pumps stand still, with a line where the music is now.
- **Still down**: how much of the dip is left when the next kick lands, over the last four kicks.
- Empty, with a dash, while bypassed or stopped. A cut kick draws a flat line and no number.
- The scale is 12 dB, or 24 dB when Amount is over 12.
- A screen reader hears "still 3.0 dB down when the next kick lands".

Nothing is calculated from the knobs: the curve is what the engine reports.

## How

| Part | Change |
|---|---|
| `frontend/worklets/engine-processor.ts` | Reads the engine's reduction four times per telemetry frame (about every 9 ms) instead of once. Slots 24 to 28 are new. The GR reading is the deepest of the four, as before |
| `frontend/lib/pump.ts` | The bar and the "still down" number. No drawing, so it is tested alone |
| `frontend/ui/PumpTrace.tsx` | Draws it on a canvas, without a React render |

The engine, the presets, the contracts and the project format are unchanged, so the MCP needs
nothing.

## Checks, on `7858352`

| Check | Result |
|---|---|
| Live "still down" against Night 43's offline number, Deep Pump on Warehouse | 3.0 and 2.9 dB |
| A known pump fed to the trace | Right within 0.2 dB, on the beats, no drift over ten bars |
| Web and desktop suites, and the checks beside them, run one by one | All pass |
| PHPUnit on PHP 8.4, app / phone | 395 (2 skipped) / 51 |
| Phone WebView, **emulated** | Pass |

Rust wasn't run: the engine didn't change.

Two checks failed first because of this machine, not the app: `verify-projects` imports a file from
a folder with an "é" in its name, which Chromium can't open without a UTF-8 locale
(`LANG=C.UTF-8`); and the portable PHP 8.4 has no `xmlwriter`, which PHPUnit asks for at start.

## The test build, `1.1.0-dev.41`

Built from `7858352`. Replaces `dev.40`. Desktop build `8e16a6ea7431`, web build `f6097efc7c61`.
Installed on a virtual display:

| Check | Result |
|---|---|
| The dip with Deep Pump, Tight Bass and Kick Space, stopping, quitting, `.deb` | Pass: -3.1, -0.1 and -1.0 dB |
| Import, save, export, stems, failed save, quit, `.deb` | Pass |
| An edit just before a track switch; a hand edit after a sweep, `.deb` | Pass |
| 1.0.0 → dev.41 → 1.0.0 → dev.41, `.deb` | No save lost. With Night 34's 1.0.0, not the one to be released |
| Installing over `dev.40` | Installs |
| The tar | The same app files as the `.deb`. Not started |

**Not run:** listening, a real desktop or touch screen, any phone, Safari, Firefox, Windows, macOS, iOS.
