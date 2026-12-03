# Set the humidifier's strength, and add Moist mode

## Summary

Two additions, on top of the purifier control fixes:

1. **Humidifier strength from the Home app.** The "Humidify to" slider (40% Low, 50% Standard, 60% High) and a `RotationSpeed` slider (for Eve and Siri) both set Daikin's Low, Standard or High strength. A slider never changes the power, so only the power button turns the purifier on. Power on keeps the strength already set, and choosing Humidifier keeps it too.
2. **Moist mode as a mode switch.** Opt-in: it's shown only when `moist` is added to `modeSwitches`. Turning it on also turns humidifying on.

It's a port of draft PR #22 to the platform version of the plugin. The PR was written for the old accessory API, so this change doesn't reuse its code or its verification notes.

## Why

- The humidifier's strength couldn't be set from HomeKit. The old code put a setter on `WaterLevel`, which HomeKit doesn't allow to be written, so the Home app never showed a control.
- The power button sent the full state, and resending `pow` could undo a change. Turning the humidifier on while the purifier was off left it off.
- Moist was deferred to the humidifier work in the [mode switches plan](../plans/mode-switches.md).

The plan is [`docs/plans/humidifier-strength.md`](../plans/humidifier-strength.md). It explains why a target humidity, three switches and a three-step slider with `maxValue 3` were rejected.

## Design

- **Sliders.** Both sliders use `client.bindSet()`, so they're read-only without the control settings. `RelativeHumidityHumidifierThreshold` is limited to 40 to 60 in steps of 10. Daikin takes a strength, so the percentages are labels for the three steps.
- **Cache-only reads.** The new getters use `getCachedUnitInfo()`, as the other tiles do. They never wait on the network.
- **Changed fields only.** Each write sends only the fields it changes, and the client fills in the rest. The old code sent the full state, so it could resend a stale `mode` or `airvol` over a change made in the same second.
- **Power button.** Turning on checks the cached strength. If one is set, it sends only `pow`. Otherwise it sends `humd` 2. This is what stops the power button from overriding a slider in the same second. Turning off sends `humd` 0 only, or nothing when humidifying is already off.
- **Sliders.** Both sliders send only `humd`, never `pow`. A slider moved while the purifier is off sets the strength and leaves the purifier off. This differs from draft PR #22, whose setter sent `pow` 1 with every strength above 0%, so a slider could turn the purifier on. 0% sends nothing when humidifying is already off.
- **The "Humidify to" slider starts inside its range.** A new characteristic starts at 0, which HAP reports as a warning when its range is set (`exceeded minimum of 40`). The value is set to 40 before the range, and a value restored from the cache inside the range is kept.
- **Choosing Humidifier.** Keeps a strength that is Low, Standard or High, and starts at Standard from Auto or Off. It used to always send Standard, so it reset a strength set just before.
- **Combined writes.** The client merges writes made within one second, and the later value wins for each field. The real-client tests check each pair of writes in both orders. The one conflict that remains is Auto with a slider. Whichever comes last wins, so Auto followed by a slider reads as Humidifier. It's documented in the plan and tested.
- **Moist.** `ModeSwitch` has a fifth mode, `moist`, with `Mode.Moist` (`4`). It's left out of the default list, so existing users don't get a new tile after an update. An unconfirmed mode number is a poor reason to add a tile for everyone. Turning Moist on sends the current strength if it's Low, Standard or High, otherwise Standard. This is an assumption that Moist needs humidifying on, and it's not confirmed on a purifier.

### Options considered

- **Moist on by default.** Rejected. The mode number is unconfirmed, and existing users would see a new tile after an update with no change to their settings.
- **Keep the old full-state writes.** Rejected. They could resend a stale `mode` or `airvol` over a change made in the same second.
- **Leave RotationSpeed out.** Rejected. Eve and Siri use it, and it costs nothing.

## Files

- `src/Service/Humidifier.ts`: the sliders, cache-only reads, changed-field writes, power and Target rules, and `strengthToResume()`.
- `src/Service/ModeSwitch.ts`: Moist as an opt-in mode, the humidifying rule for it, and `enabledModes()` now checks every mode but defaults to three.
- `src/types.d.ts`: `ModeSwitchName` includes `moist`.
- `config.schema.json`: `moist` in the `modeSwitches` enum and checkbox list. The default is unchanged.
- `test/services.test.mjs`: humidifier tests updated for changed-field writes and for sliders that send only `humd`. New tests cover the sliders, the power and Target rules, the HAP warning at setup, read-only mode, cache-only reads, and Moist.
- `test/plugin.test.mjs`: a cached Moist switch is removed when Moist is taken out of `modeSwitches`.
- `test/client.control.test.mjs`: thirteen real-client tests for humidifier writes: each pair in both orders, plus purifier-off and Active-off cases where `pow` must never become 1.
- `README.md`: the mode card and its intro, the `modeSwitches` setting, the humidifier bullet, and a Moist row in the mode switches table.
- `docs/guides/how-it-works.md`: the mode numbers and what the humidifier sends.
- `docs/plans/mode-switches.md`: Moist is no longer out of scope.
- `docs/plans/humidifier-strength.md`: new, ported from the PR.
- `docs/README.md`: index entries for the plan and this note.

## Docs updated

- `README.md`: the mode card, the `modeSwitches` row, the humidifier bullet and the mode switches table.
- `config.schema.json`: the description and `moist` option.
- `docs/guides/how-it-works.md`: what the mode switches, Moist and the humidifier send.
- `docs/plans/`: the new humidifier plan, and the mode switches plan.
- `docs/README.md`: the index.
- Not changed: `CHANGELOG.md` and `package.json`. This change is stacked on `fix/purifier-controls` and has no version bump, so the owner decides when it becomes a release.

## Verified / not verified

- ✅ `npm run lint`: no errors or warnings.
- ✅ `npm test`: 328 pass, 0 fail (baseline 274 on the stacked branch before this change). That includes 13 real-client tests for combined humidifier writes in both orders, the slider and power rules, and Moist.
- ✅ Reproduced in Node with the plugin's Humidifier before this fix: HAP reported `exceeded minimum of 40` for the threshold at setup. It is now set to 40 before its range, and a test checks that no HAP warning is raised when the humidifier is created. Not checked in a real Homebridge.
- ❌ Not checked on a real purifier. `humd` 1, 2 and 3 as Low, Standard and High are from the plugin's original code and haven't been confirmed. Nothing has been sent to the Daikin API.
- ❌ `mode` 4 as Moist is unconfirmed. What Moist does with humidifying, and whether it needs humidifying on, is an assumption.
- ❌ Not checked in the Home app. The "Humidify to" slider's placement on the tile, and whether the Home app writes the power button, Humidifier and the slider together, are unknown.
- ❌ The `RotationSpeed` observation in PR #22 (the Home app doesn't draw it on a humidifier) was made on the old accessory version of the plugin, not on this one. It hasn't been re-checked.
- ❌ Control needs a working `clientSecret` and `terminalId`, which can't currently be captured (see the README's Limitations).

## Follow-ups

- Confirm `humd` 1 to 3, and `humd` 4, on a real purifier. Set each in the Daikin app and read `/cleaner/get_unit_info`.
- Confirm `mode` 4 is Moist, and what Moist does with humidifying, before Moist is documented as working.
- Check the "Humidify to" slider on an iPhone with `npm run homebridge:local`, and whether `RotationSpeed` is drawn.
- Across tiles, a scene that turns the purifier on and sets the humidifier to High from off can lose High. The purifier's Active sends `humd` 4 when it turns the purifier on from off, so if it lands after the slider in the same second, the slider is overwritten. This is the known limitation from the purifier control fixes note. Not changed here.
- `WaterLevel` shows `water_supply` as a number, which is probably a tank flag rather than a percentage. Not changed here.
