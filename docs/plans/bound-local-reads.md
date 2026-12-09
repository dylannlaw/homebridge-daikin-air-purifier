# Plan: Bound and filter what the purifier's local IP can send back

Status: **approved and implemented**. Change note: [2026-12-09 Bound and filter local reads](../changes/2026-12-09-bound-local-reads.md).

## Goal

A device on the home network that answers for the purifier's IP (`host`) can't exhaust Homebridge's memory with a huge reply, can't make the Homebridge host follow redirects, and can't put extra keys or non-text values into HomeKit state or into the control values later sent to the Daikin cloud (`set_control_info`: `pow`, `mode`, `airvol`, `humd`). Found by a security audit.

Today `fetchLocalUnitInfo` (`GET /cleaner/get_unit_info`) and `ensurePort` (`GET /common/basic_info`) in `src/client.ts` call `axios.get(url, { timeout: 10000 })`: no size limit, up to 5 redirects followed, and axios parses JSON by default. An object reply skips `parseUnitInfo`, and `fetchUnitInfo` spreads `ctrl_info` / `sensor_info` / `unit_status` into `this.unitInfo` unfiltered.

Out of scope: cloud reads. They go over TLS to fixed Daikin hosts, and the principal here is a LAN device. (Cloud replies do pass through the same filter below, which only tightens them.)

## Options considered

| Option | Why / why not |
|---|---|
| A (picked) One shared options object for both local reads, plus a key-and-type filter in `fetchUnitInfo` | Two small edits; bounds size, redirects and parsing at the edge, and filters every source (local text, local object, cloud) in one place. Keeps the existing "already an object" behaviour. |
| B Drop the object branch; only accept text and always run `parseUnitInfo` | Simpler, but breaks the pinned test and any firmware that answers JSON. Still needs the key filter, because `parseUnitInfo` passes unknown keys through (`ctrl_info=foo%3d1` adds `foo`). |
| C Validate each value against its enum (`PowerStatus`, `Mode`, ...) | Strongest, but the purifier reports values the enums may not list (firmware changes), and would need a per-field table. Strings-only on known keys removes the type/extra-key risk; enum checks can follow if needed. |

## Design

- `src/client.ts`: a module constant `LOCAL_READ_OPTIONS = { timeout: 10000, maxContentLength: 64 * 1024, maxRedirects: 0, responseType: 'text' } as const`, used by both `axios.get` calls. The real reply is about 300 bytes of `key=value` text, so 64 KiB is ample. With `maxRedirects: 0` a 3xx reply fails the default `validateStatus`, so it counts as a failed local read (cloud fallback, logged once), and `ensurePort` throws its existing "set Port" error path.
- JSON: with `responseType: 'text'` axios no longer parses JSON, so in `fetchLocalUnitInfo` a string whose trimmed text starts with `{` is `JSON.parse`d (inside the existing `try`; a parse error is a failed read), else `parseUnitInfo`. An object from the mock still takes the object branch. A non-object JSON value (array, number, `null`) becomes `{}`.
- Filter: a private helper `pickStrings<T>(defaults: T, incoming: unknown): T` returns `defaults` overlaid with only those keys of `defaults` whose incoming value is a `string` (own properties only, so `__proto__` can't slip in). `fetchUnitInfo` uses it for all three sections with the current `this.unitInfo.*` as defaults; unknown top-level sections are ignored because only the three are read.
- `ensurePort` already checks `port` against `/^\d+$/`; it only gains the options. Its reply (contains device credentials) stays unlogged.
- API-call count: unchanged. No new requests, retries or timing changes; the rules in [How API calls are kept low](../guides/how-it-works.md#how-api-calls-are-kept-low) still hold. A rejected reply behaves like an unreachable purifier (one cloud fallback per minute at most).
- No config, schema or migration changes. No new dependency.

## Files expected to change

- `src/client.ts`: options constant, both `axios.get` calls, JSON branch, `pickStrings`, `fetchUnitInfo`.
- `test/helpers.mjs` (already records `maxContentLength`, `maxRedirects`, `responseType`) and `test/client.local.test.mjs` (two failing tests already written; add one for a JSON string reply and one for a 3xx reply falling back).
- `package.json`, `package-lock.json`: `npm version patch --no-git-tag-version` (2.1.5 to 2.1.6).
- `CHANGELOG.md`: `## [2.1.6]` with a `### Bug Fixes` line for users.
- `docs/changes/2026-12-09-bound-local-reads.md` and one line in `docs/README.md`; mark this plan implemented and list it under Plans.
- `docs/guides/how-it-works.md`: only if wording changes are needed; it describes local reads as `GET http://<host>/cleaner/get_unit_info`, which stays true, so likely none.

## Verification

- `npm run lint && npm test`; the two new tests go from failing to passing, and all existing local tests (including "accepts a response that is already an object" and default-keeping) still pass.
- Review the diff for any new log line that could print the `basic_info` reply.
- Not checkable by the agent: a real purifier. Say so in the change note; the user can confirm with `npm run homebridge:local` that status still updates.

## Open questions

- Sibling security PRs may also bump to 2.1.6; whichever merges second must re-bump (2.1.7) and move its CHANGELOG entry. **Resolved:** all four fixes ship together in one 2.1.6 release.
- Is `JSON.parse` of a `{`-prefixed string wanted, or should JSON replies simply be ignored (fall to defaults)? Picked: parse, to keep the object path meaningful.
- axios `timeout` is a socket idle timeout, so a slow drip under 64 KiB can hold one request open; only one refresh runs at a time, so it is left as a follow-up.

## Implementation notes

Built as planned, with one difference: the version bump (2.1.5 to 2.1.6) and the `CHANGELOG.md` entry are not in this change. They move to the combined security branch that ships 2.1.6 with the other three fixes.
