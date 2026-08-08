import type { Money } from '../shared/money';
import type { ConstraintViolation } from './constraints';

/** Validation + pricing summary for a configuration, produced by the service. */
export interface ConfigurationReport {
  readonly isValid: boolean;
  readonly violations: readonly ConstraintViolation[];
  readonly totalPrice: Money;
}
