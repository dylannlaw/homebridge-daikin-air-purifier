# Mask secret settings in the Homebridge UI

## Summary

The plugin's settings form now masks all five secret fields (`password`, `clientSecret`, `terminalId`, `code`, `refreshToken`), not just `password`. It's a schema-only change in `config.schema.json`.

## Why

A security audit on 2026-12-09 found that only `password` was masked in the Homebridge settings form. The other four secrets showed in plain text, so they could leak in screenshots or screen-shares taken for support requests. This change doesn't change who can read the values: a Homebridge UI admin can still read `config.json`.

Plan: [`plans/mask-secret-settings.md`](../plans/mask-secret-settings.md). Ships in 2.1.6 with the bounded-local-reads, publish-files-allowlist and ci-release-hardening changes.

## Design

Each secret property in `config.schema.json` gets `"x-schema-form": {"type": "password"}`, the same way `password` was already masked. Nothing in `src/` reads `x-schema-form`, so the stored config and its handling don't change, and nothing needs migrating. Existing values are shown masked.

`test/configSchema.test.mjs` reads `config.schema.json` and checks that all five secret fields carry `x-schema-form.type === "password"`. The test failed on the old schema and passes on the new one, so a field can't lose its masking without a failing test.

Options considered:

- A `layout` array with `type: password` entries. It gives the same result, but it has to list every field, so the diff is much bigger and a new setting left out of it would be missing from the form. Not picked.
- Leaving the fields as they are. These are secrets, and `refreshToken` is a long-lived bearer credential. Not picked.

## Files

- `config.schema.json`: `x-schema-form` password type on `clientSecret`, `terminalId`, `code` and `refreshToken`.
- `test/configSchema.test.mjs`: new test that checks all five secret fields are masked.
- `docs/plans/mask-secret-settings.md`: marked approved and implemented.
- `docs/README.md`: index lines for this note and the plan.

## Docs updated

- `docs/plans/mask-secret-settings.md`: status set to approved and implemented, linking this note. The build matches the plan, except that the version bump and `CHANGELOG.md` entry aren't in this branch. They go in the combined 2.1.6 branch.
- `README.md` and `docs/guides/how-it-works.md` were checked. Neither describes how these fields are shown in the form, so neither changed.

## Verified / not verified

- ✅ `npm run lint && npm test`: 281 of 281 passed.
- ✅ The new schema test fails on the old schema and passes on the new one.
- ❌ Not checked: the masked inputs in the real Homebridge UI (`npm run homebridge:local`). A person needs to open the plugin settings and confirm the five fields show as masked inputs.
- ❌ Not done here: the version bump to 2.1.6 and its `CHANGELOG.md` entry. They're added on the combined 2.1.6 branch.

## Follow-ups

- Check the masked fields in the Homebridge UI with `npm run homebridge:local` before the 2.1.6 release.
