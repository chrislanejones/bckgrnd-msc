# Night 40: the release, rehearsed

Date: 01-02-2027. Nothing tagged, published, deployed or merged into `main`. No app code changed, and the 1.0.0 packages are the same.

The [1.0 runbook](releases/1.0-runbook.md) was run on throwaway copies of both repos, with its commands read straight from the
document, a local stand-in for npm, and the real release files.

## What would have stopped it

| Problem | Now in the runbook |
|---|---|
| #50 and the MCP's #21 are drafts, which GitHub won't merge | Press **Ready for review** first |
| The web check needs the app's packages and a browser, and no step installed them | A step does |
| A build left in the app's `public/` by other work fails the web check | New clones in an empty folder |
| A new clone isn't linked to the Netlify site | The site is named in the command |
| Commands assumed different folders | One terminal from start to end |

## What ran

| Step | Result |
|---|---|
| Merge, tag and ancestor check, both repos | Pass |
| The web files: unpacked, checked, served here and played in Chromium | Pass |
| `pnpm publish`, with all its checks, to the local registry; then `pnpm dlx … --check` from it | Pass: 1.0.0, app `b445d9e` |
| The hosted server's check, against the released code on this machine | Pass |
| Undoing npm: back to 0.3.1, and deprecating 1.0.0 | Pass |
| The GitHub release and Netlify commands | Only that the options and files exist |

**Not run, because it needs Chris's accounts:** the merge buttons, Netlify, Vercel, GitHub's release pages, npmjs.com.

## Landing 1.1, after 1.0.0 is out

**Now in the [1.1 runbook](releases/1.1-runbook.md),** which also corrects which pull requests GitHub closes.

Only when the [1.1 hands-on list](releases/1.1-hands-on.md) is done and ADRs 037 to 041 are accepted. Tried on the throwaway copies:
1.1 merges onto the released `main` without conflicts in both repos, with #53 in `main` or not. Outside the documents, the result is
exactly #47's and MCP #20's code.

1. App: change #47's base to `main`, then merge it with a merge commit. It holds everything in #42 to #46 and #48. GitHub marks #46 as
   merged by itself; close the others.
2. MCP: the same with #20, which holds everything in #13, #15 to #19, #23 and #24. GitHub marks #13 and #19 as merged; close the
   others. **Merging it deploys the hosted server**, so this waits for 1.1's own release steps.
3. The version is still `1.1.0-dev` in both. 1.1 needs its own version, packages, notes and runbook before anything is published.
