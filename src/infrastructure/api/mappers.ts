import type { OptionConstraint } from '../../domain/configurator/constraints';
import { Option, VehicleDefinition } from '../../domain/configurator/vehicle';
import { DomainError } from '../../domain/shared/errors';
import type { Currency } from '../../domain/shared/money';
import { Money } from '../../domain/shared/money';
import { Dealer } from '../../domain/showroom/dealer';
import type {
  ConstraintDto,
  DealerDto,
  DealerPayload,
  OptionDto,
  OptionGroupDto,
  VehicleCatalogPayload,
  VehicleDto,
} from './dto';

const CURRENCY_CODES: readonly string[] = ['USD', 'EUR', 'GBP', 'JPY'];

/** Converts a wire amount (integer cents + currency string) into domain Money. */
export function toMoney(amountCents: number, currency: string): Money {
  if (!Number.isInteger(amountCents)) {
    throw new DomainError(
      'API.INVALID_AMOUNT',
      `API amount must be an integer number of cents (got ${amountCents})`,
    );
  }
  if (!CURRENCY_CODES.includes(currency)) {
    throw new DomainError(
      'API.INVALID_CURRENCY',
      `API returned an unsupported currency "${currency}"`,
    );
  }
  return Money.cents(amountCents, currency as Currency);
}

/** Maps a wire vehicle into a domain VehicleDefinition; invariants are enforced by the domain constructor. */
export function toVehicleDefinition(dto: VehicleDto): VehicleDefinition {
  return new VehicleDefinition({
    sku: dto.sku,
    make: dto.make,
    model: dto.model,
    trim: dto.trim,
    modelYear: dto.modelYear,
    basePrice: toMoney(dto.basePriceCents, dto.currency),
    deliveryCharge: toMoney(dto.deliveryChargeCents, dto.currency),
    optionGroups: dto.optionGroups.map(toOptionGroup),
    options: dto.options.map(
      (option: OptionDto) =>
        new Option(
          option.code,
          option.name,
          toMoney(option.priceCents, dto.currency),
          option.groupCode,
        ),
    ),
    constraints: dto.constraints?.map(toConstraint),
  });
}

export function toConstraint(dto: ConstraintDto): OptionConstraint {
  return dto.kind === 'requires'
    ? { kind: 'requires', when: dto.when, message: dto.message, requires: dto.requires ?? [] }
    : { kind: 'excludes', when: dto.when, message: dto.message, excludes: dto.excludes ?? [] };
}

export function toDealer(dto: DealerDto): Dealer {
  return new Dealer(dto.id, dto.name, dto.location);
}

// --- Payload guards ---------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new DomainError('API.INVALID_PAYLOAD', 'API payload must be a JSON object');
  }
  return value;
}

export function parseVehicleCatalogPayload(value: unknown): VehicleCatalogPayload {
  const record = requireRecord(value);
  if (!Array.isArray(record.vehicles)) {
    throw new DomainError(
      'API.INVALID_PAYLOAD',
      'Vehicle catalog payload must contain a "vehicles" array',
    );
  }
  return value as VehicleCatalogPayload;
}

export function parseVehicle(value: unknown): VehicleDto {
  const record = requireRecord(value);
  if (typeof record.sku !== 'string') {
    throw new DomainError('API.INVALID_PAYLOAD', 'Vehicle payload must contain a "sku" string');
  }
  return value as VehicleDto;
}

export function parseDealerPayload(value: unknown): DealerPayload {
  const record = requireRecord(value);
  if (!Array.isArray(record.dealers)) {
    throw new DomainError('API.INVALID_PAYLOAD', 'Dealer payload must contain a "dealers" array');
  }
  return value as DealerPayload;
}

export function parseDealer(value: unknown): DealerDto {
  const record = requireRecord(value);
  if (typeof record.id !== 'string') {
    throw new DomainError('API.INVALID_PAYLOAD', 'Dealer payload must contain an "id" string');
  }
  return value as DealerDto;
}

function toOptionGroup(dto: OptionGroupDto): {
  readonly code: string;
  readonly name: string;
  readonly minSelections: number;
  readonly maxSelections: number;
} {
  return {
    code: dto.code,
    name: dto.name,
    minSelections: dto.minSelections,
    maxSelections: dto.maxSelections,
  };
}
