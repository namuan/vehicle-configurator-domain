import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DealerRepository, VehicleDefinition as VDef, VehicleCatalogRepository } from '../src';
import {
  ConfiguratorService,
  Dealer,
  EnquiryService,
  Money,
  Option,
  VehicleDefinition,
} from '../src';
import { JourneyService } from '../src/application/journey-service';
import type { JourneyView } from '../src/application/journey-view';
import {
  cartLineToView,
  cartToStep,
  cartTotalText,
  configurationToStep,
  fmtMoney,
  groupHint,
  pricingToView,
  vehicleTitle,
  vehicleToCard,
} from '../src/application/journey-view';
import { render } from '../src/ui/render';
import { buildAuroraSedan } from './fixtures';

const vehicle = buildAuroraSedan();

/** A second catalog vehicle so the journey can configure two builds. */
function buildAuroraTrail(): VDef {
  return new VehicleDefinition({
    sku: 'AUR-TRAIL-AWD-2025',
    make: 'Aurora',
    model: 'Trail',
    trim: 'All Wheel Drive',
    modelYear: 2025,
    basePrice: Money.of(52000),
    deliveryCharge: Money.of(1695),
    optionGroups: [
      { code: 'EXT', name: 'Exterior colour', minSelections: 1, maxSelections: 1 },
      { code: 'WHEELS', name: 'Wheels', minSelections: 1, maxSelections: 1 },
      { code: 'INT', name: 'Interior', minSelections: 1, maxSelections: 1 },
      { code: 'PKG', name: 'Packages', minSelections: 0, maxSelections: 1 },
    ],
    options: [
      new Option('EXT_GREEN', 'Forest green paint', Money.of(750), 'EXT'),
      new Option('WHEEL_19', '19-inch trail wheels', Money.of(0), 'WHEELS'),
      new Option('INT_CHARCOAL', 'Charcoal interior', Money.of(0), 'INT'),
      new Option('PKG_ADVENTURE', 'Adventure package', Money.of(2200), 'PKG'),
    ],
  });
}

const trail = buildAuroraTrail();

class FakeCatalogRepository implements VehicleCatalogRepository {
  constructor(private readonly vehicles: readonly VDef[]) {}
  async findAll(): Promise<readonly VDef[]> {
    return this.vehicles;
  }
  async findBySku(sku: string): Promise<VDef | undefined> {
    return this.vehicles.find((candidate) => candidate.sku === sku);
  }
}

class FakeDealerRepository implements DealerRepository {
  private readonly dealers = new Map<string, Dealer>();
  add(dealer: Dealer): this {
    this.dealers.set(dealer.id, dealer);
    return this;
  }
  remove(id: string): void {
    this.dealers.delete(id);
  }
  async findAll(): Promise<readonly Dealer[]> {
    return [...this.dealers.values()];
  }
  async findById(id: string): Promise<Dealer | undefined> {
    return this.dealers.get(id);
  }
}

function makeJourney() {
  const catalog = new FakeCatalogRepository([vehicle, trail]);
  const dealers = new FakeDealerRepository()
    .add(new Dealer('dealer-1', 'Aurora Downtown', '1 Market Street'))
    .add(new Dealer('dealer-2', 'Aurora West', '42 Sunset Boulevard'));
  let cfgSeq = 0;
  let idSeq = 0;
  const configurator = new ConfiguratorService({ idFactory: () => `cfg-${++cfgSeq}` });
  const enquiry = new EnquiryService({
    dealers,
    idFactory: () => `id-${++idSeq}`,
    now: () => new Date('2025-01-06T08:00:00'),
  });
  const journey = new JourneyService({ catalog, dealers, configurator, enquiry });
  return { journey, dealers };
}

/** Builds a valid Aurora Sedan configuration and saves it to the cart. */
async function addSedan(journey: JourneyService): Promise<JourneyView> {
  let view = journey.configure('AUR-SEDAN-LR-2025');
  assert.equal(view.kind, 'configure');
  view = journey.toggleOption('EXT_BLACK');
  assert.equal(view.kind, 'configure');
  view = journey.toggleOption('WHEEL_20');
  assert.equal(view.kind, 'configure');
  view = journey.toggleOption('INT_WHITE');
  assert.equal(view.kind, 'configure');
  view = journey.saveToCart();
  assert.equal(view.kind, 'cart');
  return view;
}

describe('journey view mapping', () => {
  it('formats money with thousands separators and zero-decimal currencies', () => {
    assert.equal(fmtMoney(Money.of(45000)), 'USD 45,000.00');
    assert.equal(fmtMoney(Money.of(1395.5)), 'USD 1,395.50');
    assert.equal(fmtMoney(Money.cents(0)), 'USD 0.00');
    assert.equal(fmtMoney(Money.of(500, 'JPY')), 'JPY 500');
  });

  it('derives group hints from cardinality', () => {
    assert.equal(groupHint(1, 1), 'choose one');
    assert.equal(groupHint(2, 2), 'choose 2');
    assert.equal(groupHint(0, 2), 'up to 2');
    assert.equal(groupHint(1, 3), 'choose 1–3');
  });

  it('maps vehicles and configurations into view models', () => {
    assert.equal(vehicleTitle(vehicle), 'Aurora Sedan Long Range');
    const card = vehicleToCard(vehicle);
    assert.equal(card.sku, 'AUR-SEDAN-LR-2025');
    assert.equal(card.basePrice, 'USD 45,000.00');
    assert.equal(card.optionCount, 12);

    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-map' });
    const configuration = configurator.createConfiguration(vehicle);
    configurator.selectOption(configuration, 'EXT_RED');
    const step = configurationToStep(configuration);
    assert.equal(step.vehicleTitle, 'Aurora Sedan Long Range');
    assert.equal(step.isValid, false);
    assert.ok(step.violations.length > 0);
    const ext = step.groups.find((group) => group.code === 'EXT');
    assert.equal(ext?.single, true);
    assert.equal(ext?.hint, 'choose one');
    assert.equal(ext?.options.find((option) => option.code === 'EXT_RED')?.selected, true);
    assert.equal(step.pricing.basePrice, 'USD 45,000.00');
    assert.equal(step.pricing.deliveryCharge, 'USD 0.00');

    configurator.selectOption(configuration, 'WHEEL_20');
    configurator.selectOption(configuration, 'INT_WHITE');
    const valid = configurationToStep(configuration);
    assert.equal(valid.isValid, true);
    assert.equal(valid.canFinalize, true);
    assert.deepEqual(valid.violations, []);
  });

  it('prices a configuration including delivery', () => {
    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-price' });
    const configuration = configurator.createConfiguration(trail);
    configurator.selectOption(configuration, 'EXT_GREEN');
    configurator.selectOption(configuration, 'WHEEL_19');
    configurator.selectOption(configuration, 'INT_CHARCOAL');
    configurator.selectOption(configuration, 'PKG_ADVENTURE');
    const pricing = pricingToView(configuration);
    assert.equal(pricing.basePrice, 'USD 52,000.00');
    assert.equal(pricing.deliveryCharge, 'USD 1,695.00');
    assert.equal(pricing.lines.length, 4);
    assert.equal(pricing.total, 'USD 56,645.00');
  });

  it('maps cart lines, resolving option names from the catalog', () => {
    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-cart' });
    const configuration = configurator.createConfiguration(vehicle);
    configurator.selectOption(configuration, 'EXT_BLACK');
    configurator.selectOption(configuration, 'WHEEL_20');
    configurator.selectOption(configuration, 'INT_WHITE');
    assert.ok(configurator.finalize(configuration).ok);

    const enquiry = new EnquiryService({
      dealers: new FakeDealerRepository(),
      idFactory: () => 'id-cart',
    });
    const cart = enquiry.createCart();
    assert.equal(cartTotalText(cart), 'USD 0.00');
    enquiry.addToCart(cart, configuration);
    const step = cartToStep(cart, [vehicle]);
    assert.equal(step.count, 1);
    assert.equal(step.lines[0]?.title, 'Aurora Sedan Long Range');
    assert.deepEqual(step.lines[0]?.optionNames, ['Black', '20" Sport wheels', 'White interior']);
    assert.equal(step.total, 'USD 48,500.00');

    // Unknown sku falls back to codes.
    const unknown = cartLineToView(
      { configuration: { ...configuration.toSnapshot(), vehicleSku: 'GHOST-1' } },
      [vehicle],
    );
    assert.equal(unknown.title, 'GHOST-1');
    assert.ok(
      unknown.optionNames.every(
        (name) => name.startsWith('EXT_') || name.startsWith('WHEEL_') || name.startsWith('INT_'),
      ),
    );

    // Known vehicle, but an option code the catalog does not offer.
    const partial = cartLineToView(
      { configuration: { ...configuration.toSnapshot(), optionCodes: ['EXT_RED', 'NOPE'] } },
      [vehicle],
    );
    assert.deepEqual(partial.optionNames, ['Red', 'NOPE']);
  });
});

describe('journey service', () => {
  it('starts on the showroom floor loaded through the ports', async () => {
    const { journey } = makeJourney();
    const view = await journey.start();
    assert.equal(view.kind, 'catalog');
    if (view.kind === 'catalog') assert.equal(view.vehicles.length, 2);
  });

  it('configures a vehicle, switching single-select options', async () => {
    const { journey } = makeJourney();
    await journey.start();
    let view = journey.configure('AUR-SEDAN-LR-2025');
    assert.equal(view.kind, 'configure');
    if (view.kind === 'configure') {
      assert.equal(view.vehicleTitle, 'Aurora Sedan Long Range');
      assert.equal(view.canFinalize, false);
    }
    view = journey.toggleOption('EXT_BLACK');
    view = journey.toggleOption('EXT_RED'); // switches from black to red
    if (view.kind === 'configure') {
      assert.equal(
        view.groups[0]?.options.find((option) => option.code === 'EXT_RED')?.selected,
        true,
      );
      assert.equal(
        view.groups[0]?.options.find((option) => option.code === 'EXT_BLACK')?.selected,
        false,
      );
    }
    view = journey.toggleOption('EXT_RED'); // deselects
    if (view.kind === 'configure') {
      assert.equal(
        view.groups[0]?.options.find((option) => option.code === 'EXT_RED')?.selected,
        false,
      );
    }
  });

  it('surfaces business failures as notices', async () => {
    const { journey } = makeJourney();
    await journey.start();

    const unknownSku = journey.configure('GHOST');
    assert.equal(unknownSku.notice?.kind, 'error');
    assert.match(unknownSku.notice?.message ?? '', /not in the catalog/);

    const toggleBeforeConfigure = journey.toggleOption('EXT_BLACK');
    assert.equal(toggleBeforeConfigure.notice?.kind, 'error');

    const saveBeforeConfigure = journey.saveToCart();
    assert.equal(saveBeforeConfigure.notice?.kind, 'error');

    journey.configure('AUR-SEDAN-LR-2025');
    const unknownOption = journey.toggleOption('NOPE');
    assert.equal(unknownOption.notice?.kind, 'error');

    const invalidSave = journey.saveToCart(); // required groups not filled
    assert.equal(invalidSave.notice?.kind, 'error');
  });

  it('walks the two-vehicle journey to a submitted enquiry', async () => {
    const { journey } = makeJourney();
    await journey.start();
    await addSedan(journey);

    let view = journey.addAnotherVehicle();
    assert.equal(view.kind, 'catalog');
    assert.equal(view.notice?.kind, 'info');

    view = journey.configure('AUR-TRAIL-AWD-2025');
    assert.equal(view.kind, 'configure');
    view = journey.toggleOption('EXT_GREEN');
    view = journey.toggleOption('WHEEL_19');
    view = journey.toggleOption('INT_CHARCOAL');
    view = journey.toggleOption('PKG_ADVENTURE');
    view = journey.saveToCart();
    assert.equal(view.kind, 'cart');
    if (view.kind === 'cart') {
      assert.equal(view.count, 2);
      assert.equal(view.total, 'USD 105,145.00');
    }

    view = journey.continueToDealer();
    assert.equal(view.kind, 'dealer');
    if (view.kind === 'dealer') assert.equal(view.dealers.length, 2);

    view = await journey.chooseDealer('dealer-2');
    assert.equal(view.kind, 'dealer');
    if (view.kind === 'dealer') assert.equal(view.selectedDealerId, 'dealer-2');

    view = journey.continueToCheckout();
    assert.equal(view.kind, 'checkout');
    if (view.kind === 'checkout') {
      assert.equal(view.dealer.name, 'Aurora West');
      assert.equal(view.total, 'USD 105,145.00');
    }

    view = await journey.submitEnquiry({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+1 555 0100',
    });
    assert.equal(view.kind, 'done');
    if (view.kind === 'done') {
      assert.equal(view.dealerName, 'Aurora West');
      assert.equal(view.customerName, 'Ada Lovelace');
      assert.equal(view.email, 'ada@example.com');
      assert.equal(view.lines.length, 2);
      assert.equal(view.total, 'USD 105,145.00');
      assert.equal(view.submittedAt, '2025-01-06 08:00');
    }
  });

  it('validates checkout details and retains entered values', async () => {
    const { journey } = makeJourney();
    await journey.start();
    await addSedan(journey);
    journey.continueToDealer();
    await journey.chooseDealer('dealer-1');
    journey.continueToCheckout();

    let view = await journey.submitEnquiry({ name: '  ', email: 'nope', phone: '' });
    assert.equal(view.kind, 'checkout');
    if (view.kind === 'checkout') {
      assert.equal(view.form.errors.name, 'Please enter your name');
      assert.equal(view.form.errors.email, 'Please enter a valid email address');
      assert.equal(view.form.name, '');
      assert.equal(view.form.email, 'nope');
    }

    view = await journey.submitEnquiry({ name: 'Ada', email: 'ada@example.com' });
    assert.equal(view.kind, 'done');
  });

  it('rejects out-of-order use cases and unknown dealers', async () => {
    const { journey } = makeJourney();
    await journey.start();

    assert.equal((await journey.chooseDealer('dealer-1')).notice?.kind, 'error');
    assert.equal(journey.continueToDealer().notice?.kind, 'error');
    assert.equal(journey.continueToCheckout().notice?.kind, 'error');
    assert.equal(
      (await journey.submitEnquiry({ name: 'A', email: 'a@b.co' })).notice?.kind,
      'error',
    );

    await addSedan(journey);
    journey.continueToDealer();
    const ghost = await journey.chooseDealer('ghost');
    assert.equal(ghost.notice?.kind, 'error');
    assert.match(ghost.notice?.message ?? '', /not available/);
  });

  it('notices a dealer that vanished from the port after the catalog was loaded', async () => {
    const { journey, dealers } = makeJourney();
    await journey.start();
    await addSedan(journey);
    journey.continueToDealer();
    dealers.remove('dealer-1');

    const stale = await journey.chooseDealer('dealer-1');
    assert.equal(stale.notice?.kind, 'error');
  });

  it('handles a dealer disappearing before submission', async () => {
    const { journey, dealers } = makeJourney();
    await journey.start();
    await addSedan(journey);
    journey.continueToDealer();
    await journey.chooseDealer('dealer-1');
    journey.continueToCheckout();
    dealers.remove('dealer-1');

    const view = await journey.submitEnquiry({ name: 'Ada', email: 'ada@example.com' });
    assert.equal(view.notice?.kind, 'error');
    assert.match(view.notice?.message ?? '', /not available|NOT_FOUND/);
  });

  it('rejects a second submit after the enquiry is done', async () => {
    const { journey } = makeJourney();
    await journey.start();
    await addSedan(journey);
    journey.continueToDealer();
    await journey.chooseDealer('dealer-1');
    journey.continueToCheckout();
    const done = await journey.submitEnquiry({ name: 'Ada', email: 'ada@example.com' });
    assert.equal(done.kind, 'done');

    const again = await journey.submitEnquiry({ name: 'Ada', email: 'ada@example.com' });
    assert.equal(again.notice?.kind, 'error');
    assert.equal(again.kind, 'done');
  });

  it('renders the current step when use cases are called out of order', async () => {
    const { journey } = makeJourney();
    await journey.start();

    // At configure mode, an out-of-order use case still shows the configurator.
    journey.configure('AUR-SEDAN-LR-2025');
    assert.equal((await journey.chooseDealer('dealer-1')).kind, 'configure');

    await addSedan(journey); // mode is cart
    assert.equal(journey.toggleOption('EXT_BLACK').kind, 'cart');

    journey.continueToDealer(); // mode is dealer, nothing selected
    assert.equal(journey.toggleOption('EXT_BLACK').kind, 'dealer');
    assert.equal(journey.continueToCheckout().notice?.kind, 'error');

    await journey.chooseDealer('dealer-1');
    journey.continueToCheckout(); // mode is checkout
    assert.equal(journey.toggleOption('EXT_BLACK').kind, 'checkout');
    assert.equal(journey.saveToCart().notice?.kind, 'error');
  });
});

describe('render', () => {
  it('renders the catalog step', async () => {
    const { journey } = makeJourney();
    const view = await journey.start();
    const html = render(view);
    assert.match(html, /Aurora Sedan Long Range/);
    assert.match(html, /Aurora Trail All Wheel Drive/);
    assert.match(html, /data-action="configure" data-sku="AUR-SEDAN-LR-2025"/);
    assert.match(html, /USD 45,000\.00/);
    assert.match(html, /class="step is-active"/);
  });

  it('renders the configurator with radios, prices and violations', () => {
    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-render' });
    const configuration = configurator.createConfiguration(vehicle);
    configurator.selectOption(configuration, 'EXT_RED');
    configurator.selectOption(configuration, 'WHEEL_20');
    const html = render({
      ...configurationToStep(configuration),
      notice: { kind: 'error', message: 'Something is off' },
    });
    assert.match(html, /Exterior color/);
    assert.match(html, /type="radio"/);
    assert.match(html, /data-code="EXT_RED" checked/);
    assert.match(html, /USD 2,500\.00/);
    assert.match(html, /class="violation"/);
    assert.match(html, /data-action="save" disabled/);
    assert.match(html, /notice--error/);
    assert.match(html, /Something is off/);
  });

  it('enables saving once the build is valid and uses checkboxes for multi-select groups', () => {
    const configurator = new ConfiguratorService({ idFactory: () => 'cfg-render2' });
    const configuration = configurator.createConfiguration(vehicle);
    configurator.selectOption(configuration, 'EXT_BLACK');
    configurator.selectOption(configuration, 'WHEEL_18');
    configurator.selectOption(configuration, 'INT_BLACK');
    const html = render(configurationToStep(configuration));
    assert.doesNotMatch(html, /data-action="save" disabled/);
    assert.match(html, /type="checkbox"/);
    assert.doesNotMatch(html, /class="violation"/);
  });

  it('renders cart, dealer and checkout steps', async () => {
    const { journey } = makeJourney();
    await journey.start();
    const cartView = await addSedan(journey);

    const cartHtml = render(cartView);
    assert.match(cartHtml, /Your cart/);
    assert.match(cartHtml, /Aurora Sedan Long Range/);
    assert.match(cartHtml, /Black/);
    assert.match(cartHtml, /USD 48,500\.00/);

    const dealerView = journey.continueToDealer();
    assert.equal(dealerView.kind, 'dealer');
    const dealerHtml = render(dealerView);
    assert.match(dealerHtml, /Choose a dealer/);
    assert.match(dealerHtml, /Aurora Downtown/);
    assert.match(dealerHtml, /data-id="dealer-1"/);

    await journey.chooseDealer('dealer-1');
    const checkoutView = journey.continueToCheckout();
    assert.equal(checkoutView.kind, 'checkout');
    const checkoutHtml = render(checkoutView);
    assert.match(checkoutHtml, /Your details/);
    assert.match(checkoutHtml, /name="email"/);
    assert.match(checkoutHtml, /Aurora Downtown/);
    assert.match(checkoutHtml, /Submit enquiry/);
  });

  it('renders dealer selection with a checked choice and a disabled continue', () => {
    const html = render({
      kind: 'dealer',
      dealers: [{ id: 'dealer-1', name: 'Aurora Downtown', location: '1 Market Street' }],
      selectedDealerId: 'dealer-1',
    });
    assert.match(html, /Aurora Downtown/);
    assert.match(html, /data-id="dealer-1" checked/);
    assert.doesNotMatch(html, /data-action="checkout" disabled/);

    const none = render({
      kind: 'dealer',
      dealers: [{ id: 'dealer-1', name: 'Aurora Downtown', location: '1 Market Street' }],
    });
    assert.match(none, /data-action="checkout" disabled/);
  });

  it('renders checkout form errors and escaped values', () => {
    const html = render({
      kind: 'checkout',
      dealer: { id: 'dealer-1', name: '<Aurora> & Downtown', location: '1 Market Street' },
      lines: [],
      total: 'USD 0.00',
      form: {
        name: '<script>alert(1)</script>',
        email: 'bad',
        phone: '  ',
        errors: {
          name: 'Please enter your name',
          email: 'Please enter a valid email address',
          phone: 'Phone must not be empty',
        },
      },
    });
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
    assert.match(html, /&lt;Aurora&gt; &amp; Downtown/);
    assert.match(html, /class="field-error"/);
    assert.match(html, /Please enter your name/);
    assert.match(html, /Please enter a valid email address/);
    assert.match(html, /Phone must not be empty/);
  });

  it('renders the done step with an info notice and restart', () => {
    const html = render({
      kind: 'done',
      dealerName: 'Aurora West',
      customerName: 'Ada Lovelace',
      email: 'ada@example.com',
      lines: [
        {
          sku: 'AUR-SEDAN-LR-2025',
          title: 'Aurora Sedan Long Range',
          total: 'USD 51,395.00',
          optionNames: ['Red paint'],
        },
      ],
      total: 'USD 51,395.00',
      submittedAt: '2025-01-06 08:00',
      notice: { kind: 'info', message: 'Enquiry received' },
    });
    assert.match(html, /Enquiry sent/);
    assert.match(html, /Aurora West/);
    assert.match(html, /Ada Lovelace/);
    assert.match(html, /2025-01-06 08:00/);
    assert.match(html, /data-action="restart"/);
    assert.match(html, /notice--info/);
    assert.match(html, /Enquiry received/);
  });

  it('renders plural lines, empty option lists, and multi-vehicle summaries', () => {
    const cart = render({
      kind: 'cart',
      lines: [
        { sku: 'A-1', title: 'Aurora One', total: 'USD 1.00', optionNames: [] },
        { sku: 'A-2', title: 'Aurora Two', total: 'USD 2.00', optionNames: ['Red'] },
      ],
      total: 'USD 3.00',
      count: 2,
    });
    assert.match(cart, /2 vehicles ready for enquiry/);
    assert.match(cart, /no options/);
    assert.match(cart, /USD 3\.00/);

    const done = render({
      kind: 'done',
      dealerName: 'Aurora West',
      customerName: 'Ada Lovelace',
      email: 'ada@example.com',
      lines: [
        { sku: 'A-1', title: 'Aurora One', total: 'USD 1.00', optionNames: [] },
        { sku: 'A-2', title: 'Aurora Two', total: 'USD 2.00', optionNames: [] },
      ],
      total: 'USD 3.00',
      submittedAt: '2025-01-06 08:00',
    });
    assert.match(done, /your enquiry for 2 vehicles/);
  });

  it('renders nothing for missing notices', () => {
    const html = render({
      kind: 'catalog',
      vehicles: [
        {
          sku: 'X',
          title: 'Aurora X',
          modelYear: 2025,
          basePrice: 'USD 1.00',
          deliveryCharge: 'USD 1.00',
          optionCount: 1,
        },
      ],
    });
    assert.doesNotMatch(html, /class="notice/);
  });
});
