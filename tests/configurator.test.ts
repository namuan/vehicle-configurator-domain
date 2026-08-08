import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DomainEvent } from '../src';
import { Configuration, ConfiguratorService, Money, Option, VehicleDefinition } from '../src';
import { buildAuroraSedan } from './fixtures';

const vehicle = buildAuroraSedan();

describe('Option validation', () => {
  it('rejects malformed option codes', () => {
    assert.throws(() => new Option('A', 'single char', Money.of(0), 'G'), /OPTION\.INVALID_CODE/);
    assert.throws(() => new Option('lower', 'lowercase', Money.of(0), 'G'), /OPTION\.INVALID_CODE/);
  });

  it('rejects empty names and negative prices', () => {
    assert.throws(() => new Option('OK_1', '   ', Money.of(0), 'G'), /OPTION\.INVALID_NAME/);
    assert.throws(
      () => new Option('NEG_1', 'Negative', Money.of(-1), 'G'),
      /OPTION\.NEGATIVE_PRICE/,
    );
  });

  it('compares by code', () => {
    const a = new Option('A_1', 'a', Money.of(0), 'G');
    const b = new Option('A_1', 'renamed', Money.of(5), 'G');
    const c = new Option('B_1', 'c', Money.of(0), 'G');
    assert.equal(a.equals(b), true);
    assert.equal(a.equals(c), false);
  });
});

describe('VehicleDefinition invariants', () => {
  it('rejects malformed identities', () => {
    const base = {
      sku: 'X-1',
      make: 'A',
      model: 'B',
      trim: 'C',
      modelYear: 2025,
      basePrice: Money.of(1),
      optionGroups: [],
      options: [],
    };
    assert.throws(() => new VehicleDefinition({ ...base, sku: 'x' }), /VEHICLE\.INVALID_SKU/);
    assert.throws(() => new VehicleDefinition({ ...base, make: '  ' }), /VEHICLE\.INVALID_NAME/);
    assert.throws(() => new VehicleDefinition({ ...base, model: '' }), /VEHICLE\.INVALID_NAME/);
    assert.throws(() => new VehicleDefinition({ ...base, trim: '  ' }), /VEHICLE\.INVALID_NAME/);
    assert.throws(
      () => new VehicleDefinition({ ...base, modelYear: 1899 }),
      /VEHICLE\.INVALID_MODEL_YEAR/,
    );
    assert.throws(
      () => new VehicleDefinition({ ...base, modelYear: 2101 }),
      /VEHICLE\.INVALID_MODEL_YEAR/,
    );
    assert.throws(
      () => new VehicleDefinition({ ...base, modelYear: 2025.5 }),
      /VEHICLE\.INVALID_MODEL_YEAR/,
    );
    assert.throws(
      () => new VehicleDefinition({ ...base, basePrice: Money.of(-1) }),
      /VEHICLE\.NEGATIVE_BASE_PRICE/,
    );
    assert.throws(
      () => new VehicleDefinition({ ...base, deliveryCharge: Money.of(-1) }),
      /VEHICLE\.NEGATIVE_DELIVERY_CHARGE/,
    );
    assert.throws(
      () => new VehicleDefinition({ ...base, deliveryCharge: Money.of(1, 'EUR') }),
      /VEHICLE\.DELIVERY_CURRENCY_MISMATCH/,
    );
  });

  it('rejects duplicate group codes', () => {
    assert.throws(
      () =>
        new VehicleDefinition({
          sku: 'X-1',
          make: 'A',
          model: 'B',
          trim: 'C',
          modelYear: 2025,
          basePrice: Money.of(1),
          optionGroups: [
            { code: 'G', name: 'g1', minSelections: 1, maxSelections: 1 },
            { code: 'G', name: 'g2', minSelections: 1, maxSelections: 1 },
          ],
          options: [],
        }),
      /VEHICLE\.DUPLICATE_GROUP/,
    );
  });

  it('rejects invalid cardinality', () => {
    const base = (group: {
      code: string;
      name: string;
      minSelections: number;
      maxSelections: number;
    }) => ({
      sku: 'X-1',
      make: 'A',
      model: 'B',
      trim: 'C',
      modelYear: 2025,
      basePrice: Money.of(1),
      optionGroups: [group],
      options: [],
    });
    assert.throws(
      () =>
        new VehicleDefinition(base({ code: 'G', name: 'g', minSelections: -1, maxSelections: 1 })),
      /VEHICLE\.INVALID_CARDINALITY/,
    );
    assert.throws(
      () =>
        new VehicleDefinition(base({ code: 'G', name: 'g', minSelections: 2, maxSelections: 1 })),
      /VEHICLE\.INVALID_CARDINALITY/,
    );
    assert.throws(
      () =>
        new VehicleDefinition(
          base({ code: 'G', name: 'g', minSelections: 1.5, maxSelections: 1.5 }),
        ),
      /VEHICLE\.INVALID_CARDINALITY/,
    );
    assert.throws(
      () =>
        new VehicleDefinition(base({ code: 'G', name: 'g', minSelections: 0, maxSelections: 1.5 })),
      /VEHICLE\.INVALID_CARDINALITY/,
    );
  });

  it('looks up groups, options and group membership', () => {
    const ext = vehicle.groupByCode('EXT');
    assert.equal(ext?.name, 'Exterior color');
    assert.equal(vehicle.groupByCode('GHOST'), undefined);

    const red = vehicle.optionByCode('EXT_RED');
    assert.equal(red?.name, 'Red');
    assert.equal(vehicle.optionByCode('GHOST'), undefined);

    const wheels = vehicle.optionsOfGroup('WHEELS');
    assert.deepEqual(
      wheels.map((o) => o.code),
      ['WHEEL_18', 'WHEEL_20'],
    );
  });

  it('accepts definitions without constraints and with empty groups', () => {
    const simple = new VehicleDefinition({
      sku: 'X-1',
      make: 'A',
      model: 'B',
      trim: 'C',
      modelYear: 2025,
      basePrice: Money.of(1),
      optionGroups: [{ code: 'EMPTY', name: 'empty', minSelections: 0, maxSelections: 0 }],
      options: [],
    });
    assert.equal(simple.constraints.length, 0);
    assert.equal(simple.optionsOfGroup('EMPTY').length, 0);
    assert.equal(simple.groupByCode('EMPTY')?.name, 'empty');
  });
});

describe('Configuration', () => {
  it('rejects duplicate option codes', () => {
    assert.throws(
      () =>
        new VehicleDefinition({
          sku: 'X-1',
          make: 'A',
          model: 'B',
          trim: 'C',
          modelYear: 2025,
          basePrice: Money.of(1),
          optionGroups: [{ code: 'G', name: 'G', minSelections: 1, maxSelections: 1 }],
          options: [
            new Option('DUP', 'a', Money.of(0), 'G'),
            new Option('DUP', 'b', Money.of(0), 'G'),
          ],
        }),
      /DUPLICATE_OPTION/,
    );
  });

  it('rejects options bound to an unknown group', () => {
    assert.throws(
      () =>
        new VehicleDefinition({
          sku: 'X-1',
          make: 'A',
          model: 'B',
          trim: 'C',
          modelYear: 2025,
          basePrice: Money.of(1),
          optionGroups: [],
          options: [new Option('OP', 'o', Money.of(0), 'GHOST')],
        }),
      /OPTION_UNKNOWN_GROUP/,
    );
  });

  it('rejects maxSelections greater than group size', () => {
    assert.throws(
      () =>
        new VehicleDefinition({
          sku: 'X-1',
          make: 'A',
          model: 'B',
          trim: 'C',
          modelYear: 2025,
          basePrice: Money.of(1),
          optionGroups: [{ code: 'G', name: 'G', minSelections: 0, maxSelections: 2 }],
          options: [new Option('OP', 'o', Money.of(0), 'G')],
        }),
      /CARDINALITY_EXCEEDS_GROUP_SIZE/,
    );
  });

  it('rejects constraints referencing unknown options', () => {
    assert.throws(
      () =>
        new VehicleDefinition({
          sku: 'X-1',
          make: 'A',
          model: 'B',
          trim: 'C',
          modelYear: 2025,
          basePrice: Money.of(1),
          optionGroups: [{ code: 'G', name: 'G', minSelections: 1, maxSelections: 1 }],
          options: [new Option('OP', 'o', Money.of(0), 'G')],
          constraints: [
            {
              kind: 'requires',
              when: 'OP',
              requires: ['NOPE'],
              message: 'broken',
            },
          ],
        }),
      /CONSTRAINT_UNKNOWN_OPTION/,
    );
  });
});

describe('Configuration', () => {
  const service = new ConfiguratorService({ idFactory: () => 'cfg-1' });

  it('starts invalid until the required groups are filled', () => {
    const configuration = service.createConfiguration(vehicle);
    const report = service.report(configuration);
    assert.equal(report.isValid, false);
    const codes = report.violations.map((v) => v.code);
    assert.ok(codes.includes('GROUP.UNDERFLOW:EXT'));
    assert.ok(codes.includes('GROUP.UNDERFLOW:WHEELS'));
    assert.ok(codes.includes('GROUP.UNDERFLOW:INT'));
  });

  it('becomes valid once every required group is chosen', () => {
    const configuration = service.createConfiguration(vehicle);
    service.selectOption(configuration, 'EXT_BLACK');
    service.selectOption(configuration, 'WHEEL_20');
    service.selectOption(configuration, 'INT_WHITE');
    assert.ok(service.report(configuration).isValid);
  });

  it('prices base + selected options', () => {
    const configuration = service.createConfiguration(vehicle);
    service.selectOption(configuration, 'EXT_RED'); // 1_500
    service.selectOption(configuration, 'WHEEL_20'); // 2_500
    service.selectOption(configuration, 'INT_WHITE'); // 1_000
    const breakdown = configuration.priceBreakdown();
    assert.equal(breakdown.basePrice.amountCents, 4_500_000);
    assert.equal(breakdown.optionsTotal.amountCents, 500_000); // 1_500 + 2_500 + 1_000 dollars
    assert.equal(configuration.totalPrice().amountCents, 5_000_000);
    assert.equal(breakdown.deliveryCharge.amountCents, 0);
  });

  it('includes delivery charges in the breakdown and snapshot', () => {
    const deliveryVehicle = new VehicleDefinition({
      sku: 'X-DELIVERY',
      make: 'A',
      model: 'B',
      trim: 'C',
      modelYear: 2025,
      basePrice: Money.of(100),
      deliveryCharge: Money.of(10),
      optionGroups: [{ code: 'G', name: 'Group', minSelections: 1, maxSelections: 1 }],
      options: [new Option('OPT', 'Option', Money.of(5), 'G')],
    });
    const configuration = service.createConfiguration(deliveryVehicle);
    assert.ok(service.selectOption(configuration, 'OPT').ok);

    const breakdown = configuration.priceBreakdown();
    assert.equal(breakdown.deliveryCharge.amountCents, 1_000);
    assert.equal(breakdown.total.amountCents, 11_500);
    assert.equal(configuration.toSnapshot().deliveryCharge.amountCents, 1_000);
  });

  it('enforces requires-constraints', () => {
    const configuration = service.createConfiguration(vehicle);
    service.selectOption(configuration, 'EXT_BLACK');
    service.selectOption(configuration, 'WHEEL_18');
    service.selectOption(configuration, 'INT_BLACK');
    service.selectOption(configuration, 'PKG_TOW');

    const violations = configuration.constraintViolations();
    assert.ok(
      violations.some((v) => v.code === 'CONSTRAINT.REQUIRES:PKG_TOW'),
      'tow package should require the tow hitch',
    );
    assert.ok(!service.report(configuration).isValid);

    service.selectOption(configuration, 'ACC_TOW_HITCH');
    assert.ok(service.report(configuration).isValid);
  });

  it('enforces excludes-constraints and group overflow', () => {
    const configuration = service.createConfiguration(vehicle);
    service.selectOption(configuration, 'EXT_BLACK');
    service.selectOption(configuration, 'WHEEL_18');
    service.selectOption(configuration, 'INT_BLACK');
    service.selectOption(configuration, 'PKG_SPORT');
    service.selectOption(configuration, 'PKG_COMFORT');
    service.selectOption(configuration, 'PKG_TOW');

    const codes = configuration.constraintViolations().map((v) => v.code);
    assert.ok(codes.includes('CONSTRAINT.EXCLUDES:PKG_SPORT'));
    assert.ok(codes.includes('GROUP.OVERFLOW:PKG'));

    service.deselectOption(configuration, 'PKG_TOW');
    service.deselectOption(configuration, 'PKG_SPORT');
    assert.ok(service.report(configuration).isValid);
  });

  it('rejects selecting the same option twice and unknown options', () => {
    const configuration = service.createConfiguration(vehicle);
    const first = service.selectOption(configuration, 'EXT_BLACK');
    assert.ok(first.ok);
    const dup = service.selectOption(configuration, 'EXT_BLACK');
    assert.ok(!dup.ok);
    if (!dup.ok) assert.equal(dup.error.code, 'CONFIGURATION.ALREADY_SELECTED');

    const unknown = service.selectOption(configuration, 'EXT_PINK');
    assert.ok(!unknown.ok);
    if (!unknown.ok) assert.equal(unknown.error.code, 'CONFIGURATION.UNKNOWN_OPTION');
  });

  it('cannot finalize an invalid configuration', () => {
    const configuration = service.createConfiguration(vehicle);
    service.selectOption(configuration, 'EXT_BLACK');
    const result = service.finalize(configuration);
    assert.ok(!result.ok);
    if (!result.ok) assert.equal(result.error.code, 'CONFIGURATION.INVALID');
  });

  it('finalizes a valid configuration and freezes it', () => {
    const configuration = service.createConfiguration(vehicle);
    service.selectOption(configuration, 'EXT_BLACK');
    service.selectOption(configuration, 'WHEEL_20');
    service.selectOption(configuration, 'INT_WHITE');

    const finalized = service.finalize(configuration);
    assert.ok(finalized.ok);
    assert.equal(configuration.isFinalized, true);

    const modify = service.selectOption(configuration, 'PKG_COMFORT');
    assert.ok(!modify.ok);
    if (!modify.ok) assert.equal(modify.error.code, 'CONFIGURATION.FINALIZED');

    const again = service.finalize(configuration);
    assert.ok(!again.ok);
  });

  it('records and publishes domain events', () => {
    const published: DomainEvent[] = [];
    const svc = new ConfiguratorService({
      idFactory: () => 'cfg-events',
      publisher: { publish: (events) => published.push(...events) },
    });
    const configuration = svc.createConfiguration(vehicle);
    svc.selectOption(configuration, 'EXT_BLACK');
    svc.selectOption(configuration, 'WHEEL_18');
    svc.selectOption(configuration, 'INT_BLACK');
    svc.finalize(configuration);

    const types = published.map((e) => e.type);
    assert.ok(types.includes('configuration.option-selected'));
    assert.ok(types.includes('configuration.finalized'));
    assert.equal(published[0]!.aggregateId, 'cfg-events');
    assert.equal(configuration.drainEvents().length, 0, 'events should be drained after publish');
  });

  it('exposes an immutable snapshot', () => {
    const configuration = service.createConfiguration(vehicle);
    service.selectOption(configuration, 'EXT_BLUE');
    service.selectOption(configuration, 'WHEEL_18');
    service.selectOption(configuration, 'INT_BLACK');
    const snapshot = configuration.toSnapshot();
    assert.equal(snapshot.vehicleSku, 'AUR-SEDAN-LR-2025');
    assert.deepEqual(snapshot.optionCodes, ['EXT_BLUE', 'WHEEL_18', 'INT_BLACK']);
    assert.equal(snapshot.total.amountCents, 4_600_000); // 45_000 + 1_000 dollars
    assert.ok(snapshot.optionCodes !== configuration.selectedOptionCodes());
  });

  it('exposes selection queries', () => {
    const configuration = service.createConfiguration(vehicle);
    service.selectOption(configuration, 'EXT_BLACK');
    service.selectOption(configuration, 'WHEEL_20');

    assert.deepEqual(configuration.selectedOptionCodes(), ['EXT_BLACK', 'WHEEL_20']);
    assert.deepEqual(
      configuration.selectedOptions().map((o) => o.code),
      ['EXT_BLACK', 'WHEEL_20'],
    );
    assert.equal(configuration.hasOption('EXT_BLACK'), true);
    assert.equal(configuration.hasOption('PKG_TOW'), false);
    assert.equal(configuration.isFinalized, false);
  });

  it('isValid() reflects the constraint state directly', () => {
    const configuration = service.createConfiguration(vehicle);
    assert.equal(configuration.isValid(), false);
    service.selectOption(configuration, 'EXT_BLACK');
    service.selectOption(configuration, 'WHEEL_18');
    service.selectOption(configuration, 'INT_BLACK');
    assert.equal(configuration.isValid(), true);
  });

  it('rejects deselecting options that are not selected', () => {
    const configuration = service.createConfiguration(vehicle);
    const result = service.deselectOption(configuration, 'EXT_BLACK');
    assert.ok(!result.ok);
    if (!result.ok) assert.equal(result.error.code, 'CONFIGURATION.NOT_SELECTED');
  });

  it('rejects every mutation after finalization', () => {
    const configuration = service.createConfiguration(vehicle);
    service.selectOption(configuration, 'EXT_BLACK');
    service.selectOption(configuration, 'WHEEL_18');
    service.selectOption(configuration, 'INT_BLACK');
    assert.ok(service.finalize(configuration).ok);

    const select = service.selectOption(configuration, 'PKG_COMFORT');
    assert.ok(!select.ok);
    if (!select.ok) assert.equal(select.error.code, 'CONFIGURATION.FINALIZED');

    const deselect = service.deselectOption(configuration, 'EXT_BLACK');
    assert.ok(!deselect.ok);
    if (!deselect.ok) assert.equal(deselect.error.code, 'CONFIGURATION.FINALIZED');
  });

  it('create() defaults the clock when not provided', () => {
    const configuration = Configuration.create('cfg-clockless', vehicle);
    const result = configuration.select('EXT_BLACK');
    assert.ok(result.ok);
    assert.equal(configuration.drainEvents().length, 1);
  });

  it('uses crypto.randomUUID when available for default ids', () => {
    const svc = new ConfiguratorService();
    const configuration = svc.createConfiguration(vehicle);
    assert.match(configuration.id, /^[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it('falls back to the default id factory without crypto.randomUUID', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      // @ts-expect-error - temporarily removing the crypto global to exercise the fallback
      delete globalThis.crypto;
      const svc = new ConfiguratorService();
      const configuration = svc.createConfiguration(vehicle);
      assert.match(configuration.id, /^cfg_/);
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
    }
  });
});

describe('Configuration aggregate events via drainEvents', () => {
  it('records events on the aggregate until drained', () => {
    const configuration = Configuration.create(
      'cfg-drain',
      vehicle,
      () => new Date('2025-01-06T08:00:00'),
    );
    configuration.select('EXT_BLACK');
    const events = configuration.drainEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0]!.type, 'configuration.option-selected');
    assert.equal((events[0]! as unknown as { optionCode: string }).optionCode, 'EXT_BLACK');
    assert.equal(configuration.drainEvents().length, 0);
  });
});
