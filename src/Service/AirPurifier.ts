import type { API, HAP, Logging, PlatformAccessory, PlatformConfig, Service } from 'homebridge';
import Client from '../client.js';
import { serviceFor } from './serviceFor.js';
import { FanSpeed, HumidityLevel, Mode, PowerStatus } from '../constant.js';

class AirPurifier {
  private airPurifier: Service;
  private client: Client;
  private api: API;

  constructor(client: Client, hap: HAP, log: Logging, config: PlatformConfig, api: API, accessory?: PlatformAccessory) {
    this.airPurifier = serviceFor(accessory, hap.Service.AirPurifier);
    this.client = client;
    this.api = api;

    client.bindSet(
      this.airPurifier.getCharacteristic(api.hap.Characteristic.Active).onGet(this.getActive.bind(this)),
      this.setActive.bind(this),
    );

    this.airPurifier.getCharacteristic(api.hap.Characteristic.CurrentAirPurifierState)
      .onGet(this.getCurrentAirPurifierState.bind(this));

    client.bindSet(
      this.airPurifier.getCharacteristic(api.hap.Characteristic.TargetAirPurifierState).onGet(this.getTargetAirPurifierState.bind(this)),
      this.setTargetAirPurifierState.bind(this),
    );

    client.bindSet(
      this.airPurifier.getCharacteristic(api.hap.Characteristic.RotationSpeed).onGet(this.getRotationSpeed.bind(this)),
      this.setRotationSpeed.bind(this),
    );

    log.info('Initialize Air Purifier');
  }

  async getActive() {
    const { airPurifier } = this.client.getCachedUnitInfo();
    if (airPurifier.pow === PowerStatus.On) {
      return this.api.hap.Characteristic.Active.ACTIVE;
    } else {
      return this.api.hap.Characteristic.Active.INACTIVE;
    }
  }

  async setActive(active) {
    if (active === this.api.hap.Characteristic.Active.ACTIVE) {
      // Already on: only power is sent, so a Manual choice or fan speed made in the same second is kept.
      const { airPurifier } = this.client.getCachedUnitInfo();
      if (airPurifier.pow === PowerStatus.On) {
        await this.client.setControlInfo({ pow: PowerStatus.On });
        return;
      }
      await this.client.setControlInfo({
        pow: PowerStatus.On,
        mode: Mode.Smart,
        airvol: FanSpeed.Off,
        humd: HumidityLevel.VeryHigh,
      });
    } else {
      await this.client.setControlInfo({ pow: PowerStatus.Off });
    }
  }

  async getCurrentAirPurifierState() {
    const { airPurifier } = this.client.getCachedUnitInfo();

    if (airPurifier?.pow === PowerStatus.Off) {
      return this.api.hap.Characteristic.CurrentAirPurifierState.INACTIVE;
    }
    // A powered-on purifier is always purifying: the device has no idle state. Mode 0 is the manual fan speed.
    return this.api.hap.Characteristic.CurrentAirPurifierState.PURIFYING_AIR;
  }

  /** Auto is Daikin's Smart mode and nothing else, so a manual fan speed (including Turbo) reads as Manual. */
  async getTargetAirPurifierState() {
    const { airPurifier } = this.client.getCachedUnitInfo();
    if (airPurifier?.mode === Mode.Smart) {
      return this.api.hap.Characteristic.TargetAirPurifierState.AUTO;
    }
    return this.api.hap.Characteristic.TargetAirPurifierState.MANUAL;
  }

  async setTargetAirPurifierState(state) {
    const { airPurifier } = this.client.getCachedUnitInfo();
    if (state === this.api.hap.Characteristic.TargetAirPurifierState.AUTO) {
      await this.client.setControlInfo({
        mode: Mode.Smart,
        airvol: FanSpeed.Off,
        humd: airPurifier.humd,
        pow: airPurifier.pow,
      });
    } else if (state === this.api.hap.Characteristic.TargetAirPurifierState.MANUAL) {
      // Manual needs a fan speed; keep the current one if there is one, otherwise start at Standard.
      const airvol = airPurifier.airvol === FanSpeed.Off ? FanSpeed.Standard : airPurifier.airvol;
      await this.client.setControlInfo({
        mode: Mode.AutoFan,
        airvol,
        humd: airPurifier.humd,
        pow: airPurifier.pow,
      });
    }
  }

  async getRotationSpeed() {
    const { airPurifier } = this.client.getCachedUnitInfo();
    switch (airPurifier?.airvol) {
      case FanSpeed.Quiet:
        return 15;
      case FanSpeed.Low:
        return 35;
      case FanSpeed.Standard:
        return 60;
      case FanSpeed.Turbo:
        return 98;
      case FanSpeed.Off:
        return 100;
      default:
        return 0;
    }
  }

  async setRotationSpeed(rotation) {
    const { airPurifier } = this.client.getCachedUnitInfo();
    let speed = FanSpeed.Off;
    if (rotation >= 98) {
      speed = FanSpeed.Turbo;
    } else if (rotation >= 60) {
      speed = FanSpeed.Standard;
    } else if (rotation >= 35) {
      speed = FanSpeed.Low;
    } else if (rotation >= 15) {
      speed = FanSpeed.Quiet;
    }
    await this.client.setControlInfo({
      mode: Mode.AutoFan,
      humd: airPurifier.humd,
      pow: airPurifier.pow,
      airvol: speed,
    });
  }

  getService() {
    return this.airPurifier;
  }

  async identify() {
    const active = await this.getActive();
    const speed = await this.getRotationSpeed();
    const currentState = await this.getCurrentAirPurifierState();
    const targetState = await this.getTargetAirPurifierState();

    this.airPurifier.getCharacteristic(this.api.hap.Characteristic.Active).updateValue(active);
    this.airPurifier.getCharacteristic(this.api.hap.Characteristic.CurrentAirPurifierState).updateValue(currentState);
    this.airPurifier.getCharacteristic(this.api.hap.Characteristic.TargetAirPurifierState).updateValue(targetState);
    this.airPurifier.getCharacteristic(this.api.hap.Characteristic.RotationSpeed).updateValue(speed);
  }

}

export default AirPurifier;