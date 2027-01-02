# Night 42: 1.1's release papers

Date: 01-02-2027. Documents only. Nothing tagged, published, deployed or merged into `main`. No app or MCP code changed, so
`1.1.0-dev.40` is still the test build, and 1.0.0 is untouched.

Chris's choice: drafts now, so 1.1 can follow 1.0.0 quickly once Chris has listened and tried it.

| Document | For |
|---|---|
| [1.1.0.md](releases/1.1.0.md) | What's new, coming from 1.0 and going back, known issues |
| [1.1-runbook.md](releases/1.1-runbook.md) | Part 1, building it; Part 2, Chris's steps to release and undo it |
| [Release-1.1.md](https://github.com/chrislanejones/bckgrnd-msc-mcp/blob/claude/night29-open-items/docs/Release-1.1.md) in the MCP | What's new there, and every place that names the version |

What can only be known once 1.1.0 is built says `FILL-IN`. The runbook lists when each is filled in.

## Found while writing

- **1.1 has two build IDs for one commit,** web and desktop, by design since Night 29. 1.0's runbook checks one. 1.1's checks the web's.
- **The first Save in 1.1 writes format 7 even when nothing new is used,** so 1.0 can't open that save. The notes say so up front.
- **GitHub will mark #38 as merged too,** not only #46: both point at `main`. This corrects [Night 40](NIGHT40_SPEC.md).
- The MCP's README had "sixteen tools" for the first 1.0 candidate, which had fifteen. Fixed.
- **`pnpm publish --dry-run` always fails** in the MCP: the setting reaches the packing inside its own checks, which then writes no file.
  A real publish isn't affected. The runbook says not to use it.

## Tried

| Check | Result |
|---|---|
| 1.0.0's site built from `b445d9e` | The published build ID, `0d8c218892b3` |
| The website: 1.0.0 → 1.1 → 1.0.0 → 1.1, one address, one browser. **Not tested before** | No save lost. 1.0.0 refuses the 1.1 project, offers the 1.0 save, doesn't replace anything; 1.1 opens its own save again. Unsaved 1.1 work survives 1.0.0 starting and refusing it |
| 1.0, then 1.1, merged into `main`, on copies | No conflicts in either repo; in the app, with and without #53. The code is #47's and #20's |
| Part 2's commands for the app, read from the document and run on copies with `dev.40`'s files | Merge check, tag, push, checksums, web archive, `check-dist`: pass |
| The unpacked web archive, in Chromium | Loads and plays |
| The MCP as 1.1.0, on a copy: typecheck, lint, 145 tests, the packed install | Pass |
| `pnpm publish` of it to a stand-in registry on this machine, the checks already run | Arrives as 1.1.0, `latest` |
| `.deb` version order | 1.0.0 and `dev.40` both upgrade to 1.1.0 |

**Not run:** Part 1, since 1.1.0 isn't built; anything that needs Chris's accounts; the tar's way back to 1.0.0.
