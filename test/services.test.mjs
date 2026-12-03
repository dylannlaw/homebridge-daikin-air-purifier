import { describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { LOCAL_CONFIG, hap, makeClient, makeLog, mockServers } from './helpers.mjs';

const { default: AirPurifier } = await import('../dist/Service/AirPurifier.js');
const { default: Humidifier } = await import('../dist/Service/Humidifier.js');
const { default: AirQualitySensor } = await import('../dist/Service/AirQualitySensor.js');
const { default: HumiditySensor } = await import('../dist/Service/HumiditySensor.js');
const { default: TemperatureSensor } = await import('../dist/Service/TemperatureSensor.js');
const { default: AccessoryInformation } = await import('../dist/Service/AccessoryInformation.js');
const { default: ModeSwitch, enabledModes } = await import('../dist/Service/ModeSwitch.js');

const C = hap.Characteristic;
const api = { hap };

/** A stand-in for the client that serves fixed status and records control changes. */
function fakeClient({ airPurifier = {}, sensorInfo = {}, unitStatus = {} } = {}) {
  const state = {
    airPurifier: { pow: '1', mode: '0', airvol: '3', humd: '2', ...airPurifier },
    sensorInfo: { htemp: '26.0', hhum: '64', pm25: '1', dust: '1', odor: '1', ...sensorInfo },
    unitStatus: { filter: '0', strmr_cln: '0', water_supply: '1', unit_err: '0000', ...unitStatus },
  };
  return {
    state,
    controlEnabled: true,
    getUnitInfo: mock.fn(async () => state),
    getCachedUnitInfo: mock.fn(() => state),
    setControlInfo: mock.fn(async () => {}),
    bindSet(characteristic, handler) {
      if (handler) {
        characteristic.onSet(handler);
      }
    },
  };
}

const lastSet = (client) => client.setControlInfo.mock.calls.at(-1).arguments[0];
const make = (Service, status) => {
  const client = fakeClient(status);
  return { client, service: new Service(client, hap, makeLog(), LOCAL_CONFIG, api) };
};

describe('Air Purifier tile', () => {
  test('Active follows the power', async () => {
    assert.equal(await make(AirPurifier, { airPurifier: { pow: '1' } }).service.getActive(), C.Active.ACTIVE);
    assert.equal(await make(AirPurifier, { airPurifier: { pow: '0' } }).service.getActive(), C.Active.INACTIVE);
  });

  test('turning on selects Smart mode with automatic fan and humidity', async () => {
    const { client, service } = make(AirPurifier, { airPurifier: { pow: '0' } });
    await service.setActive(C.Active.ACTIVE);
    assert.deepEqual(lastSet(client), { pow: '1', mode: '1', airvol: '0', humd: '4' });
  });

  test('turning on an already-on purifier sends only the power', async () => {
    const { client, service } = make(AirPurifier, { airPurifier: { pow: '1', mode: '0', airvol: '2', humd: '2' } });
    await service.setActive(C.Active.ACTIVE);
    assert.deepEqual(lastSet(client), { pow: '1' });
  });

  test('turning off only changes the power', async () => {
    const { client, service } = make(AirPurifier);
    await service.setActive(C.Active.INACTIVE);
    assert.deepEqual(lastSet(client), { pow: '0' });
  });

  for (const [status, expected] of [
    [{ pow: '0', mode: '1' }, 'INACTIVE'],
    [{ pow: '1', mode: '0' }, 'PURIFYING_AIR'],
    [{ pow: '1', mode: '1' }, 'PURIFYING_AIR'],
    [{ pow: '1', mode: '3' }, 'PURIFYING_AIR'],
  ]) {
    test(`current state is ${expected} for ${JSON.stringify(status)}`, async () => {
      const { service } = make(AirPurifier, { airPurifier: status });
      assert.equal(await service.getCurrentAirPurifierState(), C.CurrentAirPurifierState[expected]);
    });
  }

  for (const [status, expected] of [
    [{ mode: '1', airvol: '3', humd: '2' }, 'AUTO'],
    [{ mode: '1', airvol: '0', humd: '4' }, 'AUTO'],
    [{ mode: '0', airvol: '5', humd: '2' }, 'MANUAL'],
    [{ mode: '0', airvol: '3', humd: '4' }, 'MANUAL'],
    [{ mode: '0', airvol: '3', humd: '2' }, 'MANUAL'],
  ]) {
    test(`target state is ${expected} for ${JSON.stringify(status)}`, async () => {
      const { service } = make(AirPurifier, { airPurifier: status });
      assert.equal(await service.getTargetAirPurifierState(), C.TargetAirPurifierState[expected]);
    });
  }

  test('choosing Auto selects Smart mode with no fan speed, keeping power and humidity', async () => {
    const { client, service } = make(AirPurifier, { airPurifier: { pow: '1', mode: '0', airvol: '3', humd: '2' } });
    await service.setTargetAirPurifierState(C.TargetAirPurifierState.AUTO);
    assert.equal(client.setControlInfo.mock.callCount(), 1);
    assert.deepEqual(lastSet(client), { mode: '1', airvol: '0', humd: '2', pow: '1' });
  });

  test('choosing Manual keeps the current fan speed', async () => {
    const { client, service } = make(AirPurifier, { airPurifier: { pow: '1', mode: '1', airvol: '2', humd: '4' } });
    await service.setTargetAirPurifierState(C.TargetAirPurifierState.MANUAL);
    assert.equal(client.setControlInfo.mock.callCount(), 1);
    assert.deepEqual(lastSet(client), { mode: '0', airvol: '2', humd: '4', pow: '1' });
  });

  test('choosing Manual from a fan speed of 0 starts at Standard, since Manual needs a speed', async () => {
    const { client, service } = make(AirPurifier, { airPurifier: { pow: '1', mode: '1', airvol: '0', humd: '4' } });
    await service.setTargetAirPurifierState(C.TargetAirPurifierState.MANUAL);
    assert.deepEqual(lastSet(client), { mode: '0', airvol: '3', humd: '4', pow: '1' });
  });

  test('an unknown target state sends nothing', async () => {
    const { client, service } = make(AirPurifier);
    await service.setTargetAirPurifierState(7);
    assert.equal(client.setControlInfo.mock.callCount(), 0);
  });

  test('Auto and Manual are wired to the set handler', async () => {
    const { client, service } = make(AirPurifier, { airPurifier: { pow: '1', mode: '0', airvol: '3', humd: '2' } });
    const target = service.getService().getCharacteristic(C.TargetAirPurifierState);
    await target.handleSetRequest(C.TargetAirPurifierState.AUTO);
    assert.deepEqual(lastSet(client), { mode: '1', airvol: '0', humd: '2', pow: '1' });
  });

  for (const [airvol, speed] of [['1', 15], ['2', 35], ['3', 60], ['5', 98], ['0', 100], ['9', 0]]) {
    test(`fan speed setting ${airvol} shows as ${speed}%`, async () => {
      const { service } = make(AirPurifier, { airPurifier: { airvol } });
      assert.equal(await service.getRotationSpeed(), speed);
    });
  }

  for (const [speed, airvol] of [[100, '5'], [98, '5'], [97, '3'], [60, '3'], [59, '2'], [35, '2'], [34, '1'], [15, '1'], [14, '0'], [0, '0']]) {
    test(`moving the fan slider to ${speed}% sets fan speed ${airvol} in manual mode, keeping power and humidity`, async () => {
      const { client, service } = make(AirPurifier, { airPurifier: { pow: '1', humd: '3' } });
      await service.setRotationSpeed(speed);
      assert.deepEqual(lastSet(client), { mode: '0', humd: '3', pow: '1', airvol });
    });
  }

  test('identify pushes all current values to HomeKit', async () => {
    const { service } = make(AirPurifier, { airPurifier: { pow: '1', mode: '1', airvol: '2' } });
    await service.identify();
    const s = service.getService();
    assert.equal(s.getCharacteristic(C.Active).value, C.Active.ACTIVE);
    assert.equal(s.getCharacteristic(C.CurrentAirPurifierState).value, C.CurrentAirPurifierState.PURIFYING_AIR);
    assert.equal(s.getCharacteristic(C.TargetAirPurifierState).value, C.TargetAirPurifierState.AUTO);
    assert.equal(s.getCharacteristic(C.RotationSpeed).value, 35);
  });

  test('HomeKit reads and writes are wired to the handlers', async () => {
    const { client, service } = make(AirPurifier, { airPurifier: { pow: '0' } });
    const active = service.getService().getCharacteristic(C.Active);
    assert.equal(await active.handleGetRequest(), C.Active.INACTIVE);
    await active.handleSetRequest(C.Active.ACTIVE);
    assert.equal(lastSet(client).pow, '1');
    await service.getService().getCharacteristic(C.RotationSpeed).handleSetRequest(60);
    assert.equal(lastSet(client).airvol, '3');
  });

  test('a powered-on purifier reports purifying air in every fan mode, never idle', async () => {
    for (const mode of ['0', '1', '2', '3']) {
      const { service } = make(AirPurifier, { airPurifier: { pow: '1', mode } });
      assert.equal(await service.getCurrentAirPurifierState(), C.CurrentAirPurifierState.PURIFYING_AIR, `mode ${mode}`);
    }
  });
});

describe('Humidifier tile', () => {
  for (const [status, expected] of [
    [{ pow: '1', humd: '2' }, 'ACTIVE'],
    [{ pow: '1', humd: '0' }, 'INACTIVE'],
    [{ pow: '0', humd: '2' }, 'INACTIVE'],
  ]) {
    test(`Active is ${expected} for ${JSON.stringify(status)}`, async () => {
      const { service } = make(Humidifier, { airPurifier: status });
      assert.equal(await service.getActive(), C.Active[expected]);
    });
  }

  test('turning humidifying on sets standard humidity and sends only the changed fields', async () => {
    const { client, service } = make(Humidifier, { airPurifier: { pow: '1', mode: '3', airvol: '2', humd: '0' } });
    await service.setActive(C.Active.ACTIVE);
    assert.deepEqual(lastSet(client), { pow: '1', humd: '2' });
  });

  test('turning humidifying on while the purifier is off also turns the purifier on', async () => {
    const { client, service } = make(Humidifier, { airPurifier: { pow: '0', humd: '0' } });
    await service.setActive(C.Active.ACTIVE);
    assert.deepEqual(lastSet(client), { pow: '1', humd: '2' });
  });

  test('turning humidifying on keeps a strength that is already set, so it does not reset it', async () => {
    const { client, service } = make(Humidifier, { airPurifier: { pow: '1', humd: '3' } });
    await service.setActive(C.Active.ACTIVE);
    assert.deepEqual(lastSet(client), { pow: '1' });
  });

  test('turning humidifying off sets humidity off and leaves the power and fan alone', async () => {
    const { client, service } = make(Humidifier);
    await service.setActive(C.Active.INACTIVE);
    assert.deepEqual(lastSet(client), { humd: '0' });
  });

  for (const [status, expected] of [
    [{ pow: '0', humd: '2' }, 'INACTIVE'],
    [{ pow: '1', humd: '0' }, 'IDLE'],
    [{ pow: '1', humd: '2' }, 'HUMIDIFYING'],
  ]) {
    test(`current state is ${expected} for ${JSON.stringify(status)}`, async () => {
      const { service } = make(Humidifier, { airPurifier: status });
      assert.equal(await service.getCurrentHumidifierDehumidifierState(), C.CurrentHumidifierDehumidifierState[expected]);
    });
  }

  test('target state is auto only in Smart mode with automatic fan and humidity', async () => {
    const auto = make(Humidifier, { airPurifier: { pow: '1', mode: '1', airvol: '0', humd: '4' } }).service;
    assert.equal(await auto.getTargetHumidifierDehumidifierState(), C.TargetHumidifierDehumidifierState.HUMIDIFIER_OR_DEHUMIDIFIER);
    for (const change of [{ pow: '0' }, { mode: '0' }, { airvol: '3' }, { humd: '2' }]) {
      const service = make(Humidifier, { airPurifier: { pow: '1', mode: '1', airvol: '0', humd: '4', ...change } }).service;
      assert.equal(await service.getTargetHumidifierDehumidifierState(), C.TargetHumidifierDehumidifierState.HUMIDIFIER);
    }
  });

  test('choosing auto selects Smart mode with automatic fan and humidity', async () => {
    const { client, service } = make(Humidifier);
    await service.setTargetHumidifierDehumidifierState(C.TargetHumidifierDehumidifierState.HUMIDIFIER_OR_DEHUMIDIFIER);
    assert.deepEqual(lastSet(client), { pow: '1', mode: '1', airvol: '0', humd: '4' });
  });

  for (const target of ['HUMIDIFIER', 'DEHUMIDIFIER']) {
    test(`choosing ${target} turns on standard humidity, and sends only power and humidity`, async () => {
      const { client, service } = make(Humidifier, { airPurifier: { pow: '0', mode: '2', airvol: '1', humd: '0' } });
      await service.setTargetHumidifierDehumidifierState(C.TargetHumidifierDehumidifierState[target]);
      assert.deepEqual(lastSet(client), { pow: '1', humd: '2' });
    });
  }

  test('choosing humidifier keeps a strength that is already set, such as High from the slider', async () => {
    const { client, service } = make(Humidifier, { airPurifier: { pow: '1', mode: '2', airvol: '1', humd: '3' } });
    await service.setTargetHumidifierDehumidifierState(C.TargetHumidifierDehumidifierState.HUMIDIFIER);
    assert.deepEqual(lastSet(client), { pow: '1', humd: '3' });
  });

  test('choosing humidifier while on Auto (humidity 4) resumes Standard', async () => {
    const { client, service } = make(Humidifier, { airPurifier: { pow: '1', mode: '1', airvol: '0', humd: '4' } });
    await service.setTargetHumidifierDehumidifierState(C.TargetHumidifierDehumidifierState.HUMIDIFIER);
    assert.deepEqual(lastSet(client), { pow: '1', humd: '2' });
  });

  test('an unknown target state changes nothing', async () => {
    const { client, service } = make(Humidifier);
    await service.setTargetHumidifierDehumidifierState(7);
    assert.equal(client.setControlInfo.mock.callCount(), 0);
  });

  test('water level is reported as a number', async () => {
    const { service } = make(Humidifier, { unitStatus: { water_supply: '1' } });
    assert.equal(await service.getWaterLevel(), 1);
  });

  test('water level is read-only: no setter and no set handler', () => {
    const { service } = make(Humidifier);
    assert.equal(service.setWaterLevel, undefined);
    assert.equal(service.getService().getCharacteristic(C.WaterLevel).setHandler, undefined);
  });

  test('current relative humidity is reported from the sensor as a number', async () => {
    const { service } = make(Humidifier, { sensorInfo: { hhum: '48' } });
    assert.equal(await service.getCurrentRelativeHumidity(), 48);
    assert.equal(service.getService().getCharacteristic(C.CurrentRelativeHumidity).setHandler, undefined);
  });

  test('current relative humidity keeps the last good value when the purifier reports "-"', async () => {
    const { client, service } = make(Humidifier, { sensorInfo: { hhum: '48' } });
    assert.equal(await service.getCurrentRelativeHumidity(), 48);
    client.state.sensorInfo.hhum = '-';
    assert.equal(await service.getCurrentRelativeHumidity(), 48);
    await service.identify();
    assert.equal(service.getService().getCharacteristic(C.CurrentRelativeHumidity).value, 48);
  });

  test('identify pushes all current values to HomeKit', async () => {
    const { service } = make(Humidifier, { airPurifier: { pow: '1', humd: '2' }, unitStatus: { water_supply: '1' } });
    await service.identify();
    const s = service.getService();
    assert.equal(s.getCharacteristic(C.Active).value, C.Active.ACTIVE);
    assert.equal(s.getCharacteristic(C.CurrentHumidifierDehumidifierState).value, C.CurrentHumidifierDehumidifierState.HUMIDIFYING);
    assert.equal(s.getCharacteristic(C.TargetHumidifierDehumidifierState).value, C.TargetHumidifierDehumidifierState.HUMIDIFIER);
    assert.equal(s.getCharacteristic(C.WaterLevel).value, 1);
    assert.equal(s.getCharacteristic(C.CurrentRelativeHumidity).value, 64);
  });

  test('water level is read-only and has no set handler', () => {
    const { service } = make(Humidifier);
    assert.equal(service.getService().getCharacteristic(C.WaterLevel).setHandler, undefined);
    assert.equal(service.setWaterLevel, undefined);
  });

  for (const [level, humd] of [[100, '3'], [67, '3'], [66, '2'], [34, '2'], [33, '1'], [1, '1']]) {
    test(`moving the strength slider to ${level}% sets humidity ${humd} and sends no power`, async () => {
      const { client, service } = make(Humidifier, { airPurifier: { pow: '0', mode: '2', airvol: '1', humd: '0' } });
      await service.setRotationSpeed(level);
      assert.deepEqual(lastSet(client), { humd });
    });
  }

  test('moving the strength slider to 0% turns humidifying off and leaves the power', async () => {
    const { client, service } = make(Humidifier, { airPurifier: { pow: '1', mode: '0', airvol: '3', humd: '2' } });
    await service.setRotationSpeed(0);
    assert.deepEqual(lastSet(client), { humd: '0' });
  });

  test('a slider never sends pow, even when the purifier is off', async () => {
    const { client, service } = make(Humidifier, { airPurifier: { pow: '0', humd: '0' } });
    await service.setRotationSpeed(100);
    await service.setTargetHumidity(60);
    for (const call of client.setControlInfo.mock.calls) {
      assert.equal('pow' in call.arguments[0], false);
    }
  });

  test('0% and Off send nothing when humidifying is already off', async () => {
    const { client, service } = make(Humidifier, { airPurifier: { pow: '1', humd: '0' } });
    await service.setRotationSpeed(0);
    await service.setActive(C.Active.INACTIVE);
    assert.equal(client.setControlInfo.mock.callCount(), 0);
  });

  test('the "Humidify to" slider starts inside its range, so HAP raises no warning when it is set up', () => {
    const warnings = [];
    const spy = mock.method(hap.Characteristic.prototype, 'characteristicWarning', (message) => warnings.push(message));
    try {
      make(Humidifier);
    } finally {
      spy.mock.restore();
    }
    assert.deepEqual(warnings, []);
  });

  for (const [humd, expected] of [['0', 0], ['1', 33], ['2', 66], ['3', 100], ['4', 100]]) {
    test(`humidity ${humd} shows the strength slider at ${expected}%`, async () => {
      assert.equal(await make(Humidifier, { airPurifier: { humd } }).service.getRotationSpeed(), expected);
    });
  }

  test('the target humidity slider has three steps: 40, 50 and 60%', () => {
    const props = make(Humidifier).service.getService().getCharacteristic(C.RelativeHumidityHumidifierThreshold).props;
    assert.equal(props.minValue, 40);
    assert.equal(props.maxValue, 60);
    assert.equal(props.minStep, 10);
  });

  for (const [target, humd] of [[40, '1'], [44, '1'], [45, '2'], [50, '2'], [54, '2'], [55, '3'], [60, '3']]) {
    test(`setting the target humidity to ${target}% sets humidity ${humd} and sends no power`, async () => {
      const { client, service } = make(Humidifier, { airPurifier: { pow: '0', mode: '2', airvol: '1', humd: '0' } });
      await service.setTargetHumidity(target);
      assert.deepEqual(lastSet(client), { humd });
    });
  }

  for (const [humd, expected] of [['1', 40], ['2', 50], ['3', 60], ['4', 60], ['0', 50]]) {
    test(`humidity ${humd} shows the target humidity at ${expected}%`, async () => {
      assert.equal(await make(Humidifier, { airPurifier: { humd } }).service.getTargetHumidity(), expected);
    });
  }

  test('the target humidity slider calls the set handler', async () => {
    const { client, service } = make(Humidifier);
    await service.getService().getCharacteristic(C.RelativeHumidityHumidifierThreshold).handleSetRequest(60);
    assert.equal(lastSet(client).humd, '3');
  });

  test('the strength slider calls the set handler', async () => {
    const { client, service } = make(Humidifier);
    await service.getService().getCharacteristic(C.RotationSpeed).handleSetRequest(50);
    assert.equal(lastSet(client).humd, '2');
  });

  test('reading the strength and target humidity uses the cache, never a network read', async () => {
    const { client, service } = make(Humidifier, { airPurifier: { humd: '2' } });
    await service.getRotationSpeed();
    await service.getTargetHumidity();
    await service.identify();
    assert.equal(client.getUnitInfo.mock.callCount(), 0);
  });
});

describe('Air Quality Sensor tile', () => {
  for (const [levels, expected] of [
    [{ pm25: '1', dust: '1', odor: '1' }, 'EXCELLENT'],
    [{ pm25: '0', dust: '0', odor: '0' }, 'EXCELLENT'],
    [{ pm25: '2', dust: '1', odor: '1' }, 'GOOD'],
    [{ pm25: '1', dust: '3', odor: '1' }, 'FAIR'],
    [{ pm25: '1', dust: '1', odor: '4' }, 'INFERIOR'],
    [{ pm25: '5', dust: '1', odor: '1' }, 'POOR'],
    [{ pm25: '6', dust: '6', odor: '6' }, 'POOR'],
    [{ pm25: '-', dust: '-', odor: '-' }, 'UNKNOWN'],
  ]) {
    test(`air quality is ${expected} for ${JSON.stringify(levels)} (the worst reading wins)`, async () => {
      const { service } = make(AirQualitySensor, { sensorInfo: levels });
      assert.equal(await service.getAirQuality(), C.AirQuality[expected]);
    });
  }

  test('reports PM2.5, odour (as SO2) and dust (as VOC) levels as numbers', async () => {
    const { service } = make(AirQualitySensor, { sensorInfo: { pm25: '2', odor: '3', dust: '4' } });
    assert.equal(await service.getPm2_5Density(), 2);
    assert.equal(await service.getSulphurDioxideDensity(), 3);
    assert.equal(await service.getVOCDensity(), 4);
  });

  test('is active only while the purifier is on', async () => {
    assert.equal(await make(AirQualitySensor, { airPurifier: { pow: '1' } }).service.getStatusActive(), true);
    assert.equal(await make(AirQualitySensor, { airPurifier: { pow: '0' } }).service.getStatusActive(), false);
  });

  test('identify pushes all current values to HomeKit', async () => {
    const { service } = make(AirQualitySensor, { sensorInfo: { pm25: '2', dust: '1', odor: '1' } });
    await service.identify();
    const s = service.getService();
    assert.equal(s.getCharacteristic(C.AirQuality).value, C.AirQuality.GOOD);
    assert.equal(s.getCharacteristic(C.PM2_5Density).value, 2);
    assert.equal(s.getCharacteristic(C.StatusActive).value, true);
  });
});

describe('Humidity and Temperature Sensor tiles', () => {
  test('humidity is reported as a number', async () => {
    const { service } = make(HumiditySensor, { sensorInfo: { hhum: '64' } });
    assert.equal(await service.getCurrentRelativeHumidity(), 64);
  });

  test('temperature is reported as a number', async () => {
    const { service } = make(TemperatureSensor, { sensorInfo: { htemp: '26.5' } });
    assert.equal(await service.getCurrentTemperature(), 26.5);
  });

  for (const Service of [HumiditySensor, TemperatureSensor]) {
    test(`${Service.name} is active only while the purifier is on`, async () => {
      assert.equal(await make(Service, { airPurifier: { pow: '1' } }).service.getStatusActive(), true);
      assert.equal(await make(Service, { airPurifier: { pow: '0' } }).service.getStatusActive(), false);
    });
  }

  // Daikin devices report "-" for a reading they don't have; HomeKit would warn about NaN.
  for (const [Service, key, get, Characteristic, value] of [
    [HumiditySensor, 'hhum', 'getCurrentRelativeHumidity', C.CurrentRelativeHumidity, 64],
    [TemperatureSensor, 'htemp', 'getCurrentTemperature', C.CurrentTemperature, 26.5],
  ]) {
    test(`${Service.name} keeps the last good value when the purifier reports "-"`, async () => {
      const { client, service } = make(Service, { sensorInfo: { [key]: String(value) } });
      assert.equal(await service[get](), value);
      for (const missing of ['-', '', undefined]) {
        client.state.sensorInfo[key] = missing;
        assert.equal(await service[get](), value);
      }
      await service.identify();
      assert.equal(service.getService().getCharacteristic(Characteristic).value, value);
    });
  }

  test('a "-" reading before any good one is reported as 0, not NaN', async () => {
    const { service } = make(TemperatureSensor, { sensorInfo: { htemp: '-' } });
    assert.equal(await service.getCurrentTemperature(), 0);
  });

  test('air quality densities and the water level keep their last good value too', async () => {
    const quality = make(AirQualitySensor, { sensorInfo: { pm25: '2', odor: '3', dust: '1' } });
    await quality.service.identify();
    Object.assign(quality.client.state.sensorInfo, { pm25: '-', odor: '-', dust: '-' });
    assert.equal(await quality.service.getPm2_5Density(), 2);
    assert.equal(await quality.service.getSulphurDioxideDensity(), 3);
    assert.equal(await quality.service.getVOCDensity(), 1);
    assert.equal(await quality.service.getAirQuality(), C.AirQuality.UNKNOWN);
    const humidifier = make(Humidifier, { unitStatus: { water_supply: '1' } });
    assert.equal(await humidifier.service.getWaterLevel(), 1);
    humidifier.client.state.unitStatus.water_supply = '-';
    assert.equal(await humidifier.service.getWaterLevel(), 1);
  });

  test('identify pushes values to HomeKit', async () => {
    const humidity = make(HumiditySensor, { sensorInfo: { hhum: '55' } }).service;
    await humidity.identify();
    assert.equal(humidity.getService().getCharacteristic(C.CurrentRelativeHumidity).value, 55);
    const temperature = make(TemperatureSensor, { sensorInfo: { htemp: '21.5' } }).service;
    await temperature.identify();
    assert.equal(temperature.getService().getCharacteristic(C.CurrentTemperature).value, 21.5);
  });
});

describe('Accessory information', () => {
  test('uses the name, model and serial from the config', () => {
    const info = new AccessoryInformation(hap, makeLog(), { name: 'Bedroom', model: 'MCK70W', serial: 'ABC' }, api).getService();
    assert.equal(info.getCharacteristic(C.Manufacturer).value, 'Bedroom');
    assert.equal(info.getCharacteristic(C.Model).value, 'MCK70W');
    assert.equal(info.getCharacteristic(C.SerialNumber).value, 'ABC');
  });

  test('falls back to defaults when they are missing', () => {
    const info = new AccessoryInformation(hap, makeLog(), {}, api).getService();
    assert.equal(info.getCharacteristic(C.Manufacturer).value, 'Daikin');
    assert.equal(info.getCharacteristic(C.Model).value, 'Unknown');
    assert.equal(info.getCharacteristic(C.SerialNumber).value, '123-456-789');
  });
});

describe('mode switches', () => {
  const makeSwitches = (status, config = LOCAL_CONFIG) => {
    const client = fakeClient(status);
    const switches = new ModeSwitch(client, hap, makeLog(), config, api);
    const byName = Object.fromEntries(switches.getServices().map((s) => [s.displayName, s]));
    return { client, switches, byName };
  };
  const on = (service) => service.getCharacteristic(C.On);

  test('shows Eco, Pollen and Circulator by default, each with its own subtype and name', () => {
    const services = makeSwitches().switches.getServices();
    assert.deepEqual(services.map((s) => s.displayName), ['Eco', 'Pollen', 'Circulator']);
    assert.deepEqual(services.map((s) => s.subtype), ['mode-eco', 'mode-pollen', 'mode-circulator']);
    assert.deepEqual(services.map((s) => s.getCharacteristic(C.ConfiguredName).value), ['Eco', 'Pollen', 'Circulator']);
    assert.ok(services.every((s) => s.UUID === hap.Service.Switch.UUID));
  });

  test('modeSwitches picks which switches exist, and an empty list gives none', () => {
    assert.deepEqual(enabledModes(['circulator', 'eco']), ['eco', 'circulator']);
    assert.deepEqual(enabledModes(['eco', 'turbo']), ['eco']);
    assert.deepEqual(enabledModes([]), []);
    assert.deepEqual(enabledModes(undefined), ['eco', 'pollen', 'circulator']);
    assert.deepEqual(enabledModes(['moist', 'eco']), ['eco', 'moist']);
    const log = makeLog();
    assert.deepEqual(enabledModes('eco', log), ['eco', 'pollen', 'circulator']);
    assert.ok(log.has('warn', 'modeSwitches should be a list'));
    assert.equal(makeSwitches({}, { ...LOCAL_CONFIG, modeSwitches: [] }).switches.getServices().length, 0);
  });

  test('only the switch for the current mode reads on, and only while powered on', async () => {
    const { switches } = makeSwitches({ airPurifier: { pow: '1', mode: '2' } });
    assert.equal(await switches.isOn('2'), true);
    assert.equal(await switches.isOn('3'), false);
    assert.equal(await switches.isOn('5'), false);
    const off = makeSwitches({ airPurifier: { pow: '0', mode: '2' } }).switches;
    assert.equal(await off.isOn('2'), false);
  });

  test('Moist is not shown unless it is listed in modeSwitches', () => {
    assert.deepEqual(makeSwitches().switches.getServices().map((s) => s.displayName), ['Eco', 'Pollen', 'Circulator']);
    const services = makeSwitches({}, { ...LOCAL_CONFIG, modeSwitches: ['eco', 'moist'] }).switches.getServices();
    assert.deepEqual(services.map((s) => s.displayName), ['Eco', 'Moist']);
  });

  test('turning Moist on sends mode 4 and keeps humidifying on at its current strength', async () => {
    const config = { ...LOCAL_CONFIG, modeSwitches: ['moist'] };
    const { client, switches, byName } = makeSwitches({ airPurifier: { pow: '0', mode: '1', airvol: '0', humd: '3' } }, config);
    on(byName.Moist).updateValue(true);
    await switches.setOn('moist', true);
    assert.deepEqual(lastSet(client), { pow: '1', mode: '4', airvol: '0', humd: '3' });
  });

  test('turning Moist on while humidifying is off turns it on at Standard', async () => {
    const { client, switches } = makeSwitches({ airPurifier: { pow: '1', mode: '1', airvol: '0', humd: '0' } }, { ...LOCAL_CONFIG, modeSwitches: ['moist'] });
    await switches.setOn('moist', true);
    assert.deepEqual(lastSet(client), { pow: '1', mode: '4', airvol: '0', humd: '2' });
  });

  test('Moist reads on for mode 4 with power on, and turning it off goes back to Auto', async () => {
    const { client, switches } = makeSwitches({ airPurifier: { pow: '1', mode: '4', airvol: '0', humd: '2' } }, { ...LOCAL_CONFIG, modeSwitches: ['moist'] });
    assert.equal(await switches.isOn('4'), true);
    await switches.setOn('moist', false);
    assert.deepEqual(lastSet(client), { pow: '1', mode: '1', airvol: '0', humd: '2' });
  });

  test('turning one on sends one change with that mode and turns the others off', async () => {
    const { client, switches, byName } = makeSwitches({ airPurifier: { pow: '0', mode: '3', humd: '2' } });
    on(byName.Pollen).updateValue(true);
    await switches.setOn('eco', true);
    assert.equal(client.setControlInfo.mock.callCount(), 1);
    assert.deepEqual(lastSet(client), { pow: '1', mode: '2', airvol: '0', humd: '2' });
    assert.equal(on(byName.Pollen).value, false);
    assert.equal(on(byName.Circulator).value, false);
  });

  test('turning off the current mode goes back to Auto (Smart mode)', async () => {
    const { client, switches } = makeSwitches({ airPurifier: { pow: '1', mode: '5', airvol: '0', humd: '3' } });
    await switches.setOn('circulator', false);
    assert.deepEqual(lastSet(client), { pow: '1', mode: '1', airvol: '0', humd: '3' });
  });

  test('turning off a mode the purifier is not in sends nothing', async () => {
    const { client, switches } = makeSwitches({ airPurifier: { pow: '1', mode: '2' } });
    await switches.setOn('pollen', false);
    assert.equal(client.setControlInfo.mock.callCount(), 0);
  });

  test('identify shows the polled mode without fetching again', async () => {
    const { client, switches, byName } = makeSwitches({ airPurifier: { pow: '1', mode: '3' } });
    await switches.identify();
    assert.deepEqual([on(byName.Eco).value, on(byName.Pollen).value, on(byName.Circulator).value], [false, true, false]);
    assert.ok(client.getUnitInfo.mock.calls.every((call) => call.arguments[0] !== true));
  });

  test('links the switches to the purifier service', () => {
    const client = fakeClient();
    const purifier = new AirPurifier(client, hap, makeLog(), LOCAL_CONFIG, api).getService();
    const switches = new ModeSwitch(client, hap, makeLog(), LOCAL_CONFIG, api, purifier).getServices();
    assert.deepEqual(purifier.linkedServices, switches);
  });
});

describe('local-only mode in the tiles', () => {
  test('every control is read-only and has no set handler', () => {
    mockServers();
    const { client } = makeClient(LOCAL_CONFIG);
    const purifier = new AirPurifier(client, hap, makeLog(), LOCAL_CONFIG, api).getService();
    const humidifier = new Humidifier(client, hap, makeLog(), LOCAL_CONFIG, api).getService();
    const modeSwitches = new ModeSwitch(client, hap, makeLog(), LOCAL_CONFIG, api).getServices();
    const controls = [
      ...modeSwitches.map((s) => s.getCharacteristic(C.On)),
      purifier.getCharacteristic(C.Active), purifier.getCharacteristic(C.TargetAirPurifierState), purifier.getCharacteristic(C.RotationSpeed),
      humidifier.getCharacteristic(C.Active), humidifier.getCharacteristic(C.TargetHumidifierDehumidifierState),
      humidifier.getCharacteristic(C.WaterLevel),
      humidifier.getCharacteristic(C.RotationSpeed), humidifier.getCharacteristic(C.RelativeHumidityHumidifierThreshold),
    ];
    for (const c of controls) {
      // Sorted, because a read-only characteristic's default permissions come in a different order.
      assert.deepEqual([...c.props.perms].sort(), [hap.Perms.PAIRED_READ, hap.Perms.NOTIFY].sort(), c.displayName);
      assert.equal(c.setHandler, undefined, c.displayName);
    }
  });
});
