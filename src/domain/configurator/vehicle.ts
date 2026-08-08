import { DomainError } from '../shared/errors';
import { Money } from '../shared/money';
import type { OptionConstraint } from './constraints';

const OPTION_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,31}$/;
const SKU_PATTERN = /^[A-Z0-9-]{2,32}$/;

/**
 * A family of mutually comparable choices (e.g. Exterior color, Wheels,
 * Packages). Cardinality rules live on the group:
 *   - `minSelections = 1, maxSelections = 1` → exactly one required (radio).
 *   - `minSelections = 0, maxSelections = 2` → up to two optional picks.
 */
export interface OptionGroup {
  readonly code: string;
  readonly name: string;
  readonly minSelections: number;
  readonly maxSelections: number;
}

/** A single purchasable configuration option, always bound to a group. */
export class Option {
  constructor(
    readonly code: string,
    readonly name: string,
    readonly price: Money,
    readonly groupCode: string,
  ) {
    if (!OPTION_CODE_PATTERN.test(code)) {
      throw new DomainError('OPTION.INVALID_CODE', `Invalid option code: "${code}"`, { code });
    }
    if (!name.trim()) {
      throw new DomainError('OPTION.INVALID_NAME', 'Option name must not be empty');
    }
    if (price.isNegative) {
      throw new DomainError(
        'OPTION.NEGATIVE_PRICE',
        `Option "${code}" cannot have a negative price`,
        { code, price: price.amountCents },
      );
    }
  }

  equals(other: Option): boolean {
    return this.code === other.code;
  }
}

export interface VehicleDefinitionInput {
  readonly sku: string;
  readonly make: string;
  readonly model: string;
  readonly trim: string;
  readonly modelYear: number;
  readonly basePrice: Money;
  /** Mandatory destination/delivery charge for this vehicle configuration. */
  readonly deliveryCharge?: Money;
  readonly optionGroups: readonly OptionGroup[];
  readonly options: readonly Option[];
  /** Compatibility rules between options; optional. */
  readonly constraints?: readonly OptionConstraint[];
}

/**
 * A configurable model in the catalog (e.g. "Model Y Long Range"). Immutable
 * once constructed; the constructor enforces structural invariants so a
 * broken definition cannot enter the system.
 */
export class VehicleDefinition {
  readonly sku: string;
  readonly make: string;
  readonly model: string;
  readonly trim: string;
  readonly modelYear: number;
  readonly basePrice: Money;
  readonly deliveryCharge: Money;
  readonly optionGroups: readonly OptionGroup[];
  readonly options: readonly Option[];
  readonly constraints: readonly OptionConstraint[];

  private readonly groupIndex = new Map<string, OptionGroup>();
  private readonly optionIndex = new Map<string, Option>();

  constructor(input: VehicleDefinitionInput) {
    validateInvariants(input);

    this.sku = input.sku;
    this.make = input.make;
    this.model = input.model;
    this.trim = input.trim;
    this.modelYear = input.modelYear;
    this.basePrice = input.basePrice;
    this.deliveryCharge = input.deliveryCharge ?? Money.cents(0, input.basePrice.currency);
    this.optionGroups = input.optionGroups;
    this.options = input.options;
    this.constraints = input.constraints ?? [];

    for (const group of this.optionGroups) this.groupIndex.set(group.code, group);
    for (const option of this.options) this.optionIndex.set(option.code, option);
  }

  groupByCode(code: string): OptionGroup | undefined {
    return this.groupIndex.get(code);
  }

  optionByCode(code: string): Option | undefined {
    return this.optionIndex.get(code);
  }

  optionsOfGroup(groupCode: string): readonly Option[] {
    return this.options.filter((o) => o.groupCode === groupCode);
  }
}

function validateInvariants(input: VehicleDefinitionInput): void {
  const err = (code: string, message: string): never => {
    throw new DomainError(code, message);
  };

  if (!SKU_PATTERN.test(input.sku)) {
    err('VEHICLE.INVALID_SKU', `Invalid vehicle SKU: "${input.sku}"`);
  }
  if (!input.make.trim() || !input.model.trim() || !input.trim.trim()) {
    err('VEHICLE.INVALID_NAME', 'make, model and trim must not be empty');
  }
  if (!Number.isInteger(input.modelYear) || input.modelYear < 1900 || input.modelYear > 2100) {
    err('VEHICLE.INVALID_MODEL_YEAR', `Invalid model year: ${input.modelYear}`);
  }
  if (input.basePrice.isNegative) {
    err('VEHICLE.NEGATIVE_BASE_PRICE', 'Base price must not be negative');
  }
  if (input.deliveryCharge?.isNegative) {
    err('VEHICLE.NEGATIVE_DELIVERY_CHARGE', 'Delivery charge must not be negative');
  }
  if (input.deliveryCharge && input.deliveryCharge.currency !== input.basePrice.currency) {
    err('VEHICLE.DELIVERY_CURRENCY_MISMATCH', 'Delivery charge must use the base price currency');
  }

  const groupCodes = new Set<string>();
  for (const group of input.optionGroups) {
    if (groupCodes.has(group.code)) {
      err('VEHICLE.DUPLICATE_GROUP', `Duplicate option group code: ${group.code}`);
    }
    groupCodes.add(group.code);
    if (
      !Number.isInteger(group.minSelections) ||
      !Number.isInteger(group.maxSelections) ||
      group.minSelections < 0 ||
      group.maxSelections < group.minSelections
    ) {
      err(
        'VEHICLE.INVALID_CARDINALITY',
        `Group ${group.code}: need 0 <= minSelections <= maxSelections`,
      );
    }
  }

  const optionCodes = new Set<string>();
  const perGroupCount = new Map<string, number>();
  for (const option of input.options) {
    if (optionCodes.has(option.code)) {
      err('VEHICLE.DUPLICATE_OPTION', `Duplicate option code: ${option.code}`);
    }
    optionCodes.add(option.code);
    if (!groupCodes.has(option.groupCode)) {
      err(
        'VEHICLE.OPTION_UNKNOWN_GROUP',
        `Option ${option.code} references unknown group ${option.groupCode}`,
      );
    }
    perGroupCount.set(option.groupCode, (perGroupCount.get(option.groupCode) ?? 0) + 1);
  }

  for (const group of input.optionGroups) {
    const size = perGroupCount.get(group.code) ?? 0;
    if (group.maxSelections > size) {
      err(
        'VEHICLE.CARDINALITY_EXCEEDS_GROUP_SIZE',
        `Group ${group.code}: maxSelections (${group.maxSelections}) exceeds group size (${size})`,
      );
    }
  }

  for (const constraint of input.constraints ?? []) {
    const referenced =
      constraint.kind === 'requires'
        ? [constraint.when, ...constraint.requires]
        : [constraint.when, ...constraint.excludes];
    const missing = referenced.filter((code) => !optionCodes.has(code));
    if (missing.length > 0) {
      err(
        'VEHICLE.CONSTRAINT_UNKNOWN_OPTION',
        `Constraint on ${constraint.when} references unknown options: ${missing.join(', ')}`,
      );
    }
  }
}
