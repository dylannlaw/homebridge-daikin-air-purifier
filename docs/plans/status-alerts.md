# Plan: status alerts from the purifier's unit status

Status: implemented, awaiting the owner's review. See [2026-12-03 Status alerts](../changes/2026-12-03-status-alerts.md). The flag meanings are a best reading and are not verified on a device.

## Goal

When the purifier reports that its filter needs replacing, its water tank needs attention, or it has a fault, the Home app shows that as an alert, with no extra request to Daikin or the purifier. A user can choose which of the three alerts show in the plugin settings. Filter and Fault are on by default; the water tank alert is opt-in, because the polarity of `water_supply` is unverified.

Priority order: filter, then water tank, then fault.

## Options considered

The plugin already reads `unit_status` (`filter`, `strmr_cln`, `water_supply`, `unit_err`) on every poll, so this change reads only values the client already holds.

### Filter

| Option | Why / why not |
|---|---|
| **FilterMaintenance service, linked to the Air Purifier service (picked)** | HomeKit's filter service. Its `FilterChangeIndication` (`CHANGE_FILTER` / `FILTER_OK`) is the standard way to say "replace filter". Linked to the purifier so it sits with the purifier's tile. |
| FilterMaintenance with `FilterLifeLevel` (percentage) | Rejected: the purifier gives no life percentage, so any number would be invented. |
| FilterMaintenance with `ResetFilterIndication` | Rejected: no endpoint to reset the filter is known, so a reset control would do nothing. Left out. |
| A ContactSensor for the filter | Rejected: a generic sensor, not a filter. |

### Water tank

| Option | Why / why not |
|---|---|
| **ContactSensor named "Water Tank", "contact not detected" when the tank needs attention (picked)** | A contact sensor is a plain open/closed state that the Home app can show and notify on. Its name says what it means. Linked to the purifier. |
| LeakSensor | Rejected: the wrong meaning. It reports a "leak". |
| `WaterLevel` on the Humidifier (already exposed) | Kept as it is. It is a level, not an alert, and it sits on `src/Service/Humidifier.ts`, which this change does not touch. See the follow-up in the change note. |
| A Switch | Rejected: the user can toggle it, so it can show "on" when nothing is wrong. |

### Fault

| Option | Why / why not |
|---|---|
| **ContactSensor named "Unit Fault", "contact not detected" when `unit_err` shows a code (picked)** | The same primitive as the water tank, so the two alerts behave alike. |
| `StatusFault` on the Air Purifier service | Rejected: it would be set in `src/Service/AirPurifier.ts`, which another change owns. |
| `StatusFault` on a new service | Rejected: it is not a named alert, and how the Home app shows it on a tile is not verified. |

## Design

### Reading the flags, in one place

A new module `src/unitStatusAlerts.ts` turns the `unit_status` strings into alert booleans. It is the only place that knows what the values mean, so it is the one place to correct once the values are checked on a device.

- `filter`: alert when the value is `"1"`. `"0"` is the value in every capture so far.
- `water_supply`: alert when the value is `"1"`. This is the least certain flag; see "Not verified" in the change note. The water alert is off by default, so a wrong polarity can't raise a permanent alert for every user. A user turns it on with `statusAlerts` once they have checked the value.
- `unit_err`: alert when the value is a four-digit hex code other than `"0000"`.
- `strmr_cln`: not used for any alert. The spec example shows `1` as an ordinary value and nothing says what it means.
- Anything else (missing, `"-"`, unknown text) is **not an alert** for any flag.

### Unknown before the first read

The client's default `unitStatus` (`src/client.ts`) becomes `'-'` for all four values, meaning unknown, instead of `filter '0'`, `water_supply '0'`, `unit_err '0000'`. The defaults then stay silent whichever polarity is corrected later in `unitStatusAlerts.ts`. `Reading` treats `'-'` and `'0'` the same way for the Humidifier's water level, so that output does not change.

Failed reads keep the last known values (`fetchUnitInfo` merges into the previous state), so a failed read never clears an alert or raises one by itself.

### Services

Three new files in `src/Service/`, each with the `serviceFor()` and `identify()` pattern:

- `src/Service/FilterMaintenance.ts`: `FilterMaintenance` service, `ConfiguredName` "Filter", linked to the Air Purifier service.
- `src/Service/WaterTankAlert.ts`: `ContactSensor`, subtype `water-tank`, name "Water Tank", linked.
- `src/Service/UnitFaultAlert.ts`: `ContactSensor`, subtype `unit-fault`, name "Unit Fault", linked.

Getters use `client.getCachedUnitInfo()` and never await the network.

A service whose alert is turned off in the settings is unlinked and removed from a restored accessory, as `ModeSwitch` does, so no stale tile stays.

The purifier's service is passed in from `src/index.ts` (`airPurifier.getService()`), as `ModeSwitch` gets it. `identify()` is called from the refresh loop in `src/index.ts` after the client read.

### Setting: `statusAlerts`

A list of `"filter"`, `"water"`, `"fault"`, default `["filter", "fault"]` (water is opt-in while its polarity is unverified). Unknown names are ignored; a non-list value falls back to the default with a warning. It follows the `modeSwitches` setting. It is added to `config.schema.json` (checkboxes), `src/types.d.ts`, and the README settings table. It is documented in the "Status alerts" section of `docs/guides/how-it-works.md`, not in its advanced settings.

### Not changed

- `src/Service/AirPurifier.ts` and `src/Service/Humidifier.ts` are not edited (owned by other changes).
- No new request, no new dependency, no change to login or API calls.

## Files expected to change

- `docs/plans/status-alerts.md`: this plan.
- `src/unitStatusAlerts.ts`: new. Flag meanings and the `statusAlerts` parser.
- `src/Service/FilterMaintenance.ts`, `src/Service/WaterTankAlert.ts`, `src/Service/UnitFaultAlert.ts`: new. `src/Service/serviceFor.ts`: `alertServiceFor()` added.
- `src/client.ts`: default `unitStatus` values become `'-'`.
- `src/types.d.ts`: the `StatusAlertName` type.
- `src/index.ts`: create the three services, and call `identify()`.
- `config.schema.json`: the `statusAlerts` setting.
- `test/*.test.mjs`: new and changed tests (see Verification).
- `README.md`, `docs/guides/how-it-works.md`: what users see, and the setting.
- `docs/changes/2026-12-03-status-alerts.md`, `docs/README.md` (change index and a plan index line).

`CHANGELOG.md` and `package.json` are not changed here (the version and changelog are for the owner's PR step).

## Verification

- `npm run lint && npm test` in the worktree (baseline 267 passing).
- Tests:
  - each flag's alert values, and that `'-'`, missing, unknown text, `'0000'` and `strmr_cln` raise nothing;
  - a real `Client` that has never been read (through `makeClient`) raises no alert in any of the three services;
  - the ContactSensor polarity, asserted with the HAP enums: `CONTACT_DETECTED` is OK, `CONTACT_NOT_DETECTED` is an alert;
  - a failed read keeps the previous alert state;
  - a restored accessory reuses the three services when the alerts are on (the test accessory throws on duplicates), and removes and unlinks those turned off;
  - the getters read `getCachedUnitInfo` and never `getUnitInfo`;
  - `statusAlerts` parsing: default, unknown names, non-list value.
- Not checkable here: how the Home app shows each service, and what the purifier actually reports. Both are in the change note's "not verified" list.

## Open questions

- The owner checks each flag value on the real purifier before the release (method in the change note).
