# ADR-035: One shared application in thin NativePHP shells; no separate Android or iOS apps
Date: 2026-12-06   Status: accepted (2026-12-07)

## Context
NativePHP is how bckgrnd-msc is delivered to desktops and phones, not a reason to build
separate Android and iOS applications. The roadmap had grown dedicated mobile nights
(Mobile Nights 1–4, an "iOS and background audio" night), and each platform's needs
were starting to land as that platform's own code. An audit on 12-06-2026 (below) found
no Kotlin, Swift or Java of our own. It did find one duplicated piece of application
code: the phone app has its own phone layout.

## Decision
- **One of each, shared by every platform:** one React/TypeScript frontend, one
  Laravel/PHP backend, one Rust/WASM audio engine, one responsive design system, and one
  set of musical contracts (`contracts/`).
- **Delivery:** NativePHP Desktop (Linux, Windows, macOS), NativePHP Mobile (Android,
  iOS), Netlify for the browser. Each is a thin shell around the shared app.
- **Platform code only where strictly necessary**: file access, sharing, the audio
  lifecycle, packaging. It goes behind a shared adapter (one interface, one
  implementation per platform), using NativePHP and its existing plugins first. Native
  code of our own is the last resort, and its ADR says why nothing else would do.
- **Never:** an independent Android or iOS app, or a Swift, Kotlin, Flutter or React
  Native re-implementation of something the shared app already does.
- **Allowed:** platform-specific build, packaging and compatibility testing. Behaviour
  must still be verified on each platform before calling it release-ready. One package
  format doesn't make every platform behave the same.

## The platform-specific code today (audit, 12-06-2026)

| Code | Platform | Why it can't be shared | Verdict |
|---|---|---|---|
| `frontend/lib/native-projects.ts` stores (`NativeProjectStore`, `MobileProjectStore`, `BrowserProjectStore`) behind `ProjectStore` | all | Where projects live differs (files, PHP storage, IndexedDB) | **Adapter. Keep** |
| `isDesktop()` branches in `frontend/lib/projects.ts` (4 call sites: the linked project file, Save As, the mix WAV export, the arrangement WAV export) | desktop | Native file dialogs | Necessary, but outside the adapter. **Move behind `ProjectStore`** (Night 17) |
| `app/Http/Controllers/NativeProjectController.php`, `app/Providers/NativeAppServiceProvider.php`, `nativephp/preload.cjs` | desktop | NativePHP Desktop's file bridge and window setup | **Shell. Keep** |
| `mobile/public/mobile-shell.js` | Android, iOS | The WebView has no file chooser or downloads (ADR-032); the deck stops in the background | **Adapter (files, audio lifecycle). Keep** |
| `mobile/app/Http/Controllers/MobileFileController.php`, `MobileProjectController.php` | Android, iOS | The plugin calls and PHP storage behind the stand-ins | **Adapter. Keep** |
| `mobile/app/Http/Middleware/GuardNativeBridge.php` | Android, iOS | Closes the WebView's access to the native bridge (ADR-032 amendment) | **Shell security. Keep** |
| `WasmAssetController`, `/diagnostics`, `tools/webview-router.php`, `verify-webview.mjs` | Android, iOS | `.wasm` isn't on the WebView's static list; device checks and tests | **Shell, tests. Keep** |
| `nativephp/mobile-share` 1.1.1, `smronju/nativephp-document-picker` 1.1.2 | Android, iOS | Existing plugins; their native code is theirs, pinned | **Keep. No native code of ours** |
| **The phone app's layout**: `workspaces = mobileShell && phone` in `frontend/app.tsx` (Mix, Pattern, Arrange, Projects; the browser on the same phone gets Perform, Mix, Edit) and about 85 `[data-shell="mobile"]` rules in `frontend/styles.css` | Android, iOS | **Nothing.** Screen size, touch and safe areas are the same in a phone browser | **Duplicated application code.** Converge on one responsive phone layout, chosen by screen and input, not by shell (Night 17) |

## Night 15B re-audit (12-07-2026)

Nothing new of the forbidden kind since 12-06: no Kotlin, Swift, Java, Flutter or React
Native of ours; `isDesktop()`/`isMobileShell()` still appear only in `frontend/app.tsx`
and `frontend/lib/projects.ts` (7 lines each), and `[data-shell]` in 86 CSS rules. The
MCP's arrangement tools (Night 15B) added no platform code: they call the shared runtime,
which now also exports the arrangement editor itself, so agents and the app edit with one
implementation. Four findings, one fixed tonight:

| Finding | Verdict |
|---|---|
| `EventsDrawer.tsx` re-implemented `recording.ts`'s `downloadTake` (and re-declared `TakeExport`) | **Fixed**: it calls the shared helper. Recording and drawer UI checks pass |
| Two save paths: takes and arrangements save through `<a download>` on every shell (the phone's stand-in and Electron catch it), while project and WAV exports branch on `isDesktop()` to the native bridge | Both work on every shell. **Converge behind one `FileSaver` adapter with `ProjectStore`** (Night 17); not tonight, it needs installed-app testing |
| `nativephp/mobile-ui` (^0.11, not pinned) is compiled into the phone build (`NativeServiceProvider::plugins()`), but nothing uses a Native UI component | **Candidate for removal** (Night 17): one less plugin with native code in the APK. Needs an APK build and the WebView check before and after |
| The `NATIVEPHP_ARCHITECTURE.md` named in the Night 15B plan doesn't exist | `AGENTS.md` and this ADR are the architecture document; no second copy |

## Night 17 re-audit (12-09-2026)

Decision unchanged. Two of the Night 17 items done, one left for the owner:

| Item | Result |
|---|---|
| The four `isDesktop()` branches in `projects.ts` | **Done** (`78569cf`): storage, file access and export go through one adapter, `frontend/lib/platform.ts` (`Platform`, per shell, chosen from server-rendered markers, with explicit capabilities). Behaviour unchanged; `verify:desktop` 16/16. `isDesktop()`/`isMobileShell()` now appear only in `native-projects.ts`, `platform.ts` and `app.tsx`'s phone layout |
| `GuardNativeBridge` | Fixed fail-closed (`84a457e`, `340a353`) after CodeRabbit's critical finding; still shell security, still keep |
| The phone app's own layout | **Not converged.** It changes what phone-browser users see, so it waits for the owner's choice of one phone layout |
| Audio lifecycle and sharing adapters | Still only in `mobile-shell.js` (the phone needs them; desktop and web don't yet). A shared interface waits for device testing (Night 18) |
| `FileSaver` for takes and arrangement files | Not moved; they still use `<a download>`, which works on every shell. Needs the installed desktop app to test |
| Native code of our own | None added. No Kotlin, Swift, Java, Flutter or React Native |

## Consequences
+ A feature is built once and reaches the browser, the desktop and the phone together.
  Tonight's arrangement export reached the phone with no mobile code (Mobile Night 3).
+ Bugs are fixed once. Two phone layouts meant two fixes: the bar-count overlap on
  Mobile Night 4 had to be fixed in the web layout after the phone app's own transport
  had already avoided it.
- Some native capabilities wait for a plugin, or need a small native adapter with its
  own ADR. Continuous background audio and lock-screen controls (a foreground service
  and MediaSession, a plugin of our own) are the first likely case.
- The phone app's workspaces are a real design. Converging them means choosing one phone
  layout and possibly changing what browser users on phones see.

## Alternatives rejected
- Native Android and iOS apps (Kotlin/Swift, or Flutter/React Native) on the shared
  engine: two more UIs to keep in step, the duplication this ADR exists to prevent.
- Platform branches inside shared components as needs arise: that is how the second
  phone layout happened. Adapters keep the branches in one place.

## Pre-mortem
It is six months later and this was a mistake. Most likely reason: a capability that
matters to users (playing on with the screen locked, say) needed native code, and the
rule was read as "never", so it shipped late or not at all. The rule is "only when
strictly necessary, behind an adapter, with an ADR", not "never".
Early warning sign: a parked mobile item that reads "blocked: would need native code"
for more than two nights without an ADR weighing it.
