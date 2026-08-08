import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeCheckDigit, Money, TimeSlot, VIN } from '../src/index';

describe('Money', () => {
  it('stores amounts in integer cents', () => {
    const price = Money.of(24999.99);
    assert.equal(price.amountCents, 2_499_999);
    assert.equal(price.toString(), 'USD 24999.99');
  });

  it('rounds to the nearest cent', () => {
    assert.equal(Money.of(10.005).amountCents, 1001); // 10.005 -> 1001 cents
  });

  it('supports arithmetic', () => {
    const a = Money.of(100);
    const b = Money.of(23.5);
    assert.equal(a.plus(b).amountCents, 12_350);
    assert.equal(a.minus(b).amountCents, 7_650);
    assert.equal(a.times(3).amountCents, 30_000);
    assert.deepEqual(Money.cents(0).sum([a, b]).amountCents, 12_350);
  });

  it('rejects combining different currencies', () => {
    assert.throws(() => Money.of(1).plus(Money.of(1, 'EUR')), /cannot combine/);
  });

  it('compares within the same currency', () => {
    assert.equal(Money.of(5).compare(Money.of(10)), -1);
    assert.equal(Money.of(10).compare(Money.of(10)), 0);
    assert.equal(Money.of(15).compare(Money.of(10)), 1);
  });
});

describe('VIN', () => {
  it('accepts a well-known valid VIN', () => {
    const result = VIN.create('1M8GDM9AXKP042788');
    assert.ok(result.ok, result.ok ? '' : result.error.message);
    if (result.ok) assert.equal(result.value.toString(), '1M8GDM9AXKP042788');
  });

  it('computes the check digit consistently', () => {
    assert.equal(computeCheckDigit('1M8GDM9AXKP042788'), 'X');
  });

  it('rejects wrong lengths', () => {
    const result = VIN.create('1M8GDM9A');
    assert.ok(!result.ok);
    if (!result.ok) assert.equal(result.error.code, 'VIN.LENGTH');
  });

  it('rejects invalid characters (I, O, Q)', () => {
    const result = VIN.create('1M8GDMOAXKP042788');
    assert.ok(!result.ok);
    if (!result.ok) assert.equal(result.error.code, 'VIN.CHARSET');
  });

  it('rejects a corrupted check digit', () => {
    const result = VIN.create('1M8GDM9A0KP042788');
    assert.ok(!result.ok);
    if (!result.ok) assert.equal(result.error.code, 'VIN.CHECK_DIGIT');
  });
});

describe('TimeSlot', () => {
  it('computes duration and equality', () => {
    const start = new Date('2025-01-06T09:00:00');
    const slot = new TimeSlot(start, new Date('2025-01-06T09:30:00'));
    assert.equal(slot.durationMinutes, 30);
    assert.ok(slot.equals(new TimeSlot(start, new Date('2025-01-06T09:30:00'))));
  });

  it('detects overlap correctly', () => {
    const a = new TimeSlot(new Date('2025-01-06T09:00:00'), new Date('2025-01-06T09:30:00'));
    const overlapping = new TimeSlot(
      new Date('2025-01-06T09:15:00'),
      new Date('2025-01-06T09:45:00'),
    );
    const adjacent = new TimeSlot(new Date('2025-01-06T09:30:00'), new Date('2025-01-06T10:00:00'));
    assert.ok(a.overlaps(overlapping));
    assert.ok(!a.overlaps(adjacent)); // half-open: [start, end)
  });

  it('rejects end before start', () => {
    assert.throws(
      () => new TimeSlot(new Date('2025-01-06T10:00:00'), new Date('2025-01-06T09:00:00')),
      /strictly after/,
    );
  });
});
