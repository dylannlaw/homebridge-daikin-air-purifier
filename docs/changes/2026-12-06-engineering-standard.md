# Follow the shared engineering standard

> Superseded by [2026-12-09 · CI and release hardening](2026-12-09-ci-release-hardening.md) for how the standard check is pinned.

## Summary

`AGENTS.md` now points at the shared engineering standard, copied into `docs/STANDARD.md`, and keeps only what is specific to this repository. `standard.json` names the verify command and sensitive paths, and CI runs the shared standard check.

## Why

Dylan's repositories each repeated the same process in their own `AGENTS.md`, with small differences that drifted. The process now lives in one public place, [dylannlaw/engineering-standard](https://github.com/dylannlaw/engineering-standard), and every repository follows the same version.

## Design

- **`docs/STANDARD.md`** is a verbatim copy of the standard. Don't edit it here; update it with `check-standard.mjs . --sync` from engineering-standard. A copy rather than a link, so agents without web access read it too; `CLAUDE.md` imports it.
- **`AGENTS.md`** keeps this repository's source-of-truth docs, what needs a plan, its rules, its verify steps, the docs it keeps and anything unusual about releases. The generic parts (reading the history, plans, change notes, pull requests, secrets, dependencies) moved to the standard. Where the two differ, `AGENTS.md` wins.
- **`.github/workflows/standard.yml`** calls `dylannlaw/engineering-standard/.github/workflows/standard-check.yml@v1` in warn-only mode, with `contents: read` and no secrets.
- No `.claude/settings.json`: this repository is public, and that file would point contributors at a private plugin marketplace.
- Its own `docs/WORKFLOW.md` is kept; the flow is also in `docs/STANDARD.md`.

## Files

- `AGENTS.md`, `CLAUDE.md`: point at the standard; only repository-specific rules remain.
- `docs/STANDARD.md`, `standard.json`, `.github/workflows/standard.yml`: new.

## Docs updated

`AGENTS.md`, `docs/README.md` (this note).

## Verified / not verified

- ✅ The shared check (`check-standard.mjs` from engineering-standard PR #1) on this branch. Remaining gaps: `dependabot-auto-merge.yml` and `tests.yml` have no top-level `concurrency:`. They are left as they are here because changing CI is its own planned change; the standard job runs in warn-only mode until they are fixed.
- ✅ Every repository-specific rule in the old `AGENTS.md` is either still in it or covered by `docs/STANDARD.md` (compared by reading both).
- ❌ The standard job can't run until engineering-standard is merged and tagged `v1`.
- ❌ No code changed, so the verify command was not run.

## Follow-ups

- Remove `warn-only` from `.github/workflows/standard.yml` once the check passes.
