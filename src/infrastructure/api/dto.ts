/**
 * Wire shapes returned by the upstream catalog and dealer APIs. Prices are
 * integer minor units (cents) plus a currency, mirroring the domain `Money`.
 */
export interface VehicleCatalogPayload {
  readonly vehicles: readonly VehicleDto[];
}

export interface VehicleDto {
  readonly sku: string;
  readonly make: string;
  readonly model: string;
  readonly trim: string;
  readonly modelYear: number;
  readonly basePriceCents: number;
  readonly deliveryChargeCents: number;
  readonly currency: string;
  readonly optionGroups: readonly OptionGroupDto[];
  readonly options: readonly OptionDto[];
  readonly constraints?: readonly ConstraintDto[];
}

export interface OptionGroupDto {
  readonly code: string;
  readonly name: string;
  readonly minSelections: number;
  readonly maxSelections: number;
}

export interface OptionDto {
  readonly code: string;
  readonly name: string;
  readonly priceCents: number;
  readonly groupCode: string;
}

export interface ConstraintDto {
  readonly kind: 'requires' | 'excludes';
  readonly when: string;
  readonly message: string;
  readonly requires?: readonly string[];
  readonly excludes?: readonly string[];
}

export interface DealerPayload {
  readonly dealers: readonly DealerDto[];
}

export interface DealerDto {
  readonly id: string;
  readonly name: string;
  readonly location: string;
}
