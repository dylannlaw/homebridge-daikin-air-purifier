# Fix Auto/Manual, Idle, humidity and the water level control

## Summary

Four fixes to the purifier and humidifier tiles:

1. **Auto/Manual can be changed from HomeKit.** The Air Purifier's Auto/Manual toggle had no set handler, so it flipped back. Choosing Auto or Manual now sends one change to the purifier.
2. **A powered-on purifier shows Purifying Air, not Idle.** Idle was reported for mode 0, which is the manual fan speed.
3. **The humidifier reports the current humidity.** `CurrentRelativeHumidity`, which HomeKit requires on a humidifier, was never set.
4. **Water level is read-only.** The setter on `WaterLevel` could never run, because HomeKit doesn't allow writes to that characteristic. Only the reading is kept.

## Why

- README says the purifier tile switches between Auto and Manual, but the Target state had no set handler.
- `getCurrentAirPurifierState` returned IDLE for mode 0. Mode 0 is the manual fan speed that the fan slider sets, so a purifier running at a set speed was shown as idle.
- `CurrentRelativeHumidity` is required on `HumidifierDehumidifier`, but the humidifier never updated it. The reading already existed in `HumiditySensor`.
- `WaterLevel` is read-only in HomeKit, so `setWaterLevel` was dead code.

## Design

- **Auto:** sends `mode` 1 (Smart) with `airvol` 0. It keeps the current power and humidity, the same as the fan slider does.
- **Manual:** sends `mode` 0 with a concrete fan speed. If the current `airvol` is non-zero, it keeps it. If the current `airvol` is 0 (Off), it sends Standard (`airvol` 3, about 60%). Standard is a mid-range speed, neither the quietest nor the strongest. Speed 0 means the fan is off, so it isn't a useful Manual setting.
- **Read rule:** Auto is shown only when `mode` is 1 (Smart). Before, Auto was also shown for Turbo fan speed or Very High humidity. With that rule, choosing Manual at Turbo or Very High humidity would have snapped straight back to Auto. Now the read matches the write: Auto is `mode` 1, and anything else is Manual.
- **Changes in the same second:** HomeKit can send a Target change and a RotationSpeed change together. The client merges changes made within one second into one request, with the later value winning for each setting. The cache is updated as each change is made, so a later handler reads the earlier one's result. Tested with the real client in `test/client.control.test.mjs`:
  - Manual then the slider: one request, with the slider's speed.
  - Slider then Manual: Manual sees the non-zero speed the slider set and keeps it.
  - Auto then the slider: one request in Manual, at the slider's speed.
  - Slider then Auto: one request in Auto.
- **Turning on an already-on purifier:** `setActive(ACTIVE)` sends only `pow` 1 when the cached power is already on. So a Manual choice or fan speed made in the same second is kept, and the humidity too.
- **Known limitation, not changed here:** when the purifier is off, `setActive(ACTIVE)` still sends the turn-on defaults (Smart mode, `airvol` 0, `humd` 4). If Manual or a fan speed arrives in the same second, Active applies over it, so the choice is lost. The turn-on defaults are out of scope for this change and need a decision from the main session.
- **Idle:** removed from the purifier. A powered-on purifier always reports Purifying Air.
- **Humidity:** `Humidifier` reads `sensorInfo.hhum` through the `Reading` class, the same as `HumiditySensor`, so a `-` from the device keeps the last good value. It's refreshed in `identify()`. It's read-only, so there is no set handler.
- **Water level:** `WaterLevel` keeps its getter and uses `onGet` only, with no `bindSet`. The conversion from `water_supply` to a level is unchanged. In local mode it's read-only too, through HomeKit's default permissions.

### Options considered

- Manual default of Low (`airvol` 2, 35%): quieter, but a bit low as a first setting. Standard was picked.
- Keeping the old getter rule and adding an exception for Manual: rejected. The read rule and the write rule would then disagree, and the rule would need to know about the last user action.

## Files

- `src/Service/AirPurifier.ts`: `setActive(ACTIVE)` sends only `pow` when the purifier is already on. `setTargetAirPurifierState` added and wired through `bindSet`. The `getTargetAirPurifierState` rule is now mode 1 only. `getCurrentAirPurifierState` no longer returns IDLE.
- `src/Service/Humidifier.ts`: `CurrentRelativeHumidity` getter and `identify()`. The `WaterLevel` setter and its binding are removed.
- `test/services.test.mjs`: the Idle and Target expectations changed. New tests for Auto and Manual (values, keeping the current speed, starting from 0, unknown states, set handler wiring), for purifying air in every fan mode, for the read-only `WaterLevel`, and for the humidity reading. The water-level slider tests are removed, and the local-only check compares permissions in any order.
- `test/client.control.test.mjs`: six tests with the real client for Auto/Manual, the fan slider and Active arriving in the same second.
- `docs/guides/how-it-works.md`: what Auto and Manual send.
- `README.md`: what the purifier tile does.
- `docs/plans/mode-switches.md`: the "separate fix" note now points here.

## Docs updated

- `README.md`, `docs/guides/how-it-works.md`, `docs/plans/mode-switches.md`, `docs/README.md`.
- Not changed: `config.schema.json` (no settings changed), `CHANGELOG.md` and `package.json` (the main session handles release metadata).

## Verified / not verified

- ✅ `npm run lint && npm test`: 274 pass (baseline 267). The 10 water-level slider tests are removed, and new tests cover the changes above, including six real-client tests for changes that arrive together.
- ❌ Not checked on a real purifier. The mode numbers (`mode` 0 for Manual, `mode` 1 for Smart, `airvol` 3 for Standard) come from the plugin's original code and are unconfirmed. Set each one in the Daikin Smart App and read `/cleaner/get_unit_info` to check.
- ❌ Not checked in the Home app. The Auto/Manual toggle, the Idle change and the humidity reading haven't been seen on an iPhone.
- ❌ Control needs a working `clientSecret` and `terminalId`, which can't currently be captured (see the README's Limitations). Nothing here has been sent to the Daikin API.

## Follow-ups

- Confirm the mode numbers and the Manual default on a real purifier.
- Check the Auto/Manual toggle and its interaction with the fan slider in the Home app with `npm run homebridge:local`.
- Decide whether `setActive(ACTIVE)` should also keep the mode when the purifier is off (see the known limitation above).
- Control writes before the first successful status read are built from default state (`pow` 0), so a write could switch a running purifier off. This is pre-existing and wants its own change.

## Build fix in the same pull request

The Homebridge-version jobs in CI failed to build on every branch, `master` included: TypeScript 6 no longer loads Node's types unless they're listed, and the build only got them through the Homebridge version in the lockfile (2.5.0). Installing Homebridge 2.0 to 2.4 for those jobs dropped them. `tsconfig.json` now lists `"types": ["node"]`. Checked locally: the build and tests pass with Homebridge 2.0.0, 2.4.0 and latest. No change to the published plugin's behaviour.
