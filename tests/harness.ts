import assert from 'node:assert/strict';
import type { DomainEvent, ShowroomPolicy } from '../src';
import { type ConfiguratorService, Money, ShowroomService, unwrap } from '../src';
import { buildAuroraSedan, FakeClock, vinWithCheckDigit } from './fixtures';

/** The fictional Aurora Sedan catalog used across the test suites. */
export const vehicle = buildAuroraSedan();

/** A Monday morning, before opening hours. */
export const MONDAY = new Date('2025-01-06T08:00:00');

export function makeHarness(policy?: ShowroomPolicy) {
  const clock = new FakeClock(MONDAY);
  const published: DomainEvent[] = [];
  let sequence = 0;
  const service = new ShowroomService({
    now: clock.now,
    idFactory: () => `id-${++sequence}`,
    publisher: { publish: (events) => published.push(...events) },
    policy,
  });
  return { service, clock, published };
}

export function seededShowroom(harness: ReturnType<typeof makeHarness>) {
  const { service, clock, published } = harness;
  const showroom = service.createShowroom('Aurora Downtown', '1 Market Street');
  const customer = service.registerCustomer('Ada Lovelace', 'ada@example.com');

  const itemA = unwrap(
    service.addStock(showroom, {
      vin: vinWithCheckDigit('5YJ3E1EA', 'K1234567'),
      vehicle,
      isNew: true,
      odometerMiles: 0,
      askingPrice: Money.of(48200),
    }),
  );
  const itemB = unwrap(
    service.addStock(showroom, {
      vin: vinWithCheckDigit('5YJ3E1EA', 'K7654321'),
      vehicle,
      isNew: false,
      odometerMiles: 12_400,
      askingPrice: Money.of(41_500),
    }),
  );
  return { service, clock, published, showroom, customer, itemA, itemB };
}

export function finalizedConfiguration(service: ConfiguratorService) {
  const configuration = service.createConfiguration(vehicle);
  service.selectOption(configuration, 'EXT_RED');
  service.selectOption(configuration, 'WHEEL_20');
  service.selectOption(configuration, 'INT_WHITE');
  service.selectOption(configuration, 'PKG_TOW');
  service.selectOption(configuration, 'ACC_TOW_HITCH');
  const result = service.finalize(configuration);
  assert.ok(result.ok);
  return configuration;
}
