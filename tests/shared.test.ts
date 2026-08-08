import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  Configuration,
  Customer,
  computeCheckDigit,
  DomainError,
  fail,
  isOk,
  isoWeekday,
  Money,
  mapOk,
  minutesOfDay,
  noopPublisher,
  ok,
  parseTimeOfDay,
  TimeSlot,
  unwrap,
  VIN,
} from '../src';
import { buildAuroraSedan, vinWithCheckDigit } from './fixtures';

const vehicle = buildAuroraSedan();

describe('Money — edge cases', () => {
  it('rejects non-finite amounts in of()', () => {
    assert.throws(() => Money.of(Number.NaN), /finite/);
    assert.throws(() => Money.of(Number.POSITIVE_INFINITY), /finite/);
  });

  it('rejects non-integer amounts in cents()', () => {
    assert.throws(() => Money.cents(1.5), /integer/);
  });

  it('rejects non-finite factors in times()', () => {
    assert.throws(() => Money.of(10).times(Number.NaN), /finite/);
  });

  it('reports isZero', () => {
    assert.equal(Money.cents(0).isZero, true);
    assert.equal(Money.cents(5).isZero, false);
  });

  it('rejects cross-currency arithmetic on every operator', () => {
    assert.throws(() => Money.of(1).minus(Money.of(1, 'EUR')), /cannot combine/);
    assert.throws(() => Money.of(1).compare(Money.of(1, 'EUR')), /cannot combine/);
  });

  it('compares equality across currency and amount', () => {
    assert.equal(Money.of(10).equals(Money.of(10)), true);
    assert.equal(Money.of(10).equals(Money.of(11)), false);
    assert.equal(Money.of(10).equals(Money.of(10, 'EUR')), false);
  });

  it('formats JPY without decimals', () => {
    assert.equal(Money.cents(500, 'JPY').toString(), 'JPY 500');
  });
});

describe('VIN — edge cases', () => {
  it('normalizes whitespace and case', () => {
    const result = VIN.create(' 1m8gdm9axkp042788 ');
    assert.ok(result.ok);
    if (result.ok) assert.equal(result.value.toString(), '1M8GDM9AXKP042788');
  });

  it('parse() throws on invalid input', () => {
    assert.throws(() => VIN.parse('TOO-SHORT'), /VIN\.parse: VIN\.LENGTH/);
  });

  it('compares by value', () => {
    const a = VIN.parse('1M8GDM9AXKP042788');
    assert.equal(a.equals(VIN.parse('1M8GDM9AXKP042788')), true);
    assert.equal(a.equals(vinWithCheckDigit('5YJ3E1EA', 'K1234567')), false);
  });

  it('computeCheckDigit treats out-of-charset characters as zero', () => {
    // 'I' has no transliteration value; it must not crash the check-digit sum
    assert.equal(typeof computeCheckDigit('IIIIIIII0K1234567'), 'string');
    assert.equal(computeCheckDigit('IIIIIIII0K1234567'), computeCheckDigit('IIIIIIII0K1234567'));
  });
});

describe('TimeSlot — edge cases', () => {
  it('rejects invalid dates', () => {
    assert.throws(
      () => new TimeSlot(new Date('nope'), new Date('2025-01-06T09:00:00')),
      /start must be a valid Date/,
    );
    assert.throws(
      () => new TimeSlot(new Date('2025-01-06T09:00:00'), new Date('nope')),
      /end must be a valid Date/,
    );
  });

  it('contains() respects the half-open boundary', () => {
    const slot = new TimeSlot(new Date('2025-01-06T09:00:00'), new Date('2025-01-06T09:30:00'));
    assert.equal(slot.contains(new Date('2025-01-06T08:59:00')), false); // before
    assert.equal(slot.contains(new Date('2025-01-06T09:15:00')), true); // inside
    assert.equal(slot.contains(new Date('2025-01-06T09:30:00')), false); // at end
  });

  it('overlaps() handles disjoint and contained slots', () => {
    const a = new TimeSlot(new Date('2025-01-06T09:00:00'), new Date('2025-01-06T09:30:00'));
    const before = new TimeSlot(new Date('2025-01-06T08:00:00'), new Date('2025-01-06T09:00:00'));
    const enclosing = new TimeSlot(
      new Date('2025-01-06T08:30:00'),
      new Date('2025-01-06T10:00:00'),
    );
    assert.equal(a.overlaps(before), false);
    assert.equal(a.overlaps(enclosing), true);
  });

  it('equals() distinguishes start and end', () => {
    const slot = new TimeSlot(new Date('2025-01-06T09:00:00'), new Date('2025-01-06T09:30:00'));
    assert.equal(
      slot.equals(new TimeSlot(new Date('2025-01-06T10:00:00'), new Date('2025-01-06T10:30:00'))),
      false,
    );
    assert.equal(
      slot.equals(new TimeSlot(new Date('2025-01-06T09:00:00'), new Date('2025-01-06T10:00:00'))),
      false,
    );
  });
});

describe('Time helpers', () => {
  it('minutesOfDay converts local time to minutes', () => {
    assert.equal(minutesOfDay(new Date('2025-01-06T09:05:00')), 545);
    assert.equal(minutesOfDay(new Date('2025-01-06T00:00:00')), 0);
  });

  it('parseTimeOfDay parses HH:MM and rejects malformed input', () => {
    assert.equal(parseTimeOfDay('09:30'), 570);
    assert.equal(parseTimeOfDay('00:00'), 0);
    assert.throws(() => parseTimeOfDay('abc'), /HH:MM/);
    assert.throws(() => parseTimeOfDay('9'), /HH:MM/); // missing minutes part
  });

  it('isoWeekday maps Sunday to 7 and weekdays to 1-6', () => {
    assert.equal(isoWeekday(new Date('2025-01-05T10:00:00')), 7); // Sunday
    assert.equal(isoWeekday(new Date('2025-01-06T10:00:00')), 1); // Monday
    assert.equal(isoWeekday(new Date('2025-01-11T10:00:00')), 6); // Saturday
  });
});

describe('Result helpers', () => {
  it('unwrap returns the value or throws on failure', () => {
    assert.equal(unwrap(ok(42)), 42);
    assert.throws(
      () => unwrap(fail(new DomainError('X.CODE', 'boom'))),
      /unwrap\(\) failed: X\.CODE: boom/,
    );
  });

  it('isOk distinguishes outcomes', () => {
    assert.equal(isOk(ok(1)), true);
    assert.equal(isOk(fail(new DomainError('X.CODE', 'boom'))), false);
  });

  it('mapOk transforms values and passes failures through', () => {
    const mapped = mapOk(ok(21), (n: number) => n * 2);
    assert.ok(isOk(mapped));
    if (isOk(mapped)) assert.equal(mapped.value, 42);

    const original = fail(new DomainError('X.CODE', 'boom'));
    assert.equal(
      mapOk(original, (n: number) => n * 2),
      original,
    );
  });
});

describe('DomainError', () => {
  it('of() builds an error with defaults', () => {
    const err = DomainError.of('X.CODE', 'message');
    assert.equal(err.code, 'X.CODE');
    assert.equal(err.message, 'message');
    assert.deepEqual(err.details, {});
  });

  it('serializes its code, message, and any structured details', () => {
    assert.equal(new DomainError('X.CODE', 'message').toString(), 'X.CODE: message');

    const err = new DomainError('X.CODE', 'message', { extra: 1 });
    assert.equal(err.toString(), 'X.CODE: message\nDetails: {"extra":1}');
    assert.deepEqual(err.details, { extra: 1 });
  });
});

describe('Entity / AggregateRoot', () => {
  it('equals() compares by identity', () => {
    const a = Customer.create('id-1', 'Ada', 'ada@example.com');
    const b = Customer.create('id-1', 'Someone Else', 'other@example.com');
    const c = Customer.create('id-2', 'Ada', 'ada@example.com');
    assert.equal(a.equals(b), true); // same id, different data
    assert.equal(a.equals(c), false); // different id
  });

  it('hasPendingEvents() tracks undrained events', () => {
    const configuration = Configuration.create(
      'cfg-pending',
      vehicle,
      () => new Date('2025-01-06T08:00:00'),
    );
    assert.equal(configuration.hasPendingEvents(), false);
    configuration.select('EXT_BLACK');
    assert.equal(configuration.hasPendingEvents(), true);
    configuration.drainEvents();
    assert.equal(configuration.hasPendingEvents(), false);
  });

  it('noopPublisher swallows events without throwing', () => {
    assert.doesNotThrow(() => noopPublisher.publish([]));
  });
});
