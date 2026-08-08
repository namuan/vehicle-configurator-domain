import type { ApiClient, DealerDto, VehicleCatalogPayload, VehicleDto } from '../src';
import { ApiError } from '../src';

/**
 * In-memory implementation of the ApiClient port. Serves the manufacturer's
 * catalog and dealer data over the same wire boundary a real HTTP API would,
 * so the application layer cannot tell the difference.
 */
export class InMemoryApiClient implements ApiClient {
  private readonly routes = new Map<string, unknown>();

  register(path: string, payload: unknown): void {
    this.routes.set(path, payload);
  }

  async get(path: string): Promise<unknown> {
    const payload = this.routes.get(path);
    if (payload === undefined) throw new ApiError(404, path);
    return payload;
  }
}

/**
 * Seed data for demos: the manufacturer's catalog and the independent
 * dealers, served through the ApiClient boundary as JSON-shaped DTOs.
 */
export function createSeedApi(): ApiClient {
  const api = new InMemoryApiClient();
  const vehicles: readonly VehicleDto[] = [auroraSedanDto(), auroraTrailDto()];
  const dealers: readonly DealerDto[] = [
    { id: 'dealer-1', name: 'Aurora Downtown', location: '1 Market Street' },
    { id: 'dealer-2', name: 'Aurora West', location: '42 Sunset Boulevard' },
  ];
  const catalogPayload: VehicleCatalogPayload = { vehicles };
  api.register('/vehicles', catalogPayload);
  for (const vehicle of vehicles) api.register(`/vehicles/${vehicle.sku}`, vehicle);
  api.register('/dealers', { dealers });
  for (const dealer of dealers) api.register(`/dealers/${dealer.id}`, dealer);
  return api;
}

export function auroraSedanDto(): VehicleDto {
  return {
    sku: 'AUR-SEDAN-LR-2025',
    make: 'Aurora',
    model: 'Sedan',
    trim: 'Long Range',
    modelYear: 2025,
    basePriceCents: 4_500_000,
    deliveryChargeCents: 139_500,
    currency: 'USD',
    optionGroups: [
      { code: 'EXT', name: 'Exterior colour', minSelections: 1, maxSelections: 1 },
      { code: 'WHEELS', name: 'Wheels', minSelections: 1, maxSelections: 1 },
      { code: 'INT', name: 'Interior', minSelections: 1, maxSelections: 1 },
    ],
    options: [
      { code: 'EXT_BLACK', name: 'Black paint', priceCents: 0, groupCode: 'EXT' },
      { code: 'EXT_RED', name: 'Red paint', priceCents: 150_000, groupCode: 'EXT' },
      { code: 'WHEEL_20', name: '20-inch sport wheels', priceCents: 250_000, groupCode: 'WHEELS' },
      { code: 'INT_WHITE', name: 'White interior', priceCents: 100_000, groupCode: 'INT' },
    ],
  };
}

export function auroraTrailDto(): VehicleDto {
  return {
    sku: 'AUR-TRAIL-AWD-2025',
    make: 'Aurora',
    model: 'Trail',
    trim: 'All Wheel Drive',
    modelYear: 2025,
    basePriceCents: 5_200_000,
    deliveryChargeCents: 169_500,
    currency: 'USD',
    optionGroups: [
      { code: 'EXT', name: 'Exterior colour', minSelections: 1, maxSelections: 1 },
      { code: 'WHEELS', name: 'Wheels', minSelections: 1, maxSelections: 1 },
      { code: 'INT', name: 'Interior', minSelections: 1, maxSelections: 1 },
      { code: 'PKG', name: 'Packages', minSelections: 0, maxSelections: 1 },
    ],
    options: [
      { code: 'EXT_GREEN', name: 'Forest green paint', priceCents: 75_000, groupCode: 'EXT' },
      { code: 'WHEEL_19', name: '19-inch trail wheels', priceCents: 0, groupCode: 'WHEELS' },
      { code: 'INT_CHARCOAL', name: 'Charcoal interior', priceCents: 0, groupCode: 'INT' },
      { code: 'PKG_ADVENTURE', name: 'Adventure package', priceCents: 220_000, groupCode: 'PKG' },
    ],
  };
}
