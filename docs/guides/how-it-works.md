# How it works

> Part of the [Homebridge Daikin Air Purifier](../../README.md) docs. See also [Testing locally](testing-locally.md) and [Capturing credentials](capturing-credentials.md).

## Local status first, cloud fallback, cloud control

When the purifier's local IP (`host`) is set, status is read from the purifier on your local network, at `http://<purifier IP>/cleaner/…`, which answers in well under a second. The Daikin cloud (`https://api.daikinsmartdb.jp`) is used for status only when `host` isn't set, or as the fallback when the purifier doesn't answer and your Daikin account (`username`, `password`, `clientSecret`) is set. A cloud status read is relayed to the purifier, which only checks in with the cloud from time to time, so it can take several seconds or time out even when everything is working; that's why `host` is recommended. Newer purifier firmware (for example `3_15_0`) has removed local control, so changes you make in HomeKit always go through the Daikin cloud, the same way the Daikin Smart App does. That's why control needs your Daikin account and `terminalId`.

## How status is read
- **With `host` set,** each refresh is a `GET http://<host>/cleaner/get_unit_info` on your network. If the purifier doesn't answer and your Daikin account is set, that refresh reads the cloud instead (below), at most once a minute so a local outage can't run up cloud requests, and the next refresh tries the local IP again. The log notes the switch once, and again when the local IP answers.
- **Without `host`,** each refresh is a `GET https://api.daikinsmartdb.jp/cleaner/get_unit_info` with the access token, `id`, `spw` and `port` (from the steps in [How control works, end to end](#how-control-works-end-to-end)). If it fails (network, server error, rate limit, a rejected login), the last status is kept and the log notes it once.

## How control works, end to end
Every change you make in HomeKit ends in one `https://api.daikinsmartdb.jp/cleaner/set_control_info` request. Each of its values comes from your settings or from an earlier step:

| `set_control_info` value | Where it comes from |
|---|---|
| `authorization` header | The access token from logging in (steps 1 to 3), from `username`, `password` and `clientSecret` |
| `id`, `spw` | `l_user_id` and `l_password` from `userinfo` (step 4) |
| `terminalid` | The `terminalId` setting |
| `port` | The `port` setting, or the purifier's `basic_info` (step 5) |
| `pow`, `mode`, `airvol`, `humd` | The purifier's current state, with your change applied |

Auto and Manual send `mode` 1 (Smart, Auto) with `airvol` 0, or `mode` 0 (manual fan speed) with the current `airvol`, or `airvol` 3 (Standard) when the fan was off. Each keeps the current power and humidity. These mode numbers match the plugin's original code; `mode` 0 and `airvol` 3 are unconfirmed on a real purifier.

The mode switches send `mode` 2 (Eco), 3 (Pollen) or 5 (Circulator) with `airvol=0` and power on, and `mode` 1 (Smart, HomeKit's Auto) when the current mode's switch is turned off. Moist sends `mode` 4 with `airvol=0`, power on, and humidifying on (`humd` 1, 2 or 3, keeping the current strength or using 2). These mode numbers come from the plugin's original code and haven't been confirmed against the [API reference](#api-reference), which doesn't map them yet. `mode` 4 is not confirmed on a real purifier.

The humidifier's strength sliders send only `humd`: 1 (Low), 2 (Standard) or 3 (High), and `humd` 0 to turn humidifying off. They never send `pow`, so moving a slider doesn't turn the purifier on, and 0% sends nothing when humidifying is already off. Turning humidifying on, with the power button, sends `humd` 2, or keeps the strength already set. Choosing Humidifier in the tile keeps the current strength too. `humd` 4 is the value Smart mode uses for automatic humidity. The `humd` 1 to 3 values are unconfirmed on a real purifier.

Each of these sends only the fields it changes, and the client fills in the rest from its cache. If a power button and a strength slider change arrive within the same second, they go in one request, and the later value wins for each field. The humidifier's power button keeps a strength set just before it, so it can't undo the slider.

The steps, the same way the Daikin Smart App does them:
1. Start a login session at `https://prod-dsioti.daikinsmartdb.jp/dsioti/oauth2/authorize` (OAuth with PKCE).
2. Send your email and password to `https://prod-dsioti.daikinsmartdb.jp/dsioti/oauth2/auth`, which returns an authorization code.
3. Exchange the code, with `clientSecret`, for tokens at `https://prod-dsioti.daikinsmartdb.jp/dsioti/oauth2/token`.
4. On the first cloud request (a status refresh or a change), get the account's device credentials from `https://prod-dsioti.daikinsmartdb.jp/dsioti/oauth2/userinfo`.
5. On the first cloud request, if `port` isn't set, read it from `http://<purifier IP>/common/basic_info` on your network (or use `30050` without `host`).
6. Send `set_control_info`. A reply of `ret=OK` means the purifier took the change.

Tokens and device credentials are saved to `<homebridge storage>/daikin-air-purifier-<name>.json` (readable only by the Homebridge user), and the port is kept until Homebridge restarts, so these steps aren't repeated on every change. Tokens are renewed automatically at the same token endpoint. If they expire, the plugin logs in again with your email and password. If the email or password is rejected, it stops retrying until Homebridge restarts, so your account isn't locked.

## How API calls are kept low
- Status is read once per `cacheDuration`, from the local IP when `host` is set, so status makes no cloud requests at all unless the purifier stops answering. From the cloud it's read at most once a minute. That one result is shared by every HomeKit request. HomeKit reads never wait for the network: they get the last result at once, so a slow or unreachable Daikin cloud can't make Homebridge warn that the plugin slows it down. Only if the status is more than two `cacheDuration`s old (for example after a change failed) does a read start a refresh, in the background.
- The device credentials (`userinfo`) are fetched once and saved, and the port is read from the purifier once per restart, not on every change.
- Apart from status refreshes, the Daikin cloud API is called only when you change a setting. Changes made within 1 second of each other (for example, dragging the fan speed slider) are sent as one request.
- If the API responds with HTTP 429, the plugin stops calling it for 5 minutes.
- If the login server is down, the plugin waits 5 minutes before logging in again, instead of retrying on every refresh.

## Status alerts

The status the plugin already reads (`unit_status`) also drives three HomeKit alerts. Each is exposed as a service linked to the purifier; how the Home app displays them is not yet confirmed on a device. No extra request is made for them.

| Alert | Service | Raised when `unit_status` has |
|---|---|---|
| Filter | FilterMaintenance (`FilterChangeIndication`; no life percentage, no reset) | `filter=1` |
| Water tank | ContactSensor, contact not detected | `water_supply=1` |
| Fault | ContactSensor, contact not detected | `unit_err` is a four-digit code other than `0000` |

Why these: FilterMaintenance is HomeKit's standard filter service, and its change indication is the standard filter indicator. All three are linked to the purifier. A contact sensor is a plain open or closed state that the Home app can show and notify on, so it carries the water and fault alerts without implying a leak (a LeakSensor would) or a user-changeable switch. `StatusFault` was left out because it belongs on the purifier's own service.

**The meanings are not verified.** The values above are the plugin's best reading of the purifier's status, not confirmed on a real device. Anything else (a missing, `-` or unknown value, `strmr_cln`) raises no alert. Before the plugin reads the purifier, every alert is off. The mapping lives in one file, [`src/unitStatusAlerts.ts`](https://github.com/dylannlaw/homebridge-daikin-air-purifier/blob/master/src/unitStatusAlerts.ts), so it's easy to correct. To check it, note the `unit_status` values from `http://<purifier IP>/cleaner/get_unit_info` while the filter needs replacing, the water tank needs attention, and an error is shown, and compare them with what the purifier reports.

The `statusAlerts` setting chooses which alerts the plugin exposes. By default Filter and Fault are on, and Water tank is off: its meaning (`water_supply=1`) is not verified, so a default-on alert could be raised permanently for every user. Turn it on only after checking the value on your purifier. Alerts turned off are removed from the accessory.

## Advanced settings
Leave these empty unless you need them:
- `clientId`: defaults to the Daikin Smart App's client ID.
- `uuid`: an app install ID. The plugin generates and keeps one.
- `code`: a single-use authorization code captured from the app, used with `clientSecret` instead of email and password. The current app protects its codes with PKCE, so a captured code may not work without the app's code verifier.
- `refreshToken`: a `refresh_token` captured from the app, instead of email and password.

These go in the same platform block as the other settings in your Homebridge `config.json`, or in the plugin's settings in the Homebridge UI.

## API reference
An unofficial OpenAPI description of the Daikin Smart API, reverse-engineered from the app's traffic, is in [`docs/reference/daikin-smart-api.openapi.yaml`](../reference/daikin-smart-api.openapi.yaml). [This note](../research/2026-11-26-openapi-conformance.md) explains how each of the plugin's API calls follows it, and what is still unverified.
