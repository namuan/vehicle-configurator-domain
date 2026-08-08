import type { VehicleDefinition } from '../../domain/configurator/vehicle';
import type { VehicleCatalogRepository } from '../../domain/configurator/vehicle-catalog-repository';
import { type ApiClient, isNotFound } from './api-client';
import { parseVehicle, parseVehicleCatalogPayload, toVehicleDefinition } from './mappers';

/** Adapter: reads the vehicle catalog over the ApiClient (typically HTTP). */
export class VehicleCatalogApiRepository implements VehicleCatalogRepository {
  constructor(private readonly api: ApiClient) {}

  async findAll(): Promise<readonly VehicleDefinition[]> {
    const payload = parseVehicleCatalogPayload(await this.api.get('/vehicles'));
    return payload.vehicles.map(toVehicleDefinition);
  }

  async findBySku(sku: string): Promise<VehicleDefinition | undefined> {
    try {
      const dto = parseVehicle(await this.api.get(`/vehicles/${encodeURIComponent(sku)}`));
      return toVehicleDefinition(dto);
    } catch (error) {
      if (isNotFound(error)) return undefined;
      throw error;
    }
  }
}
