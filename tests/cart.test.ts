import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DealerRepository } from '../src';
import {
  Cart,
  ConfiguratorService,
  Customer,
  Dealer,
  EnquiryService,
  Money,
  Option,
  VehicleDefinition,
} from '../src';
import { finalizedConfiguration, vehicle } from './harness';

/** In-memory implementation of the DealerRepository port for tests. */
class FakeDealerRepository implements DealerRepository {
  private readonly dealers = new Map<string, Dealer>();

  add(dealer: Dealer): this {
    this.dealers.set(dealer.id, dealer);
    return this;
  }

  async findAll(): Promise<readonly Dealer[]> {
    return [...this.dealers.values()];
  }

  async findById(id: string): Promise<Dealer | undefined> {
    return this.dealers.get(id);
  }
}

function finalizedConfig(id: string) {
  const configurator = new ConfiguratorService({ idFactory: () => id });
  return finalizedConfiguration(configurator);
}

describe('Cart aggregate', () => {
  it('only accepts finalized configurations and tracks immutable cart lines', () => {
    const cart = new Cart('cart-1', () => new Date('2025-01-06T08:00:00'));
    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-draft' });
    const draft = configurator.createConfiguration(vehicle);

    assert.equal(cart.currentStatus, 'active');
    assert.equal(cart.selectedDealerId, undefined);
    assert.deepEqual(cart.lines(), []);
    assert.equal(cart.total(), undefined);

    const unfinalized = cart.addConfiguration(draft);
    assert.ok(!unfinalized.ok);
    if (!unfinalized.ok) assert.equal(unfinalized.error.code, 'CART.CONFIGURATION_NOT_FINALIZED');

    const configuration = finalizedConfig('cfg-1');
    assert.ok(cart.addConfiguration(configuration).ok);
    assert.equal(cart.total()?.amountCents, configuration.totalPrice().amountCents);
    assert.deepEqual(
      cart.lines().map((line) => line.configuration.configurationId),
      ['cfg-1'],
    );
    assert.notEqual(cart.lines(), cart.lines());
    assert.equal(cart.drainEvents()[0]?.type, 'cart.line-added');

    const duplicate = cart.addConfiguration(configuration);
    assert.ok(!duplicate.ok);
    if (!duplicate.ok) assert.equal(duplicate.error.code, 'CART.DUPLICATE_CONFIGURATION');

    const another = finalizedConfig('cfg-2');
    assert.ok(cart.addConfiguration(another).ok);
    assert.equal(
      cart.total()?.amountCents,
      configuration.totalPrice().amountCents + another.totalPrice().amountCents,
    );
  });

  it('rejects configurations whose currency differs from the cart', () => {
    const cart = new Cart('cart-1');
    assert.ok(cart.addConfiguration(finalizedConfig('cfg-usd')).ok);

    const yenVehicle = new VehicleDefinition({
      sku: 'AUR-JP-2025',
      make: 'Aurora',
      model: 'Japan',
      trim: 'Base',
      modelYear: 2025,
      basePrice: Money.of(100, 'JPY'),
      optionGroups: [{ code: 'EXT', name: 'Exterior', minSelections: 1, maxSelections: 1 }],
      options: [new Option('EXT_RED', 'Red', Money.of(0, 'JPY'), 'EXT')],
    });
    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-jpy' });
    const yenConfiguration = configurator.createConfiguration(yenVehicle);
    assert.ok(configurator.selectOption(yenConfiguration, 'EXT_RED').ok);
    assert.ok(configurator.finalize(yenConfiguration).ok);

    const mismatch = cart.addConfiguration(yenConfiguration);
    assert.ok(!mismatch.ok);
    if (!mismatch.ok) assert.equal(mismatch.error.code, 'CART.CURRENCY_MISMATCH');
  });

  it('requires a selected dealer and non-empty cart, then submits customer details', () => {
    const empty = new Cart('empty');
    const customer = Customer.create('customer-1', ' Ada Lovelace ', ' ada@example.com ', ' 555 ');
    const emptyResult = empty.submit(customer);
    assert.ok(!emptyResult.ok);
    if (!emptyResult.ok) assert.equal(emptyResult.error.code, 'CART.EMPTY');

    const cart = new Cart('cart-1', () => new Date('2025-01-06T08:00:00'));
    assert.ok(cart.addConfiguration(finalizedConfig('cfg-1')).ok);
    const noDealer = cart.submit(customer);
    assert.ok(!noDealer.ok);
    if (!noDealer.ok) assert.equal(noDealer.error.code, 'CART.DEALER_NOT_SELECTED');

    const invalidDealer = cart.selectDealer('   ');
    assert.ok(!invalidDealer.ok);
    if (!invalidDealer.ok) assert.equal(invalidDealer.error.code, 'CART.INVALID_DEALER');

    assert.ok(cart.selectDealer('dealer-1').ok);
    assert.ok(cart.addConfiguration(finalizedConfig('cfg-3')).ok);
    const submitted = cart.submit(customer);
    assert.ok(submitted.ok);
    if (submitted.ok) {
      assert.equal(submitted.value.dealerId, 'dealer-1');
      assert.equal(submitted.value.customer.name, 'Ada Lovelace');
      assert.equal(submitted.value.customer.phone, '555');
      assert.equal(submitted.value.lines.length, 2);
      assert.equal(submitted.value.submittedAt.toISOString(), '2025-01-06T08:00:00.000Z');
    }
    assert.equal(cart.currentStatus, 'submitted');
    assert.equal(cart.drainEvents().at(-1)?.type, 'cart.submitted');

    for (const result of [
      cart.addConfiguration(finalizedConfig('cfg-2')),
      cart.selectDealer('dealer-2'),
      cart.submit(customer),
    ]) {
      assert.ok(!result.ok);
      if (!result.ok) assert.equal(result.error.code, 'CART.SUBMITTED');
    }
  });
});

describe('Enquiry journey service', () => {
  it('hands a cart from the manufacturer showroom to an independent dealer', async () => {
    const published: string[] = [];
    let next = 0;
    const service = new EnquiryService({
      dealers: new FakeDealerRepository().add(
        new Dealer('dealer-1', 'Aurora Downtown', '1 Market Street'),
      ),
      idFactory: () => `id-${++next}`,
      now: () => new Date('2025-01-06T08:00:00'),
      publisher: { publish: (events) => published.push(...events.map((event) => event.type)) },
    });
    const cart = service.createCart();
    const configuration = finalizedConfig('cfg-service');
    const customer = service.createCustomer('Ada Lovelace', 'ada@example.com');

    assert.ok(service.addToCart(cart, configuration).ok);
    assert.ok((await service.selectDealer(cart, 'dealer-1')).ok);
    const submitted = await service.submit(cart, 'dealer-1', customer);
    assert.ok(submitted.ok);
    if (submitted.ok) {
      assert.equal(submitted.value.dealerId, 'dealer-1');
      assert.equal(submitted.value.submission.customer.customerId, customer.id);
      assert.equal(submitted.value.submittedAt.toISOString(), '2025-01-06T08:00:00.000Z');
    }
    assert.deepEqual(published, [
      'cart.line-added',
      'cart.dealer-selected',
      'cart.submitted',
      'enquiry.submitted',
    ]);
  });

  it('rejects unknown dealers, mismatched submission, and preserves cart failures', async () => {
    const service = new EnquiryService({
      dealers: new FakeDealerRepository()
        .add(new Dealer('dealer-1', 'Aurora Downtown', '1 Market Street'))
        .add(new Dealer('dealer-2', 'Aurora West', '2 Market Street')),
      idFactory: () => 'id',
    });
    const cart = service.createCart();
    const customer = service.createCustomer('Ada', 'ada@example.com');

    const missing = await service.selectDealer(cart, 'ghost');
    assert.ok(!missing.ok);
    if (!missing.ok) assert.equal(missing.error.code, 'DEALER.NOT_FOUND');

    const missingSubmit = await service.submit(cart, 'ghost', customer);
    assert.ok(!missingSubmit.ok);
    if (!missingSubmit.ok) assert.equal(missingSubmit.error.code, 'DEALER.NOT_FOUND');

    assert.ok((await service.selectDealer(cart, 'dealer-1')).ok);
    const cartFailure = await service.submit(cart, 'dealer-1', customer);
    assert.ok(!cartFailure.ok);
    if (!cartFailure.ok) assert.equal(cartFailure.error.code, 'CART.EMPTY');

    assert.ok(service.addToCart(cart, finalizedConfig('cfg-service')).ok);
    const mismatch = await service.submit(cart, 'dealer-2', customer);
    assert.ok(!mismatch.ok);
    if (!mismatch.ok) assert.equal(mismatch.error.code, 'ENQUIRY.DEALER_MISMATCH');
  });

  it('validates dealers directly and works with default dependencies', async () => {
    assert.throws(() => new Dealer('d', ' ', 'location'), /DEALER\.INVALID_NAME/);
    assert.throws(() => new Dealer('d', 'Dealer', ' '), /DEALER\.INVALID_LOCATION/);

    const service = new EnquiryService({
      dealers: new FakeDealerRepository().add(new Dealer('dealer-1', 'Dealer', 'Location')),
    });
    const cart = service.createCart();
    const customer = service.createCustomer('Ada', 'ada@example.com');
    assert.ok(service.addToCart(cart, finalizedConfig('cfg-default')).ok);
    assert.ok((await service.selectDealer(cart, 'dealer-1')).ok);
    assert.ok((await service.submit(cart, 'dealer-1', customer)).ok);
  });

  it('falls back to generated identifiers without crypto.randomUUID', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      // @ts-expect-error - temporarily removing the crypto global to exercise the fallback
      delete globalThis.crypto;
      const service = new EnquiryService({ dealers: new FakeDealerRepository() });
      assert.match(service.createCart().id, /^id_/);
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
    }
  });
});
