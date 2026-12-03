import type { API, HAP, Logging, PlatformAccessory, PlatformConfig, Service } from 'homebridge';
import type Client from '../client.js';
import { alertServiceFor } from './serviceFor.js';
import { statusAlerts } from '../unitStatusAlerts.js';

/**
 * The unit fault alert: a contact sensor linked to the purifier. "Contact not detected" (open) means the alert is on;
 * contact detected is OK. Which unit_status values raise it is set in unitStatusAlerts.ts.
 */
class UnitFaultAlert {
  private service: Service | undefined;
  private client: Client;
  private api: API;

  constructor(
    client: Client, hap: HAP, log: Logging, config: PlatformConfig, api: API, purifier?: Service, accessory?: PlatformAccessory,
    enabled = true,
  ) {
    this.client = client;
    this.api = api;
    this.service = alertServiceFor(accessory, purifier, hap.Service.ContactSensor, enabled, 'Unit Fault', 'unit-fault');
    if (!this.service) {
      return;
    }
    if (!this.service.testCharacteristic(hap.Characteristic.ConfiguredName)) {
      this.service.addOptionalCharacteristic(hap.Characteristic.ConfiguredName);
    }
    this.service.setCharacteristic(hap.Characteristic.ConfiguredName, 'Unit Fault');
    this.service.getCharacteristic(hap.Characteristic.ContactSensorState)
      .onGet(this.getContactSensorState.bind(this));
    log.info('Initialize Unit Fault alert');
  }

  async getContactSensorState() {
    const { unitStatus } = this.client.getCachedUnitInfo();
    const { CONTACT_DETECTED, CONTACT_NOT_DETECTED } = this.api.hap.Characteristic.ContactSensorState;
    return statusAlerts(unitStatus).fault ? CONTACT_NOT_DETECTED : CONTACT_DETECTED;
  }

  getService() {
    return this.service;
  }

  async identify() {
    this.service?.getCharacteristic(this.api.hap.Characteristic.ContactSensorState)
      .updateValue(await this.getContactSensorState());
  }

}

export default UnitFaultAlert;
