import type { Configuration, ConfigurationSnapshot } from '../configurator/configuration';
import type { Customer } from '../shared/customer';
import type { DomainEvent } from '../shared/entity';
import { AggregateRoot } from '../shared/entity';
import { DomainError } from '../shared/errors';
import type { Money } from '../shared/money';
import { fail, ok, type Result } from '../shared/result';

export type CartStatus = 'active' | 'submitted';

export interface CartLine {
  readonly configuration: ConfigurationSnapshot;
}

export interface CartCustomer {
  readonly customerId: string;
  readonly name: string;
  readonly email: string;
  readonly phone?: string;
}

/** Immutable payload handed to the selected dealer when checkout completes. */
export interface CartSubmission {
  readonly cartId: string;
  readonly dealerId: string;
  readonly customer: CartCustomer;
  readonly lines: readonly CartLine[];
  readonly total: Money;
  readonly submittedAt: Date;
}

export interface CartLineAdded extends DomainEvent {
  readonly type: 'cart.line-added';
  readonly configurationId: string;
}

export interface CartDealerSelected extends DomainEvent {
  readonly type: 'cart.dealer-selected';
  readonly dealerId: string;
}

export interface CartSubmitted extends DomainEvent {
  readonly type: 'cart.submitted';
  readonly submission: CartSubmission;
}

/**
 * A customer-facing collection of finalized vehicle configurations. A cart is
 * deliberately not a purchase order: submitting it sends an enquiry to one
 * dealer, while each eventual vehicle sale may have its own fulfilment path.
 */
export class Cart extends AggregateRoot<string> {
  private readonly cartLines: CartLine[] = [];
  private dealerId?: string;
  private status: CartStatus = 'active';

  constructor(
    id: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    super(id);
  }

  get currentStatus(): CartStatus {
    return this.status;
  }

  get selectedDealerId(): string | undefined {
    return this.dealerId;
  }

  lines(): readonly CartLine[] {
    return [...this.cartLines];
  }

  total(): Money | undefined {
    const first = this.cartLines[0];
    if (!first) return undefined;
    return first.configuration.total.sum(
      this.cartLines.slice(1).map((line) => line.configuration.total),
    );
  }

  addConfiguration(configuration: Configuration): Result<Cart> {
    if (this.status === 'submitted') return fail(this.submittedError());
    if (!configuration.isFinalized) {
      return fail(
        new DomainError(
          'CART.CONFIGURATION_NOT_FINALIZED',
          'A configuration must be finalized before it can be added to a cart',
          { configurationId: configuration.id },
        ),
      );
    }
    if (this.cartLines.some((line) => line.configuration.configurationId === configuration.id)) {
      return fail(
        new DomainError(
          'CART.DUPLICATE_CONFIGURATION',
          `Configuration ${configuration.id} is already in the cart`,
          { configurationId: configuration.id },
        ),
      );
    }

    const snapshot = configuration.toSnapshot();
    const cartTotal = this.total();
    if (cartTotal && cartTotal.currency !== snapshot.total.currency) {
      return fail(
        new DomainError(
          'CART.CURRENCY_MISMATCH',
          'All cart configurations must use the same currency',
          { cartCurrency: cartTotal.currency, configurationCurrency: snapshot.total.currency },
        ),
      );
    }

    this.cartLines.push({ configuration: snapshot });
    this.record({
      type: 'cart.line-added',
      aggregateId: this.id,
      occurredAt: this.now(),
      configurationId: snapshot.configurationId,
    });
    return ok(this);
  }

  selectDealer(dealerId: string): Result<Cart> {
    if (this.status === 'submitted') return fail(this.submittedError());
    if (!dealerId.trim()) {
      return fail(new DomainError('CART.INVALID_DEALER', 'A dealer id must not be empty'));
    }
    this.dealerId = dealerId;
    this.record({
      type: 'cart.dealer-selected',
      aggregateId: this.id,
      occurredAt: this.now(),
      dealerId,
    });
    return ok(this);
  }

  submit(customer: Customer): Result<CartSubmission> {
    if (this.status === 'submitted') return fail(this.submittedError());
    const first = this.cartLines[0];
    if (!first) {
      return fail(new DomainError('CART.EMPTY', 'A cart must contain at least one configuration'));
    }
    if (!this.dealerId) {
      return fail(
        new DomainError('CART.DEALER_NOT_SELECTED', 'Select a dealer before submitting a cart'),
      );
    }

    const total = first.configuration.total.sum(
      this.cartLines.slice(1).map((line) => line.configuration.total),
    );
    const submittedAt = this.now();
    const submission: CartSubmission = {
      cartId: this.id,
      dealerId: this.dealerId,
      customer: {
        customerId: customer.id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
      },
      lines: this.lines(),
      total,
      submittedAt,
    };
    this.status = 'submitted';
    this.record({
      type: 'cart.submitted',
      aggregateId: this.id,
      occurredAt: submittedAt,
      submission,
    });
    return ok(submission);
  }

  private submittedError(): DomainError {
    return new DomainError('CART.SUBMITTED', 'A submitted cart can no longer be changed', {
      cartId: this.id,
    });
  }
}
