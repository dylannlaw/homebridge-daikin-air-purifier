import { describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { HOST, LOCAL_CONFIG, UNIT_INFO, hap, makeClient, makeLog, mockServers } from './helpers.mjs';

const { statusAlerts, enabledStatusAlerts } = await import('../dist/unitStatusAlerts.js');
const { default: FilterMaintenance } = await import('../dist/Service/FilterMaintenance.js');
const { default: WaterTankAlert } = await import('../dist/Service/WaterTankAlert.js');
const { default: UnitFaultAlert } = await import('../dist/Service/UnitFaultAlert.js');

const C = hap.Characteristic;
const unreachable = () => {
  throw new Error('unreachable');
};
const api = { hap };
const UNIT = `${HOST}/cleaner/get_unit_info`;
const OK = { filter: '0', strmr_cln: '0', water_supply: '0', unit_err: '0000' };

/** A stand-in for the client that serves fixed unit status. */
function fakeClient(unitStatus = {}) {
  const state = { unitStatus: { ...OK, ...unitStatus } };
  return {
    state,
    getUnitInfo: mock.fn(async () => state),
    getCachedUnitInfo: mock.fn(() => state),
    bindSet() {},
  };
}

describe('statusAlerts', () => {
  test('the normal values raise nothing', () => {
    assert.deepEqual(statusAlerts(OK), { filter: false, water: false, fault: false });
  });

  test('filter alerts on "1" only', () => {
    assert.equal(statusAlerts({ ...OK, filter: '1' }).filter, true);
    assert.equal(statusAlerts({ ...OK, filter: '0' }).filter, false);
    assert.equal(statusAlerts({ ...OK, filter: '2' }).filter, false);
  });

  test('water alerts on "1" only', () => {
    assert.equal(statusAlerts({ ...OK, water_supply: '1' }).water, true);
    assert.equal(statusAlerts({ ...OK, water_supply: '0' }).water, false);
  });

  test('a fault is any four-digit hex code other than 0000', () => {
    assert.equal(statusAlerts({ ...OK, unit_err: '0001' }).fault, true);
    assert.equal(statusAlerts({ ...OK, unit_err: '00A3' }).fault, true);
    assert.equal(statusAlerts({ ...OK, unit_err: '0000' }).fault, false);
  });

  test('a missing, "-" or unknown value raises nothing', () => {
    const unknown = { filter: '-', water_supply: '-', unit_err: '-' };
    assert.deepEqual(statusAlerts(unknown), { filter: false, water: false, fault: false });
    assert.deepEqual(statusAlerts({}), { filter: false, water: false, fault: false });
    assert.equal(statusAlerts({ unit_err: 'E1' }).fault, false);
    assert.equal(statusAlerts({ unit_err: '00000' }).fault, false);
    assert.equal(statusAlerts({ unit_err: undefined }).fault, false);
  });

  test('strmr_cln never raises an alert', () => {
    assert.equal(Object.keys(statusAlerts({ ...OK, strmr_cln: '1' })).includes('strmr_cln'), false);
    assert.deepEqual(statusAlerts({ ...OK, strmr_cln: '1' }), statusAlerts(OK));
  });
});

describe('enabledStatusAlerts', () => {
  test('shows the filter and fault alerts when the setting is missing; the water alert is opt-in', () => {
    assert.deepEqual(enabledStatusAlerts(undefined), ['filter', 'fault']);
  });

  test('turns the water alert on only when it is listed', () => {
    assert.deepEqual(enabledStatusAlerts(['water']), ['water']);
    assert.deepEqual(enabledStatusAlerts(['filter', 'water', 'fault']), ['filter', 'water', 'fault']);
  });

  test('keeps only the names listed, and ignores unknown ones', () => {
    assert.deepEqual(enabledStatusAlerts(['fault', 'bogus', 'filter']), ['filter', 'fault']);
    assert.deepEqual(enabledStatusAlerts([]), []);
  });

  test('falls back to the defaults, with a warning, when the setting is not a list', () => {
    const log = makeLog();
    assert.deepEqual(enabledStatusAlerts('filter', log), ['filter', 'fault']);
    assert.ok(log.has('warn', 'statusAlerts should be a list'));
  });
});

describe('Filter alert', () => {
  const make = (unitStatus) => {
    const client = fakeClient(unitStatus);
    return { client, service: new FilterMaintenance(client, hap, makeLog(), LOCAL_CONFIG, api) };
  };

  test('shows "replace filter" only when the filter flag is set', async () => {
    assert.equal(await make({ filter: '1' }).service.getFilterChangeIndication(), C.FilterChangeIndication.CHANGE_FILTER);
    assert.equal(await make({ filter: '0' }).service.getFilterChangeIndication(), C.FilterChangeIndication.FILTER_OK);
    assert.equal(await make({ filter: '-' }).service.getFilterChangeIndication(), C.FilterChangeIndication.FILTER_OK);
  });

  test('reads the cache and never waits on the network', async () => {
    const { client, service } = make({ filter: '1' });
    await service.getFilterChangeIndication();
    await service.identify();
    assert.equal(client.getCachedUnitInfo.mock.callCount() > 0, true);
    assert.equal(client.getUnitInfo.mock.callCount(), 0);
  });

  test('water and fault services also read the cache and never wait on the network', async () => {
    for (const Alert of [WaterTankAlert, UnitFaultAlert]) {
      const client = fakeClient({ water_supply: '1', unit_err: '0A01' });
      const service = new Alert(client, hap, makeLog(), LOCAL_CONFIG, api);
      await service.getContactSensorState();
      await service.identify();
      assert.equal(client.getCachedUnitInfo.mock.callCount() > 0, true);
      assert.equal(client.getUnitInfo.mock.callCount(), 0);
    }
  });

  test('exposes no life percentage and no reset', () => {
    const { service } = make();
    const service_ = service.getService();
    assert.equal(service_.testCharacteristic(C.FilterLifeLevel), false);
    assert.equal(service_.testCharacteristic(C.ResetFilterIndication), false);
    assert.equal(service_.getCharacteristic(C.ConfiguredName).value, 'Filter');
  });
});

describe('Water tank and fault alerts', () => {
  for (const [Alert, key, field, value] of [
    [WaterTankAlert, 'water', 'water_supply', '1'],
    [UnitFaultAlert, 'fault', 'unit_err', '0A01'],
  ]) {
    test(`${key}: the contact is not detected (open) only while the alert is on`, async () => {
      const on = new Alert(fakeClient({ [field]: value }), hap, makeLog(), LOCAL_CONFIG, api);
      assert.equal(await on.getContactSensorState(), C.ContactSensorState.CONTACT_NOT_DETECTED);
      assert.equal(C.ContactSensorState.CONTACT_NOT_DETECTED, 1);

      const off = new Alert(fakeClient({ [field]: field === 'unit_err' ? '0000' : '0' }), hap, makeLog(), LOCAL_CONFIG, api);
      assert.equal(await off.getContactSensorState(), C.ContactSensorState.CONTACT_DETECTED);
      assert.equal(C.ContactSensorState.CONTACT_DETECTED, 0);
    });

    test(`${key}: an unknown reading raises nothing`, async () => {
      const service = new Alert(fakeClient({ [field]: '-' }), hap, makeLog(), LOCAL_CONFIG, api);
      assert.equal(await service.getContactSensorState(), C.ContactSensorState.CONTACT_DETECTED);
    });

    test(`${key}: identify pushes the state to HomeKit`, async () => {
      const service = new Alert(fakeClient({ [field]: value }), hap, makeLog(), LOCAL_CONFIG, api);
      await service.identify();
      assert.equal(service.getService().getCharacteristic(C.ContactSensorState).value, C.ContactSensorState.CONTACT_NOT_DETECTED);
    });
  }
});

describe('before the first read', () => {
  test('a client that has never read the purifier raises no alert in any service', async () => {
    // The purifier's answer fails, so the status stays at its unknown defaults.
    mockServers({ [UNIT]: unreachable });
    const { client } = makeClient(LOCAL_CONFIG);
    const filter = new FilterMaintenance(client, hap, makeLog(), LOCAL_CONFIG, api);
    const water = new WaterTankAlert(client, hap, makeLog(), LOCAL_CONFIG, api);
    const fault = new UnitFaultAlert(client, hap, makeLog(), LOCAL_CONFIG, api);
    assert.equal(await filter.getFilterChangeIndication(), C.FilterChangeIndication.FILTER_OK);
    assert.equal(await water.getContactSensorState(), C.ContactSensorState.CONTACT_DETECTED);
    assert.equal(await fault.getContactSensorState(), C.ContactSensorState.CONTACT_DETECTED);
  });

  test('a failed read keeps the last alert it read, and a read that never succeeded raises nothing', async () => {
    const server = mockServers({ [UNIT]: () => [200, UNIT_INFO] });
    const { client } = makeClient(LOCAL_CONFIG);
    await client.getUnitInfo(true);
    const water = new WaterTankAlert(client, hap, makeLog(), LOCAL_CONFIG, api);
    assert.equal(await water.getContactSensorState(), C.ContactSensorState.CONTACT_NOT_DETECTED);

    server.routes[UNIT] = unreachable;
    await client.getUnitInfo(true);
    assert.equal(await water.getContactSensorState(), C.ContactSensorState.CONTACT_NOT_DETECTED);
  });
});
