import type { API, HAP, Logging, PlatformAccessory, PlatformConfig, Service } from 'homebridge';
import Client from '../client.js';
import { serviceFor } from './serviceFor.js';
import { Reading } from './reading.js';
import { FanSpeed, HumidityLevel, Mode, PowerStatus } from '../constant.js';

/**
 * The "Humidify to" slider the Home app shows, in three steps for Daikin's Low, Standard and High. Daikin takes a
 * strength, not a target humidity, so these percentages are labels for the steps, not a measured target.
 */
const TARGET_HUMIDITY: Record<string, number> = {
  [HumidityLevel.Low]: 40,
  [HumidityLevel.Standard]: 50,
  [HumidityLevel.High]: 60,
  [HumidityLevel.VeryHigh]: 60,
};
const TARGET_HUMIDITY_MIN = 40;
const TARGET_HUMIDITY_MAX = 60;
const TARGET_HUMIDITY_STEP = 10;

/**
 * The strength to humidify at when humidifying turns on: the current one when it's Low, Standard or High (it may have
 * been set by a slider a moment earlier), otherwise Standard. Off and Daikin's Smart-mode level (4) start at Standard.
 */
export function strengthToResume(humd: string): HumidityLevel {
  return humd === HumidityLevel.Low || humd === HumidityLevel.Standard || humd === HumidityLevel.High
    ? (humd as HumidityLevel)
    : HumidityLevel.Standard;
}

class Humidifier {
  private humidifier: Service;
  private client: Client;
  private api: API;
  private waterLevel = new Reading();
  private humidity = new Reading();

  constructor(client: Client, hap: HAP, log: Logging, config: PlatformConfig, api: API, accessory?: PlatformAccessory) {
    this.humidifier = serviceFor(accessory, hap.Service.HumidifierDehumidifier);
    this.client = client;
    this.api = api;

    client.bindSet(
      this.humidifier.getCharacteristic(api.hap.Characteristic.Active).onGet(this.getActive.bind(this)),
      this.setActive.bind(this),
    );

    this.humidifier.getCharacteristic(api.hap.Characteristic.CurrentHumidifierDehumidifierState)
      .onGet(this.getCurrentHumidifierDehumidifierState.bind(this));

    client.bindSet(
      this.humidifier.getCharacteristic(api.hap.Characteristic.TargetHumidifierDehumidifierState)
        .onGet(this.getTargetHumidifierDehumidifierState.bind(this)),
      this.setTargetHumidifierDehumidifierState.bind(this),
    );

    // Strength as the "Humidify to" slider, the only humidifier slider the Home app shows.
    const threshold = this.humidifier.getCharacteristic(api.hap.Characteristic.RelativeHumidityHumidifierThreshold);
    // A new characteristic starts at 0, outside the slider's range, and HAP warns about that as soon as the range is set.
    // So start inside the range first. A value restored from the cache already inside it is kept.
    if (!(Number(threshold.value) >= TARGET_HUMIDITY_MIN && Number(threshold.value) <= TARGET_HUMIDITY_MAX)) {
      threshold.updateValue(TARGET_HUMIDITY_MIN);
    }
    client.bindSet(
      threshold
        .setProps({ minValue: TARGET_HUMIDITY_MIN, maxValue: TARGET_HUMIDITY_MAX, minStep: TARGET_HUMIDITY_STEP })
        .onGet(this.getTargetHumidity.bind(this)),
      this.setTargetHumidity.bind(this),
    );

    // WaterLevel is read-only in HomeKit (its default permissions), so it gets a getter only: no set handler and no bindSet.
    this.humidifier.getCharacteristic(api.hap.Characteristic.WaterLevel).onGet(this.getWaterLevel.bind(this));

    // Strength as a percentage too. The Home app doesn't draw it on a humidifier, but Eve and Siri use it.
    client.bindSet(
      this.humidifier.getCharacteristic(api.hap.Characteristic.RotationSpeed).onGet(this.getRotationSpeed.bind(this)),
      this.setRotationSpeed.bind(this),
    );

    this.humidifier.getCharacteristic(api.hap.Characteristic.CurrentRelativeHumidity)
      .onGet(this.getCurrentRelativeHumidity.bind(this));

    log.info('Initialize Humidifier');
  }

  async getActive() {
    const { airPurifier } = this.client.getCachedUnitInfo();
    if (airPurifier.pow === PowerStatus.On && airPurifier.humd !== HumidityLevel.Off) {
      return this.api.hap.Characteristic.Active.ACTIVE;
    } else {
      return this.api.hap.Characteristic.Active.INACTIVE;
    }
  }

  /**
   * Only the fields that change are sent: the client fills in the rest from its cache. Turning on keeps a strength that is
   * already set (one a slider set a moment earlier in the same second), so the power button can't undo it. Turning off
   * sends nothing when humidifying is already off.
   */
  async setActive(active) {
    const { airPurifier } = this.client.getCachedUnitInfo();
    if (active === this.api.hap.Characteristic.Active.ACTIVE) {
      if (airPurifier.humd !== HumidityLevel.Off) {
        await this.client.setControlInfo({ pow: PowerStatus.On });
      } else {
        await this.client.setControlInfo({ pow: PowerStatus.On, humd: HumidityLevel.Standard });
      }
    } else if (airPurifier.humd !== HumidityLevel.Off) {
      await this.client.setControlInfo({ humd: HumidityLevel.Off });
    }
  }

  async getCurrentHumidifierDehumidifierState() {
    const { airPurifier } = this.client.getCachedUnitInfo();

    if (airPurifier.pow === PowerStatus.Off) {
      return this.api.hap.Characteristic.CurrentHumidifierDehumidifierState.INACTIVE;
    }
    if (airPurifier.humd === HumidityLevel.Off) {
      return this.api.hap.Characteristic.CurrentHumidifierDehumidifierState.IDLE;
    }
    return this.api.hap.Characteristic.CurrentHumidifierDehumidifierState.HUMIDIFYING;
  }

  async getTargetHumidifierDehumidifierState() {
    const { airPurifier } = this.client.getCachedUnitInfo();
    if (
      airPurifier.pow === PowerStatus.On &&
      airPurifier.mode === Mode.Smart &&
      airPurifier.airvol === FanSpeed.Off &&
      airPurifier.humd === HumidityLevel.VeryHigh
    ) {
      return this.api.hap.Characteristic.TargetHumidifierDehumidifierState.HUMIDIFIER_OR_DEHUMIDIFIER;
    }
    return this.api.hap.Characteristic.TargetHumidifierDehumidifierState.HUMIDIFIER;
  }

  /**
   * Auto (Smart mode, humidity 4) turns the purifier on with Daikin's automatic humidity. Humidifier keeps the current
   * strength when it's already set (see strengthToResume), so choosing it doesn't reset a strength set just before.
   */
  async setTargetHumidifierDehumidifierState(state) {
    const { airPurifier } = this.client.getCachedUnitInfo();
    if (state === this.api.hap.Characteristic.TargetHumidifierDehumidifierState.HUMIDIFIER_OR_DEHUMIDIFIER) {
      await this.client.setControlInfo({
        pow: PowerStatus.On,
        mode: Mode.Smart,
        airvol: FanSpeed.Off,
        humd: HumidityLevel.VeryHigh,
      });
    } else if (state === this.api.hap.Characteristic.TargetHumidifierDehumidifierState.HUMIDIFIER ||
        state === this.api.hap.Characteristic.TargetHumidifierDehumidifierState.DEHUMIDIFIER
    ) {
      await this.client.setControlInfo({ pow: PowerStatus.On, humd: strengthToResume(airPurifier.humd) });
    }
  }

  async getWaterLevel() {
    const { unitStatus } = this.client.getCachedUnitInfo();
    return this.waterLevel.from(unitStatus.water_supply);
  }

  async getCurrentRelativeHumidity() {
    const { sensorInfo } = this.client.getCachedUnitInfo();
    return this.humidity.from(sensorInfo.hhum);
  }

  /** Humidifying strength as a slider: Low 33%, Standard 66%, High 100%. VeryHigh (Smart mode) also shows 100%. */
  async getRotationSpeed() {
    const { airPurifier } = this.client.getCachedUnitInfo();
    switch (airPurifier.humd) {
      case HumidityLevel.Low:
        return 33;
      case HumidityLevel.Standard:
        return 66;
      case HumidityLevel.High:
      case HumidityLevel.VeryHigh:
        return 100;
      default:
        return 0;
    }
  }

  /** 0% turns humidifying off; 1–33% is Low, 34–66% Standard, 67–100% High. Never changes the power. */
  async setRotationSpeed(value) {
    const level = Number(value);
    let humd = HumidityLevel.High;
    if (level <= 0) {
      humd = HumidityLevel.Off;
    } else if (level <= 33) {
      humd = HumidityLevel.Low;
    } else if (level <= 66) {
      humd = HumidityLevel.Standard;
    }
    await this.setStrength(humd);
  }

  /** The "Humidify to" slider: 40% is Low, 50% Standard, 60% High. While humidifying is off it shows Standard. */
  async getTargetHumidity() {
    const { airPurifier } = this.client.getCachedUnitInfo();
    return TARGET_HUMIDITY[airPurifier.humd] ?? TARGET_HUMIDITY[HumidityLevel.Standard];
  }

  /** Below 45% is Low, below 55% Standard, and 55% or more High. Never changes the power. */
  async setTargetHumidity(value) {
    const target = Number(value);
    let humd = HumidityLevel.High;
    if (target < 45) {
      humd = HumidityLevel.Low;
    } else if (target < 55) {
      humd = HumidityLevel.Standard;
    }
    await this.setStrength(humd);
  }

  /**
   * Sends only the strength, never the power: a slider must not turn the purifier on, so an "off" plus a slider value in
   * one scene can't switch it on. Turning on is the power button's job. 0% sends nothing when humidifying is already off.
   */
  private async setStrength(humd: HumidityLevel) {
    if (humd === HumidityLevel.Off) {
      const { airPurifier } = this.client.getCachedUnitInfo();
      if (airPurifier.humd === HumidityLevel.Off) {
        return;
      }
    }
    await this.client.setControlInfo({ humd });
  }

  getService() {
    return this.humidifier;
  }

  async identify() {
    const active = await this.getActive();
    const waterLevel = await this.getWaterLevel();
    const currentRelativeHumidity = await this.getCurrentRelativeHumidity();
    const strength = await this.getRotationSpeed();
    const targetHumidity = await this.getTargetHumidity();
    const currentState = await this.getCurrentHumidifierDehumidifierState();
    const targetState = await this.getTargetHumidifierDehumidifierState();

    this.humidifier.getCharacteristic(this.api.hap.Characteristic.Active).updateValue(active);
    this.humidifier.getCharacteristic(this.api.hap.Characteristic.CurrentHumidifierDehumidifierState).updateValue(currentState);
    this.humidifier.getCharacteristic(this.api.hap.Characteristic.TargetHumidifierDehumidifierState).updateValue(targetState);
    this.humidifier.getCharacteristic(this.api.hap.Characteristic.WaterLevel).updateValue(waterLevel);
    this.humidifier.getCharacteristic(this.api.hap.Characteristic.CurrentRelativeHumidity).updateValue(currentRelativeHumidity);
    this.humidifier.getCharacteristic(this.api.hap.Characteristic.RotationSpeed).updateValue(strength);
    this.humidifier.getCharacteristic(this.api.hap.Characteristic.RelativeHumidityHumidifierThreshold).updateValue(targetHumidity);
  }

}

export default Humidifier;
