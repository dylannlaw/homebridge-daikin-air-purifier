import type { Logging } from 'homebridge';
import type { StatusAlertName, UnitStatus } from './types.js';

/**
 * What the purifier's unit_status values mean. This is the only place that knows, so it is the one place to correct.
 * None of these meanings is verified on a device yet (the purifier was unreachable when they were chosen); see
 * "Not verified" in docs/changes/2026-12-03-status-alerts.md. Anything else (missing, "-", unknown text) is never an alert.
 */

/** `filter`: this value means the filter needs replacing. "0" is the value in every capture so far. */
export const FILTER_ALERT_VALUE = '1';
/** `water_supply`: this value means the water tank needs attention. Unverified, see the change note. */
export const WATER_ALERT_VALUE = '1';
/** `unit_err`: this four-digit code means no error. Any other four-digit hex code is a fault. */
export const NO_ERROR_CODE = '0000';
const ERROR_CODE = /^[0-9A-Fa-f]{4}$/;

/** `strmr_cln` is read but not used for an alert: the spec shows 1 as an ordinary value and its meaning is unknown. */

export const STATUS_ALERT_NAMES: StatusAlertName[] = ['filter', 'water', 'fault'];

/**
 * The alerts shown when the setting is missing. The water alert is opt-in: the polarity of `water_supply` is unverified,
 * so a default-on alert could be raised permanently for every user.
 */
export const DEFAULT_STATUS_ALERTS: StatusAlertName[] = ['filter', 'fault'];

/** Which alerts are on, from the `statusAlerts` setting: the defaults when it's missing, unknown names left out. */
export function enabledStatusAlerts(setting: unknown, log?: Logging): StatusAlertName[] {
  if (setting === undefined || setting === null) {
    return DEFAULT_STATUS_ALERTS;
  }
  if (!Array.isArray(setting)) {
    log?.warn('statusAlerts should be a list such as ["filter", "fault"]. Showing the default status alerts.');
    return DEFAULT_STATUS_ALERTS;
  }
  return STATUS_ALERT_NAMES.filter((name) => setting.includes(name));
}

/** The alerts raised by a unit status. A value the plugin doesn't know, or hasn't read yet, raises nothing. */
export function statusAlerts(unitStatus: Partial<UnitStatus>): Record<StatusAlertName, boolean> {
  return {
    filter: unitStatus.filter === FILTER_ALERT_VALUE,
    water: unitStatus.water_supply === WATER_ALERT_VALUE,
    fault: isErrorCode(unitStatus.unit_err) && unitStatus.unit_err !== NO_ERROR_CODE,
  };
}

function isErrorCode(value: unknown): value is string {
  return typeof value === 'string' && ERROR_CODE.test(value);
}
