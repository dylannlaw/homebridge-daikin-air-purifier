import { describe, test, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOUD_UNIT, DEVICE_ID, DEVICE_PASSWORD, HOST, LOGIN, PASSWORD_CONFIG, SET, TOKEN, hap, flushSet, makeClient, makeLog, mockServers,
  rejection, settle, tempStorage, writeTokens,
} from './helpers.mjs';

const { default: AirPurifier } = await import('../dist/Service/AirPurifier.js');
const { default: Humidifier } = await import('../dist/Service/Humidifier.js');

const UNIT = `${HOST}/cleaner/get_unit_info`;

afterEach(() => mock.timers.reset());

/** A client with control enabled, a valid access token, and the purifier's status already read. */
async function readyClient(overrides = {}, config = PASSWORD_CONFIG) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const server = mockServers(overrides);
  const storage = tempStorage();
  writeTokens(storage, { accessToken: 'VALID', refreshToken: 'R', expiresAt: 1_000_000 + 3_600_000 });
  const { client, log } = makeClient(config, storage);
  await client.getUnitInfo();
  return { client, log, server };
}

describe('changing settings', () => {
  test('sends one GET with exactly the spec\'s parameters: device credentials, port, terminal ID and every setting', async () => {
    const { client, server } = await readyClient();
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    const req = server.last(SET);
    assert.equal(server.count(SET), 1);
    assert.equal(req.method, 'get');
    assert.deepEqual(req.params, {
      // The other settings are the current state, read from the purifier's local get_unit_info.
      id: DEVICE_ID, spw: DEVICE_PASSWORD, port: '30050', terminalid: 'T123', pow: '0', mode: '0', airvol: '3', humd: '2',
    });
  });

  test('sends the bare access token in the authorization header, without a Bearer prefix', async () => {
    const { client, server } = await readyClient();
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    assert.equal(server.last(SET).authorization, 'VALID');
  });

  test('waits for 1 second of quiet before sending', async () => {
    const { client, server } = await readyClient();
    const done = client.setControlInfo({ airvol: '1' });
    await settle();
    mock.timers.tick(999);
    await settle();
    assert.equal(server.count(SET), 0);
    mock.timers.tick(1);
    await settle();
    await done;
    assert.equal(server.count(SET), 1);
  });

  test('merges changes made within 1 second into one request, later values winning', async () => {
    const { client, server } = await readyClient();
    const changes = [
      client.setControlInfo({ airvol: '1' }),
      client.setControlInfo({ airvol: '2' }),
      client.setControlInfo({ humd: '0' }),
      client.setControlInfo({ airvol: '5' }),
    ];
    await flushSet(mock, Promise.all(changes));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.airvol, '5');
    assert.equal(server.last(SET).params.humd, '0');
  });

  test('each pause starts a new 1 second window', async () => {
    const { client, server } = await readyClient();
    const first = client.setControlInfo({ airvol: '1' });
    await settle();
    mock.timers.tick(800);
    const second = client.setControlInfo({ airvol: '2' });
    await settle();
    mock.timers.tick(800);
    await settle();
    assert.equal(server.count(SET), 0);
    mock.timers.tick(200);
    await settle();
    await Promise.all([first, second]);
    assert.equal(server.count(SET), 1);
  });

  test('ignores undefined values in a change', async () => {
    const { client, server } = await readyClient();
    await flushSet(mock, client.setControlInfo({ pow: undefined, airvol: '1' }));
    assert.equal(server.last(SET).params.pow, '1');
    assert.equal(server.last(SET).params.airvol, '1');
  });

  test('shows the new value in HomeKit right away, before the request is sent', async () => {
    const { client } = await readyClient();
    const done = client.setControlInfo({ pow: '0' });
    assert.equal((await client.getUnitInfo()).airPurifier.pow, '0');
    await flushSet(mock, done);
  });

  test('keeps the new value after a successful change, without reading the purifier again straight away', async () => {
    const { client, server } = await readyClient();
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    const reads = server.count(UNIT);
    assert.equal((await client.getUnitInfo()).airPurifier.pow, '0');
    assert.equal(server.count(UNIT), reads);
  });

  test('a change made while a request is still in flight is sent in its own request, on top of the first', async () => {
    let release;
    const { client, server } = await readyClient({
      [SET]: () => (server.count(SET) === 1 ? new Promise((resolve) => {
        release = () => resolve([200, 'ret=OK']);
      }) : [200, 'ret=OK']),
    });
    const first = client.setControlInfo({ pow: '0' });
    await settle();
    mock.timers.tick(1000);
    await settle();
    assert.equal(server.count(SET), 1);
    const second = client.setControlInfo({ airvol: '5' });
    release();
    await flushSet(mock, Promise.all([first, second]));
    assert.equal(server.count(SET), 2);
    assert.equal(server.last(SET).params.pow, '0');
    assert.equal(server.last(SET).params.airvol, '5');
  });

  test('a later batch starts from the result of the previous one', async () => {
    const { client, server } = await readyClient();
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    await flushSet(mock, client.setControlInfo({ airvol: '5' }));
    assert.equal(server.last(SET).params.pow, '0');
    assert.equal(server.last(SET).params.airvol, '5');
  });
});

describe('the port for device calls', () => {
  const BASIC = `${HOST}/common/basic_info`;
  const NO_PORT = (() => {
    const config = { ...PASSWORD_CONFIG };
    delete config.port;
    return config;
  })();

  test('uses the configured port without asking the purifier', async () => {
    const { client, server } = await readyClient();
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    assert.equal(server.last(SET).params.port, '30050');
    assert.equal(server.count(BASIC), 0);
  });

  test('without a configured port, reads port= from the purifier\'s local /common/basic_info', async () => {
    const { client, server } = await readyClient({}, NO_PORT);
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    assert.equal(server.last(SET).params.port, '30051');
    assert.equal(server.last(BASIC).method, 'get');
  });

  test('reads it once and reuses it for later changes', async () => {
    const { client, server } = await readyClient({}, NO_PORT);
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    await flushSet(mock, client.setControlInfo({ pow: '1' }));
    assert.equal(server.count(SET), 2);
    assert.equal(server.count(BASIC), 1);
  });

  test('never logs the basic_info response, which holds the purifier\'s own credentials', async () => {
    const { client, log } = await readyClient({}, NO_PORT);
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    assert.ok(!log.all().includes('FAKE_DEVICE_PW'));
  });

  for (const [what, route] of [
    ['has no port', () => [200, 'ret=OK,type=cleaner']],
    ['has a port that is not a number', () => [200, 'ret=OK,port=abc']],
    ['is not text', () => [200, { port: 30050 }]],
    ['cannot be parsed', () => [200, 'ret=OK,name="broken']],
    ['fails', () => [500, 'error']],
  ]) {
    test(`a basic_info response that ${what} fails the change and points at the Port setting`, async () => {
      const { client, server, log } = await readyClient({ [BASIC]: route }, NO_PORT);
      const error = await rejection(flushSet(mock, client.setControlInfo({ pow: '0' })));
      assert.ok(error instanceof hap.HapStatusError);
      assert.equal(server.count(SET), 0);
      if (what !== 'fails') {
        assert.ok(log.has('error', 'Set Port in the plugin config'));
      }
    });
  }

  test('a failed read is tried again on the next change', async () => {
    let calls = 0;
    // The first read fails: the first change. (Status is read from the local IP, so it doesn't need the port.)
    const { client, server } = await readyClient({ [BASIC]: () => (++calls <= 1 ? [500, 'error'] : [200, 'ret=OK,port=30052']) }, NO_PORT);
    await rejection(flushSet(mock, client.setControlInfo({ pow: '0' })));
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    assert.equal(server.last(SET).params.port, '30052');
  });
});

describe('when a change fails', () => {
  test('a response other than ret=OK fails the change in HomeKit and puts the old value back', async () => {
    const { client, log } = await readyClient({ [SET]: () => [200, 'ret=PARAM NG'] });
    const done = client.setControlInfo({ pow: '0' });
    const error = await rejection(flushSet(mock, done));
    assert.ok(error instanceof hap.HapStatusError);
    assert.equal(error.hapStatus, hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    assert.ok(log.has('error', 'ret=PARAM NG'));
  });

  test('after a failure the old value is restored and the purifier is read again on the next read', async () => {
    const { client, server } = await readyClient({ [SET]: () => [500, 'error'] });
    await rejection(flushSet(mock, client.setControlInfo({ pow: '0' })));
    const reads = server.count(UNIT);
    const info = await client.getUnitInfo();
    assert.equal(info.airPurifier.pow, '1');
    assert.equal(server.count(UNIT), reads + 1);
  });

  test('every change in a failed batch is rejected', async () => {
    const { client } = await readyClient({ [SET]: () => [500, 'error'] });
    const a = client.setControlInfo({ airvol: '1' });
    const b = client.setControlInfo({ humd: '0' });
    const results = await flushSet(mock, Promise.allSettled([a, b]));
    assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
  });

  test('a network error fails the change', async () => {
    const { client } = await readyClient({ [SET]: () => {
      throw new Error('socket hang up');
    } });
    const error = await rejection(flushSet(mock, client.setControlInfo({ pow: '0' })));
    assert.ok(error instanceof hap.HapStatusError);
  });

  test('a 401 renews the token and retries once', async () => {
    let calls = 0;
    const { client, server } = await readyClient({ [SET]: () => (++calls === 1 ? [401, 'unauthorized'] : [200, 'ret=OK']) });
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    assert.equal(server.count(SET), 2);
    assert.equal(server.count(TOKEN), 1);
    assert.equal(server.last(SET).authorization, 'ACCESS2');
  });

  test('a 403 is treated like a 401', async () => {
    let calls = 0;
    const { client, server } = await readyClient({ [SET]: () => (++calls === 1 ? [403, 'forbidden'] : [200, 'ret=OK']) });
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    assert.equal(server.count(SET), 2);
  });

  test('a second 401 after renewing fails the change instead of looping', async () => {
    const { client, server } = await readyClient({ [SET]: () => [401, 'unauthorized'] });
    await rejection(flushSet(mock, client.setControlInfo({ pow: '0' })));
    assert.equal(server.count(SET), 2);
  });

  test('a change fails without a request when no login is possible', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const server = mockServers({ [LOGIN]: () => [401, { error: 'invalid_grant' }] });
    const { client } = makeClient({ ...PASSWORD_CONFIG, clientSecret: 'wrong' });
    await settle();
    const error = await rejection(flushSet(mock, client.setControlInfo({ pow: '0' })));
    assert.ok(error instanceof hap.HapStatusError);
    assert.equal(server.count(SET), 0);
  });
});

describe('Daikin API rate limit (HTTP 429)', () => {
  test('a 429 on a change pauses cloud requests for 5 minutes and says so in the log', async () => {
    const { client, server, log } = await readyClient({ [SET]: () => [429, 'too many requests'] });
    await rejection(flushSet(mock, client.setControlInfo({ pow: '0' })));
    assert.ok(log.has('warn', 'rate limit'));
    const error = await rejection(flushSet(mock, client.setControlInfo({ pow: '1' })));
    assert.ok(error instanceof hap.HapStatusError);
    assert.equal(server.count(SET), 1);
  });

  test('cloud requests resume after the 5 minute pause', async () => {
    let limited = true;
    const { client, server } = await readyClient({ [SET]: () => (limited ? [429, 'slow down'] : [200, 'ret=OK']) });
    await rejection(flushSet(mock, client.setControlInfo({ pow: '0' })));
    limited = false;
    mock.timers.tick(5 * 60 * 1000 + 1);
    await flushSet(mock, client.setControlInfo({ pow: '0' }));
    assert.equal(server.count(SET), 2);
  });

  test('reading status keeps working during the pause, from the local IP, without a cloud request', async () => {
    const { client, server } = await readyClient({ [SET]: () => [429, 'slow down'] });
    await rejection(flushSet(mock, client.setControlInfo({ pow: '0' })));
    const cloudReads = server.count(CLOUD_UNIT);
    const info = await client.getUnitInfo(true);
    assert.equal(info.sensorInfo.htemp, '26.0');
    assert.equal(server.count(CLOUD_UNIT), cloudReads);
    assert.equal(server.count(UNIT), 2);
  });

  test('a 429 while logging in pauses logins too', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const server = mockServers({ [LOGIN]: () => [429, 'slow down'] });
    const { client, log } = makeClient(PASSWORD_CONFIG);
    await settle();
    assert.ok(log.has('warn', 'rate limit'));
    await rejection(flushSet(mock, client.setControlInfo({ pow: '0' })));
    assert.equal(server.count(LOGIN), 1);
  });
});

/** Status with the purifier off and humidifying off, for writes that turn both on. */
const UNIT_OFF = 'ret=OK,ctrl_info=pow%3d0%2cmode%3d0%2cairvol%3d3%2chumd%3d0,' +
  'sensor_info=htemp%3d26.0%2chhum%3d64%2cpm25%3d2%2cdust%3d1%2codor%3d3,' +
  'unit_status=filter%3d0%2cstrmr_cln%3d1%2cwater_supply%3d1%2cunit_err%3d0000';

describe('humidifier and purifier changes that arrive together', () => {
  // The real client. Each pair is sent in both orders: the client merges them into one request and the later value wins.
  const ActiveState = hap.Characteristic.Active;
  const HumidifierState = hap.Characteristic.TargetHumidifierDehumidifierState;

  const humidifierOn = (client) => new Humidifier(client, hap, makeLog(), PASSWORD_CONFIG, { hap });

  test('Active on, then the High slider, from off: one request with High and the power on', async () => {
    const { client, server } = await readyClient({ [UNIT]: () => [200, UNIT_OFF] });
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setActive(ActiveState.ACTIVE),
      humidifier.setTargetHumidity(60),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.pow, '1');
    assert.equal(server.last(SET).params.humd, '3');
  });

  test('the High slider, then Active on, from off: Active keeps High, so one request with High', async () => {
    const { client, server } = await readyClient({ [UNIT]: () => [200, UNIT_OFF] });
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setTargetHumidity(60),
      humidifier.setActive(ActiveState.ACTIVE),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.pow, '1');
    assert.equal(server.last(SET).params.humd, '3');
  });

  test('Active off, then the Low slider, with the purifier on: one request with Low and the power on', async () => {
    const { client, server } = await readyClient();
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setActive(ActiveState.INACTIVE),
      humidifier.setTargetHumidity(40),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.pow, '1');
    assert.equal(server.last(SET).params.humd, '1');
  });

  test('the Low slider, then Active off, with the purifier on: one request with humidifying off and the power on', async () => {
    const { client, server } = await readyClient();
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setTargetHumidity(40),
      humidifier.setActive(ActiveState.INACTIVE),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.pow, '1');
    assert.equal(server.last(SET).params.humd, '0');
  });

  test('Humidifier, then the High slider, from off: one request with High', async () => {
    const { client, server } = await readyClient({ [UNIT]: () => [200, UNIT_OFF] });
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setTargetHumidifierDehumidifierState(HumidifierState.HUMIDIFIER),
      humidifier.setTargetHumidity(60),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.humd, '3');
  });

  test('the High slider, then Humidifier, from off: Humidifier keeps High, so one request with High', async () => {
    const { client, server } = await readyClient({ [UNIT]: () => [200, UNIT_OFF] });
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setTargetHumidity(60),
      humidifier.setTargetHumidifierDehumidifierState(HumidifierState.HUMIDIFIER),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.pow, '1');
    assert.equal(server.last(SET).params.humd, '3');
  });

  test('Active on, Humidifier, then the Low slider, from off: one request with Low and the power on', async () => {
    const { client, server } = await readyClient({ [UNIT]: () => [200, UNIT_OFF] });
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setActive(ActiveState.ACTIVE),
      humidifier.setTargetHumidifierDehumidifierState(HumidifierState.HUMIDIFIER),
      humidifier.setRotationSpeed(20),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.pow, '1');
    assert.equal(server.last(SET).params.humd, '1');
  });

  // Power must never come from a slider or from Active off: only the power button turns the purifier on.
  const UNIT_PURIFIER_OFF_HUMIDIFYING = 'ret=OK,ctrl_info=pow%3d0%2cmode%3d0%2cairvol%3d3%2chumd%3d2,' +
    'sensor_info=htemp%3d26.0%2chhum%3d64%2cpm25%3d2%2cdust%3d1%2codor%3d3,' +
    'unit_status=filter%3d0%2cstrmr_cln%3d1%2cwater_supply%3d1%2cunit_err%3d0000';

  test('a slider with the purifier off sends no power, so the purifier stays off', async () => {
    const { client, server } = await readyClient({ [UNIT]: () => [200, UNIT_OFF] });
    const humidifier = humidifierOn(client);
    await flushSet(mock, humidifier.setTargetHumidity(60));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.humd, '3');
    assert.equal(server.last(SET).params.pow, '0');
  });

  test('Active off, then the High slider, with the purifier off: one request, High, power stays off', async () => {
    const { client, server } = await readyClient({ [UNIT]: () => [200, UNIT_PURIFIER_OFF_HUMIDIFYING] });
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setActive(ActiveState.INACTIVE),
      humidifier.setTargetHumidity(60),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.humd, '3');
    assert.equal(server.last(SET).params.pow, '0');
  });

  test('the High slider, then Active off, with the purifier off: one request, humidifying off, power stays off', async () => {
    const { client, server } = await readyClient({ [UNIT]: () => [200, UNIT_PURIFIER_OFF_HUMIDIFYING] });
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setTargetHumidity(60),
      humidifier.setActive(ActiveState.INACTIVE),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.humd, '0');
    assert.equal(server.last(SET).params.pow, '0');
  });

  test('Active off with humidifying already off sends nothing', async () => {
    const { client, server } = await readyClient({ [UNIT]: () => [200, UNIT_OFF] });
    const humidifier = humidifierOn(client);
    await flushSet(mock, humidifier.setActive(ActiveState.INACTIVE));
    assert.equal(server.count(SET), 0);
  });

  test('Auto, then the Low slider: one request, later wins, so the Smart mode stays and humidifying is Low', async () => {
    const { client, server } = await readyClient();
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setTargetHumidifierDehumidifierState(HumidifierState.HUMIDIFIER_OR_DEHUMIDIFIER),
      humidifier.setTargetHumidity(40),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.mode, '1');
    assert.equal(server.last(SET).params.humd, '1');
  });

  test('the Low slider, then Auto: one request, later wins, so humidity is 4 (Auto)', async () => {
    const { client, server } = await readyClient();
    const humidifier = humidifierOn(client);
    await flushSet(mock, Promise.all([
      humidifier.setTargetHumidity(40),
      humidifier.setTargetHumidifierDehumidifierState(HumidifierState.HUMIDIFIER_OR_DEHUMIDIFIER),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.mode, '1');
    assert.equal(server.last(SET).params.humd, '4');
  });
});

describe('HomeKit changes that arrive together', () => {
  // The real client, so the optimistic cache update that the Auto/Manual and fan-speed handlers read is exercised.
  const TargetState = hap.Characteristic.TargetAirPurifierState;
  const ActiveState = hap.Characteristic.Active;

  test('Manual, then Active, with the purifier on: one request keeps Manual and the humidity', async () => {
    // readyClient's status is pow 1, mode 0, airvol 3, humd 2, so Manual keeps airvol 3 and the purifier stays on.
    const { client, server } = await readyClient();
    const purifier = new AirPurifier(client, hap, makeLog(), PASSWORD_CONFIG, { hap });
    await flushSet(mock, Promise.all([
      purifier.setTargetAirPurifierState(TargetState.MANUAL),
      purifier.setActive(ActiveState.ACTIVE),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.pow, '1');
    assert.equal(server.last(SET).params.mode, '0');
    assert.equal(server.last(SET).params.airvol, '3');
    assert.equal(server.last(SET).params.humd, '2');
  });

  test('a fan speed, then Active, with the purifier on: one request keeps the speed and the humidity', async () => {
    const { client, server } = await readyClient();
    const purifier = new AirPurifier(client, hap, makeLog(), PASSWORD_CONFIG, { hap });
    await flushSet(mock, Promise.all([
      purifier.setRotationSpeed(35),
      purifier.setActive(ActiveState.ACTIVE),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.pow, '1');
    assert.equal(server.last(SET).params.mode, '0');
    assert.equal(server.last(SET).params.airvol, '2');
    assert.equal(server.last(SET).params.humd, '2');
  });

  test('Manual, then a fan speed in the same second: one request with the fan speed', async () => {
    const { client, server } = await readyClient();
    const purifier = new AirPurifier(client, hap, makeLog(), PASSWORD_CONFIG, { hap });
    await flushSet(mock, Promise.all([
      purifier.setTargetAirPurifierState(TargetState.MANUAL),
      purifier.setRotationSpeed(35),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.mode, '0');
    assert.equal(server.last(SET).params.airvol, '2');
  });

  test('a fan speed, then Manual in the same second: Manual keeps the speed the slider just set', async () => {
    const { client, server } = await readyClient();
    const purifier = new AirPurifier(client, hap, makeLog(), PASSWORD_CONFIG, { hap });
    await flushSet(mock, Promise.all([
      purifier.setRotationSpeed(35),
      purifier.setTargetAirPurifierState(TargetState.MANUAL),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.mode, '0');
    assert.equal(server.last(SET).params.airvol, '2');
  });

  test('Auto, then a fan speed in the same second: the later fan speed wins, in Manual', async () => {
    const { client, server } = await readyClient();
    const purifier = new AirPurifier(client, hap, makeLog(), PASSWORD_CONFIG, { hap });
    await flushSet(mock, Promise.all([
      purifier.setTargetAirPurifierState(TargetState.AUTO),
      purifier.setRotationSpeed(60),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.mode, '0');
    assert.equal(server.last(SET).params.airvol, '3');
  });

  test('a fan speed, then Auto in the same second: the later Auto wins', async () => {
    const { client, server } = await readyClient();
    const purifier = new AirPurifier(client, hap, makeLog(), PASSWORD_CONFIG, { hap });
    await flushSet(mock, Promise.all([
      purifier.setRotationSpeed(60),
      purifier.setTargetAirPurifierState(TargetState.AUTO),
    ]));
    assert.equal(server.count(SET), 1);
    assert.equal(server.last(SET).params.mode, '1');
    assert.equal(server.last(SET).params.airvol, '0');
  });
});
