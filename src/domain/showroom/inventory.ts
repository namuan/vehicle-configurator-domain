import { AggregateRoot } from '../shared/entity';
import type { DomainEvent } from '../shared/entity';
import { Money } from '../shared/money';
import { VIN } from '../shared/vin';
import { Result, ok, fail } from '../shared/result';
import { DomainError } from '../shared/errors';
import type { VehicleDefinition } from '../configurator/vehicle';
import type { TestDriveBooking } from './test-drive';
import type { Reservation } from './reservation';
import type { PurchaseOrder } from './purchase-order';

export type VehicleStatus = 'available' | 'reserved' | 'sold' | 'unavailable';

/** Legal status transitions; `sold` is terminal. */
export const ALLOWED_VEHICLE_TRANSITIONS: Readonly<
  Record<VehicleStatus, readonly VehicleStatus[]>
> = {
  available: ['reserved', 'sold', 'unavailable'],
  reserved: ['available', 'sold', 'unavailable'],
  sold: [],
  unavailable: ['available'],
};

export interface InventoryItemInput {
  readonly vin: VIN;
  readonly vehicle: VehicleDefinition;
  readonly isNew: boolean;
  readonly odometerMiles: number;
  readonly askingPrice: Money;
}

export interface InventoryStatusChanged extends DomainEvent {
  readonly type: 'inventory.status-changed';
  readonly inventoryId: string;
  readonly from: VehicleStatus;
  readonly to: VehicleStatus;
}

/**
 * A physical vehicle on the showroom lot. Its lifecycle (available →
 * reserved → sold) is enforced through `transitionTo`, so no caller can
 * bypass the state machine.
 */
export class InventoryItem extends AggregateRoot<string> {
  readonly vin: VIN;
  readonly vehicle: VehicleDefinition;
  readonly isNew: boolean;
  readonly odometerMiles: number;
  readonly askingPrice: Money;
  private status: VehicleStatus;

  constructor(
    id: string,
    input: InventoryItemInput,
    status: VehicleStatus = 'available',
    private readonly now: () => Date = () => new Date(),
  ) {
    super(id);
    if (input.odometerMiles < 0 || !Number.isInteger(input.odometerMiles)) {
      throw new DomainError(
        'INVENTORY.INVALID_ODOMETER',
        `Odometer must be a non-negative integer (got ${input.odometerMiles})`,
      );
    }
    if (input.isNew && input.odometerMiles !== 0) {
      throw new DomainError(
        'INVENTORY.NEW_WITH_MILEAGE',
        'A new vehicle must have 0 miles on the odometer',
      );
    }
    if (input.askingPrice.isNegative) {
      throw new DomainError('INVENTORY.NEGATIVE_PRICE', 'Asking price must not be negative');
    }
    this.vin = input.vin;
    this.vehicle = input.vehicle;
    this.isNew = input.isNew;
    this.odometerMiles = input.odometerMiles;
    this.askingPrice = input.askingPrice;
    this.status = status;
  }

  get currentStatus(): VehicleStatus {
    return this.status;
  }

  isAvailable(): boolean {
    return this.status === 'available';
  }

  transitionTo(next: VehicleStatus): Result<InventoryItem> {
    if (next === this.status) {
      return ok(this);
    }
    const allowed = ALLOWED_VEHICLE_TRANSITIONS[this.status];
    if (!allowed.includes(next)) {
      return fail(
        new DomainError(
          'INVENTORY.ILLEGAL_TRANSITION',
          `Vehicle ${this.id} (${this.vin.value}) cannot move from ${this.status} to ${next}`,
          { inventoryId: this.id, from: this.status, to: next },
        ),
      );
    }
    const from = this.status;
    this.status = next;
    this.record({
      type: 'inventory.status-changed',
      aggregateId: this.id,
      occurredAt: this.now(),
      inventoryId: this.id,
      from,
      to: next,
    });
    return ok(this);
  }
}

export interface InventoryAdded extends DomainEvent {
  readonly type: 'inventory.added';
  readonly inventoryId: string;
  readonly vin: string;
  readonly sku: string;
}

export interface InventoryRemoved extends DomainEvent {
  readonly type: 'inventory.removed';
  readonly inventoryId: string;
}

/**
 * The dealership aggregate root: owns the physical lot (inventory) and the
 * bookings that reference it (test drives, reservations, orders).
 */
export class Showroom extends AggregateRoot<string> {
  readonly name: string;
  readonly location: string;
  private readonly items = new Map<string, InventoryItem>();
  private readonly testDrives = new Map<string, TestDriveBooking>();
  private readonly reservations = new Map<string, Reservation>();
  private readonly orders = new Map<string, PurchaseOrder>();

  constructor(
    id: string,
    name: string,
    location: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    super(id);
    if (!name.trim()) {
      throw new DomainError('SHOWROOM.INVALID_NAME', 'Showroom name must not be empty');
    }
    if (!location.trim()) {
      throw new DomainError('SHOWROOM.INVALID_LOCATION', 'Showroom location must not be empty');
    }
    this.name = name;
    this.location = location;
  }

  // --- Inventory -----------------------------------------------------------

  addVehicle(item: InventoryItem): Result<InventoryItem> {
    if (this.items.has(item.id)) {
      return fail(
        new DomainError('INVENTORY.DUPLICATE_ID', `Inventory item ${item.id} already exists`),
      );
    }
    for (const existing of this.items.values()) {
      if (existing.vin.equals(item.vin)) {
        return fail(
          new DomainError(
            'INVENTORY.DUPLICATE_VIN',
            `A vehicle with VIN ${item.vin.value} is already in stock`,
            { vin: item.vin.value },
          ),
        );
      }
    }
    this.items.set(item.id, item);
    this.record({
      type: 'inventory.added',
      aggregateId: this.id,
      occurredAt: this.now(),
      inventoryId: item.id,
      vin: item.vin.value,
      sku: item.vehicle.sku,
    });
    return ok(item);
  }

  removeVehicle(itemId: string): Result<void> {
    const item = this.items.get(itemId);
    if (!item) {
      return fail(
        new DomainError('INVENTORY.NOT_FOUND', `Inventory item ${itemId} not found`, { itemId }),
      );
    }
    if (item.currentStatus === 'sold') {
      return fail(
        new DomainError('INVENTORY.SOLD', 'A sold vehicle cannot be removed from inventory', {
          itemId,
        }),
      );
    }
    this.items.delete(itemId);
    this.record({
      type: 'inventory.removed',
      aggregateId: this.id,
      occurredAt: this.now(),
      inventoryId: itemId,
    });
    return ok(undefined);
  }

  itemById(itemId: string): InventoryItem | undefined {
    return this.items.get(itemId);
  }

  itemByVin(vin: VIN): InventoryItem | undefined {
    for (const item of this.items.values()) {
      if (item.vin.equals(vin)) return item;
    }
    return undefined;
  }

  allItems(): readonly InventoryItem[] {
    return [...this.items.values()];
  }

  availableItems(): readonly InventoryItem[] {
    return this.allItems().filter((item) => item.isAvailable());
  }

  itemsByVehicle(sku: string): readonly InventoryItem[] {
    return this.allItems().filter((item) => item.vehicle.sku === sku);
  }

  // --- Test drives ---------------------------------------------------------

  addTestDrive(booking: TestDriveBooking): Result<TestDriveBooking> {
    if (this.testDrives.has(booking.id)) {
      return fail(
        new DomainError('TEST_DRIVE.DUPLICATE', `Test drive ${booking.id} already exists`),
      );
    }
    this.testDrives.set(booking.id, booking);
    this.record({
      type: 'test-drive.booked',
      aggregateId: this.id,
      occurredAt: this.now(),
      bookingId: booking.id,
      inventoryId: booking.inventoryId,
      customerId: booking.customerId,
      start: booking.slot.start.toISOString(),
      end: booking.slot.end.toISOString(),
    });
    return ok(booking);
  }

  testDriveById(bookingId: string): TestDriveBooking | undefined {
    return this.testDrives.get(bookingId);
  }

  testDrivesFor(inventoryId: string): readonly TestDriveBooking[] {
    return [...this.testDrives.values()].filter(
      (booking) => booking.inventoryId === inventoryId,
    );
  }

  // --- Reservations --------------------------------------------------------

  addReservation(reservation: Reservation): Result<Reservation> {
    if (this.reservations.has(reservation.id)) {
      return fail(
        new DomainError(
          'RESERVATION.DUPLICATE',
          `Reservation ${reservation.id} already exists`,
        ),
      );
    }
    this.reservations.set(reservation.id, reservation);
    this.record({
      type: 'reservation.created',
      aggregateId: this.id,
      occurredAt: this.now(),
      reservationId: reservation.id,
      inventoryId: reservation.inventoryId,
      customerId: reservation.customerId,
      expiresAt: reservation.expiresAt.toISOString(),
    });
    return ok(reservation);
  }

  reservationById(reservationId: string): Reservation | undefined {
    return this.reservations.get(reservationId);
  }

  activeReservations(): readonly Reservation[] {
    return [...this.reservations.values()].filter((r) => r.currentStatus === 'active');
  }

  // --- Orders --------------------------------------------------------------

  addOrder(order: PurchaseOrder): Result<PurchaseOrder> {
    if (this.orders.has(order.id)) {
      return fail(new DomainError('ORDER.DUPLICATE', `Order ${order.id} already exists`));
    }
    this.orders.set(order.id, order);
    this.record({
      type: 'order.placed',
      aggregateId: this.id,
      occurredAt: this.now(),
      orderId: order.id,
      customerId: order.customerId,
      inventoryId: order.inventoryId,
      totalCents: order.total.amountCents,
      currency: order.total.currency,
    });
    return ok(order);
  }

  orderById(orderId: string): PurchaseOrder | undefined {
    return this.orders.get(orderId);
  }

  ordersForCustomer(customerId: string): readonly PurchaseOrder[] {
    return [...this.orders.values()].filter((o) => o.customerId === customerId);
  }
}
