# Night 15: AI/MCP arrangement composition

> **Done on Night 15B (12-07-2026):** all five tools, synced from `159bacd`. Results in
> [NIGHT15B_SPEC.md](NIGHT15B_SPEC.md).

Written 12-06-2026. The objectives are those set on Mobile Night 4 (12-04). The
architectural constraints are from ADR-035 and [AGENTS.md](../AGENTS.md), applied below.
Nothing else about the night has changed.

## Objectives (unchanged)

Expose arrangement generation to AI agents through the MCP companion
(`chrislanejones/bckgrnd-msc-mcp`).

| Tool | Priority |
|---|---|
| `bckgrnd_create_arrangement` | High |
| `bckgrnd_validate_arrangement` | High |
| `bckgrnd_render_arrangement` | High |
| `bckgrnd_inspect_arrangement` | Medium |
| `bckgrnd_edit_arrangement` | Medium |

**First step, before any tool:** resync the MCP from the merge commit of the Mobile
Night 4 integration (PR #22): `pnpm run resync <app-dir> --expect-commit <sha>`. Its
vendored engine is still PR #19's superseded player (`860011d`): contracts and project
renders match, but its arrangement API doesn't
([MOBILE_NIGHT4_SPEC.md](mobile/MOBILE_NIGHT4_SPEC.md), "MCP parity").

## Architectural constraints (ADR-035)

- **One implementation of the music.** The tools call the shared runtime the app builds
  (`frontend/lib/shared.ts` → `public/shared/runtime.js`, vendored by the MCP) and the
  vendored engine. They already export `validateArrangement`, `compileArrangement`,
  `renderArrangement`, `estimateArrangement` and `startProject`. The MCP must not
  re-implement validation, compiling, snapping or rendering in its own code.
- **Editing uses the app's edit rules.** The conflicts are already shared
  (`validateArrangement` is `validate` in `frontend/lib/arrangement.ts`). The edit
  operations aren't: insert, move and nudge, with `snapAt` and the kind grids, live in
  `ArrangementEditor`. For `bckgrnd_edit_arrangement`, move them into pure functions the
  editor and the runtime both use, export them from `shared.ts`, and resync. Don't
  copy them into the MCP.
- **One format.** The tools read and write `bckgrnd-msc/arrangement` v1
  (`contracts/arrangement.json`). An arrangement an agent makes must open in the
  arrangement editor unchanged, in the browser, the desktop app and the phone app,
  because they're one app. No MCP-only fields; a new field is a contract change, made
  in this repo first.
- **No platform code.** Nothing tonight is Android-, iOS- or desktop-specific. The tools
  run wherever the MCP runs; their output goes through the existing import paths on
  every shell (the phone's file stand-ins included).

## Verification

- **Render parity:** for the same arrangement and project, the MCP's WAV is
  byte-identical to the app's Arrangement export (`check-arrangement-render.mjs`'s
  settings). Extend `bckgrnd-msc-mcp/scripts/verify-parity.mjs` to arrangements.
- **Round trip:** an arrangement made by `bckgrnd_create_arrangement` opens in the app's
  editor (`verify-ui-arrangement.mjs`'s Open path) with the same events in the same
  places, and `bckgrnd_validate_arrangement` agrees with the editor on every refusal.
- **What it doesn't prove:** that the arrangement plays the same on a phone. That is
  hardware verification, in [PIXEL5_ACCEPTANCE.md](mobile/PIXEL5_ACCEPTANCE.md), and
  Night 18's job.
