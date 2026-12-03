import type { PlatformAccessory, Service, WithUUID } from 'homebridge';

type ServiceType = WithUUID<typeof Service>;

/**
 * The accessory's service of this type (and subtype), added when it doesn't have one yet. An accessory restored from
 * the Homebridge cache already has its services, so they're reused instead of added twice. Without an accessory (unit
 * tests) a standalone service is created.
 */
export function serviceFor(accessory: PlatformAccessory | undefined, type: ServiceType, name?: string, subtype?: string): Service {
  const existing = subtype ? accessory?.getServiceById(type, subtype) : accessory?.getService(type);
  if (existing) {
    return existing;
  }
  // The HAP service classes (hap.Service.AirPurifier, ...) take an optional display name and subtype.
  const service = new (type as unknown as new (name?: string, subtype?: string) => Service)(name, subtype);
  return accessory ? accessory.addService(service) : service;
}

/**
 * An alert service (see unitStatusAlerts.ts) on the accessory and linked to the purifier's service, so it shows on the
 * purifier's tile. When the alert is turned off, a service left on a restored accessory is unlinked and removed instead.
 */
export function alertServiceFor(
  accessory: PlatformAccessory | undefined,
  purifier: Service | undefined,
  type: ServiceType,
  enabled: boolean,
  name: string,
  subtype?: string,
): Service | undefined {
  const existing = subtype ? accessory?.getServiceById(type, subtype) : accessory?.getService(type);
  if (!enabled) {
    if (existing) {
      purifier?.removeLinkedService(existing);
      accessory?.removeService(existing);
    }
    return undefined;
  }
  const service = serviceFor(accessory, type, name, subtype);
  purifier?.addLinkedService(service);
  return service;
}
