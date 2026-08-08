import { Money } from '../shared/money';
import type { VehicleDefinition } from './vehicle';

export interface PriceLine {
  readonly optionCode: string;
  readonly optionName: string;
  readonly price: Money;
}

/** Immutable pricing summary; base + selected options. */
export interface PriceBreakdown {
  /** Manufacturer's suggested retail price before delivery and options. */
  readonly basePrice: Money;
  readonly deliveryCharge: Money;
  readonly optionLines: readonly PriceLine[];
  readonly optionsTotal: Money;
  readonly total: Money;
}

/**
 * Pure pricing function: sums base price and every selected option. No
 * discounts or taxes live here — those are policy, not part of the core
 * configurator model.
 */
export function calculatePrice(
  vehicle: VehicleDefinition,
  selected: ReadonlySet<string>,
): PriceBreakdown {
  const optionLines: PriceLine[] = vehicle.options
    .filter((option) => selected.has(option.code))
    .map((option) => ({
      optionCode: option.code,
      optionName: option.name,
      price: option.price,
    }));

  const optionsTotal = Money.cents(0, vehicle.basePrice.currency).sum(
    optionLines.map((line) => line.price),
  );

  return {
    basePrice: vehicle.basePrice,
    deliveryCharge: vehicle.deliveryCharge,
    optionLines,
    optionsTotal,
    total: vehicle.basePrice.plus(vehicle.deliveryCharge).plus(optionsTotal),
  };
}
