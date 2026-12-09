# Plan: mask secret settings in the Homebridge UI

Status: **approved and implemented**. Change note: [2026-12-09 · Mask secret settings](../changes/2026-12-09-mask-secret-settings.md). The build matches the plan, except that the version bump and CHANGELOG entry go in the combined 2.1.6 branch, not this one.

## Goal

When a user opens the plugin's settings in the Homebridge UI, every secret field (`password`, `clientSecret`, `terminalId`, `code`, `refreshToken`) shows as a masked password input, so a screenshot or screen-share for a support request doesn't leak them. Found by a security audit: only `password` was masked. This doesn't change who can read the values (a Homebridge UI admin can still read `config.json`); it stops them leaking on screen.

## Options considered

| Option | Why / why not |
|---|---|
| A (picked): `"x-schema-form": {"type": "password"}` on each secret property | It's how `password` is already masked, so there's one pattern to follow. It's a small, local change per field and doesn't need a `layout` block. |
| B: a `layout` array with `type: password` entries | Gives the same result, but a `layout` has to list every field. That's a much bigger diff, and a new setting that isn't added to it gets left out of the form. |
| C: leave the fields as they are | AGENTS.md lists these values as secrets, and `refreshToken` is a long-lived bearer credential. Showing them in plain text leaks them in screenshots. |

## Design

- Schema only: nothing in `src/` reads `x-schema-form`, the stored config doesn't change and nothing needs migrating. Existing values stay as they are and are just shown masked.
- `test/configSchema.test.mjs` reads `config.schema.json` and checks that each secret field has `x-schema-form.type === "password"`, so a field can't lose its masking later without a failing test. It failed on the old schema and passes now.
- `config.schema.json` is part of the plugin, so the change needs a patch release.

## Files expected to change

- `config.schema.json`: masking on `clientSecret`, `terminalId`, `code` and `refreshToken` (already done in the worktree)
- `test/configSchema.test.mjs`: new test (already done)
- `package.json`, `package-lock.json`: `npm version patch --no-git-tag-version` (2.1.5 to 2.1.6)
- `CHANGELOG.md`: a `## [2.1.6]` entry under `### Bug Fixes`, written for users ("Client Secret, Terminal ID, Authorization Code and Refresh Token are now masked in the Homebridge settings form")
- `docs/changes/2026-12-09-mask-secret-settings.md` and a line in the `docs/README.md` index
- This plan: mark it approved and implemented

Docs: I checked `README.md` (Configuration) and `docs/guides/how-it-works.md` (Advanced settings). Neither says how these fields are shown in the form, so neither needs a change. The change note will say so.

## Build steps

1. Bump the version with `npm version patch --no-git-tag-version` and add the `CHANGELOG.md` entry. Check: `.github/scripts/check-version.sh` passes, or the version and changelog headings match.
2. Write the change note, add its line to the `docs/README.md` index and mark this plan implemented. Check: `npm run lint && npm test`.

## Verification

- `npm run lint && npm test`. The new schema test covers all five secret fields.
- By eye: `npm run homebridge:local`, open the plugin settings and check that the five fields show as masked inputs. An agent can't do this. A person has to, and the change note must say whether it was done.

## Open questions

- Four sibling fix PRs may each bump to 2.1.6. Whichever merges second has to bump the version again (to 2.1.7 and so on) and renumber its `CHANGELOG.md` entry before it can merge. **Resolved:** all four fixes ship together in one 2.1.6 release.
