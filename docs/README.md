# Docs

How and why this project is built the way it is. Read this before changing anything; see [`../AGENTS.md`](../AGENTS.md) for the rules and [`WORKFLOW.md`](WORKFLOW.md) for the flow.

## Guides

For users, linked from the main README.

- [How it works](guides/how-it-works.md): status from the local IP first with the cloud as fallback, how control works end to end, login and tokens, how API calls are kept low, advanced settings, API reference.
- [Capturing credentials with mitmproxy](guides/capturing-credentials.md): read `clientSecret` and `terminalId` from the Daikin Smart App's traffic (WireGuard mode; not yet confirmed to work with the current app).
- [Testing locally with your iPhone](guides/testing-locally.md): run the plugin in a private test Homebridge and pair it with the Home app.

## Plans

Living files, written before a larger change is built.

- [Dynamic platform, for Homebridge verification](plans/dynamic-platform.md) (implemented)
- [Read status from the local IP first](plans/local-status-first.md) (implemented)
- [Switches for the purifier's Eco, Pollen and Circulator modes](plans/mode-switches.md) (implemented)
- [Make the cloud API calls follow the OpenAPI reference](plans/align-api-with-openapi.md) (implemented)
- [CI and release hardening](plans/ci-release-hardening.md) (implemented)
- [Publish only an allowlist of files](plans/publish-files-allowlist.md) (implemented)
- [Bound and filter what the purifier's local IP can send back](plans/bound-local-reads.md) (implemented)
- [Mask secret settings in the Homebridge UI](plans/mask-secret-settings.md) (implemented)

## Change notes

One per non-trivial change, newest first.

- [2026-12-09 · CI and release hardening](changes/2026-12-09-ci-release-hardening.md): The version check and release guard validate versions before printing them, the standard check is pinned to a commit, and the publish job only publishes the tarball built by a read-only job.
- [2026-12-09 · Publish only an allowlist of files](changes/2026-12-09-publish-files-allowlist.md): `package.json` `files` lists what the npm package ships, and `.npmignore` is gone.
- [2026-12-09 · Bound and filter local reads from the purifier's IP](changes/2026-12-09-bound-local-reads.md): local replies are capped at 64 KiB, never followed as redirects, and only known text fields are kept.
- [2026-12-09 · Mask secret settings in the Homebridge UI](changes/2026-12-09-mask-secret-settings.md): Client Secret, Terminal ID, Authorization Code and Refresh Token show as masked inputs, like the password.
- [2026-12-06 · Release on Node 26](changes/2026-12-06-node-26.md): The release job and the Codecov upload run on Node 26, the newest LTS in `engines`. The Homebridge compatibility job stays on Node 24, because Homebridge 2.0.0 doesn't accept 26.
- [2026-12-06 · Let the Standard check be started by hand](changes/2026-12-06-workflow-dispatch.md): `standard.yml` has `workflow_dispatch:`, so a failed run can be restarted by hand.
- [2026-12-06 · Follow the shared engineering standard](changes/2026-12-06-engineering-standard.md): `AGENTS.md` keeps only this repository's rules; the shared process is in `docs/STANDARD.md`, and CI runs the shared standard check.
- [2026-12-03 Fix Auto/Manual, Idle, humidity and the water level control](changes/2026-12-03-purifier-control-fixes.md)
- [2026-11-29 Log the old-config warning through the Homebridge logger](changes/2026-11-29-legacy-warning-logger.md)
- [2026-11-28 Say the plugin is unofficial, and what cloud mode risks](changes/2026-11-28-unofficial-disclaimer.md)
- [2026-11-27 Explain how to migrate an old accessory config](changes/2026-11-27-legacy-config-message.md)
- [2026-11-27 Pass the Homebridge verification checks](changes/2026-11-27-verification-checks.md)
- [2026-11-27 Plugin icon](changes/2026-11-27-plugin-icon.md)
- [2026-11-27 Become a dynamic platform, for Homebridge verification](changes/2026-11-27-dynamic-platform.md)
- [2026-11-27 Merge Dependabot pull requests automatically once approved](changes/2026-11-27-dependabot-auto-merge.md)
- [2026-11-27 Remove nodemon and `npm run watch`](changes/2026-11-27-remove-nodemon.md)
- [2026-11-27 Wait before taking new dependency releases](changes/2026-11-27-dependency-cooldown.md)
- [2026-11-27 Require Homebridge 2.0 and test 2.0 to 2.4 and latest](changes/2026-11-27-require-homebridge-2.md)
- [2026-11-27 Add a contributing guide](changes/2026-11-27-contributing-guide.md)
- [2026-11-26 Read status from the local IP first, with the cloud as fallback](changes/2026-11-26-local-status-first.md)
- [2026-11-26 Answer HomeKit reads from the cache, never waiting on the network](changes/2026-11-26-fast-homekit-reads.md)
- [2026-11-26 Keep the version in package.json and CHANGELOG.md in step with npm](changes/2026-11-26-version-in-repo.md)
- [2026-11-26 Start the 1.0 release line](changes/2026-11-26-version-1-0.md)
- [2026-11-26 Switches for the purifier's Eco, Pollen and Circulator modes](changes/2026-11-26-mode-switches.md)
- [2026-11-26 Redesign the README as a step-by-step guide](changes/2026-11-26-readme-redesign.md)
- [2026-11-26 Describe the settings as cloud mode and local mode](changes/2026-11-26-cloud-and-local-modes.md)
- [2026-11-26 Guide to capturing credentials with mitmproxy](changes/2026-11-26-mitmproxy-capture-guide.md)
- [2026-11-26 Follow the OpenAPI reference for API calls, and read status from the cloud](changes/2026-11-26-openapi-conformance-and-coverage.md)
- [2026-11-26 Split the README into short overview and guides](changes/2026-11-26-split-readme-into-guides.md)
- [2026-11-26 Script to test the plugin in a local Homebridge](changes/2026-11-26-local-homebridge-script.md)
- [2026-11-26 Upload test coverage to Codecov](changes/2026-11-26-codecov-coverage.md)
- [2026-11-26 Release to npm on every commit to master](changes/2026-11-26-release-on-every-commit.md)
- [2026-11-26 Adopt the docs-first workflow](changes/2026-11-26-adopt-docs-first-workflow.md)

## Research

- [2026-11-26 How the plugin's API calls follow the Daikin Smart API reference](research/2026-11-26-openapi-conformance.md)

## Reference

- [Plugin icon](assets/icon.svg): the source of `assets/icon.png` (512 px, used in the README) and `assets/icon-100.png` (100 px, for the Homebridge verification request).
- [Daikin Smart API (unofficial OpenAPI 3 spec)](reference/daikin-smart-api.openapi.yaml): reverse-engineered from Daikin Smart App traffic captured in November 2026. Not affiliated with Daikin. The client's calls follow it; see the research note above.
