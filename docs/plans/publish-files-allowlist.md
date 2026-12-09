# Plan: publish only an allowlist of files

Status: **approved and implemented**, in [2026-12-09 · Publish only an allowlist of files](../changes/2026-12-09-publish-files-allowlist.md).

One difference from the build: the version bump to 2.1.6 and the CHANGELOG entry (step 2) are not in that change. They ship in the combined 2.1.6 release with the other security fixes.

## Goal

The npm package contains only what users install: `dist/`, `config.schema.json`, `CHANGELOG.md` and the files npm always adds (`package.json`, `README.md`, `LICENSE`). This stays true whatever else is in the folder it is packed from. Today `.npmignore` is a denylist. Packing from the maintainer's checkout picked up 214 files from `.claude/worktrees/**` plus `.codegraph/.gitignore`. A clean checkout still publishes `renovate.json` and `standard.json`, and any new tooling file ships by default. CI publishes from a clean checkout, so no stale code has shipped. A local `npm publish` or `npm run homebridge:local` (which packs the folder) would include it.

This supersedes the `.npmignore` approach in [adopt-docs-first-workflow](../changes/2026-11-26-adopt-docs-first-workflow.md), [local-homebridge-script](../changes/2026-11-26-local-homebridge-script.md), [split-readme-into-guides](../changes/2026-11-26-split-readme-into-guides.md) and [contributing-guide](../changes/2026-11-27-contributing-guide.md). Their goal (keep docs and tooling out) still holds. Only the mechanism changes.

## Options considered

| Option | Why / why not |
|---|---|
| A (picked) `"files": ["dist", "config.schema.json", "CHANGELOG.md"]` in `package.json`, delete `.npmignore` | New files are left out by default. One short list sits next to `main`. npm's docs say a root `.npmignore` (or `.gitignore`) does not override `files`, so the 150-line denylist would only mislead people. |
| B `files` plus a trimmed `.npmignore` (for example `*.map`, `*.tsbuildinfo`) | It would only matter inside `dist/`, where `tsc` writes nothing unwanted. Keeping two mechanisms invites confusion about which one wins. |
| C Keep the denylist and add `renovate.json`, `standard.json`, `.claude`, `.codegraph` | It fixes today's list, but the next tool's folder leaks again. Rejected. |

## Design

- `dist/` keeps shipping `.js`, `.js.map`, `.d.ts` and `.d.ts.map`. `tsconfig.json` sets `declaration` and `declarationMap`. The maps make stack traces in user logs readable, and the tarball is small. Behaviour does not change.
- `.gitignore` lists `dist`. Without an `.npmignore`, npm falls back to `.gitignore`, but only for paths outside `files`. The test's `dist/index.js` assertion guards against this.
- The README's icon and images are absolute `raw.githubusercontent.com` or `github.com/user-attachments` URLs, so they still resolve on npm. Guide links already use full GitHub URLs.
- Security: this removes a path by which local files (worktrees, editor and agent state) could be published. No secrets or settings change.
- Release: a `package.json` change outside devDependencies and scripts counts as a plugin change in `should-release.sh`. That means a patch bump from 2.1.5 to 2.1.6 and a CHANGELOG entry.

## Steps

1. Add `files` to `package.json` and delete `.npmignore`. Check: `npm test`. The packed list is the old list minus `renovate.json` and `standard.json`. Compare `npm pack --dry-run --json --ignore-scripts` output saved before and after.
2. Run `npm version patch --no-git-tag-version`, then add a `## [2.1.6]` entry with a Bug Fixes line in `CHANGELOG.md`. Check: `.github/scripts/check-version.sh` passes.
3. Write `docs/changes/2026-12-09-publish-files-allowlist.md` and add an index line in `docs/README.md`. Add a "Superseded by" line to the four notes above. Mark this plan implemented. Check: links resolve and `npm run lint && npm test` pass.

## Files expected to change

`package.json`, `package-lock.json`, `.npmignore` (deleted), `test/package.test.mjs` (already written), `CHANGELOG.md`, `docs/changes/2026-12-09-publish-files-allowlist.md`, `docs/README.md`, the four earlier change notes, this plan. `AGENTS.md` and `CONTRIBUTING.md` do not mention `.npmignore`, so they stay as they are.

## Verification

- `npm run lint && npm test`. `test/package.test.mjs` checks the packed paths against the allowlist and fails today on `renovate.json` and `standard.json`.
- Diff the file list before and after: only those two files go.
- Optionally run `npm run homebridge:local` to confirm the packed plugin still loads.

## Open questions

- Sibling PRs may also bump to 2.1.6. Whichever merges second must rebase and take the next patch number.
- Should the `.map` files stop shipping to make the package smaller? This plan keeps them.
