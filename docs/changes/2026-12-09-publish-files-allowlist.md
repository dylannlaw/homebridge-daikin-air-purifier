# Publish only an allowlist of files

## Summary

The npm package now lists what it ships in `package.json` `files`: `dist/`, `config.schema.json` and `CHANGELOG.md`, plus the files npm always adds. The `.npmignore` denylist is deleted, so the package no longer depends on what sits in the folder it is packed from.

## Why

The 2026-12-09 security audit found that the denylist was wrong. Packing from the maintainer's checkout included 214 files under `.claude/worktrees/` and `.codegraph/.gitignore`. Even a clean checkout published `renovate.json` and `standard.json`. CI publishes from a clean checkout, so no stale code shipped, but a local `npm publish` or `npm pack` would.

Plan: [Publish only an allowlist of files](../plans/publish-files-allowlist.md). It supersedes the `.npmignore` approach in four earlier notes (see Docs updated).

## Design

- `package.json` has `"files": ["dist", "config.schema.json", "CHANGELOG.md"]`. npm always adds `package.json`, `README.md` and `LICENSE`. npm does not let a root `.npmignore` or `.gitignore` override `files`, so the denylist is removed rather than kept.
- `test/package.test.mjs` runs `npm pack --dry-run --json --ignore-scripts` and fails if any packed file is outside an allowlist. It failed before this change and passes after.
- Not picked: keeping the denylist and adding `renovate.json`, `standard.json`, `.claude` and `.codegraph` (the next tool's folder would leak again); and `files` plus a trimmed `.npmignore` (two mechanisms to keep in step).
- Packed file list before and after differs only by `renovate.json` and `standard.json`. Behaviour of the plugin does not change.

## Files

- `package.json`: adds `files`.
- `.npmignore`: deleted.
- `test/package.test.mjs`: new. Packed files must match the allowlist.
- `docs/plans/publish-files-allowlist.md`: marked approved and implemented, with the differences from the build.
- `docs/changes/2026-11-26-adopt-docs-first-workflow.md`, `docs/changes/2026-11-26-local-homebridge-script.md`, `docs/changes/2026-11-26-split-readme-into-guides.md`, `docs/changes/2026-11-27-contributing-guide.md`: "Superseded by" line added. The notes are kept.
- `docs/README.md`: index line and plan listed.

## Docs updated

- Four earlier notes: "Superseded by" line, as above.
- Plan: marked implemented.
- `docs/README.md`: index line and plan entry.
- `README.md`: checked, no change. It does not describe packaging.
- `scripts/local-homebridge.sh` and `docs/guides/testing-locally.md`: checked, neither mentions `.npmignore`, so no change.
- `docs/changes/2026-11-26-local-homebridge-script.md` still says "files missing from the package (`.npmignore`, `files`)". It is a historical note and is left as written.

## Verified / not verified

- ✅ `npm run lint && npm test`: 277 of 277 pass.
- ✅ `test/package.test.mjs` fails before the change and passes after.
- ✅ Packed file list before and after differs only by `renovate.json` and `standard.json`.
- ❌ `npm run homebridge:local` was not run, so the packed plugin's load in a local Homebridge is not checked.
- ❌ Not released. The version is not bumped and `CHANGELOG.md` is not edited here; both come with the combined 2.1.6 release.

## Follow-ups

- Combined 2.1.6 release: `npm version patch --no-git-tag-version` and a `CHANGELOG.md` entry, shared with the other three security fixes.
- Plan step 2 (version and CHANGELOG) is deferred to that release.
