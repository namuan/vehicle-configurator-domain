/**
 * End-to-end journey with API-provided data: the catalogue and dealers are
 * read through repository ports implemented by API adapters, keeping the
 * domain layer free of seed data and I/O.
 *
 * Run: npm run demo
 */

import type { Money, VehicleDefinition } from './src';
import {
  ConfiguratorService,
  DealerApiRepository,
  EnquiryService,
  unwrap,
  VehicleCatalogApiRepository,
} from './src';
import { createSeedApi } from './src/infrastructure/api/seed-api';

const fmtMoney = (money: Money): string => money.toString();

async function run(): Promise<void> {
  // In production, point the same ports at real HTTP endpoints:
  //   const api = new HttpApiClient({ baseUrl: 'https://catalog.api.aurora.example', fetch: globalThis.fetch });
  const api = createSeedApi();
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

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});

async function main(): Promise<void> {
  await run();
}
