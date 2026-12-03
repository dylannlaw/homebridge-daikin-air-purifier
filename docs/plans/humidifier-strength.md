# Plan: set the humidifier's strength, and add Moist mode

Status: implemented in the [change note](../changes/2026-12-03-humidifier-target-and-moist.md). Ported from draft PR [#22](https://github.com/dylannlaw/homebridge-daikin-air-purifier/pull/22), which was written for the old accessory API. The port uses the platform's cached status and `serviceFor()`.

## Goal

Users can set how strongly the purifier humidifies (Low, Standard or High) from the Home app, Siri and scenes. Today the humidifier tile can only turn humidifying on (always at Standard) or off. Moist mode, deferred from the [mode switches plan](mode-switches.md), is added here too.

## Options considered

| Option | Why / why not |
|---|---|
| `RelativeHumidityHumidifierThreshold` ("Humidify to") in three steps, 40, 50 and 60% (picked) | The only humidifier slider the Home app draws, on the tile. Daikin takes a strength, not a target, so the percentages are labels for the three steps. |
| `RotationSpeed` on the humidifier, in three bands (kept as well) | A standard characteristic of the humidifier service. It works in Eve and with Siri percentages, but the Home app doesn't draw it on a humidifier. This was seen on an iPhone on the old accessory version of the plugin, not re-checked on the platform version. |
| Keep the setter on `WaterLevel` (the old code) | Doesn't work. `WaterLevel` is read-only in HomeKit, so the Home app never shows a control and `setWaterLevel` never runs. The old setter also sent only `humd` and dropped `pow`, `mode` and `airvol`. Removed. |
| Three switches, like the mode switches | Clear labels, but three more tiles. Rejected in favour of the slider. |
| Restrict the slider to three steps (for example `maxValue 3`) | The Home app still shows it as a percentage, so 1, 2 and 3 would read as 1%, 2% and 3%. Rejected. |
| A target humidity from the Home app's humidity reading | Daikin's API takes a strength, not a target, and there is no documented target to aim for. Rejected. |

## Design

### The sliders

Both sliders set the same three strengths. They're set with `client.bindSet()`, so they're read-only without the control settings.

| Slider | `humd` sent | Slider shows after reading back |
|---|---|---|
| "Humidify to" 40% (below 45) | `1` (Low) | 40% |
| "Humidify to" 50% (45 to 54) | `2` (Standard) | 50% |
| "Humidify to" 60% (55 or more) | `3` (High) | 60% |
| `RotationSpeed` 0% | `0` (off, power unchanged) | 0% |
| `RotationSpeed` 1 to 33% | `1` (Low) | 33% |
| `RotationSpeed` 34 to 66% | `2` (Standard) | 66% |
| `RotationSpeed` 67 to 100% | `3` (High) | 100% |
| (read only) `4` (VeryHigh, Smart mode) | | 60% and 100% |

- The "Humidify to" slider is limited to 40–60% in steps of 10, so it has exactly three positions. While humidifying is off it shows 50%.
- Humidifying is turned off with the tile's power button, since neither slider has an off position that the Home app shows.
- Neither slider ever sends `pow`. Moving a slider while the purifier is off sets the strength and leaves the purifier off. The power button turns it on. So an "off" plus a slider value in one scene can't switch the purifier on.
- `humd` 4 isn't offered as a setting. Smart mode sends it, and whether it's a fourth strength or Daikin's automatic humidity isn't known.

### Reading

Reads use `getCachedUnitInfo()` and never wait on the network, like every other characteristic.

### Writing: only the changed fields

Each write sends only the fields it changes, and the client fills in the rest from its cache when it merges and sends the request:

| Write | Sends |
|---|---|
| Strength above 0% (either slider) | `humd` only, never `pow` |
| 0% | `humd` 0 only. Nothing if humidifying is already off |
| Power button on | `pow` 1 and `humd` 2 if humidifying is off. Only `pow` 1 if a strength is already set |
| Power button off | `humd` 0 only. Nothing if humidifying is already off |
| Humidifier chosen (Target state) | `pow` 1 and `humd`: the current strength if it's Low, Standard or High, otherwise 2 |
| Auto chosen (Target state) | `pow` 1, `mode` 1, `airvol` 0, `humd` 4 (as before) |

Why only the changed fields: the old code sent the full state, so a write could resend a stale `mode` or `airvol` over a change made in the same second. The client already merges writes made within one second and keeps the cache up to date, so the fields that didn't change don't need sending.

### How the writes combine

The client merges writes made within one second into one request, and the later value wins for each field. The power button and the strength keep each other's values in both orders:

| Writes in the same second | Result |
|---|---|
| Power button on, then the High slider (from off) | One request, `humd` 3 |
| The High slider, then power button on (from off) | One request, `humd` 3. The power button sees the strength the slider just set and keeps it |
| Power button off, then the Low slider | One request, `humd` 1. Power is unchanged |
| The Low slider, then power button off | One request, `humd` 0. Power is unchanged |
| Purifier off, then the High slider | One request, `humd` 3. `pow` stays 0 |
| Power button off, then the High slider, purifier off | One request, `humd` 3. `pow` stays 0 |
| The High slider, then power button off, purifier off | One request, `humd` 0. `pow` stays 0 |
| Humidifier chosen, then the High slider (from off) | One request, `humd` 3 |
| The High slider, then Humidifier chosen | One request, `humd` 3. Humidifier keeps the strength just set |
| Auto chosen, then the Low slider | One request, later wins: `mode` 1 stays and `humd` 1. The tile then reads Humidifier, not Auto |
| The Low slider, then Auto chosen | One request, later wins: `mode` 1 and `humd` 4, which reads as Auto |

The last two rows are a conflict that can't be avoided. Auto is a mode and a strength together, so a later slider changes it. This doesn't come up in normal use, and it's covered by tests with the real client.

Across tiles, the same kind of conflict remains and is not changed here. A scene that turns the purifier on and sets the humidifier to High, starting from off, also writes the purifier tile's Active. `AirPurifier.setActive` from off sends `humd` 4, so if it lands after the slider in the same second, High is lost. This is the known limitation from the [purifier control fixes](../changes/2026-12-03-purifier-control-fixes.md).

### Differences from PR #22

This plan is a port, and these choices differ from the draft PR:

- **Sliders never send `pow`.** PR #22's setter sent `pow` 1 with every strength above 0%, so a slider could turn the purifier on, including from a scene that also turns it off. Power is the power button's job, so a slider now sends only `humd`.
- **Writes send only the changed fields.** PR #22 sent the full state (`pow`, `mode`, `airvol`, `humd`), so a write could resend a stale value over a change made in the same second.
- **Reads come from the cache.** PR #22's getters called `getUnitInfo()`. Here they use `getCachedUnitInfo()`, so they never wait on the network.
- **The power button keeps a strength already set.** PR #22 always sent Standard. Now it sends `humd` 2 only when humidifying is off.
- **Choosing Humidifier keeps a strength already set.** PR #22 always sent Standard.
- **0% and Off send nothing when humidifying is already off.**
- **The "Humidify to" slider starts inside its range.** PR #22 called `setProps` on a new characteristic whose value is 0, which HAP reports as a warning ("exceeded minimum of 40").
- **Moist mode** is added here. PR #22 didn't have it.

### Moist mode

Moist is a switch in the mode switches (`modeSwitches`), like Eco, Pollen and Circulator. It's described in the [mode switches plan](mode-switches.md).

- **Default:** off. It's not in the default list, so existing users don't get a new tile after an update. The mode switches plan picked "all shown" for the first three modes. Moist is opt-in because its number is unconfirmed on a real purifier, and a tile for an unconfirmed mode could do something surprising on the user's purifier. Users who want it add `moist` to `modeSwitches`.
- **Mode number:** `4` (`Mode.Moist` in `src/constant.ts`), from the plugin's original code. Not confirmed on a real purifier.
- **Assumption about humidifying:** Moist needs humidifying on to mean anything, so turning Moist on also turns humidifying on. It uses the current strength if it's Low, Standard or High, otherwise Standard. Turning Moist on never sends `humd` 0 or 4. This is an assumption: the Daikin Smart App's behaviour in Moist hasn't been captured.
- **Turning Moist off:** goes back to Auto (`mode` 1), as the other modes do. Humidity is kept.
- **Reading:** the Moist switch is on when power is on and `mode` is 4. It doesn't check `humd`, so if humidifying is turned off from the humidifier tile while in Moist, the switch stays on and the purifier is still in Moist mode. This matches what the purifier reports.

## Files

- `src/Service/Humidifier.ts`: the sliders, the cache-only reads, the changed-fields writes and `strengthToResume()`.
- `src/Service/ModeSwitch.ts`: Moist, opt-in, and the humidifying rule for Moist.
- `src/types.d.ts`, `config.schema.json`: `moist` as a `modeSwitches` value, not in the default list.
- `test/services.test.mjs`, `test/client.control.test.mjs`: the tests listed under Verification.
- `README.md`, `docs/guides/how-it-works.md`, `docs/plans/mode-switches.md`, `docs/changes/2026-12-03-humidifier-target-and-moist.md`, `docs/README.md`.

## Verification

- `npm run lint && npm test`. Tests:
  - Each slider band sends the right `humd` and no other field, never `pow`, including with the purifier off.
  - 0% turns humidifying off without changing power, and sends nothing when humidifying is already off.
  - Real client: a slider with the purifier off, and Power button off with a slider in both orders, never make `pow` 1.
  - The sliders read back 0, 33, 66 or 100% (strength) and 40, 50 or 60% (target), from the cache, with no network read.
  - The Home app's "Humidify to" slider's set handler and the `RotationSpeed` set handler are wired.
  - `WaterLevel` has no setter.
  - Power on resumes a strength already set, and starts at Standard when humidifying is off.
  - Choosing Humidifier keeps a strength already set, and resumes Standard from Auto.
  - Moist: off unless listed, turns on with mode 4 and humidifying on, keeps the current strength, and turns off to Auto.
  - The real-client tests in `test/client.control.test.mjs`: each pair in the table above, in both orders, makes one request with the expected `pow` and `humd`.
- **Real device (not done):** check in the Home app (`npm run homebridge:local`) that the "Humidify to" slider shows on the tile, and that the Low, Standard and High values read back. Check that `RotationSpeed` is or isn't drawn. Check on a purifier with working control that `humd` 1, 2 and 3 are Low, Standard and High, that `mode` 4 is Moist, and what Moist does with humidifying.

## Open questions

- Is `humd` 4 a fourth strength, or Daikin's automatic humidity? Set each strength in the Daikin app and read `humd` from `http://<purifier IP>/cleaner/get_unit_info`.
- Is `mode` 4 Moist? Set it in the Daikin app and read `mode` the same way.
- Does the Home app write the power button, the Humidifier choice and the "Humidify to" slider together, and in what order? A capture of the Home app's writes would answer it. The merge rules above hold for either order.
- Does Moist need humidifying on, or does Daikin's app turn it on itself? The plugin currently assumes it needs it on.
