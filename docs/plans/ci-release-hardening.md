# Plan: CI and release hardening

Status: **approved and implemented**. Change note: [2026-12-09 · CI and release hardening](../changes/2026-12-09-ci-release-hardening.md).

Where the build differs: the design is as written. The `changes` job's `VERSION` and `LATEST` checks and the `build`/`publish` split are implemented as planned, and `npm install -g npm@latest` is removed. Not yet confirmed: a real release run, trusted publishing with a tarball argument, and the artifact handoff (see the change note). The open questions below are still open.

> **Conflicts with earlier decisions.** (1) Step 3 reverses [2026-12-06 engineering-standard](../changes/2026-12-06-engineering-standard.md), which called the shared check at the moving tag `@v1`. (2) Step 3 relies on Renovate (`renovate.json`, added on `master` without a change note), but [2026-11-27 dependabot-auto-merge](../changes/2026-11-27-dependabot-auto-merge.md) rejected Renovate as "a new tool for the same result", and `.github/dependabot.yml` is still active. Both bots now update GitHub Actions and npm. See open questions.

## Goal

Three findings from a security audit. None can be exploited today, but each one weakens a defence:

- **A.** `check-version.sh` echoes version strings from the pull request into `::error` lines. A version with a newline in it adds its own workflow command. `release.yml` writes `version=$VERSION` to `$GITHUB_OUTPUT` before checking it, so a newline there could set another job output.
- **B.** `standard.yml` runs `standard-check.yml@v1`, a tag that can move. Every other action is pinned to a SHA.
- **C.** The publish job holds `id-token: write` and `NPM_TOKEN`, and in the same job it runs `npm install -g npm@latest`, `npm ci` (every install script) and `prepublishOnly` (lint, build and tests, which run devDependency code). A compromised devDependency or npm release would run with the power to publish.

No user-facing change. No version bump: `should-release.sh` only counts `src/`, `config.schema.json`, `tsconfig.json` and runtime `package.json` fields, and this change touches none of them.

## Options considered

| Option | Why / why not |
|---|---|
| A1 (picked): check every version against `^[0-9]+\.[0-9]+\.[0-9]+$` before printing it. If one fails, print a fixed message without the value. | Small. After the check, every value that gets printed is digits and dots. |
| A2: pass every value through a sanitiser that strips CR, LF and `%` | Still prints text the attacker controls, and every new `echo` has to remember to use it. |
| B1 (picked): pin `uses:` **and** `standard-ref` to commit `6be4a5441975abe72d945af929ba543b2e3c17d7` (tag `v1`, the same as `v1.0.0`), with `# v1` comments, and let the bots bump it | The called workflow checks out `engineering-standard` itself at `inputs.standard-ref` (default `v1`) and runs its script, so pinning only `uses:` would leave the code that actually runs unpinned. |
| B2: keep `@v1` and record the risk | The job has `contents: read` and no secrets, so it can do little harm. But it is the only exception to "pin everything", and the owner can move the tag without anyone reviewing it. |
| C1 (picked): a `build` job with read-only permissions packs the tarball. A `publish` job downloads it and runs `npm publish <tgz> --ignore-scripts`, with no checkout and no `npm ci` | Install scripts and devDependency code never run where the publish credentials are. Lint, build and tests still run on the exact files that get published, so the reason for `prepublishOnly` still holds. |
| C2: keep one job and add `--ignore-scripts` | `npm ci` and the tests would still run in the same job as `id-token: write` and the token. |

## Design

**A.** In `check-version.sh`, add `require_semver NAME VALUE FILE`. It exits with `::error file=$FILE::$NAME in $FILE is not MAJOR.MINOR.PATCH.` (no value) and runs for `NEW`, `LOCK` and `OLD` before any other output. In `release.yml`'s `changes` step, apply the same regex to `VERSION` before the `$GITHUB_OUTPUT` line and to `LATEST` before it is printed. In `should-release.sh` line 29, replace `printf '  %s\n' $CODE` with `printf '%s\n' "$CODE" | sed 's/^/  /'`, so file names aren't split on spaces or expanded as globs.

**B.** `standard.yml`: `uses: dylannlaw/engineering-standard/.github/workflows/standard-check.yml@6be4a54… # v1` and `with: standard-ref: 6be4a54… # v1`, plus a comment to keep the two SHAs the same. Add a Renovate `customManagers` regex entry (datasource `github-tags`, depName `dylannlaw/engineering-standard`) so `standard-ref` is bumped together with `uses:`. Upstream follow-up: `standard-check.yml` itself uses `actions/checkout@v7` and `actions/setup-node@v7` without SHAs. That has to be fixed in engineering-standard.

**C.** Jobs in `release.yml`: `changes` → `test` (the reusable `tests.yml`, unchanged) → `build` → `publish`.
- `build` (`contents: read`): checkout with `persist-credentials: false`, setup-node 26.x with `cache: npm`, `npm ci`, `npm run lint`, `npm test`, then `npm pack`. Check that the tarball's version equals `needs.changes.outputs.version`. Run the existing `awk` to write `notes.md`. Upload the `.tgz` and `notes.md` with `actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2` (`retention-days: 7`, `if-no-files-found: error`). The tarball is public anyway, so anyone with read access downloading the artifact is not a problem.
- `publish` (`contents: write`, `id-token: write`, `if: … github.ref == 'refs/heads/master'`): no checkout. setup-node 26.x with `registry-url` and no cache. `actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2`. A guard step fails if `npm -v` is below 11.5.1. Then `npm publish "./$FILE" --access public --provenance --ignore-scripts` with `NODE_AUTH_TOKEN` as today. Then `gh release create … --notes-file notes.md --target "$GITHUB_SHA"`, which is unchanged apart from where the notes come from.
- Drop `npm install -g npm@latest`. Node 26.13.x bundles npm 11.20.0 and 26.14/26.15 bundle npm 11.21.3 (nodejs.org/dist/index.json). Trusted publishing needs at least 11.5.1, which the guard enforces.
- `prepublishOnly` stays in `package.json` for anyone who publishes by hand. Touching `package.json` would trigger a release. In CI, `--ignore-scripts` skips it. It would fail anyway, because no devDependencies are installed in the publish job.
- Same content: the tarball is `npm pack` output from the same commit after `npm test` rebuilt `dist/`. Today, `npm publish` packs the folder the same way after `prepublishOnly` rebuilds it, and `.npmignore` applies to both.
- Update the header comment in `release.yml`'s Security section to describe the new jobs.

## Build steps

1. **Version guard in check-version.sh** (`check-version.sh`, `should-release.sh`, `test/checkVersion.test.mjs`). The tests already written stay as they are. Add one test where a `package-lock.json` version contains `\n::warning…` and nothing gets injected. Check: `npm run lint && npm test`. The injection test fails before the fix and passes after it. `bash .github/scripts/should-release.sh HEAD~5` still lists the files, indented.
2. **Guard in the release `changes` job** (`release.yml`, only the `check` step). Check: copy the step's script to the scratchpad, run it with a fake `package.json` whose version contains a newline, and confirm it exits with an error and writes nothing to a temporary `GITHUB_OUTPUT`. Run `actionlint` if it is installed, or otherwise parse the YAML with Node.
3. **Pin the standard check** (`standard.yml`, `renovate.json`). Check: `git ls-remote https://github.com/dylannlaw/engineering-standard 'refs/tags/v1^{}'` matches the SHA. `npx --yes --package renovate -- renovate-config-validator` (the latest version, run once and not saved). On the pull request, the Standard job runs and its log shows that commit checked out.
4. **Split build and publish** (`release.yml`). Check: locally, run `npm pack --dry-run --json` from the folder and `tar -tzf` on the packed tarball, and confirm both list the same files. Run `actionlint` or parse the YAML. Read the diff to confirm the `publish` job has no checkout, no `npm ci` and no `npm install`.
5. **Docs** (`release.yml` header, `docs/changes/2026-12-09-ci-release-hardening.md`, `docs/README.md` index and plan list, this plan's status). `CONTRIBUTING.md`, `AGENTS.md` and the guides don't describe these internals, so check them and leave them unchanged unless a sentence turns out to be wrong. The change note says that it reverses the `@v1` decision and explains why: the called workflow runs code from the tag, the owner can move the tag without review, and a pin is reviewed through a bot pull request.

## Verification

`npm run lint && npm test`, and the per-step checks above. **Can't be checked locally:** a real release run, trusted publishing (OIDC) with `npm publish <tarball> --provenance`, and the artifact handoff. npm's docs list `npm publish <tarball>` and `--provenance` separately; I haven't confirmed that the two work together with trusted publishing. Running the workflow by hand when the version is already on npm only exercises `changes`. The real check is the next plugin release: the run must pass, the npm page must show provenance, and `npm view <pkg>@<v> dist.integrity` must equal the SHA-512 of the uploaded artifact.

## Open questions

1. Renovate and Dependabot both update Actions and npm, and Renovate was rejected on 2026-11-27. Keep one of them (and write a note for the choice), or accept duplicate pull requests?
2. Should we prove the release path before a real release? For example, a temporary `workflow_dispatch` input `dry-run` that skips the "already on npm" exit and runs `npm publish --dry-run`. That adds code to the release path that would need removing later.
3. Is it fine to keep pinning `standard-ref` with a Renovate custom manager, or would you rather make engineering-standard default `standard-ref` to the called workflow's own commit (`job.workflow_sha`), so callers only pin `uses:`?
