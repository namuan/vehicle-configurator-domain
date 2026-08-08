import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApiClient, DealerPayload, VehicleCatalogPayload, VehicleDto } from '../src';
import {
  ApiError,
  DealerApiRepository,
  HttpApiClient,
  isNotFound,
  parseDealer,
  parseDealerPayload,
  parseVehicle,
  parseVehicleCatalogPayload,
  toConstraint,
  toDealer,
  toMoney,
  toVehicleDefinition,
  VehicleCatalogApiRepository,
} from '../src';

/** A structurally valid vehicle DTO whose constraints reference existing options. */
const sedanDto: VehicleDto = {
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
    { code: 'PKG', name: 'Packages', minSelections: 0, maxSelections: 2 },
    { code: 'ACC', name: 'Accessories', minSelections: 0, maxSelections: 1 },
  ],
  options: [
    { code: 'EXT_BLACK', name: 'Black paint', priceCents: 0, groupCode: 'EXT' },
    { code: 'PKG_TOW', name: 'Tow package', priceCents: 75_000, groupCode: 'PKG' },
    { code: 'PKG_SPORT', name: 'Sport package', priceCents: 200_000, groupCode: 'PKG' },
    { code: 'PKG_COMFORT', name: 'Comfort package', priceCents: 300_000, groupCode: 'PKG' },
    { code: 'ACC_TOW_HITCH', name: 'Tow hitch', priceCents: 50_000, groupCode: 'ACC' },
  ],
  constraints: [
    {
      kind: 'requires',
      when: 'PKG_TOW',
      requires: ['ACC_TOW_HITCH'],
      message: 'Tow package needs the hitch',
    },
    {
      kind: 'excludes',
      when: 'PKG_SPORT',
      excludes: ['PKG_COMFORT'],
      message: 'Sport excludes comfort',
    },
  ],
};

const dealerPayload: DealerPayload = {
  dealers: [{ id: 'dealer-1', name: 'Aurora Downtown', location: '1 Market Street' }],
};

const catalogPayload: VehicleCatalogPayload = { vehicles: [sedanDto] };

function stubApi(handler: (path: string) => unknown): ApiClient {
  return { get: async (path: string) => handler(path) };
}

describe('HttpApiClient', () => {
  it('GETs the joined URL and returns parsed JSON', async () => {
    const fetchFn: typeof globalThis.fetch = async (input) => {
      assert.equal(String(input), 'https://api.example.test/vehicles');
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    const client = new HttpApiClient({ baseUrl: 'https://api.example.test', fetch: fetchFn });
    assert.deepEqual(await client.get('/vehicles'), { ok: true });
  });

  it('throws ApiError for non-2xx responses and defaults to the platform fetch', async () => {
    const fetchFn: typeof globalThis.fetch = async () => new Response('nope', { status: 503 });
    const client = new HttpApiClient({ baseUrl: 'https://api.example.test', fetch: fetchFn });
    await assert.rejects(
      () => client.get('/vehicles'),
      (error: unknown) => {
        assert.ok(error instanceof ApiError);
        if (error instanceof ApiError) assert.equal(error.status, 503);
        return true;
      },
    );

    // Constructing without an injected fetch exercises the default branch.
    assert.ok(new HttpApiClient({ baseUrl: 'https://api.example.test' }) instanceof HttpApiClient);
  });

  it('isNotFound matches only 404 ApiErrors', () => {
    assert.equal(isNotFound(new ApiError(404, '/x')), true);
    assert.equal(isNotFound(new ApiError(500, '/x')), false);
    assert.equal(isNotFound(new Error('boom')), false);
  });
});

describe('catalog and dealer mappers', () => {
  it('maps a vehicle DTO into a domain VehicleDefinition with constraints', () => {
    const vehicle = toVehicleDefinition(sedanDto);
    assert.equal(vehicle.sku, 'AUR-SEDAN-LR-2025');
    assert.equal(vehicle.basePrice.amountCents, 4_500_000);
    assert.equal(vehicle.deliveryCharge.amountCents, 139_500);
    assert.equal(vehicle.options.length, 5);
    assert.equal(vehicle.constraints.length, 2);
  });

  it('maps a vehicle without constraints', () => {
    const vehicle = toVehicleDefinition({ ...sedanDto, constraints: undefined });
    assert.equal(vehicle.constraints.length, 0);
  });

  it('maps requires and excludes constraints', () => {
    assert.deepEqual(toConstraint({ kind: 'requires', when: 'A', requires: ['B'], message: 'm' }), {
      kind: 'requires',
      when: 'A',
      message: 'm',
      requires: ['B'],
    });
    assert.deepEqual(toConstraint({ kind: 'excludes', when: 'A', excludes: ['B'], message: 'm' }), {
      kind: 'excludes',
      when: 'A',
      message: 'm',
      excludes: ['B'],
    });
    // Missing requirement lists default to empty arrays.
    assert.deepEqual(toConstraint({ kind: 'requires', when: 'A', message: 'm' }), {
      kind: 'requires',
      when: 'A',
      message: 'm',
      requires: [],
    });
    assert.deepEqual(toConstraint({ kind: 'excludes', when: 'A', message: 'm' }), {
      kind: 'excludes',
      when: 'A',
      message: 'm',
      excludes: [],
    });
  });

  it('validates amounts and currencies', () => {
    assert.equal(toMoney(100, 'USD').amountCents, 100);
    assert.throws(() => toMoney(100.5, 'USD'), /API\.INVALID_AMOUNT/);
    assert.throws(() => toMoney(100, 'XXX'), /API\.INVALID_CURRENCY/);
  });

  it('maps a dealer DTO', () => {
    const dealer = toDealer({
      id: 'dealer-1',
      name: 'Aurora Downtown',
      location: '1 Market Street',
    });
    assert.equal(dealer.id, 'dealer-1');
    assert.equal(dealer.name, 'Aurora Downtown');
  });

  it('parses payloads and rejects malformed ones', () => {
    assert.equal(parseVehicleCatalogPayload(catalogPayload).vehicles.length, 1);
    assert.throws(() => parseVehicleCatalogPayload(null), /API\.INVALID_PAYLOAD/);
    assert.throws(() => parseVehicleCatalogPayload('nope'), /API\.INVALID_PAYLOAD/);
    assert.throws(() => parseVehicleCatalogPayload([]), /API\.INVALID_PAYLOAD/);
    assert.throws(() => parseVehicleCatalogPayload({}), /API\.INVALID_PAYLOAD/);

    assert.equal(parseVehicle(sedanDto).sku, 'AUR-SEDAN-LR-2025');
    assert.throws(() => parseVehicle({ sku: 42 }), /API\.INVALID_PAYLOAD/);
    assert.throws(() => parseVehicle(null), /API\.INVALID_PAYLOAD/);

    assert.equal(parseDealerPayload(dealerPayload).dealers.length, 1);
    assert.throws(() => parseDealerPayload({}), /API\.INVALID_PAYLOAD/);

    assert.equal(parseDealer(dealerPayload.dealers[0]!).id, 'dealer-1');
    assert.throws(() => parseDealer({ name: 'D' }), /API\.INVALID_PAYLOAD/);
  });
});

describe('API repositories', () => {
  it('VehicleCatalogApiRepository loads all vehicles and by sku', async () => {
    const repo = new VehicleCatalogApiRepository(
      stubApi((path) => {
        if (path === '/vehicles') return catalogPayload;
        if (path === '/vehicles/AUR-SEDAN-LR-2025') return sedanDto;
        throw new ApiError(404, path);
      }),
    );
    const all = await repo.findAll();
    assert.equal(all.length, 1);
    assert.equal(all[0]?.sku, 'AUR-SEDAN-LR-2025');

    const found = await repo.findBySku('AUR-SEDAN-LR-2025');
    assert.equal(found?.make, 'Aurora');

    const missing = await repo.findBySku('AUR-GHOST-2025');
    assert.equal(missing, undefined);
  });

  it('VehicleCatalogApiRepository rethrows non-404 failures', async () => {
    const repo = new VehicleCatalogApiRepository(
      stubApi(() => {
        throw new ApiError(503, '/vehicles');
      }),
    );
    await assert.rejects(() => repo.findBySku('AUR-SEDAN-LR-2025'), ApiError);
  });

  it('DealerApiRepository loads dealers and by id', async () => {
    const repo = new DealerApiRepository(
      stubApi((path) => {
        if (path === '/dealers') return dealerPayload;
        if (path === '/dealers/dealer-1') return dealerPayload.dealers[0];
        throw new ApiError(404, path);
      }),
    );
    const all = await repo.findAll();
    assert.equal(all.length, 1);
    assert.equal(all[0]?.name, 'Aurora Downtown');

    const found = await repo.findById('dealer-1');
    assert.equal(found?.location, '1 Market Street');

    const missing = await repo.findById('ghost');
    assert.equal(missing, undefined);
  });

  it('DealerApiRepository rethrows non-404 failures', async () => {
    const repo = new DealerApiRepository(
      stubApi(() => {
        throw new ApiError(500, '/dealers');
      }),
    );
    await assert.rejects(() => repo.findById('dealer-1'), ApiError);
  });
});
