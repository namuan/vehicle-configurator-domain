import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InventoryItemInput } from '../src';
import {
  Customer,
  InventoryItem,
  Money,
  PurchaseOrder,
  Reservation,
  Showroom,
  TestDriveBooking,
  TimeSlot,
  VIN,
} from '../src';
import { buildAuroraSedan, vinWithCheckDigit } from './fixtures';

const vehicle = buildAuroraSedan();
describe('InventoryItem construction and transitions', () => {
  function item(overrides: Partial<InventoryItemInput> = {}) {
    return new InventoryItem('inv-edge', {
      vin: VIN.parse('1M8GDM9AXKP042788'),
      vehicle,
      isNew: true,
      odometerMiles: 0,
      askingPrice: Money.of(48_200),
      ...overrides,
    });
  }

  it('rejects invalid odometer readings', () => {
    assert.throws(() => item({ odometerMiles: -1 }), /INVENTORY\.INVALID_ODOMETER/);
    assert.throws(() => item({ odometerMiles: 1.5 }), /INVENTORY\.INVALID_ODOMETER/);
  });

  it('rejects new vehicles with mileage and negative prices', () => {
    assert.throws(() => item({ isNew: true, odometerMiles: 100 }), /INVENTORY\.NEW_WITH_MILEAGE/);
    assert.throws(() => item({ askingPrice: Money.of(-1) }), /INVENTORY\.NEGATIVE_PRICE/);
  });

  it('allows unavailable transitions in both directions', () => {
    const car = item();
    assert.equal(car.currentStatus, 'available');
    assert.equal(car.isAvailable(), true);

    assert.ok(car.transitionTo('unavailable').ok);
    assert.equal(car.isAvailable(), false);
    assert.ok(car.transitionTo('available').ok);
    assert.ok(car.transitionTo('reserved').ok);
    assert.ok(car.transitionTo('unavailable').ok);
    assert.ok(car.transitionTo('available').ok);
  });

  it('transitionTo the same status is a no-op with no event', () => {
    const car = item();
    const result = car.transitionTo('available');
    assert.ok(result.ok);
    assert.equal(car.drainEvents().length, 0);
  });
});

describe('Showroom aggregate edges', () => {
  function emptyShowroom() {
    return new Showroom('showroom-edge', 'Aurora Downtown', '1 Market Street');
  }

  it('rejects empty name and location', () => {
    assert.throws(() => new Showroom('s', '  ', 'x'), /SHOWROOM\.INVALID_NAME/);
    assert.throws(() => new Showroom('s', 'x', '  '), /SHOWROOM\.INVALID_LOCATION/);
  });

  it('rejects duplicate inventory ids and removes stock', () => {
    const showroom = emptyShowroom();
    const car = new InventoryItem('dup-id', {
      vin: VIN.parse('1M8GDM9AXKP042788'),
      vehicle,
      isNew: true,
      odometerMiles: 0,
      askingPrice: Money.of(1),
    });
    assert.ok(showroom.addVehicle(car).ok);

    const second = new InventoryItem('dup-id', {
      vin: vinWithCheckDigit('5YJ3E1EA', 'K7654321'),
      vehicle,
      isNew: true,
      odometerMiles: 0,
      askingPrice: Money.of(1),
    });
    const dup = showroom.addVehicle(second);
    assert.ok(!dup.ok);
    if (!dup.ok) assert.equal(dup.error.code, 'INVENTORY.DUPLICATE_ID');

    const removed = showroom.removeVehicle('dup-id');
    assert.ok(removed.ok);
    assert.equal(showroom.itemById('dup-id'), undefined);

    const missing = showroom.removeVehicle('ghost');
    assert.ok(!missing.ok);
    if (!missing.ok) assert.equal(missing.error.code, 'INVENTORY.NOT_FOUND');
  });

  it('queries inventory by vin, status, and sku', () => {
    const showroom = emptyShowroom();
    const car = new InventoryItem('q1', {
      vin: VIN.parse('1M8GDM9AXKP042788'),
      vehicle,
      isNew: true,
      odometerMiles: 0,
      askingPrice: Money.of(1),
    });
    showroom.addVehicle(car);

    assert.equal(showroom.itemByVin(VIN.parse('1M8GDM9AXKP042788'))?.id, 'q1');
    assert.equal(showroom.itemByVin(vinWithCheckDigit('5YJ3E1EA', 'K7654321')), undefined);
    assert.equal(showroom.allItems().length, 1);
    assert.equal(showroom.availableItems().length, 1);
    assert.equal(showroom.itemsByVehicle('AUR-SEDAN-LR-2025').length, 1);
    assert.equal(showroom.itemsByVehicle('GHOST-SKU').length, 0);
  });

  it('rejects duplicate bookings, reservations and orders', () => {
    const showroom = emptyShowroom();
    const slot = new TimeSlot(new Date('2025-01-06T09:00:00'), new Date('2025-01-06T09:30:00'));

    const drive = new TestDriveBooking('b1', 'c1', 'i1', slot);
    assert.ok(showroom.addTestDrive(drive).ok);
    const dupDrive = showroom.addTestDrive(new TestDriveBooking('b1', 'c2', 'i2', slot));
    assert.ok(!dupDrive.ok);
    if (!dupDrive.ok) assert.equal(dupDrive.error.code, 'TEST_DRIVE.DUPLICATE');
    assert.equal(showroom.testDriveById('b1')?.customerId, 'c1');
    assert.deepEqual(
      showroom.testDrivesFor('i1').map((b) => b.id),
      ['b1'],
    );

    const hold = new Reservation(
      'r1',
      'c1',
      'i1',
      new Date('2025-01-06T08:00:00'),
      new Date('2025-01-07T08:00:00'),
    );
    assert.ok(showroom.addReservation(hold).ok);
    const dupHold = showroom.addReservation(
      new Reservation(
        'r1',
        'c2',
        'i2',
        new Date('2025-01-06T08:00:00'),
        new Date('2025-01-07T08:00:00'),
      ),
    );
    assert.ok(!dupHold.ok);
    if (!dupHold.ok) assert.equal(dupHold.error.code, 'RESERVATION.DUPLICATE');
    assert.equal(showroom.reservationById('r1')?.inventoryId, 'i1');
    assert.equal(showroom.activeReservations().length, 1);

    const snapshot = {
      configurationId: 'cfg-x',
      vehicleSku: 'AUR-SEDAN-LR-2025',
      optionCodes: ['EXT_BLACK'],
      basePrice: Money.of(45_000),
      deliveryCharge: Money.cents(0),
      optionsTotal: Money.cents(0),
      total: Money.of(45_000),
    };
    const order = new PurchaseOrder(
      'o1',
      'c1',
      snapshot,
      undefined,
      snapshot.total,
      new Date('2025-01-06T08:00:00'),
    );
    assert.ok(showroom.addOrder(order).ok);
    const dupOrder = showroom.addOrder(
      new PurchaseOrder(
        'o1',
        'c2',
        snapshot,
        undefined,
        snapshot.total,
        new Date('2025-01-06T08:00:00'),
      ),
    );
    assert.ok(!dupOrder.ok);
    if (!dupOrder.ok) assert.equal(dupOrder.error.code, 'ORDER.DUPLICATE');
    assert.equal(showroom.orderById('o1')?.customerId, 'c1');
    assert.deepEqual(
      showroom.ordersForCustomer('c1').map((o) => o.id),
      ['o1'],
    );
    assert.deepEqual(
      showroom.ordersForCustomer('ghost').map((o) => o.id),
      [],
    );
  });
});

describe('Customer validation', () => {
  it('rejects invalid customers', () => {
    assert.throws(() => Customer.create('c', '   ', 'a@b.com'), /CUSTOMER\.INVALID_NAME/);
    assert.throws(() => Customer.create('c', 'Ada', 'not-an-email'), /CUSTOMER\.INVALID_EMAIL/);
    assert.throws(() => Customer.create('c', 'Ada', 'a@b.com', '   '), /CUSTOMER\.INVALID_PHONE/);
  });

  it('trims name, email and phone', () => {
    const customer = Customer.create('c', '  Ada  ', ' A@B.COM ', ' 555-1234 ');
    assert.equal(customer.name, 'Ada');
    assert.equal(customer.email, 'A@B.COM');
    assert.equal(customer.phone, '555-1234');
  });
});

describe('TestDriveBooking state machine edges', () => {
  it('completes from confirmed and rejects completion from requested', () => {
    const slot = new TimeSlot(new Date('2025-01-06T09:00:00'), new Date('2025-01-06T09:30:00'));

    const direct = new TestDriveBooking('b-direct', 'c1', 'i1', slot, 'confirmed');
    assert.ok(direct.complete().ok);
    assert.equal(direct.currentStatus, 'completed');

    const fresh = new TestDriveBooking('b-fresh', 'c1', 'i1', slot);
    assert.equal(fresh.currentStatus, 'requested');
    const completed = fresh.complete();
    assert.ok(!completed.ok);
    if (!completed.ok) assert.equal(completed.error.code, 'TEST_DRIVE.ILLEGAL_TRANSITION');

    assert.ok(fresh.cancel().ok);
    assert.equal(fresh.currentStatus, 'cancelled');
  });
});

describe('Reservation state machine edges', () => {
  it('rejects an inverted hold window', () => {
    assert.throws(
      () =>
        new Reservation(
          'r',
          'c1',
          'i1',
          new Date('2025-01-07T08:00:00'),
          new Date('2025-01-06T08:00:00'),
        ),
      /RESERVATION\.INVALID_WINDOW/,
    );
  });

  it('isExpired and expireIfPast respect the injected clock', () => {
    const createdAt = new Date('2025-01-06T08:00:00');
    const hold = new Reservation('r', 'c1', 'i1', createdAt, new Date('2025-01-07T08:00:00'));
    assert.equal(hold.isExpired(new Date('2025-01-06T09:00:00')), false);
    assert.equal(hold.isExpired(new Date('2025-01-07T08:00:00')), true);

    assert.ok(hold.expireIfPast(new Date('2025-01-06T09:00:00')).ok);
    assert.equal(hold.currentStatus, 'active');
    assert.ok(hold.expireIfPast(new Date('2025-01-08T08:00:00')).ok);
    assert.equal(hold.currentStatus, 'expired');
  });

  it('rejects fulfill and cancel from non-active states', () => {
    const hold = new Reservation(
      'r',
      'c1',
      'i1',
      new Date('2025-01-06T08:00:00'),
      new Date('2025-01-07T08:00:00'),
    );
    assert.ok(hold.cancel().ok);

    const fulfill = hold.fulfill();
    assert.ok(!fulfill.ok);
    if (!fulfill.ok) assert.equal(fulfill.error.code, 'RESERVATION.ILLEGAL_TRANSITION');

    const again = hold.cancel();
    assert.ok(!again.ok);
    if (!again.ok) assert.equal(again.error.code, 'RESERVATION.ILLEGAL_TRANSITION');

    // expireIfPast on a non-active hold is a no-op
    assert.ok(hold.expireIfPast(new Date('2025-01-08T08:00:00')).ok);
    assert.equal(hold.currentStatus, 'cancelled');
  });
});

describe('PurchaseOrder state machine edges', () => {
  const snapshot = {
    configurationId: 'cfg-edge',
    vehicleSku: 'AUR-SEDAN-LR-2025',
    optionCodes: ['EXT_BLACK'],
    basePrice: Money.of(45_000),
    deliveryCharge: Money.cents(0),
    optionsTotal: Money.cents(0),
    total: Money.of(45_000),
  };

  it('rejects price mismatches and empty inventory ids', () => {
    assert.throws(
      () => new PurchaseOrder('o', 'c1', snapshot, undefined, Money.of(1), new Date()),
      /ORDER\.PRICE_MISMATCH/,
    );
    assert.throws(
      () => new PurchaseOrder('o', 'c1', snapshot, '', snapshot.total, new Date()),
      /ORDER\.INVALID_INVENTORY_ID/,
    );
  });

  it('cancels from confirmed and paid', () => {
    const order = new PurchaseOrder('o', 'c1', snapshot, undefined, snapshot.total, new Date());
    assert.ok(order.cancel().ok);
    assert.equal(order.currentStatus, 'cancelled');

    const paid = new PurchaseOrder('o2', 'c1', snapshot, undefined, snapshot.total, new Date());
    assert.ok(paid.markPaid().ok);
    assert.ok(paid.cancel().ok);

    const delivered = new PurchaseOrder(
      'o3',
      'c1',
      snapshot,
      undefined,
      snapshot.total,
      new Date(),
    );
    assert.ok(delivered.markPaid().ok);
    assert.ok(delivered.markDelivered().ok);
    assert.ok(!delivered.markDelivered().ok); // delivered is terminal
  });
});
