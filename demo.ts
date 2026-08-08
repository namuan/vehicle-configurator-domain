/**
 * End-to-end journey with API-provided data: the catalogue and dealers are
 * read through repository ports implemented by API adapters, keeping the
 * domain layer free of seed data and I/O.
 *
 * Run: npm run demo
 */

import type {
  ApiClient,
  DealerDto,
  Money,
  VehicleCatalogPayload,
  VehicleDefinition,
  VehicleDto,
} from './src';
import {
  ApiError,
  ConfiguratorService,
  DealerApiRepository,
  EnquiryService,
  unwrap,
  VehicleCatalogApiRepository,
} from './src';

const fmtMoney = (money: Money): string => money.toString();

/**
 * Simulates the manufacturer's catalog/dealer HTTP API for this demo. In
 * production the same ports are pointed at real endpoints, e.g.
 *
 *   const api = new HttpApiClient({
 *     baseUrl: 'https://catalog.api.aurora.example',
 *     fetch: globalThis.fetch,
 *   });
 */
class InMemoryApiClient implements ApiClient {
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

async function run(): Promise<void> {
  const api = buildDemoApi();
  const catalog = new VehicleCatalogApiRepository(api);
  const dealerRepository = new DealerApiRepository(api);

  const configurator = new ConfiguratorService({ idFactory: sequence('cfg') });
  const enquiryService = new EnquiryService({
    idFactory: sequence('id'),
    dealers: dealerRepository,
  });

  console.log('== 1. Browse the showroom (catalog served by the API) ===========');
  const catalogue = await catalog.findAll();
  for (const vehicle of catalogue) {
    console.log(`  ${vehicle.modelYear} ${vehicle.make} ${vehicle.model} ${vehicle.trim}`);
  }

  console.log('\n== 2. Configure the Aurora Sedan =================================');
  const sedan = configurator.createConfiguration(
    requireVehicle(await catalog.findBySku('AUR-SEDAN-LR-2025'), 'AUR-SEDAN-LR-2025'),
  );
  unwrap(configurator.selectOption(sedan, 'EXT_BLACK'));
  unwrap(configurator.selectOption(sedan, 'WHEEL_20'));
  unwrap(configurator.selectOption(sedan, 'INT_WHITE'));
  // The customer changes their mind about the paint before saving the build.
  unwrap(configurator.deselectOption(sedan, 'EXT_BLACK'));
  unwrap(configurator.selectOption(sedan, 'EXT_RED'));
  showPrice(sedan);
  unwrap(configurator.finalize(sedan));
  const cart = enquiryService.createCart();
  unwrap(enquiryService.addToCart(cart, sedan));
  console.log('  ✓ Sedan saved to cart');

  console.log('\n== 3. Back to the showroom: configure the Aurora Trail ==========');
  const trail = configurator.createConfiguration(
    requireVehicle(await catalog.findBySku('AUR-TRAIL-AWD-2025'), 'AUR-TRAIL-AWD-2025'),
  );
  unwrap(configurator.selectOption(trail, 'EXT_GREEN'));
  unwrap(configurator.selectOption(trail, 'WHEEL_19'));
  unwrap(configurator.selectOption(trail, 'INT_CHARCOAL'));
  unwrap(configurator.selectOption(trail, 'PKG_ADVENTURE'));
  showPrice(trail);
  unwrap(configurator.finalize(trail));
  unwrap(enquiryService.addToCart(cart, trail));
  console.log('  ✓ Trail saved to cart');

  console.log('\n== 4. Review cart ===============================================');
  for (const line of cart.lines()) {
    console.log(`  ${line.configuration.vehicleSku}: ${fmtMoney(line.configuration.total)}`);
  }
  console.log(`  Cart total: ${fmtMoney(cart.total()!)} (${cart.lines().length} vehicles)`);

  console.log('\n== 5. Select dealer (list served by the API) =====================');
  const dealers = await dealerRepository.findAll();
  for (const dealer of dealers) console.log(`  ${dealer.name} — ${dealer.location}`);
  const selectedDealer = dealers[1];
  if (!selectedDealer) throw new Error('Demo API returned no second dealer');
  unwrap(await enquiryService.selectDealer(cart, selectedDealer.id));
  console.log(`  ✓ Selected ${selectedDealer.name}`);

  console.log('\n== 6. Enter personal details and submit =========================');
  const customer = enquiryService.createCustomer('Ada Lovelace', 'ada@example.com', '+1 555 0100');
  const enquiry = unwrap(await enquiryService.submit(cart, selectedDealer.id, customer));
  console.log(
    `  ✓ Submitted ${enquiry.submission.lines.length} configurations to ${selectedDealer.name}`,
  );
  console.log(
    `  Contact: ${enquiry.submission.customer.name} <${enquiry.submission.customer.email}>`,
  );
  console.log(`  Total requested: ${fmtMoney(enquiry.submission.total)}`);

  console.log('\nDone — the dealer received an enquiry; orders and fulfilment are out of scope.');
}

function showPrice(configuration: ReturnType<ConfiguratorService['createConfiguration']>): void {
  const price = configuration.priceBreakdown();
  console.log(`  MSRP:              ${fmtMoney(price.basePrice)}`);
  console.log(`  Delivery charge:   ${fmtMoney(price.deliveryCharge)}`);
  for (const line of price.optionLines) {
    console.log(`  ${line.optionName.padEnd(18)} ${fmtMoney(line.price)}`);
  }
  console.log(`  Total:             ${fmtMoney(price.total)}`);
}

function requireVehicle(vehicle: VehicleDefinition | undefined, sku: string): VehicleDefinition {
  if (!vehicle) throw new Error(`Vehicle ${sku} not found in catalog`);
  return vehicle;
}

function sequence(prefix: string): () => string {
  let next = 0;
  return () => `${prefix}-${++next}`;
}

function buildDemoApi(): InMemoryApiClient {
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

function auroraSedanDto(): VehicleDto {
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

function auroraTrailDto(): VehicleDto {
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

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});

async function main(): Promise<void> {
  await run();
}
