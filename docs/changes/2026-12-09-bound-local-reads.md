# Bound and filter local reads from the purifier's IP

> Found by the 2026-12-09 security audit. Ships as 2.1.6 together with the other three security fixes from one combined branch; the version bump and CHANGELOG entry are made there, not in this change.

## Summary

Local reads from `host` (`/cleaner/get_unit_info` and `/common/basic_info`) now have a 64 KiB size limit, don't follow redirects, and are parsed as text. Every reply, local or cloud, is reduced to the known keys with text values before it reaches HomeKit state or the control values later sent to the Daikin cloud.

## Why

A device on the LAN that answers for the purifier's IP could exhaust Homebridge's memory with a huge reply, redirect the Homebridge host, or inject extra keys and non-text values into status and into the `set_control_info` values (`pow`, `mode`, `airvol`, `humd`). Plan: [Bound and filter what the purifier's local IP can send back](../plans/bound-local-reads.md). Tickets: none.

## Design

- `LOCAL_READ_OPTIONS` in `src/client.ts` (`timeout` 10 s, `maxContentLength` 64 KiB, `maxRedirects` 0, `responseType` text) is passed to both local `axios.get` calls. A redirect fails the default status check, so it counts as an unreachable purifier: the cloud fallback applies and the log notes it once.
- JSON text is parsed explicitly in `fetchLocalUnitInfo` when it starts with `{`; a parse error is a failed read. Other text goes through `parseUnitInfo`. A non-object JSON value becomes `{}`.
- `pickStrings` keeps only the keys already in the defaults, and only when the incoming value is a string. `fetchUnitInfo` uses it for all three sections, so cloud replies are filtered the same way.
- Options considered: dropping the object branch and accepting only text (rejected: it breaks the existing object-reply test and any firmware that answers JSON, and unknown keys still need filtering); checking every value against its enum (not picked for now: the purifier can report values the enums don't list, so it would need a table per field, and it can follow later).

## Files

- `src/client.ts`: `LOCAL_READ_OPTIONS`, both local reads, JSON text branch, `pickStrings`, `fetchUnitInfo` filter.
- `test/client.local.test.mjs`: four new tests. Two reproduced the bug before the fix: the options test (size limit, no redirects, text), which is the regression test for redirects, and the key-and-type filter test. The JSON-text test and the redirect-fallback test were added with the fix; the fallback test would also have passed before it, because a 302 already failed the status check, so it only covers what happens next.
- `test/helpers.mjs`: the mock server records `maxContentLength`, `maxRedirects` and `responseType` on each request.
- `docs/plans/bound-local-reads.md`: status set to approved and implemented.
- `docs/changes/2026-12-09-bound-local-reads.md`: this note.
- `docs/README.md`: index line and plan listing.

## Docs updated

- `docs/plans/bound-local-reads.md`: marked implemented, linked here.
- `docs/README.md`: index entries.
- README and `docs/guides/how-it-works.md`: checked, no change needed. Both describe the local URLs and the cloud fallback, which are unchanged. The only visible difference is that a rejected local reply now triggers the same cloud fallback as an unreachable purifier.
- `config.schema.json`, `CHANGELOG.md`, `package.json`: not changed here (see Follow-ups).

## Verified / not verified

- ✅ `npm run lint && npm test`: 280 of 280 pass.
- ✅ The two bug-reproducing tests failed before the fix and pass after it.
- ❌ A real purifier was not used. Status still updating is not confirmed; check with `npm run homebridge:local`.
- ❌ API call count was not measured on a device. The code adds no requests, retries or timing changes, so the count is expected to be unchanged.

## Follow-ups

- Version: this change makes no version bump of its own; it ships in the combined 2.1.6 release with the other three security fixes.
- axios `timeout` is an idle timeout, so a slow drip of under 64 KiB can hold one read open. Only one refresh runs at a time; a total deadline is left for later.
- Enum validation of values could follow the key and type filter.
