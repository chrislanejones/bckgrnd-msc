# Night 32: prepare 1.0.0

**Replaced by [Night 34](NIGHT34_SPEC.md):** don't release the build described here.

Date: 12-31-2026. **Nothing is tagged, published, deployed or merged.** Chris chose to prepare 1.0 tonight, and to
build it from `main` rather than from rc.5 itself, so the two desktop quit-message fixes made after rc.5 are in it.

- App 1.0.0: `05e4e88`, build `16d8cef4e928`. The only change from `main` is the version number.
- MCP 1.0.0: `d6a9da7` in `bckgrnd-msc-mcp`, paired with that build.
- [Release notes](releases/1.0.0.md), [runbook](releases/1.0-runbook.md), and the
  [hands-on list](releases/1.0-hands-on.md), now for this build.

## Found while preparing

- **The app's pull request needs a merge commit.** The packages and the MCP name `05e4e88`. A squash would leave that
  commit off `main`.
- **Merging the MCP's pull request deploys its hosted server**, according to its docs, and its install commands name
  1.0.0 from then on. So it goes last, with `pnpm publish` straight after.
- **The rc.5 packages were never published.** They are the way back from 1.0.0 on Linux, so keep a copy.

## Checks on `05e4e88`

| Check | Result |
|---|---|
| `verify:web` / `verify:desktop` | 14 of 14 / 16 of 16 (PHPUnit 353, 1 skipped) |
| Rust | 392 passed, 1 ignored |
| Phone PHPUnit / WebView, **emulated** | 49 / 55 of 55 |
| Build ID in the web build, the `.deb` and the tar | The same, from a clean commit |
| `.deb` and tar, installed and driven on a virtual display | Pass, each as a normal user |
| rc.5 → 1.0.0 → removed and reinstalled → rc.5 | Projects unchanged |
| 1.1 (`1.1.0-dev.30`) → 1.0.0 → 1.1 | 1.0.0 refuses the 1.1 save, keeps it, and 1.1 opens it again |
| MCP: all tests, packed install | Pass; 58 of 58 renders byte-identical to the app's |
| Web archive unpacked as in the runbook | `check:dist` passes, identical to the tested build |
| Merging 1.0.0 into the 1.1 branch | No conflicts |

The rc.5 `.deb` in these runs was rebuilt here from its tag, so its checksum isn't the recorded rc.5 one.

**Not run:** listening, a real desktop, Pixel 5, Windows, macOS, iOS, the Docker image (no Docker here; rc.5's passed),
and every step of the runbook that signs in somewhere. `npm publish` was tried as a dry run only.
