import type { Configuration, ConfigurationSnapshot } from '../domain/configurator/configuration';
import type { VehicleDefinition } from '../domain/configurator/vehicle';
import type { Cart, CartLine } from '../domain/enquiry/cart';
import { currencyDecimals, type Money } from '../domain/shared/money';

/**
 * Presentation models: immutable, plain-data projections of domain state that
 * the UI layer renders. The domain never knows these types exist.
 */

export type JourneyView =
  | CatalogStep
  | ConfigureStep
  | CartStep
  | DealerStep
  | CheckoutStep
  | DoneStep;

export interface Notice {
  readonly kind: 'error' | 'info';
  readonly message: string;
}

interface BaseStep {
  readonly notice?: Notice;
}

interface CatalogStep extends BaseStep {
  readonly kind: 'catalog';
  readonly vehicles: readonly VehicleCardView[];
}

interface VehicleCardView {
  readonly sku: string;
  readonly title: string;
  readonly modelYear: number;
  readonly basePrice: string;
  readonly deliveryCharge: string;
  readonly optionCount: number;
}

interface ConfigureStep extends BaseStep {
  readonly kind: 'configure';
  readonly configurationId: string;
  readonly vehicleTitle: string;
  readonly groups: readonly GroupView[];
  readonly pricing: PricingView;
  readonly violations: readonly string[];
  readonly isValid: boolean;
  readonly canFinalize: boolean;
}

interface GroupView {
  readonly code: string;
  readonly name: string;
  readonly hint: string;
  /** True when the group allows more than one selection (checkboxes vs radios). */
  readonly single: boolean;
  readonly options: readonly OptionView[];
}

interface OptionView {
  readonly code: string;
  readonly name: string;
  readonly price: string;
  readonly selected: boolean;
}

interface PricingView {
  readonly basePrice: string;
  readonly deliveryCharge: string;
  readonly lines: readonly { readonly name: string; readonly price: string }[];
  readonly optionsTotal: string;
  readonly total: string;
}

interface CartStep extends BaseStep {
  readonly kind: 'cart';
  readonly lines: readonly CartLineView[];
  readonly total: string;
  readonly count: number;
}

interface CartLineView {
  readonly sku: string;
  readonly title: string;
  readonly total: string;
  readonly optionNames: readonly string[];
}

interface DealerStep extends BaseStep {
  readonly kind: 'dealer';
  readonly dealers: readonly DealerView[];
  readonly selectedDealerId?: string;
}

interface DealerView {
  readonly id: string;
  readonly name: string;
  readonly location: string;
}

interface CheckoutStep extends BaseStep {
  readonly kind: 'checkout';
  readonly dealer: DealerView;
  readonly lines: readonly CartLineView[];
  readonly total: string;
  readonly form: CheckoutFormView;
}

export interface CheckoutFormView {
  readonly name: string;
  readonly email: string;
  readonly phone: string;
  readonly errors: Partial<Record<'name' | 'email' | 'phone', string>>;
}

export interface DoneStep extends BaseStep {
  readonly kind: 'done';
  readonly dealerName: string;
  readonly customerName: string;
  readonly email: string;
  readonly lines: readonly CartLineView[];
  readonly total: string;
  readonly submittedAt: string;
}

// --- Pure mapping functions (domain → view) ---------------------------------

/** Formats a Money as "USD 51,395.00" with thousands separators. */
export function fmtMoney(money: Money): string {
  const scale = currencyDecimals(money.currency);
  const whole = String(Math.floor(Math.abs(money.amountCents) / 10 ** scale));
  const fraction = String(Math.abs(money.amountCents) % 10 ** scale).padStart(scale, '0');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return scale === 0 ? `${money.currency} ${grouped}` : `${money.currency} ${grouped}.${fraction}`;
}

export function vehicleTitle(vehicle: VehicleDefinition): string {
  return `${vehicle.make} ${vehicle.model} ${vehicle.trim}`;
}

export function vehicleToCard(vehicle: VehicleDefinition): VehicleCardView {
  return {
    sku: vehicle.sku,
    title: vehicleTitle(vehicle),
    modelYear: vehicle.modelYear,
    basePrice: fmtMoney(vehicle.basePrice),
    deliveryCharge: fmtMoney(vehicle.deliveryCharge),
    optionCount: vehicle.options.length,
  };
}

export function configurationToStep(configuration: Configuration): ConfigureStep {
  const vehicle = configuration.vehicle;
  const groups: GroupView[] = vehicle.optionGroups.map((group) => ({
    code: group.code,
    name: group.name,
    hint: groupHint(group.minSelections, group.maxSelections),
    single: group.maxSelections === 1,
    options: vehicle.optionsOfGroup(group.code).map((option) => ({
      code: option.code,
      name: option.name,
      price: fmtMoney(option.price),
      selected: configuration.hasOption(option.code),
    })),
  }));
  const violations = configuration.constraintViolations().map((violation) => violation.message);
  return {
    kind: 'configure',
    configurationId: configuration.id,
    vehicleTitle: vehicleTitle(vehicle),
    groups,
    pricing: pricingToView(configuration),
    violations,
    isValid: violations.length === 0,
    canFinalize: violations.length === 0,
  };
}

export function pricingToView(configuration: Configuration): PricingView {
  const breakdown = configuration.priceBreakdown();
  return {
    basePrice: fmtMoney(breakdown.basePrice),
    deliveryCharge: fmtMoney(breakdown.deliveryCharge),
    lines: breakdown.optionLines.map((line) => ({
      name: line.optionName,
      price: fmtMoney(line.price),
    })),
    optionsTotal: fmtMoney(breakdown.optionsTotal),
    total: fmtMoney(breakdown.total),
  };
}

export function cartToStep(cart: Cart, vehicles: readonly VehicleDefinition[]): CartStep {
  const lines = cartLinesToView(cart.lines(), vehicles);
  return {
    kind: 'cart',
    lines,
    total: cartTotalText(cart),
    count: lines.length,
  };
}

/** Formats the cart total; falls back to a zero string for an empty cart. */
export function cartTotalText(cart: Cart): string {
  const total = cart.total();
  return total ? fmtMoney(total) : 'USD 0.00';
}

export function cartLinesToView(
  lines: readonly CartLine[],
  vehicles: readonly VehicleDefinition[],
): CartLineView[] {
  return lines.map((line) => cartLineToView(line, vehicles));
}

export function cartLineToView(
  line: CartLine,
  vehicles: readonly VehicleDefinition[],
): CartLineView {
  const snapshot: ConfigurationSnapshot = line.configuration;
  const vehicle = vehicles.find((candidate) => candidate.sku === snapshot.vehicleSku);
  const optionNames = snapshot.optionCodes.map((code) => vehicle?.optionByCode(code)?.name ?? code);
  return {
    sku: snapshot.vehicleSku,
    title: vehicle ? vehicleTitle(vehicle) : snapshot.vehicleSku,
    total: fmtMoney(snapshot.total),
    optionNames,
  };
}

function groupHint(minSelections: number, maxSelections: number): string {
  if (minSelections === 1 && maxSelections === 1) return 'choose one';
  if (minSelections === maxSelections) return `choose ${minSelections}`;
  if (minSelections === 0) return `up to ${maxSelections}`;
  return `choose ${minSelections}–${maxSelections}`;
}

export { groupHint };
