import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ConfiguratorService,
  ShowroomService,
  DEFAULT_SHOWROOM_POLICY,
  TimeSlot,
  Money,
} from '../src/index';
import type { DomainEvent, ShowroomPolicy } from '../src/index';
import { unwrap } from '../src/index';
import { buildAuroraSedan, FakeClock, vinWithCheckDigit } from './fixtures';

const vehicle = buildAuroraSedan();

/** A Monday morning, before opening hours. */
const MONDAY = new Date('2025-01-06T08:00:00');

function makeHarness(policy?: ShowroomPolicy) {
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

function seededShowroom(harness: ReturnType<typeof makeHarness>) {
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

describe('Showroom stock', () => {
  it('rejects duplicate VINs and unknown items', () => {
    const h = makeHarness();
    const { service } = h;
    const showroom = service.createShowroom('Aurora Downtown', '1 Market Street');
    const first = service.addStock(showroom, {
      vin: vinWithCheckDigit('5YJ3E1EA', 'K1234567'),
      vehicle,
      isNew: true,
      odometerMiles: 0,
      askingPrice: Money.of(48200),
    });
    assert.ok(first.ok);

    const duplicate = service.addStock(showroom, {
      vin: vinWithCheckDigit('5YJ3E1EA', 'K1234567'),
      vehicle,
      isNew: true,
      odometerMiles: 0,
      askingPrice: Money.of(48200),
    });
    assert.ok(!duplicate.ok);
    if (!duplicate.ok) assert.equal(duplicate.error.code, 'INVENTORY.DUPLICATE_VIN');

    const badVin = service.findStock(showroom, 'NOT-A-VIN');
    assert.ok(!badVin.ok);
    if (!badVin.ok) assert.equal(badVin.error.code, 'VIN.INVALID');
  });

  it('blocks illegal status transitions and removing sold vehicles', () => {
    const h = makeHarness();
    const { service, showroom, itemB } = seededShowroom(h);
    const sold = itemB.transitionTo('sold');
    assert.ok(sold.ok);
    const back = itemB.transitionTo('available');
    assert.ok(!back.ok);
    if (!back.ok) assert.equal(back.error.code, 'INVENTORY.ILLEGAL_TRANSITION');

    const removed = service.removeStock(showroom, itemB.id);
    assert.ok(!removed.ok);
    if (!removed.ok) assert.equal(removed.error.code, 'INVENTORY.SOLD');
  });
});

describe('Test drives', () => {
  it('books an aligned slot and rejects invalid ones', () => {
    const h = makeHarness();
    const { service, showroom, customer, itemA } = seededShowroom(h);

    const slots = service.generateSlots(MONDAY);
    assert.equal(slots.length, 12); // 09:00–17:15 every 45 min
    assert.equal(slots[0]!.start.toISOString(), '2025-01-06T09:00:00.000Z');

    const booked = service.bookTestDrive(showroom, customer.id, itemA.id, slots[0]!);
    assert.ok(booked.ok);
    assert.equal(booked.value.currentStatus, 'requested');

    // Same slot again → overlap
    const overlap = service.bookTestDrive(showroom, customer.id, itemA.id, slots[0]!);
    assert.ok(!overlap.ok);
    if (!overlap.ok) assert.equal(overlap.error.code, 'TEST_DRIVE.OVERLAP');

    // Next slot is free
    const next = service.bookTestDrive(showroom, customer.id, itemA.id, slots[1]!);
    assert.ok(next.ok);

    // Wrong duration
    const wrongDuration = new TimeSlot(
      new Date('2025-01-06T12:00:00'),
      new Date('2025-01-06T12:45:00'),
    );
    const durationResult = service.bookTestDrive(showroom, customer.id, itemA.id, wrongDuration);
    assert.ok(!durationResult.ok);
    if (!durationResult.ok) assert.equal(durationResult.error.code, 'TEST_DRIVE.SLOT_DURATION');

    // Misaligned grid
    const misaligned = new TimeSlot(
      new Date('2025-01-06T09:15:00'),
      new Date('2025-01-06T09:45:00'),
    );
    const alignmentResult = service.bookTestDrive(showroom, customer.id, itemA.id, misaligned);
    assert.ok(!alignmentResult.ok);
    if (!alignmentResult.ok) assert.equal(alignmentResult.error.code, 'TEST_DRIVE.SLOT_ALIGNMENT');

    // Past slot
    const past = service.bookTestDrive(
      showroom,
      customer.id,
      itemA.id,
      new TimeSlot(new Date('2025-01-06T07:00:00'), new Date('2025-01-06T07:30:00')),
    );
    assert.ok(!past.ok);
    if (!past.ok) assert.equal(past.error.code, 'TEST_DRIVE.PAST');
  });

  it('respects opening days', () => {
    const h = makeHarness();
    const { service, showroom, customer, itemA } = seededShowroom(h);
    const saturday = new Date('2025-01-11T00:00:00'); // Saturday
    assert.equal(service.generateSlots(saturday).length, 0);

    const result = service.bookTestDrive(
      showroom,
      customer.id,
      itemA.id,
      new TimeSlot(new Date('2025-01-11T10:00:00'), new Date('2025-01-11T10:30:00')),
    );
    assert.ok(!result.ok);
    if (!result.ok) assert.equal(result.error.code, 'TEST_DRIVE.CLOSED');
  });

  it('confirms and cancels bookings through the state machine', () => {
    const h = makeHarness();
    const { service, showroom, customer, itemA } = seededShowroom(h);
    const slot = service.generateSlots(MONDAY)[0]!;
    const booking = service.bookTestDrive(showroom, customer.id, itemA.id, slot);
    assert.ok(booking.ok);

    const confirmed = service.confirmTestDrive(showroom, booking.value.id);
    assert.ok(confirmed.ok);
    assert.equal(confirmed.value.currentStatus, 'confirmed');

    const completed = service.confirmTestDrive(showroom, booking.value.id);
    assert.ok(!completed.ok); // confirmed → confirmed is not a transition
    if (!completed.ok) assert.equal(completed.error.code, 'TEST_DRIVE.ILLEGAL_TRANSITION');

    const cancelled = service.cancelTestDrive(showroom, booking.value.id);
    assert.ok(cancelled.ok);
    assert.equal(cancelled.value.currentStatus, 'cancelled');
  });
});

describe('Reservations', () => {
  it('reserves, confirms, and locks the vehicle down to sold', () => {
    const h = makeHarness();
    const { service, showroom, customer, itemA } = seededShowroom(h);

    // Cannot reserve while a test drive is already booked? (test drives don't lock stock)
    const reserved = service.reserve(showroom, customer.id, itemA.id);
    assert.ok(reserved.ok);
    assert.equal(reserved.value.currentStatus, 'active');
    assert.equal(itemA.currentStatus, 'reserved');

    // A reserved vehicle cannot be test-driven or reserved again
    const slot = service.generateSlots(MONDAY)[0]!;
    const drive = service.bookTestDrive(showroom, customer.id, itemA.id, slot);
    assert.ok(!drive.ok);
    if (!drive.ok) assert.equal(drive.error.code, 'INVENTORY.NOT_AVAILABLE');

    const again = service.reserve(showroom, customer.id, itemA.id);
    assert.ok(!again.ok);

    // Confirm the reservation → vehicle sold
    const confirmed = service.confirmReservation(showroom, reserved.value.id);
    assert.ok(confirmed.ok);
    assert.equal(confirmed.value.currentStatus, 'fulfilled');
    assert.equal(itemA.currentStatus, 'sold');

    // Cannot confirm twice
    const twice = service.confirmReservation(showroom, reserved.value.id);
    assert.ok(!twice.ok);
  });

  it('cancelling a reservation releases the vehicle', () => {
    const h = makeHarness();
    const { service, showroom, customer, itemA } = seededShowroom(h);
    const reservation = service.reserve(showroom, customer.id, itemA.id);
    assert.ok(reservation.ok);
    assert.equal(itemA.currentStatus, 'reserved');

    const cancelled = service.cancelReservation(showroom, reservation.value.id);
    assert.ok(cancelled.ok);
    assert.equal(itemA.currentStatus, 'available');
  });

  it('expires holds and releases the vehicle', () => {
    const h = makeHarness({
      ...DEFAULT_SHOWROOM_POLICY,
      reservationHoldMinutes: 60,
    });
    const { service, showroom, customer, itemA, clock } = seededShowroom(h);

    const reservation = service.reserve(showroom, customer.id, itemA.id);
    assert.ok(reservation.ok);

    clock.advance(61 * 60_000);

    const confirm = service.confirmReservation(showroom, reservation.value.id);
    assert.ok(!confirm.ok);
    if (!confirm.ok) assert.equal(confirm.error.code, 'RESERVATION.EXPIRED');

    const released = service.releaseExpiredReservations(showroom);
    assert.ok(released.ok);
    assert.equal(released.value, 1);
    assert.equal(itemA.currentStatus, 'available');
    assert.equal(reservation.value.currentStatus, 'expired');
  });
});

describe('Orders', () => {
  function finalizedConfiguration(service: ConfiguratorService) {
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

  it('requires a finalized configuration', () => {
    const h = makeHarness();
    const { service, showroom, customer } = seededShowroom(h);
    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-draft' });
    const configuration = configurator.createConfiguration(vehicle);
    configurator.selectOption(configuration, 'EXT_BLACK');

    const order = service.placeOrder(showroom, customer.id, configuration);
    assert.ok(!order.ok);
    if (!order.ok) assert.equal(order.error.code, 'ORDER.CONFIGURATION_NOT_FINALIZED');
  });

  it('places a factory order and walks it through fulfillment', () => {
    const h = makeHarness();
    const { service, showroom, customer } = seededShowroom(h);
    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-final' });
    const configuration = finalizedConfiguration(configurator);

    const order = service.placeOrder(showroom, customer.id, configuration);
    assert.ok(order.ok);
    assert.equal(order.value.currentStatus, 'confirmed');
    assert.equal(order.value.inventoryId, undefined);
    assert.equal(order.value.total.amountCents, configuration.totalPrice().amountCents);

    assert.ok(order.value.markPaid().ok);
    assert.ok(order.value.markDelivered().ok);
    assert.ok(!order.value.cancel().ok); // delivered is terminal
    assert.equal(showroom.orderById(order.value.id)?.currentStatus, 'delivered');
  });

  it('sells a stock vehicle with the order', () => {
    const h = makeHarness();
    const { service, showroom, customer, itemB } = seededShowroom(h);
    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-stock' });
    const configuration = finalizedConfiguration(configurator);

    const order = service.placeOrder(showroom, customer.id, configuration, itemB.id);
    assert.ok(order.ok);
    assert.equal(order.value.inventoryId, itemB.id);
    assert.equal(itemB.currentStatus, 'sold');

    // Selling the same vehicle again fails
    const second = service.placeOrder(showroom, customer.id, configuration, itemB.id);
    assert.ok(!second.ok);
    if (!second.ok) assert.equal(second.error.code, 'INVENTORY.NOT_AVAILABLE');
  });

  it('publishes the full event stream', () => {
    const h = makeHarness();
    const { service, showroom, customer, itemB, published } = seededShowroom(h);
    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-stream' });
    const configuration = finalizedConfiguration(configurator);

    const slot = service.generateSlots(MONDAY)[0]!;
    service.bookTestDrive(showroom, customer.id, itemB.id, slot);
    const reservation = service.reserve(showroom, customer.id, itemB.id);
    assert.ok(reservation.ok);
    service.placeOrder(showroom, customer.id, configuration);

    const types = published.map((e) => e.type);
    assert.ok(types.includes('customer.registered'));
    assert.ok(types.includes('inventory.added'));
    assert.ok(types.includes('inventory.status-changed'));
    assert.ok(types.includes('test-drive.booked'));
    assert.ok(types.includes('reservation.created'));
    assert.ok(types.includes('order.placed'));
  });
});
