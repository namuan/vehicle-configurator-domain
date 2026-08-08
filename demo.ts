/**
 * Customer journey: browse a seeded catalogue, configure two vehicles, review
 * a cart, select a dealer, provide contact details, and submit an enquiry.
 *
 * Run: npm run demo
 */
import {
  ConfiguratorService,
  EnquiryService,
  Money,
  Option,
  unwrap,
  VehicleDefinition,
} from './src';

const fmtMoney = (money: Money): string => money.toString();

function main(): void {
  const configurator = new ConfiguratorService({ idFactory: sequence('cfg') });
  const enquiryService = new EnquiryService({ idFactory: sequence('id') });

  // The online showroom catalogue contains several configurable models.
  const catalogue = [buildAuroraSedan(), buildAuroraTrail()] as const;
  const cart = enquiryService.createCart();

  console.log('== 1. Browse the showroom =======================================');
  for (const vehicle of catalogue) {
    console.log(`  ${vehicle.modelYear} ${vehicle.make} ${vehicle.model} ${vehicle.trim}`);
  }

  console.log('\n== 2. Configure the Aurora Sedan =================================');
  const sedan = configurator.createConfiguration(catalogue[0]);
  unwrap(configurator.selectOption(sedan, 'EXT_BLACK'));
  unwrap(configurator.selectOption(sedan, 'WHEEL_20'));
  unwrap(configurator.selectOption(sedan, 'INT_WHITE'));
  // The customer changes their mind about the paint before saving the build.
  unwrap(configurator.deselectOption(sedan, 'EXT_BLACK'));
  unwrap(configurator.selectOption(sedan, 'EXT_RED'));
  showPrice(sedan);
  unwrap(configurator.finalize(sedan));
  unwrap(enquiryService.addToCart(cart, sedan));
  console.log('  ✓ Sedan saved to cart');

  console.log('\n== 3. Back to the showroom: configure the Aurora Trail ==========');
  const trail = configurator.createConfiguration(catalogue[1]);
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

  console.log('\n== 5. Select dealer =============================================');
  const dealers = [
    enquiryService.createDealer('Aurora Downtown', '1 Market Street'),
    enquiryService.createDealer('Aurora West', '42 Sunset Boulevard'),
  ];
  for (const dealer of dealers) console.log(`  ${dealer.name} — ${dealer.location}`);
  const selectedDealer = dealers[1]!;
  unwrap(enquiryService.selectDealer(cart, selectedDealer));
  console.log(`  ✓ Selected ${selectedDealer.name}`);

  console.log('\n== 6. Enter personal details and submit =========================');
  const customer = enquiryService.createCustomer('Ada Lovelace', 'ada@example.com', '+1 555 0100');
  const enquiry = unwrap(enquiryService.submit(cart, selectedDealer, customer));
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

function sequence(prefix: string): () => string {
  let next = 0;
  return () => `${prefix}-${++next}`;
}

function buildAuroraSedan(): VehicleDefinition {
  return new VehicleDefinition({
    sku: 'AUR-SEDAN-LR-2025',
    make: 'Aurora',
    model: 'Sedan',
    trim: 'Long Range',
    modelYear: 2025,
    basePrice: Money.of(45000),
    deliveryCharge: Money.of(1395),
    optionGroups: [
      { code: 'EXT', name: 'Exterior colour', minSelections: 1, maxSelections: 1 },
      { code: 'WHEELS', name: 'Wheels', minSelections: 1, maxSelections: 1 },
      { code: 'INT', name: 'Interior', minSelections: 1, maxSelections: 1 },
    ],
    options: [
      new Option('EXT_BLACK', 'Black paint', Money.of(0), 'EXT'),
      new Option('EXT_RED', 'Red paint', Money.of(1500), 'EXT'),
      new Option('WHEEL_20', '20-inch sport wheels', Money.of(2500), 'WHEELS'),
      new Option('INT_WHITE', 'White interior', Money.of(1000), 'INT'),
    ],
  });
}

function buildAuroraTrail(): VehicleDefinition {
  return new VehicleDefinition({
    sku: 'AUR-TRAIL-AWD-2025',
    make: 'Aurora',
    model: 'Trail',
    trim: 'All Wheel Drive',
    modelYear: 2025,
    basePrice: Money.of(52000),
    deliveryCharge: Money.of(1695),
    optionGroups: [
      { code: 'EXT', name: 'Exterior colour', minSelections: 1, maxSelections: 1 },
      { code: 'WHEELS', name: 'Wheels', minSelections: 1, maxSelections: 1 },
      { code: 'INT', name: 'Interior', minSelections: 1, maxSelections: 1 },
      { code: 'PKG', name: 'Packages', minSelections: 0, maxSelections: 1 },
    ],
    options: [
      new Option('EXT_GREEN', 'Forest green paint', Money.of(750), 'EXT'),
      new Option('WHEEL_19', '19-inch trail wheels', Money.of(0), 'WHEELS'),
      new Option('INT_CHARCOAL', 'Charcoal interior', Money.of(0), 'INT'),
      new Option('PKG_ADVENTURE', 'Adventure package', Money.of(2200), 'PKG'),
    ],
  });
}

main();
