import type { AggregateRoot, DomainEvent, EventPublisher } from '../shared/entity';
import { noopPublisher } from '../shared/entity';
import { DomainError } from '../shared/errors';
import { fail, ok, type Result } from '../shared/result';
import { Cart } from './cart';
import { Customer } from './customer';
import { Dealer } from './dealer';
import { Enquiry } from './enquiry';

export interface EnquiryServiceDeps {
  readonly idFactory?: () => string;
  readonly now?: () => Date;
  readonly publisher?: EventPublisher;
}

const defaultIdFactory = (): string => {
  const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
};

/**
 * Orchestrates the manufacturer showroom's enquiry hand-off to an independent
 * dealer. It does not create or manage purchase orders or fulfilment.
 */
export class EnquiryService {
  constructor(private readonly deps: EnquiryServiceDeps = {}) {}

  private get now(): () => Date {
    return this.deps.now ?? (() => new Date());
  }

  private newId(): string {
    return (this.deps.idFactory ?? defaultIdFactory)();
  }

  createCart(): Cart {
    return new Cart(this.newId(), this.now);
  }

  createDealer(name: string, location: string): Dealer {
    return new Dealer(this.newId(), name, location);
  }

  createCustomer(name: string, email: string, phone?: string): Customer {
    return Customer.create(this.newId(), name, email, phone);
  }

  addToCart(cart: Cart, configuration: Parameters<Cart['addConfiguration']>[0]): Result<Cart> {
    const result = cart.addConfiguration(configuration);
    this.publish(cart);
    return result;
  }

  selectDealer(cart: Cart, dealer: Dealer): Result<Cart> {
    const result = cart.selectDealer(dealer.id);
    this.publish(cart);
    return result;
  }

  submit(cart: Cart, dealer: Dealer, customer: Customer): Result<Enquiry> {
    if (cart.selectedDealerId !== dealer.id) {
      return fail(
        new DomainError(
          'ENQUIRY.DEALER_MISMATCH',
          'Cart must be submitted to its selected dealer',
          {
            selectedDealerId: cart.selectedDealerId,
            dealerId: dealer.id,
          },
        ),
      );
    }
    const submission = cart.submit(customer);
    if (!submission.ok) {
      this.publish(cart);
      return submission;
    }
    const enquiry = new Enquiry(this.newId(), submission.value);
    this.publish(cart, enquiry);
    return ok(enquiry);
  }

  private publish(...roots: ReadonlyArray<AggregateRoot<string>>): void {
    const events: DomainEvent[] = [];
    for (const root of roots) events.push(...root.drainEvents());
    if (events.length > 0) (this.deps.publisher ?? noopPublisher).publish(events);
  }
}
