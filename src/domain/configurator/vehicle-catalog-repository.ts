import type { VehicleDefinition } from './vehicle';

/**
 * Port (repository interface) for the configurable vehicle catalog. The
 * domain declares it; infrastructure adapters implement it against HTTP
 * APIs, databases, or fixtures. Keeps the domain free of I/O and seed data.
 */
export interface VehicleCatalogRepository {
  findAll(): Promise<readonly VehicleDefinition[]>;
  findBySku(sku: string): Promise<VehicleDefinition | undefined>;
}
