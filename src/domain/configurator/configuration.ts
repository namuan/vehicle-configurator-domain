import type { DomainEvent } from '../shared/entity';
import { AggregateRoot } from '../shared/entity';
import { DomainError } from '../shared/errors';
import type { Money } from '../shared/money';
import { fail, ok, type Result } from '../shared/result';
import type { ConstraintViolation } from './constraints';
import { evaluateAll } from './constraints';
import type { PriceBreakdown } from './price-calculator';
import { calculatePrice } from './price-calculator';
import type { Option, VehicleDefinition } from './vehicle';

export interface ConfigurationOptionSelected extends DomainEvent {
  readonly type: 'configuration.option-selected';
  readonly optionCode: string;
}

export interface ConfigurationOptionDeselected extends DomainEvent {
  readonly type: 'configuration.option-deselected';
  readonly optionCode: string;
}

export interface ConfigurationFinalized extends DomainEvent {
  readonly type: 'configuration.finalized';
  readonly snapshot: ConfigurationSnapshot;
}

/** Immutable record of a finished configuration, safe to share across modules. */
export interface ConfigurationSnapshot {
  readonly configurationId: string;
  readonly vehicleSku: string;
  readonly optionCodes: readonly string[];
  readonly basePrice: Money;
  readonly deliveryCharge: Money;
  readonly optionsTotal: Money;
  readonly total: Money;
}

/**
 * The Configurator aggregate root. Holds the current option selection for one
 * vehicle, enforces its own state machine (mutable → finalized), and emits
 * domain events. It never talks to infrastructure.
 */
export class Configuration extends AggregateRoot<string> {
  private readonly selectedCodes: string[] = [];
  private finalizedFlag = false;

  private constructor(
    id: string,
    readonly vehicle: VehicleDefinition,
    private readonly now: () => Date,
  ) {
    super(id);
  }

  static create(
    id: string,
    vehicle: VehicleDefinition,
    now: () => Date = () => new Date(),
  ): Configuration {
    return new Configuration(id, vehicle, now);
  }

  get isFinalized(): boolean {
    return this.finalizedFlag;
  }

  selectedOptionCodes(): readonly string[] {
    return [...this.selectedCodes];
  }

  selectedOptions(): readonly Option[] {
    return this.vehicle.options.filter((o) => this.selectedCodes.includes(o.code));
  }

  hasOption(code: string): boolean {
    return this.selectedCodes.includes(code);
  }

  select(optionCode: string): Result<Configuration> {
    if (this.finalizedFlag) {
      return fail(this.finalizedError());
    }
    const option = this.vehicle.optionByCode(optionCode);
    if (!option) {
      return fail(
        new DomainError(
          'CONFIGURATION.UNKNOWN_OPTION',
          `Option "${optionCode}" is not offered on ${this.vehicle.sku}`,
          { optionCode },
        ),
      );
    }
    if (this.selectedCodes.includes(optionCode)) {
      return fail(
        new DomainError(
          'CONFIGURATION.ALREADY_SELECTED',
          `Option "${optionCode}" is already selected`,
          { optionCode },
        ),
      );
    }
    this.selectedCodes.push(optionCode);
    this.record({
      type: 'configuration.option-selected',
      aggregateId: this.id,
      occurredAt: this.now(),
      optionCode,
    });
    return ok(this);
  }

  deselect(optionCode: string): Result<Configuration> {
    if (this.finalizedFlag) {
      return fail(this.finalizedError());
    }
    const index = this.selectedCodes.indexOf(optionCode);
    if (index < 0) {
      return fail(
        new DomainError('CONFIGURATION.NOT_SELECTED', `Option "${optionCode}" is not selected`, {
          optionCode,
        }),
      );
    }
    this.selectedCodes.splice(index, 1);
    this.record({
      type: 'configuration.option-deselected',
      aggregateId: this.id,
      occurredAt: this.now(),
      optionCode,
    });
    return ok(this);
  }

  constraintViolations(): ConstraintViolation[] {
    return evaluateAll(this.vehicle, new Set(this.selectedCodes));
  }

  isValid(): boolean {
    return this.constraintViolations().length === 0;
  }

  priceBreakdown(): PriceBreakdown {
    return calculatePrice(this.vehicle, new Set(this.selectedCodes));
  }

  totalPrice(): Money {
    return this.priceBreakdown().total;
  }

  toSnapshot(): ConfigurationSnapshot {
    const breakdown = this.priceBreakdown();
    return {
      configurationId: this.id,
      vehicleSku: this.vehicle.sku,
      optionCodes: [...this.selectedCodes],
      basePrice: breakdown.basePrice,
      deliveryCharge: breakdown.deliveryCharge,
      optionsTotal: breakdown.optionsTotal,
      total: breakdown.total,
    };
  }

  /** Freezes the configuration. Only valid configurations can be finalized. */
  finalize(): Result<Configuration> {
    if (this.finalizedFlag) {
      return fail(this.finalizedError());
    }
    const violations = this.constraintViolations();
    if (violations.length > 0) {
      return fail(
        new DomainError(
          'CONFIGURATION.INVALID',
          'Configuration cannot be finalized with constraint violations',
          { violations },
        ),
      );
    }
    this.finalizedFlag = true;
    this.record({
      type: 'configuration.finalized',
      aggregateId: this.id,
      occurredAt: this.now(),
      snapshot: this.toSnapshot(),
    });
    return ok(this);
  }

  private finalizedError(): DomainError {
    return new DomainError(
      'CONFIGURATION.FINALIZED',
      'Configuration is finalized and can no longer be modified',
      { configurationId: this.id },
    );
  }
}
