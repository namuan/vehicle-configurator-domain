import { Money, VehicleDefinition, Option } from '../src/index';
import type { OptionConstraint } from '../src/index';

/** Constraints shared by the configurator + showroom tests. */
export const CATALOG_CONSTRAINTS: readonly OptionConstraint[] = [
  {
    kind: 'requires',
    when: 'PKG_TOW',
    requires: ['ACC_TOW_HITCH'],
    message: 'The tow package requires the tow hitch accessory',
  },
  {
    kind: 'excludes',
    when: 'PKG_SPORT',
    excludes: ['PKG_COMFORT'],
    message: 'The sport and comfort packages cannot be combined',
  },
];

/** A small fictional catalog used throughout the tests and demo. */
export function buildAuroraSedan(): VehicleDefinition {
  return new VehicleDefinition({
    sku: 'AUR-SEDAN-LR-2025',
    make: 'Aurora',
    model: 'Sedan',
    trim: 'Long Range',
    modelYear: 2025,
    basePrice: Money.of(45000),
    optionGroups: [
      { code: 'EXT', name: 'Exterior color', minSelections: 1, maxSelections: 1 },
      { code: 'WHEELS', name: 'Wheels', minSelections: 1, maxSelections: 1 },
      { code: 'INT', name: 'Interior', minSelections: 1, maxSelections: 1 },
      { code: 'PKG', name: 'Packages', minSelections: 0, maxSelections: 2 },
      { code: 'ACC', name: 'Accessories', minSelections: 0, maxSelections: 2 },
    ],
    options: [
      new Option('EXT_BLACK', 'Black', Money.of(0), 'EXT'),
      new Option('EXT_RED', 'Red', Money.of(1500), 'EXT'),
      new Option('EXT_BLUE', 'Blue', Money.of(1000), 'EXT'),
      new Option('WHEEL_18', '18" Standard wheels', Money.of(0), 'WHEELS'),
      new Option('WHEEL_20', '20" Sport wheels', Money.of(2500), 'WHEELS'),
      new Option('INT_BLACK', 'Black interior', Money.of(0), 'INT'),
      new Option('INT_WHITE', 'White interior', Money.of(1000), 'INT'),
      new Option('PKG_COMFORT', 'Comfort package', Money.of(3000), 'PKG'),
      new Option('PKG_SPORT', 'Sport package', Money.of(2000), 'PKG'),
      new Option('PKG_TOW', 'Tow package', Money.of(750), 'PKG'),
      new Option('ACC_FLOOR', 'All-weather floor mats', Money.of(250), 'ACC'),
      new Option('ACC_TOW_HITCH', 'Tow hitch', Money.of(500), 'ACC'),
    ],
    constraints: CATALOG_CONSTRAINTS,
  });
}

/** A deterministic clock for tests. */
export class FakeClock {
  private current: Date;

  constructor(start: Date) {
    this.current = start;
  }

  now = (): Date => new Date(this.current);

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

/** Builds a structurally valid VIN by computing its position-9 check digit. */
export function vinWithCheckDigit(prefix8: string, suffix8: string): VIN {
  const partial = `${prefix8}0${suffix8}`;
  const digit = computeCheckDigit(partial);
  const created = VIN.create(`${prefix8}${digit}${suffix8}`);
  if (!created.ok) {
    throw new Error(`Fixture VIN failed validation: ${created.error.message}`);
  }
  return created.value;
}

import { VIN, computeCheckDigit } from '../src/index';
