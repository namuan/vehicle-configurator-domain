import type { ConfigurationSnapshot } from '../configurator/configuration';
import type { DomainEvent } from '../shared/entity';
import { AggregateRoot } from '../shared/entity';
import { DomainError } from '../shared/errors';
import type { Money } from '../shared/money';
import { fail, ok, type Result } from '../shared/result';

export type OrderStatus = 'confirmed' | 'paid' | 'delivered' | 'cancelled';

const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  confirmed: ['paid', 'cancelled'],
  paid: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export interface OrderStatusChanged extends DomainEvent {
  readonly type: 'order.status-changed';
  readonly orderId: string;
  readonly from: OrderStatus;
  readonly to: OrderStatus;
}

/**
 * A sales order binding a customer to a finalized configuration and (for
 * stock sales) a physical inventory vehicle. `inventoryId` is absent for
 * factory (build-to-order) sales.
 */
export class PurchaseOrder extends AggregateRoot<string> {
  readonly customerId: string;
  readonly configuration: ConfigurationSnapshot;
  readonly inventoryId?: string;
  readonly total: Money;
  readonly createdAt: Date;
  private status: OrderStatus;

  constructor(
    id: string,
    customerId: string,
    configuration: ConfigurationSnapshot,
    inventoryId: string | undefined,
    total: Money,
    createdAt: Date,
    status: OrderStatus = 'confirmed',
    private readonly now: () => Date = () => new Date(),
  ) {
    super(id);
    if (!total.equals(configuration.total)) {
      throw new DomainError(
        'ORDER.PRICE_MISMATCH',
        'Order total must equal the configuration total',
        {
          orderId: id,
          orderTotalCents: total.amountCents,
          configTotalCents: configuration.total.amountCents,
        },
      );
    }
    if (inventoryId !== undefined && inventoryId.length === 0) {
      throw new DomainError('ORDER.INVALID_INVENTORY_ID', 'inventoryId must not be empty');
    }
    this.customerId = customerId;
    this.configuration = configuration;
    this.inventoryId = inventoryId;
    this.total = total;
    this.createdAt = createdAt;
    this.status = status;
  }

  get currentStatus(): OrderStatus {
    return this.status;
  }

  markPaid(): Result<PurchaseOrder> {
    return this.transitionTo('paid');
  }

  markDelivered(): Result<PurchaseOrder> {
    return this.transitionTo('delivered');
  }

  cancel(): Result<PurchaseOrder> {
    return this.transitionTo('cancelled');
  }

  private transitionTo(next: OrderStatus): Result<PurchaseOrder> {
    if (!ORDER_TRANSITIONS[this.status].includes(next)) {
      return fail(
        new DomainError(
          'ORDER.ILLEGAL_TRANSITION',
          `Order ${this.id} cannot move from ${this.status} to ${next}`,
          { orderId: this.id, from: this.status, to: next },
        ),
      );
    }
    const from = this.status;
    this.status = next;
    this.record({
      type: 'order.status-changed',
      aggregateId: this.id,
      occurredAt: this.now(),
      orderId: this.id,
      from,
      to: next,
    });
    return ok(this);
  }
}
