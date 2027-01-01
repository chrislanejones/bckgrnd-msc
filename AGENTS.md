# Working on bckgrnd-msc

Read this before planning any night's work. The decision record behind it is
[ADR-035](docs/adr/035-one-shared-application-in-thin-nativephp-shells.md).

## One application, thin NativePHP shells

NativePHP is how this app is **delivered**, not a reason to build separate apps.
There is one shared application, and every platform wraps it in a thin shell.

| Layer | The one implementation |
|---|---|
| UI | React/TypeScript in `frontend/`, one responsive design system (`frontend/styles.css`, `docs/DESIGN_PHILOSOPHY.md`) |
| Backend | Laravel/PHP in `app/`; the phone shell gets it through `mobile/scripts/sync-shared.mjs` |
| Audio | Rust/WASM in `engine-core/`, the same bytes in the browser, desktop, phone and MCP |
| Data | The musical contracts in `contracts/` |

| Platform | Shell |
|---|---|
| Browser | Netlify static build (`pnpm run build:netlify`) |
| Linux, Windows, macOS | NativePHP Desktop (root app, `nativephp/`) |
| Android, iOS | NativePHP Mobile (`mobile/`) |

### Rules

- **Don't build an Android app or an iOS app.** Don't write Swift, Kotlin, Java,
  Flutter or React Native versions of anything the shared app already does.
- **Platform code only where strictly necessary**: file access, sharing, the audio
  lifecycle (backgrounding, interruptions), packaging. Put it behind a shared adapter:
  one interface, one implementation per platform (for example `ProjectStore` in
  `frontend/lib/native-projects.ts`), not `if (isMobileShell())` inside shared components.
- **Reach for NativePHP and its existing plugins first.** Native code of our own is the
  last resort; when it's needed, write an ADR that says why nothing else would do.
  Plugins stay pinned to exact versions, and a version bump means re-reading their
  native code.
- **Layout follows the screen and the input, not the shell.** A phone is a phone in a
  browser or in the app. Responsive CSS and media queries, not `data-shell`, except for
  what only the shell has (safe-area insets from Android, the native file sheets).
- **New features go in the shared app** and must work in all three shells. A feature
  that "only works on mobile" or "only on desktop" needs a reason in its spec.
- **Allowed and expected:** platform-specific builds, packaging, signing, and
  compatibility tests (`mobile/tools/verify-webview.mjs`, `docs/mobile/PIXEL5_ACCEPTANCE.md`,
  `tools/verify-native.mjs`).

### Known exceptions to clean up

- The phone app's own phone layout (`workspaces = mobileShell && phone` in
  `frontend/app.tsx`, the `[data-shell="mobile"]` rules) duplicates the browser's phone
  layout. Still open: it was planned for Night 17 and didn't land. Converge them.

## Verification limits

One NativePHP build doesn't make every platform behave the same. Don't call anything
release-ready on a platform until it has run there. That means audio on a real
device, native file operations (picker, Save, share), and the platform's lifecycle.
Chromium emulating a phone is a regression check, **not** device evidence. Say plainly
what was and wasn't verified on hardware.

## Where the work stands (12-31-2026)

The original roadmap (Nights 15 to 19) is done. Work now runs in two release lines:

| Line | Nights | Where | State |
|---|---|---|---|
| 1.0 | 1 to 21, then 32 and 34 | `main`, then PR #50 | 1.0.0 prepared, not released. Waits on Chris's hands-on list (`docs/releases/1.0-hands-on.md`) |
| 1.1 | 23 to 31, 35 to 37 | PR #46 and the PRs stacked on it, up to #52 | Mix bus compressor, kick sidechain, loudness and export normalization, arrangement sweeps, stem export. Project version 7. ADR-037 to ADR-041 are drafts |

Check `gh pr list` before planning a night: the stack moves fast. 1.1 stays off `main`
until 1.0.0 ships (PR #38: "Not for 1.0").

There are no dedicated Android or iOS development nights. Platform compatibility and
packaging tests belong to the shared NativePHP workflow.

## Practicalities

- PHP **8.4** for everything PHP: the phone ships the host's PHP, and 8.3 rounds one
  library value differently (`docs/mobile/MOBILE_BUILD.md`).
- Build: `pnpm install && pnpm run build:engine && pnpm run build`. The phone shell:
  `cd mobile && composer install && composer test` (sync, then PHPUnit).
- Checks: `pnpm run verify:web`, `pnpm run verify:desktop`, `node mobile/tools/verify-webview.mjs`,
  `cargo test --release` in `engine-core/`. The MCP companion
  (`chrislanejones/bckgrnd-msc-mcp`) vendors the engine and contracts: resync it, and run
  its `verify-parity`, after engine or contract changes.
- Records: `SESSION_LOG.md` (each night), `PARKING_LOT.md` and
  `docs/mobile/MOBILE_PARKING_LOT.md` (open items), `docs/adr/` (decisions; new ones
  land as draft, Chris accepts them).
