/**
 * Money as an immutable value object. Amounts are stored as integer minor
 * units (cents) so floating-point rounding can never corrupt pricing.
 */
export type Currency = 'USD' | 'EUR' | 'GBP' | 'JPY';

const CURRENCY_DECIMALS: Readonly<Record<Currency, number>> = {
  USD: 2,
  EUR: 2,
  GBP: 2,
  JPY: 0,
};

/** Decimal places for a currency, used by presentation layers to format amounts. */
export function currencyDecimals(currency: Currency): number {
  return CURRENCY_DECIMALS[currency];
}

export class Money {
  private constructor(
    readonly amountCents: number,
    readonly currency: Currency,
  ) {}

  /** Builds money from a major-unit amount, e.g. `Money.of(24999.99)`. */
  static of(amount: number, currency: Currency = 'USD'): Money {
    if (!Number.isFinite(amount)) {
      throw new Error('Money.of: amount must be a finite number');
    }
    const scale = CURRENCY_DECIMALS[currency];
    return new Money(Math.round(amount * 10 ** scale), currency);
  }

  /** Builds money from an integer minor-unit amount, e.g. `Money.cents(4999)`. */
  static cents(amountCents: number, currency: Currency = 'USD'): Money {
    if (!Number.isInteger(amountCents)) {
      throw new Error('Money.cents: amount must be an integer number of cents');
    }
    return new Money(amountCents, currency);
  }

  get isNegative(): boolean {
    return this.amountCents < 0;
  }

  get isZero(): boolean {
    return this.amountCents === 0;
  }

  plus(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amountCents + other.amountCents, this.currency);
  }

  minus(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amountCents - other.amountCents, this.currency);
  }

  times(factor: number): Money {
    if (!Number.isFinite(factor)) {
      throw new Error('Money.times: factor must be a finite number');
    }
    return new Money(Math.round(this.amountCents * factor), this.currency);
  }

  sum(others: readonly Money[]): Money {
    return others.reduce((acc, m) => acc.plus(m), this);
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.amountCents === other.amountCents;
  }

  /** -1, 0 or 1; only meaningful across the same currency. */
  compare(other: Money): -1 | 0 | 1 {
    this.assertSameCurrency(other);
    if (this.amountCents === other.amountCents) return 0;
    return this.amountCents < other.amountCents ? -1 : 1;
  }

  toString(): string {
    const scale = CURRENCY_DECIMALS[this.currency];
    return `${this.currency} ${(this.amountCents / 10 ** scale).toFixed(scale)}`;
  }

  private assertSameCurrency(other: Money): void {
    if (this.currency !== other.currency) {
      throw new Error(`Money: cannot combine ${this.currency} with ${other.currency}`);
    }
  }
}
