# Working on homebridge-daikin-air-purifier

This file is the working agreement for anyone changing this repository, human or AI agent. (`CLAUDE.md` only points here, for tools that look for that file name.)

A Homebridge plugin (TypeScript, ESM, Node 22+) for the Daikin MCK70W air purifier. It reads sensors and status over the local network and controls the purifier through the Daikin cloud, logging in with the user's Daikin account. It runs inside a user's Homebridge and is published to npm as `@dylannlaw/homebridge-daikin-air-purifier`. See [`README.md`](README.md) for what users see.

**Read [`docs/STANDARD.md`](docs/STANDARD.md) first.** It is the shared engineering standard (from [dylannlaw/engineering-standard](https://github.com/dylannlaw/engineering-standard)): read the history, triage, plan, build, verify, document, record, pull request. It needs no particular tool or agent. This file only adds what is specific to this repository, and wins where the two differ. Commands and sensitive paths are in [`standard.json`](standard.json).

## Source of truth

- [`README.md`](README.md), the user guides in [`docs/guides/`](docs/guides/) and [`config.schema.json`](config.schema.json): the behaviour and settings users rely on.

## What needs a plan here

A new service or characteristic, a new or changed config option, or anything in `src/client.ts` that changes how login, tokens or API calls work.

## Rules for this repository

- Services live in `src/Service/`, one file per HomeKit service; the Daikin API and local calls live in `src/client.ts`.
- A new setting goes in `config.schema.json`, `src/types.d.ts` and the README configuration section (advanced settings: [`docs/guides/how-it-works.md`](docs/guides/how-it-works.md#advanced-settings)) together, and is documented before it is used.
- **Secrets:** the user's Daikin email, password, tokens, `clientSecret` and `terminalId`. Never log them or commit them, including in tests and docs; use obvious fakes.
- **Keep API calls low** (see [How API calls are kept low](docs/guides/how-it-works.md#how-api-calls-are-kept-low)) so the user's account isn't rate-limited or locked.

## Verify

```sh
npm run lint && npm test
```

- **Logic:** tests are in `test/*.test.mjs` and run against the built `dist/` with `node --test`. They must not call the real Daikin API or need a purifier.
- **Real device:** control can only be confirmed against a real purifier and Daikin account. `npm run homebridge:local` runs the packed plugin in a private test Homebridge you can pair with an iPhone (see [`docs/guides/testing-locally.md`](docs/guides/testing-locally.md)). If you can't test on a device, say so in the change note.

## Docs to keep current

- **`README.md`**: keep it to what most users need (what works, limitations, installation, configuration) and put details in a guide.
- **`docs/guides/`**: user guides linked from the README's "More documentation" table: [`how-it-works.md`](docs/guides/how-it-works.md) (login, tokens, API calls, advanced settings) and [`testing-locally.md`](docs/guides/testing-locally.md). Update the one whose subject changed. Link to them from the README with full `https://github.com/.../blob/master/...` URLs, because `docs/` isn't published to npm and relative links break there.
- **`config.schema.json`**: when settings change.
- **`CHANGELOG.md`**: every change to the plugin adds an entry at the top for its new version (`## [1.2.3](compare link) (date)`, with `### Features`, `### Bug Fixes`, ... sections, written for users). The entry becomes the GitHub Release notes.

## Releases

- The default branch is `master`.
- A PR that changes the plugin (`src/`, `config.schema.json`, `tsconfig.json`, or `package.json` beyond devDependencies and scripts; `.github/scripts/should-release.sh` decides) must raise the version with `npm version patch|minor|major --no-git-tag-version` (it updates `package.json` and `package-lock.json` together) and add its `CHANGELOG.md` entry. The tests check this on every PR (`.github/scripts/check-version.sh`).
- Merging to `master` then publishes exactly that version to npm and creates the `v<version>` tag and GitHub Release, through `.github/workflows/release.yml`. Docs, README, tests, workflows and devDependency bumps need no version bump and don't release. Treat every version bump as a release.
- A Dependabot PR that bumps a runtime dependency needs a version bump commit before it can merge. Every Dependabot PR has auto-merge turned on (`.github/workflows/dependabot-auto-merge.yml`), so approving one merges it once the tests pass.
