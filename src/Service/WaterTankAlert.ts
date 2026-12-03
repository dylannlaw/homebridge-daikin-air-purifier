import type { API, HAP, Logging, PlatformAccessory, PlatformConfig, Service } from 'homebridge';
import type Client from '../client.js';
import { alertServiceFor } from './serviceFor.js';
import { statusAlerts } from '../unitStatusAlerts.js';

/**
 * The water tank alert: a contact sensor linked to the purifier. "Contact not detected" (open) means the alert is on;
 * contact detected is OK. Which unit_status values raise it is set in unitStatusAlerts.ts.
 */
class WaterTankAlert {
  private service: Service | undefined;
  private client: Client;
  private api: API;

  constructor(
    client: Client, hap: HAP, log: Logging, config: PlatformConfig, api: API, purifier?: Service, accessory?: PlatformAccessory,
    enabled = true,
  ) {
    this.client = client;
    this.api = api;
    this.service = alertServiceFor(accessory, purifier, hap.Service.ContactSensor, enabled, 'Water Tank', 'water-tank');
    if (!this.service) {
      return;
    }
    if (!this.service.testCharacteristic(hap.Characteristic.ConfiguredName)) {
      this.service.addOptionalCharacteristic(hap.Characteristic.ConfiguredName);
    }
    this.service.setCharacteristic(hap.Characteristic.ConfiguredName, 'Water Tank');
    this.service.getCharacteristic(hap.Characteristic.ContactSensorState)
      .onGet(this.getContactSensorState.bind(this));
    log.info('Initialize Water Tank alert');
  }

  async getContactSensorState() {
    const { unitStatus } = this.client.getCachedUnitInfo();
    const { CONTACT_DETECTED, CONTACT_NOT_DETECTED } = this.api.hap.Characteristic.ContactSensorState;
    return statusAlerts(unitStatus).water ? CONTACT_NOT_DETECTED : CONTACT_DETECTED;
  }

  getService() {
    return this.service;
  }

  async identify() {
    this.service?.getCharacteristic(this.api.hap.Characteristic.ContactSensorState)
      .updateValue(await this.getContactSensorState());
  }

}

export default WaterTankAlert;
