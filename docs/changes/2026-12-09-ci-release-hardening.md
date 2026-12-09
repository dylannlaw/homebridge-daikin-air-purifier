# CI and release hardening

## Summary

Closes three findings from the 2026-12-09 security audit: a pull request's version string could inject workflow commands into the version check, the shared standard check ran at a movable tag, and the npm publish job also ran dependency installs and tests next to the publish token. None is exploitable today. The release now builds a tarball read-only and publishes that exact file in a job with no checkout and no install.

## Why

The 2026-12-09 security audit, found in the CI and release workflows. Plan: [CI and release hardening](../plans/ci-release-hardening.md). It reverses the `@v1` choice in [2026-12-06 · Follow the shared engineering standard](2026-12-06-engineering-standard.md), as explained under Design.

## Design

**A. Version strings are validated before they are printed.** `check-version.sh` has `require_semver`, which checks `NEW`, `LOCK` and `OLD` against `MAJOR.MINOR.PATCH` before any output. A failure prints a fixed message without the value. In `release.yml`'s `changes` job, `VERSION` is checked before it is written to `$GITHUB_OUTPUT`, and `LATEST` before it is printed. `should-release.sh` quotes the file list, so a file name is no longer split on spaces or expanded as a glob.

**B. The standard check is pinned to a commit.** `standard.yml` calls `standard-check.yml` at commit `6be4a5441975abe72d945af929ba543b2e3c17d7` (tag `v1`), and sets `standard-ref` to the same commit. The called workflow checks out `engineering-standard` at `standard-ref` and runs its code, so both have to be pinned. `renovate.json` has a custom regex manager that moves `standard-ref` together with `uses:`. This reverses the 2026-12-06 `@v1` decision: the called workflow runs code from the tag, and the owner can move a tag without anyone reviewing the change. A pin changes only through a reviewed bot pull request.

**C. Build and publish are separate jobs.** `build` runs with read-only permissions. It runs `npm ci`, lint, tests and `npm pack`, checks the tarball's version, writes `notes.md`, and uploads both files as an artifact. `publish` has `contents: write` and `id-token: write`, but no checkout and no install. It downloads the artifact, checks that npm is at least 11.5.1, runs `npm publish <tgz> --provenance --ignore-scripts`, and creates the GitHub Release from `notes.md`. `npm install -g npm@latest` is removed, because Node 26 bundles a newer npm. `prepublishOnly` stays in `package.json` for manual publishes; CI skips it with `--ignore-scripts`.

Options considered:

- **A2, sanitise every printed value** (strip CR, LF and `%`): rejected. It still prints attacker-chosen text, and each new `echo` must remember to sanitise.
- **B2, keep `@v1` and record the risk**: rejected. The owner can move the tag without review, and this is the one action not pinned to a SHA.
- **C2, keep one job and add `--ignore-scripts`**: rejected. `npm ci` and the tests would still run in the job that holds the publish token.

## Files

- `.github/scripts/check-version.sh`: `require_semver` validates each version before it is printed; messages are fixed text.
- `.github/scripts/should-release.sh`: the file list is quoted when printed.
- `.github/workflows/release.yml`: `changes` validates `VERSION` and `LATEST`; the release is split into `build` and `publish`; the header's Security section describes the new jobs.
- `.github/workflows/standard.yml`: `uses:` and `standard-ref` pinned to commit `6be4a54`, with `# v1` comments.
- `renovate.json`: a custom regex manager that bumps `standard-ref` with `uses:`.
- `test/checkVersion.test.mjs` (new): three tests that reproduce the newline injection and check the fixed messages.
- `docs/plans/ci-release-hardening.md`: status set to approved and implemented, linked to this note.
- `docs/changes/2026-12-06-engineering-standard.md`: superseded line added.
- `docs/README.md`: index and plan list updated.

## Docs updated

- `docs/plans/ci-release-hardening.md`: marked implemented, with the link and how the build differs.
- `docs/changes/2026-12-06-engineering-standard.md`: superseded by this note for the pin.
- `docs/README.md`: this note and the plan added.
- `release.yml` header comment: describes the build and publish jobs.
- `CONTRIBUTING.md`, `AGENTS.md`, `docs/guides/`: checked. None describes npm@latest, `prepublishOnly` in CI or a single release job, and "Merging a plugin change publishes the new version to npm right away" is still true, so none was changed.
- `README.md`, `CHANGELOG.md`, `package.json`: not changed. No user-facing change, and no version bump, because `should-release.sh` doesn't count these files. The version ships with the combined 2.1.6 release.

## Verified / not verified

- ✅ `npm run lint && npm test`: 279 of 279 pass.
- ✅ `test/checkVersion.test.mjs`: three tests reproduce the newline injection in `check-version.sh` and pass with the fix.
- ✅ The `changes` step's check, run as an extracted script with a `package.json` whose version contains a newline: exit 1, and `GITHUB_OUTPUT` stays empty.
- ✅ `renovate-config-validator` from renovate 45.15.3 (the newest release older than the repository's 3-day `minimumReleaseAge`) accepts `renovate.json`.
- ❌ A real release run. The first check is the 2.1.6 release itself: the run must pass, the npm page must show provenance, and `dist.integrity` must match the uploaded artifact.
- ❌ Trusted publishing and provenance with a tarball argument (`npm publish <tgz> --provenance`).
- ❌ The artifact handoff between `build` and `publish`.
- ❌ The `standard-ref` pin on a pull request: the Standard job's log has not been checked for the pinned commit.

## Security audit

The combined 2.1.6 branch was audited (`security-auditor`, large tier): no critical, high or medium findings; `npm audit --omit=dev` reports nothing. Low:

- `standard.yml`: the `uses:` SHA and `standard-ref` must match, but only `standard-ref` is covered by the Renovate custom manager. `uses:` is bumped by Dependabot (or Renovate's own github-actions manager), so the two can be updated in separate pull requests and disagree for a while. Check both lines on any pull request that bumps one.
- `should-release.sh` and `release.yml` print changed file paths without escaping. They only run on code already merged to `master`, so no untrusted input reaches them.

Not checked: a real Actions run of the build and publish split, npm trusted publishing with a tarball, the engineering-standard workflow at the pinned commit, and the Homebridge UI's rendering of the masked fields.

## Follow-ups

For the maintainer to decide:

- Renovate and Dependabot are both active and both update Actions and npm. Renovate was added on `master` without a change note and was rejected on 2026-11-27 ("a new tool for the same result"). Keep one, or accept duplicate pull requests, and write down which.
- engineering-standard's own `standard-check.yml` uses `actions/checkout@v7` and `actions/setup-node@v7` without SHAs. That needs fixing in engineering-standard.
- Optional `workflow_dispatch` input `dry-run`, to prove the release path before a real release. It would add code to the release path that would need removing later.
