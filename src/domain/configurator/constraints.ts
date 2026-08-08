import type { VehicleDefinition } from './vehicle';

/**
 * Compatibility rules between options. Both rules are directional and only
 * fire when the `when` option is selected.
 *
 *   - `requires`: selecting `when` forces all codes in `requires`.
 *   - `excludes`: selecting `when` forbids every code in `excludes`.
 */
export type OptionConstraint =
  | {
      readonly kind: 'requires';
      readonly when: string;
      readonly message: string;
      readonly requires: readonly string[];
    }
  | {
      readonly kind: 'excludes';
      readonly when: string;
      readonly message: string;
      readonly excludes: readonly string[];
    };

/** A broken rule, e.g. a required option that is missing from the selection. */
export interface ConstraintViolation {
  /** Stable rule identifier, e.g. `CONSTRAINT.REQUIRES:PKG_TOW`. */
  readonly code: string;
  readonly message: string;
  readonly affectedCodes: readonly string[];
}

/** Evaluates group cardinality rules (min/max selections per group). */
export function evaluateGroupCardinality(
  vehicle: VehicleDefinition,
  selected: ReadonlySet<string>,
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];
  for (const group of vehicle.optionGroups) {
    const chosen = vehicle.options.filter(
      (o) => o.groupCode === group.code && selected.has(o.code),
    );
    if (chosen.length < group.minSelections) {
      violations.push({
        code: `GROUP.UNDERFLOW:${group.code}`,
        message: `${group.name}: select at least ${group.minSelections} option${group.minSelections === 1 ? '' : 's'}`,
        affectedCodes: [],
      });
    }
    if (chosen.length > group.maxSelections) {
      violations.push({
        code: `GROUP.OVERFLOW:${group.code}`,
        message: `${group.name}: select at most ${group.maxSelections} option${group.maxSelections === 1 ? '' : 's'}`,
        affectedCodes: chosen.filter((o) => o.groupCode === group.code).map((o) => o.code),
      });
    }
  }
  return violations;
}

/** Evaluates directional `requires` / `excludes` option constraints. */
export function evaluateConstraints(
  constraints: readonly OptionConstraint[],
  selected: ReadonlySet<string>,
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];
  for (const constraint of constraints) {
    if (constraint.kind === 'requires') {
      if (!selected.has(constraint.when)) continue;
      const missing = constraint.requires.filter((code) => !selected.has(code));
      if (missing.length > 0) {
        violations.push({
          code: `CONSTRAINT.REQUIRES:${constraint.when}`,
          message: constraint.message,
          affectedCodes: [constraint.when, ...missing],
        });
      }
    } else {
      if (!selected.has(constraint.when)) continue;
      const conflict = constraint.excludes.filter((code) => selected.has(code));
      if (conflict.length > 0) {
        violations.push({
          code: `CONSTRAINT.EXCLUDES:${constraint.when}`,
          message: constraint.message,
          affectedCodes: [constraint.when, ...conflict],
        });
      }
    }
  }
  return violations;
}

/** Full validation report for a selection against a vehicle definition. */
export function evaluateAll(
  vehicle: VehicleDefinition,
  selected: ReadonlySet<string>,
): ConstraintViolation[] {
  return [
    ...evaluateGroupCardinality(vehicle, selected),
    ...evaluateConstraints(vehicle.constraints, selected),
  ];
}
