# Status alerts from the purifier's unit status

## Summary

The plugin now adds three HomeKit alerts linked to the purifier, from `unit_status` values it already reads on every poll: **Filter** (replace the filter), **Water Tank** and **Unit Fault**. A new `statusAlerts` setting chooses which appear. No extra requests are made.

## Why

The purifier reports filter, water and error status, but the plugin ignored it. Filter first, then water tank and fault, as the request ordered them. Plan: [`../plans/status-alerts.md`](../plans/status-alerts.md).

## Design

- **Filter:** a `FilterMaintenance` service linked to the Air Purifier service, with `FilterChangeIndication` only. There is no filter life percentage (the purifier doesn't report one, so a number would be invented), and no reset (no endpoint is known).
- **Water tank and fault:** two `ContactSensor` services, linked to the purifier, "contact not detected" while the alert is on. Options rejected:
  - `LeakSensor`: Home would say "leak", the wrong meaning.
  - a switch: a user can toggle it, so it can show "on" with nothing wrong.
  - `StatusFault` on the Air Purifier service: that service is in `src/Service/AirPurifier.ts`, which another change owns.
  - `StatusFault` on a new service: not a named alert, and how Home shows it is not verified.
  - the existing `WaterLevel` on the Humidifier: a level, not an alert. Left as it is.
- **Flag meanings** are in one file, `src/unitStatusAlerts.ts`: `filter` alerts on `"1"`; `water_supply` alerts on `"1"`; `unit_err` alerts on a four-digit hex code other than `"0000"`. Missing, `"-"` and unknown values never alert. `strmr_cln` is not used.
- **Unknown until read:** the client's default `unitStatus` values are now `'-'` (unknown), not `'0'`/`'0000'`. Before the first read no alert is raised, and changing a flag's meaning later can't make the default alert.
- **Setting:** `statusAlerts`, a checkbox list of `filter`, `water`, `fault`, default `filter` and `fault`. The water alert is opt-in because the polarity of `water_supply` is unverified. A default-on water alert could be raised permanently for every user. (Follows `modeSwitches`.) Alerts turned off are unlinked and removed from a restored accessory.

Water polarity is the least certain flag. The spec example (the only documented real traffic) shows `water_supply=0` with the purifier on, but the local test fixture shows `water_supply=1` with the purifier on too. Neither is known to mean "empty". `"1"` is kept because the spec example is the only documented capture, and it shows `0`. If `1` is actually the normal value, every user with default settings gets a permanent "Water Tank" alert. The water alert is therefore off by default (`DEFAULT_STATUS_ALERTS` in `src/unitStatusAlerts.ts`, and the schema default), and a user turns it on in `statusAlerts` after checking the value.

## Files

- `src/unitStatusAlerts.ts`: new. Flag meanings, `statusAlerts()` and the `statusAlerts` setting parser.
- `src/Service/FilterMaintenance.ts`, `src/Service/WaterTankAlert.ts`, `src/Service/UnitFaultAlert.ts`: new. One service each, with `identify()` and cache-only getters.
- `src/Service/serviceFor.ts`: `alertServiceFor()`, which adds, links or unlinks and removes the alert services.
- `src/client.ts`: default `unitStatus` values become `'-'`.
- `src/types.d.ts`: `StatusAlertName`.
- `src/index.ts`: creates the three services and calls their `identify()` in the refresh loop.
- `config.schema.json`: `statusAlerts` setting and its checkboxes.
- `test/statusAlerts.test.mjs`: new. Flag meanings, the setting parser, the three services, and the unknown-before-first-read and failed-read cases.
- `test/plugin.test.mjs`: the new services in the accessory's list, and restore, removal and empty-setting cases. `test/client.local.test.mjs`: the default is `'-'`.
- `README.md`, `docs/guides/how-it-works.md`: the `statusAlerts` setting, what each alert shows, and the unverified status.
- `docs/plans/status-alerts.md`, `docs/README.md`: plan and index.

`src/Service/AirPurifier.ts` and `src/Service/Humidifier.ts` are not changed. `CHANGELOG.md` and `package.json` are not changed; the version bump and changelog entry come with the PR.

## Docs updated

- `README.md`: the setting in the table, a "Status alerts" section, and a limitation.
- `docs/guides/how-it-works.md`: a "Status alerts" section with the mapping, the reasons, and how to check it.
- `config.schema.json`: the setting.
- `docs/plans/status-alerts.md`, `docs/README.md`: plan and index.

## Verified / not verified

- ✅ `npm run lint` passes. `npm test`: 294 pass, up from a baseline of 267 (the new tests cover the flag rules, the unknown-before-read and failed-read cases, the setting, restore and removal on a cached accessory, and that the getters use the cache).
- ❌ Not run against a real purifier or the Daikin API. Tests use mocked servers only.
- ❌ **Flag meanings, all unverified.** The purifier was unreachable when they were chosen.
  - `filter=1` means "replace the filter". The only capture so far shows `filter=0`.
  - `water_supply=1` means "the water tank needs attention". Both `0` and `1` appear in ordinary-looking captures, so this is a guess, chosen for the failure mode.
  - `unit_err`: any four-digit code other than `0000` is a fault. Codes that are only warnings, or a different OK value, are not known.
  - `strmr_cln`: meaning unknown, not used.
- ❌ **Home app display, not checked.** Whether the Home app shows the linked FilterMaintenance and ContactSensor services as tiles at all, or hides them in the purifier's detail view; how the filter indicator reads; and whether the Open/Closed state of the contact sensors notifies. The mode switches (`docs/changes/2026-11-26-mode-switches.md`) also have their linked services unchecked on a device. Needs a Homebridge test with an iPhone (`docs/guides/testing-locally.md`).

## How the owner checks the flags

On the purifier's network, read the raw status (no token needed, local read only):

```sh
curl "http://<purifier IP>/cleaner/get_unit_info"
```

The `unit_status=` part lists `filter`, `strmr_cln`, `water_supply` and `unit_err`. Record it in each state:

1. The filter needs replacing (the filter sign is lit) and when it doesn't.
2. The water tank needs attention (the water lamp is lit, or the tank is out) and when it's full, with humidifying both on and off.
3. An error is shown on the display or in the Daikin app, and after it clears.

Compare the values with the table above. If they differ, change the constants at the top of `src/unitStatusAlerts.ts`. That is the only place to change.

## Follow-ups

- `src/Service/Humidifier.ts` passes `water_supply` to `WaterLevel` as a percentage. If it is really a 0/1 flag, the level shows 0% or 1%. The two readings can't both be right. Left for the owner of that file.
- Confirm the three flags on a real purifier (above), then drop "not verified" from the README and the how-it-works guide.
- Check the Home app display on an iPhone (see Verified / not verified).
- If the Home app needs a `StatusFault` to show a fault, consider adding it to the purifier service once that file is free.
