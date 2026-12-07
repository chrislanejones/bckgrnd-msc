# Mobile Night 3: the arrangement export, on the phone

12-03-2026, 2:17 AM. Branch `claude/clever-franklin-9sjuqd` from main `43ff4ae`.

## Why this isn't "Mobile Night 1" again

Tonight's brief asked for a NativePHP Mobile proof of concept: an isolated shell, a
diagnostics screen, a first phone layout and a debug APK. All of that is already on main:

| The brief asked for | Already on main |
|---|---|
| An isolated NativePHP Mobile shell | `mobile/`, ADR-031 (Mobile Night 1, PR #20) |
| A diagnostics screen | `/diagnostics`, `mobile/public/diagnostics.js` |
| `.wasm` served, secure context, AudioWorklet | `WasmAssetController`; origin `http://127.0.0.1` |
| Viewport, safe areas, touch targets | The four phone workspaces (Mobile Night 2, PR #20/#21) |
| Native WAV sharing ("Mobile Night 2") | Done in Mobile Night 2 (ADR-032) |
| MOBILE_BUILD.md, MOBILE_PARKING_LOT.md | Both exist; this file is tonight's spec |
| A debug APK | Built twice in cloud sessions (110 MB, then 124 MB); never on a phone |

What was missing is the brief's own reason for tonight: **PR #19's Night 14 offline WAV
rendering wasn't on main, so it wasn't on the phone.** PR #19 can't merge as it is. It
branches before PR #18 and carries its own Night 13 player (`arrangement.rs`, end modes,
a different wire format), while main merged PR #18's (`arrange.rs`, ADR-030). The two
conflict in 14 files, `lib.rs`, `scheduler.rs`, `engine.ts`, `instrument.ts` and the
worklet among them, and both claim ADR-031.

Decision (Chris, 2:30 AM): keep main's Night 13 and port Night 14 onto it, then put it
through the phone checks and build the APK.

## What was built

| Piece | Where |
|---|---|
| End sample, noise reset | `engine-core/src/arrange.rs`, `dsp.rs`, `lib.rs`; `render_tests.rs` (5) |
| Offline renderer | `frontend/lib/arrangement-renderer.ts` |
| Worker streaming, Blob | `frontend/export-worker.ts`, `frontend/lib/export.ts` |
| Export UI (Current mix / Arrangement) | `frontend/ui/ExportSource.tsx` in the shared `ProjectPanel`, 44 px on the phone |
| Shared runtime for the MCP | `frontend/lib/shared.ts` |
| Checks | `tools/check-arrangement-render.mjs` (35), `tools/verify-ui-export.mjs`, a new step in `mobile/tools/verify-webview.mjs` |
| Decision record | ADR-033; `docs/NIGHT14_SPEC.md` Results |

Nothing in `mobile/` changed except the WebView check: the phone's Projects page is
the same `ProjectPanel`, the export worker is a `.js` under `public/build` (served
straight from `public/` on Android), the engine bytes come through the `.wasm` route,
and the finished WAV goes out through ADR-032's chunked upload and share sheet.

## Results

See the session log entry "Mobile Night 3" for the full gate table. In short:

- The emulated WebView (Pixel 5 profile, Android request routing) renders an
  arrangement from the Projects page: 16 bars at 126 BPM, 1,559,040 frames against
  1,558,857 nominal, 5.9 MB, out to the outbox and the share sheet. 52/52 checks.
- Debug APK built from `3e4e90e`: `mobile/nativephp/android/app/build/outputs/apk/debug/app-debug.apk`,
  110,787,352 bytes, SHA-256
  `8700a9a45fbcf7c5c4d24b7eff051d563d0f3c3c296dab067fa95be9a29de796`, arm64-v8a, target
  SDK 36, embedded PHP 8.4.28, engine wasm SHA-256 `7e2d6780…f931fa` (the same bytes as
  `public/wasm`). It's signed with this container's throwaway debug key.
- **No phone was attached.** Nothing here was heard, touched or timed on a device.

## Acceptance (tonight's brief, honestly)

- [x] Isolated mobile branch (`claude/clever-franklin-9sjuqd`; the session can push only there)
- [x] NativePHP Mobile installed (on main since Mobile Night 1)
- [x] Android toolchain configured (this container: PHP 8.4.11, SDK 36, NDK 27, JDK 21)
- [x] Shared React app loads (emulated WebView)
- [x] Rust/WASM initializes (emulated WebView)
- [x] AudioWorklet initializes (emulated WebView)
- [x] All eight stems play (emulated: measured levels for all eight)
- [ ] Scenes and fills tested on the phone (engine and browser checks only)
- [ ] Packaged offline operation verified on the phone (emulated: no request leaves 127.0.0.1)
- [x] Android debug APK generated (built in the cloud container; not installed anywhere)
- [x] Desktop and web compatibility preserved (see the session log's gates)
- [x] Remaining mobile issues documented (MOBILE_PARKING_LOT.md)
