import type { Configuration } from '../configurator/configuration';
import { Customer } from '../shared/customer';
import type { AggregateRoot, DomainEvent, EventPublisher } from '../shared/entity';
import { noopPublisher } from '../shared/entity';
import { DomainError } from '../shared/errors';
import { fail, ok, type Result } from '../shared/result';
import { Cart } from './cart';
import type { DealerRepository } from './dealer-repository';
import { Enquiry } from './enquiry';

export interface EnquiryServiceDeps {
  /** Port through which independent dealers are read (never seeded here). */
  readonly dealers: DealerRepository;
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
 * dealer. Dealers are resolved through the injected repository port; the
 * service never seeds or owns dealer data. Purchase orders and fulfilment
 * are out of scope.
 */
export class EnquiryService {
  constructor(private readonly deps: EnquiryServiceDeps) {}

  private get now(): () => Date {
    return this.deps.now ?? (() => new Date());
  }

  private newId(): string {
    return (this.deps.idFactory ?? defaultIdFactory)();
  }

  createCart(): Cart {
    return new Cart(this.newId(), this.now);
  }

  createCustomer(name: string, email: string, phone?: string): Customer {
    return Customer.create(this.newId(), name, email, phone);
  }

  addToCart(cart: Cart, configuration: Configuration): Result<Cart> {
    const result = cart.addConfiguration(configuration);
    this.publish(cart);
    return result;
  }

  async selectDealer(cart: Cart, dealerId: string): Promise<Result<Cart>> {
    const dealer = await this.deps.dealers.findById(dealerId);
    if (!dealer) {
      return fail(
        new DomainError('DEALER.NOT_FOUND', `Dealer ${dealerId} is not available`, { dealerId }),
      );
    }
    const result = cart.selectDealer(dealerId);
    this.publish(cart);
    return result;
  }

  async submit(cart: Cart, dealerId: string, customer: Customer): Promise<Result<Enquiry>> {
    const dealer = await this.deps.dealers.findById(dealerId);
    if (!dealer) {
      return fail(
        new DomainError('DEALER.NOT_FOUND', `Dealer ${dealerId} is not available`, { dealerId }),
      );
    }
    if (cart.selectedDealerId !== dealer.id) {
      return fail(
        new DomainError(
          'ENQUIRY.DEALER_MISMATCH',
          'Cart must be submitted to its selected dealer',
          { selectedDealerId: cart.selectedDealerId, dealerId: dealer.id },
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
