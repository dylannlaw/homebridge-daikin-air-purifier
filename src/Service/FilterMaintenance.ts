import type { HAP, Logging, PlatformAccessory, PlatformConfig, API, Service } from 'homebridge';
import type Client from '../client.js';
import { alertServiceFor } from './serviceFor.js';
import { statusAlerts } from '../unitStatusAlerts.js';

/**
 * The filter alert: a FilterMaintenance service linked to the purifier, showing "replace filter" when the purifier
 * says so. There is no filter life percentage (the purifier doesn't report one) and no reset (no endpoint is known).
 */
class FilterMaintenance {
  private service: Service | undefined;
  private client: Client;
  private api: API;

  constructor(
    client: Client, hap: HAP, log: Logging, config: PlatformConfig, api: API, purifier?: Service, accessory?: PlatformAccessory,
    enabled = true,
  ) {
    this.client = client;
    this.api = api;
    this.service = alertServiceFor(accessory, purifier, hap.Service.FilterMaintenance, enabled, 'Filter');
    if (!this.service) {
      return;
    }
    if (!this.service.testCharacteristic(hap.Characteristic.ConfiguredName)) {
      this.service.addOptionalCharacteristic(hap.Characteristic.ConfiguredName);
    }
    this.service.setCharacteristic(hap.Characteristic.ConfiguredName, 'Filter');
    this.service.getCharacteristic(hap.Characteristic.FilterChangeIndication)
      .onGet(this.getFilterChangeIndication.bind(this));
    log.info('Initialize FilterMaintenance');
  }

  async getFilterChangeIndication() {
    const { unitStatus } = this.client.getCachedUnitInfo();
    const { CHANGE_FILTER, FILTER_OK } = this.api.hap.Characteristic.FilterChangeIndication;
    return statusAlerts(unitStatus).filter ? CHANGE_FILTER : FILTER_OK;
  }

  getService() {
    return this.service;
  }

  async identify() {
    this.service?.getCharacteristic(this.api.hap.Characteristic.FilterChangeIndication)
      .updateValue(await this.getFilterChangeIndication());
  }

}

export default FilterMaintenance;
