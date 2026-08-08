import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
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
  it('hands a cart from the manufacturer showroom to an independent dealer', () => {
    const published: string[] = [];
    let next = 0;
    const service = new EnquiryService({
      idFactory: () => `id-${++next}`,
      now: () => new Date('2025-01-06T08:00:00'),
      publisher: { publish: (events) => published.push(...events.map((event) => event.type)) },
    });
    const dealer = service.createDealer('Aurora Downtown', '1 Market Street');
    const cart = service.createCart();
    const configuration = finalizedConfig('cfg-service');
    const customer = service.createCustomer('Ada Lovelace', 'ada@example.com');

    assert.ok(service.addToCart(cart, configuration).ok);
    assert.ok(service.selectDealer(cart, dealer).ok);
    const submitted = service.submit(cart, dealer, customer);
    assert.ok(submitted.ok);
    if (submitted.ok) {
      assert.equal(submitted.value.dealerId, dealer.id);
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

  it('rejects a different dealer and preserves cart validation failures', () => {
    let next = 0;
    const service = new EnquiryService({ idFactory: () => `id-${++next}` });
    const selected = service.createDealer('Aurora Downtown', '1 Market Street');
    const other = service.createDealer('Aurora West', '2 Market Street');
    const cart = service.createCart();
    const customer = service.createCustomer('Ada', 'ada@example.com');

    const empty = service.submit(cart, selected, customer);
    assert.ok(!empty.ok);
    if (!empty.ok) assert.equal(empty.error.code, 'ENQUIRY.DEALER_MISMATCH');

    assert.ok(service.selectDealer(cart, selected).ok);
    const cartFailure = service.submit(cart, selected, customer);
    assert.ok(!cartFailure.ok);
    if (!cartFailure.ok) assert.equal(cartFailure.error.code, 'CART.EMPTY');

    assert.ok(service.addToCart(cart, finalizedConfig('cfg-service')).ok);
    const mismatch = service.submit(cart, other, customer);
    assert.ok(!mismatch.ok);
    if (!mismatch.ok) assert.equal(mismatch.error.code, 'ENQUIRY.DEALER_MISMATCH');
  });

  it('constructs and validates independent dealers and default dependencies', () => {
    assert.throws(() => new Dealer('d', ' ', 'location'), /DEALER\.INVALID_NAME/);
    assert.throws(() => new Dealer('d', 'Dealer', ' '), /DEALER\.INVALID_LOCATION/);

    const service = new EnquiryService();
    const dealer = service.createDealer('Dealer', 'Location');
    const cart = service.createCart();
    const customer = service.createCustomer('Ada', 'ada@example.com');
    assert.match(dealer.id, /^[0-9a-f]{8}-[0-9a-f]{4}-/);
    assert.ok(service.addToCart(cart, finalizedConfig('cfg-default')).ok);
    assert.ok(service.selectDealer(cart, dealer).ok);
    assert.ok(service.submit(cart, dealer, customer).ok);
  });

  it('falls back to generated identifiers without crypto.randomUUID', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      // @ts-expect-error - temporarily removing the crypto global to exercise the fallback
      delete globalThis.crypto;
      assert.match(new EnquiryService().createCart().id, /^id_/);
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
    }
  });
});
