import { AggregateRoot } from '../shared/entity';
import type { DomainEvent } from '../shared/entity';
import { Result, ok, fail } from '../shared/result';
import { DomainError } from '../shared/errors';

export type ReservationStatus = 'active' | 'fulfilled' | 'expired' | 'cancelled';

const RESERVATION_TRANSITIONS: Readonly<
  Record<ReservationStatus, readonly ReservationStatus[]>
> = {
  active: ['fulfilled', 'expired', 'cancelled'],
  fulfilled: [],
  expired: [],
  cancelled: [],
};

export interface ReservationStatusChanged extends DomainEvent {
  readonly type: 'reservation.status-changed';
  readonly reservationId: string;
  readonly from: ReservationStatus;
  readonly to: ReservationStatus;
}

/**
 * A time-boxed hold on an inventory vehicle for a customer. Expiry is
 * enforced against an injected clock (`isExpired` / `expireIfPast`), keeping
 * the domain testable without real time.
 */
export class Reservation extends AggregateRoot<string> {
  readonly customerId: string;
  readonly inventoryId: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  private status: ReservationStatus;

  constructor(
    id: string,
    customerId: string,
    inventoryId: string,
    createdAt: Date,
    expiresAt: Date,
    status: ReservationStatus = 'active',
    private readonly now: () => Date = () => new Date(),
  ) {
    super(id);
    if (expiresAt.getTime() <= createdAt.getTime()) {
      throw new DomainError(
        'RESERVATION.INVALID_WINDOW',
        'expiresAt must be strictly after createdAt',
      );
    }
    this.customerId = customerId;
    this.inventoryId = inventoryId;
    this.createdAt = createdAt;
    this.expiresAt = expiresAt;
    this.status = status;
  }

  get currentStatus(): ReservationStatus {
    return this.status;
  }

  isExpired(at: Date): boolean {
    return at.getTime() >= this.expiresAt.getTime();
  }

  /** Transitions active → expired when the hold window has passed. */
  expireIfPast(at: Date): Result<Reservation> {
    if (this.status !== 'active' || !this.isExpired(at)) return ok(this);
    return this.transitionTo('expired');
  }

  /** Confirms the hold: the customer buys the vehicle. */
  fulfill(): Result<Reservation> {
    if (this.status !== 'active') {
      return fail(this.illegalTransition('fulfilled'));
    }
    return this.transitionTo('fulfilled');
  }

  cancel(): Result<Reservation> {
    if (this.status !== 'active') {
      return fail(this.illegalTransition('cancelled'));
    }
    return this.transitionTo('cancelled');
  }

  private transitionTo(next: ReservationStatus): Result<Reservation> {
    if (!RESERVATION_TRANSITIONS[this.status].includes(next)) {
      return fail(this.illegalTransition(next));
    }
    const from = this.status;
    this.status = next;
    this.record({
      type: 'reservation.status-changed',
      aggregateId: this.id,
      occurredAt: this.now(),
      reservationId: this.id,
      from,
      to: next,
    });
    return ok(this);
  }

  private illegalTransition(next: ReservationStatus): DomainError {
    return new DomainError(
      'RESERVATION.ILLEGAL_TRANSITION',
      `Reservation ${this.id} cannot move from ${this.status} to ${next}`,
      { reservationId: this.id, from: this.status, to: next },
    );
  }
}
