# Let the Standard check be started by hand

## Summary

`.github/workflows/standard.yml` now has `workflow_dispatch:`, so the `Standard` check can be run from the Actions tab or `gh workflow run`.

## Why

A run that fails at startup (no jobs created) cannot be re-run in GitHub, and this workflow had no other trigger, so getting a fresh run needed an empty commit on the default branch. This happened when the shared `v1` tag was lightweight; it is annotated now. The shared template added the same line ([engineering-standard#2](https://github.com/dylannlaw/engineering-standard/pull/2)).

## Design

One line under `on:`. The job, permissions and `warn-only` setting are unchanged. Not picked: leaving it out and pushing empty commits when needed.

## Files

- `.github/workflows/standard.yml`: adds `workflow_dispatch:`.
- `docs/changes/2026-12-06-workflow-dispatch.md`, `docs/README.md`: this note and its index line.

## Docs updated

Only the change note and the index. `README.md` does not describe this workflow trigger.

## Verified / not verified

- ✅ The YAML parses and the only workflow change is the added trigger.
- ❌ Not run by hand yet: the manual trigger is only available once this is on the default branch.

## Follow-ups

None.
