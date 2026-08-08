/**
 * Base building blocks for entities and aggregate roots.
 *
 * Pure domain: no persistence, no framework, no I/O. Aggregates record domain
 * events in memory; an application layer drains them and hands them to a
 * publisher (typically an outbox / bus adapter).
 */

/** Contract for every domain event: pure data, no behavior. */
export interface DomainEvent {
  readonly type: string;
  readonly aggregateId: string;
  readonly occurredAt: Date;
}

/** Entity: object with identity (id equality, not structural equality). */
export abstract class Entity<TId> {
  protected constructor(readonly id: TId) {}

  equals(other: Entity<TId>): boolean {
    return this.id === other.id;
  }
}

/**
 * Aggregate root: an entity that owns a consistency boundary and records the
 * domain events produced by state changes.
 */
export abstract class AggregateRoot<TId> extends Entity<TId> {
  private readonly pending: DomainEvent[] = [];

  /**
   * Records a domain event. Generic so event literals may carry extra
   * payload fields beyond the base contract.
   */
  protected record<E extends DomainEvent>(event: E): void {
    this.pending.push(event);
  }

  /** Returns and clears all events recorded since the last drain. */
  drainEvents(): readonly DomainEvent[] {
    const drained = this.pending.splice(0, this.pending.length);
    return drained;
  }

  hasPendingEvents(): boolean {
    return this.pending.length > 0;
  }
}

/** Pure boundary through which aggregate events leave the domain. */
export interface EventPublisher {
  publish(events: readonly DomainEvent[]): void;
}

export const noopPublisher: EventPublisher = {
  publish: () => undefined,
};
