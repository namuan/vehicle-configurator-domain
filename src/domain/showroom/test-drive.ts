import type { DomainEvent } from '../shared/entity';
import { AggregateRoot } from '../shared/entity';
import { DomainError } from '../shared/errors';
import { fail, ok, type Result } from '../shared/result';
import type { TimeSlot } from '../shared/time-slot';

export type TestDriveStatus = 'requested' | 'confirmed' | 'cancelled' | 'completed';

const TEST_DRIVE_TRANSITIONS: Readonly<Record<TestDriveStatus, readonly TestDriveStatus[]>> = {
  requested: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  cancelled: [],
  completed: [],
};

export interface TestDriveStatusChanged extends DomainEvent {
  readonly type: 'test-drive.status-changed';
  readonly bookingId: string;
  readonly from: TestDriveStatus;
  readonly to: TestDriveStatus;
}

/** A test-drive appointment for one customer on one inventory vehicle. */
export class TestDriveBooking extends AggregateRoot<string> {
  readonly customerId: string;
  readonly inventoryId: string;
  readonly slot: TimeSlot;
  private status: TestDriveStatus;

  constructor(
    id: string,
    customerId: string,
    inventoryId: string,
    slot: TimeSlot,
    status: TestDriveStatus = 'requested',
    private readonly now: () => Date = () => new Date(),
  ) {
    super(id);
    this.customerId = customerId;
    this.inventoryId = inventoryId;
    this.slot = slot;
    this.status = status;
  }

  get currentStatus(): TestDriveStatus {
    return this.status;
  }

  confirm(): Result<TestDriveBooking> {
    return this.transitionTo('confirmed');
  }

  cancel(): Result<TestDriveBooking> {
    return this.transitionTo('cancelled');
  }

  complete(): Result<TestDriveBooking> {
    return this.transitionTo('completed');
  }

  private transitionTo(next: TestDriveStatus): Result<TestDriveBooking> {
    if (!TEST_DRIVE_TRANSITIONS[this.status].includes(next)) {
      return fail(
        new DomainError(
          'TEST_DRIVE.ILLEGAL_TRANSITION',
          `Test drive ${this.id} cannot move from ${this.status} to ${next}`,
          { bookingId: this.id, from: this.status, to: next },
        ),
      );
    }
    const from = this.status;
    this.status = next;
    this.record({
      type: 'test-drive.status-changed',
      aggregateId: this.id,
      occurredAt: this.now(),
      bookingId: this.id,
      from,
      to: next,
    });
    return ok(this);
  }
}
