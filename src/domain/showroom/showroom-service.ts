import type { Configuration } from '../configurator/configuration';
import type { VehicleDefinition } from '../configurator/vehicle';
import type { AggregateRoot, DomainEvent, EventPublisher } from '../shared/entity';
import { noopPublisher } from '../shared/entity';
import { DomainError } from '../shared/errors';
import type { Money } from '../shared/money';
import { fail, ok, type Result } from '../shared/result';
import { isoWeekday, parseTimeOfDay, startOfLocalDay, TimeSlot } from '../shared/time-slot';
import { VIN } from '../shared/vin';
import type { CartSubmission } from './cart';
import { Cart } from './cart';
import { Customer } from './customer';
import type { VehicleStatus } from './inventory';
import { InventoryItem, Showroom } from './inventory';
import { PurchaseOrder } from './purchase-order';
import { Reservation } from './reservation';
import { TestDriveBooking } from './test-drive';

/** Published when a customer is registered with the showroom. */
export interface CustomerRegistered extends DomainEvent {
  readonly type: 'customer.registered';
  readonly customerId: string;
  readonly email: string;
}

export interface TestDrivePolicy {
  readonly slotMinutes: number;
  readonly gapMinutes: number;
  /** Opening time in "HH:MM" (local), e.g. "09:00". */
  readonly openingFrom: string;
  /** Closing time in "HH:MM" (local), e.g. "18:00". */
  readonly openingTo: string;
  /** Days open, ISO weekday 1 = Monday … 7 = Sunday. */
  readonly daysOfWeek: readonly number[];
}

export interface ShowroomPolicy {
  readonly testDrive: TestDrivePolicy;
  /** How long a reservation holds a vehicle, in minutes. */
  readonly reservationHoldMinutes: number;
}

export const DEFAULT_SHOWROOM_POLICY: ShowroomPolicy = {
  testDrive: {
    slotMinutes: 30,
    gapMinutes: 15,
    openingFrom: '09:00',
    openingTo: '18:00',
    daysOfWeek: [1, 2, 3, 4, 5],
  },
  reservationHoldMinutes: 3 * 24 * 60,
};

export interface ShowroomServiceDeps {
  readonly idFactory?: () => string;
  readonly now?: () => Date;
  readonly policy?: ShowroomPolicy;
  readonly publisher?: EventPublisher;
}

const defaultIdFactory = (): string => {
  const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
};

export interface AddStockInput {
  readonly vin: VIN;
  readonly vehicle: VehicleDefinition;
  readonly isNew: boolean;
  readonly odometerMiles: number;
  readonly askingPrice: Money;
}

/**
 * Application service for the showroom: use-case orchestration over the
 * `Showroom` aggregate. All business rules that cross aggregate boundaries
 * (slot policy, reservation expiry, stock allocation) live here; rules
 * internal to one aggregate live on that aggregate.
 */
export class ShowroomService {
  /** In-memory customer registry — swap for a repository in a real app. */
  private readonly customers = new Map<string, Customer>();
  private readonly customersByEmail = new Map<string, Customer>();

  constructor(private readonly deps: ShowroomServiceDeps = {}) {}

  private get now(): () => Date {
    return this.deps.now ?? (() => new Date());
  }

  private get policy(): ShowroomPolicy {
    return this.deps.policy ?? DEFAULT_SHOWROOM_POLICY;
  }

  private get publisher(): EventPublisher {
    return this.deps.publisher ?? noopPublisher;
  }

  private newId(): string {
    return (this.deps.idFactory ?? defaultIdFactory)();
  }

  // --- Showroom & customers -------------------------------------------------

  createShowroom(name: string, location: string): Showroom {
    return new Showroom(this.newId(), name, location, this.now);
  }

  /** Registers a customer; returns the existing record for a known email. */
  registerCustomer(name: string, email: string, phone?: string): Customer {
    const normalized = email.trim().toLowerCase();
    const existing = this.customersByEmail.get(normalized);
    if (existing) return existing;
    const customer = Customer.create(this.newId(), name, email, phone);
    this.customers.set(customer.id, customer);
    this.customersByEmail.set(normalized, customer);
    const event: CustomerRegistered = {
      type: 'customer.registered',
      aggregateId: customer.id,
      occurredAt: this.now(),
      customerId: customer.id,
      email: customer.email,
    };
    this.publisher.publish([event]);
    return customer;
  }

  customerById(customerId: string): Customer | undefined {
    return this.customers.get(customerId);
  }

  private requireCustomer(customerId: string): Result<Customer> {
    const customer = this.customers.get(customerId);
    if (!customer) {
      return fail(
        new DomainError('CUSTOMER.NOT_FOUND', `Customer ${customerId} is not registered`, {
          customerId,
        }),
      );
    }
    return ok(customer);
  }

  // --- Cart and dealer enquiries -------------------------------------------

  createCart(): Cart {
    return new Cart(this.newId(), this.now);
  }

  addToCart(cart: Cart, configuration: Configuration): Result<Cart> {
    const result = cart.addConfiguration(configuration);
    this.publish(cart);
    return result;
  }

  selectDealer(cart: Cart, showroom: Showroom): Result<Cart> {
    const result = cart.selectDealer(showroom.id);
    this.publish(cart);
    return result;
  }

  /**
   * Submits the complete cart and registered customer contact to its selected
   * dealer. This is an enquiry, not a purchase order or stock allocation.
   */
  submitCart(cart: Cart, showroom: Showroom, customerId: string): Result<CartSubmission> {
    const customerCheck = this.requireCustomer(customerId);
    if (!customerCheck.ok) return customerCheck;
    if (cart.selectedDealerId !== showroom.id) {
      return fail(
        new DomainError('CART.DEALER_MISMATCH', 'Cart must be submitted to its selected dealer', {
          selectedDealerId: cart.selectedDealerId,
          dealerId: showroom.id,
        }),
      );
    }
    const result = cart.submit(customerCheck.value);
    this.publish(cart);
    return result;
  }

  // --- Stock ----------------------------------------------------------------

  addStock(showroom: Showroom, input: AddStockInput): Result<InventoryItem> {
    const item = new InventoryItem(this.newId(), input, 'available', this.now);
    const result = showroom.addVehicle(item);
    this.publish(showroom, item);
    return result;
  }

  removeStock(showroom: Showroom, itemId: string): Result<void> {
    const result = showroom.removeVehicle(itemId);
    this.publish(showroom);
    return result;
  }

  findStock(showroom: Showroom, rawVin: string): Result<InventoryItem> {
    const vinResult = VIN.create(rawVin);
    if (!vinResult.ok) {
      return fail(new DomainError('VIN.INVALID', vinResult.error.message, { rawVin }));
    }
    const item = showroom.itemByVin(vinResult.value);
    if (!item) {
      return fail(
        new DomainError(
          'INVENTORY.NOT_FOUND',
          `No vehicle with VIN ${vinResult.value.value} in stock`,
          { vin: vinResult.value.value },
        ),
      );
    }
    return ok(item);
  }

  // --- Test drives ----------------------------------------------------------

  /** Generates the bookable slots for a given local date under the policy. */
  generateSlots(date: Date): readonly TimeSlot[] {
    const p = this.policy.testDrive;
    if (!p.daysOfWeek.includes(isoWeekday(date))) return [];

    const dayStart = startOfLocalDay(date);
    const opening = parseTimeOfDay(p.openingFrom);
    const closing = parseTimeOfDay(p.openingTo);
    const slots: TimeSlot[] = [];
    let cursor = opening;
    while (cursor + p.slotMinutes <= closing) {
      const start = new Date(dayStart.getTime() + cursor * 60_000);
      const end = new Date(dayStart.getTime() + (cursor + p.slotMinutes) * 60_000);
      slots.push(new TimeSlot(start, end));
      cursor += p.slotMinutes + p.gapMinutes;
    }
    return slots;
  }

  bookTestDrive(
    showroom: Showroom,
    customerId: string,
    inventoryId: string,
    slot: TimeSlot,
  ): Result<TestDriveBooking> {
    const customerCheck = this.requireCustomer(customerId);
    if (!customerCheck.ok) return customerCheck;

    const item = showroom.itemById(inventoryId);
    if (!item) {
      return fail(
        new DomainError('INVENTORY.NOT_FOUND', `Inventory item ${inventoryId} not found`, {
          inventoryId,
        }),
      );
    }
    if (!item.isAvailable()) {
      return fail(
        new DomainError(
          'INVENTORY.NOT_AVAILABLE',
          `Vehicle ${item.vin.value} is ${item.currentStatus} and cannot be test-driven`,
          { inventoryId, status: item.currentStatus },
        ),
      );
    }

    const now = this.now();
    if (slot.start.getTime() <= now.getTime()) {
      return fail(new DomainError('TEST_DRIVE.PAST', 'Cannot book a test drive in the past'));
    }

    const p = this.policy.testDrive;
    if (!p.daysOfWeek.includes(isoWeekday(slot.start))) {
      return fail(new DomainError('TEST_DRIVE.CLOSED', 'The showroom is closed on that day'));
    }
    if (slot.durationMinutes !== p.slotMinutes) {
      return fail(
        new DomainError(
          'TEST_DRIVE.SLOT_DURATION',
          `Test drives last ${p.slotMinutes} minutes (got ${slot.durationMinutes})`,
        ),
      );
    }
    const aligned = this.generateSlots(slot.start).some((candidate) => candidate.equals(slot));
    if (!aligned) {
      return fail(
        new DomainError(
          'TEST_DRIVE.SLOT_ALIGNMENT',
          `Slot must align with the ${p.slotMinutes}-minute grid starting at ${p.openingFrom}`,
        ),
      );
    }
    const overlap = showroom
      .testDrivesFor(inventoryId)
      .find(
        (booking) =>
          booking.currentStatus !== 'cancelled' &&
          booking.currentStatus !== 'completed' &&
          booking.slot.overlaps(slot),
      );
    if (overlap) {
      return fail(
        new DomainError(
          'TEST_DRIVE.OVERLAP',
          `Vehicle ${item.vin.value} is already booked ${overlap.slot.start.toISOString()}`,
          { conflictingBookingId: overlap.id },
        ),
      );
    }

    const booking = new TestDriveBooking(
      this.newId(),
      customerId,
      inventoryId,
      slot,
      'requested',
      this.now,
    );
    const added = showroom.addTestDrive(booking);
    this.publish(showroom, booking);
    return added;
  }

  confirmTestDrive(showroom: Showroom, bookingId: string): Result<TestDriveBooking> {
    const booking = showroom.testDriveById(bookingId);
    if (!booking) {
      return fail(new DomainError('TEST_DRIVE.NOT_FOUND', `Test drive ${bookingId} not found`));
    }
    const result = booking.confirm();
    this.publish(showroom, booking);
    return result;
  }

  cancelTestDrive(showroom: Showroom, bookingId: string): Result<TestDriveBooking> {
    const booking = showroom.testDriveById(bookingId);
    if (!booking) {
      return fail(new DomainError('TEST_DRIVE.NOT_FOUND', `Test drive ${bookingId} not found`));
    }
    const result = booking.cancel();
    this.publish(showroom, booking);
    return result;
  }

  // --- Reservations ---------------------------------------------------------

  reserve(showroom: Showroom, customerId: string, inventoryId: string): Result<Reservation> {
    const customerCheck = this.requireCustomer(customerId);
    if (!customerCheck.ok) return customerCheck;

    const item = showroom.itemById(inventoryId);
    if (!item) {
      return fail(
        new DomainError('INVENTORY.NOT_FOUND', `Inventory item ${inventoryId} not found`, {
          inventoryId,
        }),
      );
    }
    if (!item.isAvailable()) {
      return fail(
        new DomainError(
          'INVENTORY.NOT_AVAILABLE',
          `Vehicle ${item.vin.value} is ${item.currentStatus} and cannot be reserved`,
          { inventoryId, status: item.currentStatus },
        ),
      );
    }

    const now = this.now();
    const holdMs = this.policy.reservationHoldMinutes * 60_000;
    const reservation = new Reservation(
      this.newId(),
      customerId,
      inventoryId,
      now,
      new Date(now.getTime() + holdMs),
      'active',
      this.now,
    );

    void item.transitionTo('reserved'); // always legal: availability checked above
    const added = showroom.addReservation(reservation);
    this.publish(showroom, item, reservation);
    return added;
  }

  confirmReservation(showroom: Showroom, reservationId: string): Result<Reservation> {
    const reservation = showroom.reservationById(reservationId);
    if (!reservation) {
      return fail(
        new DomainError('RESERVATION.NOT_FOUND', `Reservation ${reservationId} not found`),
      );
    }
    if (reservation.currentStatus !== 'active') {
      return fail(
        new DomainError(
          'RESERVATION.ILLEGAL_TRANSITION',
          `Reservation ${reservationId} is ${reservation.currentStatus}, not active`,
        ),
      );
    }
    if (reservation.isExpired(this.now())) {
      return fail(
        new DomainError(
          'RESERVATION.EXPIRED',
          `Reservation ${reservationId} expired at ${reservation.expiresAt.toISOString()}`,
          { reservationId, expiresAt: reservation.expiresAt.toISOString() },
        ),
      );
    }

    const item = showroom.itemById(reservation.inventoryId);
    if (!item) {
      return fail(
        new DomainError(
          'INVENTORY.NOT_FOUND',
          `Inventory item ${reservation.inventoryId} not found`,
        ),
      );
    }
    const sold = item.transitionTo('sold');
    if (!sold.ok) return sold;
    const fulfilled = reservation.fulfill();
    this.publish(showroom, item, reservation);
    return fulfilled;
  }

  cancelReservation(showroom: Showroom, reservationId: string): Result<Reservation> {
    const reservation = showroom.reservationById(reservationId);
    if (!reservation) {
      return fail(
        new DomainError('RESERVATION.NOT_FOUND', `Reservation ${reservationId} not found`),
      );
    }
    const cancelled = reservation.cancel();
    if (!cancelled.ok) return cancelled;

    const item = showroom.itemById(reservation.inventoryId);
    if (item && item.currentStatus === 'reserved') {
      void item.transitionTo('available'); // always legal: status checked above
    }
    this.publish(showroom, item, reservation);
    return cancelled;
  }

  /** Releases holds that have outlived their window; returns the count freed. */
  releaseExpiredReservations(showroom: Showroom, at?: Date): Result<number> {
    const instant = at ?? this.now();
    let released = 0;
    for (const reservation of [...showroom.activeReservations()]) {
      reservation.expireIfPast(instant);
      if (reservation.currentStatus === 'expired') {
        released += 1;
        const item = showroom.itemById(reservation.inventoryId);
        if (item && item.currentStatus === 'reserved') {
          void item.transitionTo('available'); // always legal: status checked above
        }
      }
    }
    this.publish(showroom);
    return ok(released);
  }

  // --- Orders ---------------------------------------------------------------

  /**
   * Places an order for a finalized configuration. With `inventoryId` the
   * stock vehicle is sold; without it the order is factory (build-to-order).
   */
  placeOrder(
    showroom: Showroom,
    customerId: string,
    configuration: Configuration,
    inventoryId?: string,
  ): Result<PurchaseOrder> {
    const customerCheck = this.requireCustomer(customerId);
    if (!customerCheck.ok) return customerCheck;

    if (!configuration.isFinalized) {
      return fail(
        new DomainError(
          'ORDER.CONFIGURATION_NOT_FINALIZED',
          'Configuration must be finalized before an order can be placed',
          { configurationId: configuration.id },
        ),
      );
    }

    let item: InventoryItem | undefined;
    if (inventoryId !== undefined) {
      item = showroom.itemById(inventoryId);
      if (!item) {
        return fail(
          new DomainError('INVENTORY.NOT_FOUND', `Inventory item ${inventoryId} not found`, {
            inventoryId,
          }),
        );
      }
      const status: VehicleStatus = item.currentStatus;
      if (status !== 'available' && status !== 'reserved') {
        return fail(
          new DomainError(
            'INVENTORY.NOT_AVAILABLE',
            `Vehicle ${item.vin.value} is ${status} and cannot be sold`,
            { inventoryId, status },
          ),
        );
      }
      void item.transitionTo('sold'); // always legal: status checked above
    }

    const snapshot = configuration.toSnapshot();
    const order = new PurchaseOrder(
      this.newId(),
      customerId,
      snapshot,
      inventoryId,
      snapshot.total,
      this.now(),
      'confirmed',
      this.now,
    );
    const added = showroom.addOrder(order);
    this.publish(showroom, item, order);
    return added;
  }

  // --- Events ---------------------------------------------------------------

  private publish(...roots: ReadonlyArray<AggregateRoot<string> | undefined>): void {
    const events: DomainEvent[] = [];
    for (const root of roots) {
      if (root) events.push(...root.drainEvents());
    }
    if (events.length > 0) this.publisher.publish(events);
  }
}
