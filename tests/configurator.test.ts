import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  Money,
  VehicleDefinition,
  Option,
  ConfiguratorService,
  Configuration,
} from '../src/index';
import type { DomainEvent } from '../src/index';
import { buildAuroraSedan } from './fixtures';

const vehicle = buildAuroraSedan();

describe('VehicleDefinition invariants', () => {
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
});

describe('Configuration aggregate events via drainEvents', () => {
  it('records events on the aggregate until drained', () => {
    const configuration = Configuration.create('cfg-drain', vehicle, () => new Date('2025-01-06T08:00:00'));
    configuration.select('EXT_BLACK');
    const events = configuration.drainEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0]!.type, 'configuration.option-selected');
    assert.equal((events[0]! as unknown as { optionCode: string }).optionCode, 'EXT_BLACK');
    assert.equal(configuration.drainEvents().length, 0);
  });
});
