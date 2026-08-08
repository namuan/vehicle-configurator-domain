import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Cart, ConfiguratorService, Customer, Money, Option, VehicleDefinition } from '../src';
import { finalizedConfiguration, makeHarness, vehicle } from './harness';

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

describe('Cart journey service', () => {
  it('orchestrates a dealer enquiry and publishes cart events', () => {
    const { service, published } = makeHarness();
    const dealer = service.createShowroom('Aurora Downtown', '1 Market Street');
    const cart = service.createCart();
    const configuration = finalizedConfig('cfg-service');
    const customer = service.registerCustomer('Ada Lovelace', 'ada@example.com');

    assert.ok(service.addToCart(cart, configuration).ok);
    assert.ok(service.selectDealer(cart, dealer).ok);
    const submitted = service.submitCart(cart, dealer, customer.id);
    assert.ok(submitted.ok);
    if (submitted.ok) assert.equal(submitted.value.customer.customerId, customer.id);
    assert.deepEqual(
      published.filter((event) => event.aggregateId === cart.id).map((event) => event.type),
      ['cart.line-added', 'cart.dealer-selected', 'cart.submitted'],
    );
  });

  it('rejects unknown customers and submission to an unselected dealer', () => {
    const { service } = makeHarness();
    const selected = service.createShowroom('Aurora Downtown', '1 Market Street');
    const other = service.createShowroom('Aurora West', '2 Market Street');
    const cart = service.createCart();

    const unknown = service.submitCart(cart, selected, 'ghost');
    assert.ok(!unknown.ok);
    if (!unknown.ok) assert.equal(unknown.error.code, 'CUSTOMER.NOT_FOUND');

    assert.ok(service.addToCart(cart, finalizedConfig('cfg-service')).ok);
    assert.ok(service.selectDealer(cart, selected).ok);
    const mismatch = service.submitCart(
      cart,
      other,
      service.registerCustomer('Ada', 'ada@example.com').id,
    );
    assert.ok(!mismatch.ok);
    if (!mismatch.ok) assert.equal(mismatch.error.code, 'CART.DEALER_MISMATCH');
  });
});
