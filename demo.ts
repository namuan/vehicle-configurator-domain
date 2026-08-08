/**
 * End-to-end walkthrough: configure a vehicle, validate it, book a test
 * drive, reserve a stock car, and place an order — pure domain, no I/O.
 *
 * Run: npm run demo
 */
import { ConfiguratorService, Money, ShowroomService, unwrap, VIN } from './src';
import { buildAuroraSedan, vinWithCheckDigit } from './tests/fixtures';

const fmtMoney = (m: Money): string => m.toString();

function main(): void {
  const vehicle = buildAuroraSedan();
  const configurator = new ConfiguratorService();
  const showroomService = new ShowroomService();

  console.log('== 1. Configure the vehicle =====================================');
  const configuration = configurator.createConfiguration(vehicle);

  unwrap(configurator.selectOption(configuration, 'EXT_RED'));
  unwrap(configurator.selectOption(configuration, 'WHEEL_20'));
  unwrap(configurator.selectOption(configuration, 'INT_WHITE'));
  unwrap(configurator.selectOption(configuration, 'PKG_TOW')); // <- needs the hitch!

  const report = configurator.report(configuration);
  console.log('After selecting PKG_TOW without the hitch:');
  for (const violation of report.violations) {
    console.log(`  ✗ [${violation.code}] ${violation.message}`);
  }

  unwrap(configurator.selectOption(configuration, 'ACC_TOW_HITCH'));
  console.log('After adding ACC_TOW_HITCH:');
  console.log(`  ✓ configuration valid, total ${fmtMoney(configuration.totalPrice())}`);

  const breakdown = configuration.priceBreakdown();
  for (const line of breakdown.optionLines) {
    console.log(`    ${line.optionName.padEnd(28)} ${fmtMoney(line.price).padStart(12)}`);
  }
  console.log(`    ${'Base vehicle'.padEnd(28)} ${fmtMoney(breakdown.basePrice).padStart(12)}`);
  console.log(`    ${'TOTAL'.padEnd(28)} ${fmtMoney(breakdown.total).padStart(12)}`);

  unwrap(configurator.finalize(configuration));
  console.log('  ✓ configuration finalized (frozen)');

  // -------------------------------------------------------------------------
  console.log('\n== 2. Showroom: stock, test drive, reservation ===================');
  const showroom = showroomService.createShowroom('Aurora Downtown', '1 Market Street');
  const ada = showroomService.registerCustomer('Ada Lovelace', 'ada@example.com');

  const stockA = unwrap(
    showroomService.addStock(showroom, {
      vin: VIN.parse('1M8GDM9AXKP042788'),
      vehicle,
      isNew: true,
      odometerMiles: 0,
      askingPrice: Money.of(48200),
    }),
  );
  const stockB = unwrap(
    showroomService.addStock(showroom, {
      vin: vinWithCheckDigit('5YJ3E1EA', 'K1234567'),
      vehicle,
      isNew: false,
      odometerMiles: 12400,
      askingPrice: Money.of(41500),
    }),
  );
  console.log(
    `  Stock: ${stockA.vin.value} (${stockA.currentStatus}), ${stockB.vin.value} (${stockB.currentStatus})`,
  );

  const nextMonday = nextWeekday(1);
  const slot = showroomService.generateSlots(nextMonday)[0]!;
  const booking = unwrap(showroomService.bookTestDrive(showroom, ada.id, stockA.id, slot));
  console.log(
    `  Test drive booked: ${stockA.vin.value} @ ${slot.start.toISOString()} [${booking.currentStatus}]`,
  );

  const reservation = unwrap(showroomService.reserve(showroom, ada.id, stockB.id));
  console.log(`  Reserved ${stockB.vin.value} until ${reservation.expiresAt.toISOString()}`);

  unwrap(showroomService.confirmReservation(showroom, reservation.id));
  console.log(`  Reservation confirmed → ${stockB.vin.value} is now ${stockB.currentStatus}`);

  // -------------------------------------------------------------------------
  console.log('\n== 3. Order ======================================================');
  const order = unwrap(showroomService.placeOrder(showroom, ada.id, configuration));
  console.log(
    `  Factory order ${order.id} placed for ${fmtMoney(order.total)} [${order.currentStatus}]`,
  );
  unwrap(order.markPaid());
  unwrap(order.markDelivered());
  console.log(`  Order fulfilled: [${order.currentStatus}]`);

  console.log('\nDone — all state changes were pure domain operations.');
}

function nextWeekday(isoDay: number): Date {
  const today = new Date();
  const days = (isoDay - isoWeekday(today) + 7) % 7 || 7;
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
}

function isoWeekday(date: Date): number {
  const jsDay = date.getDay();
  return jsDay === 0 ? 7 : jsDay;
}

main();
