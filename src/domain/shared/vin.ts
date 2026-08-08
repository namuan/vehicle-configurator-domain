import { fail, ok, type Result } from './result';

const VIN_LENGTH = 17;
/** Legal VIN characters: digits and letters A-Z minus I, O and Q. */
const VALID_CHARS = /^[A-HJ-NPR-Z0-9]+$/;

/** FMVSS-115 weighting for each of the 17 VIN positions. */
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

const TRANSLITERATION: Readonly<Record<string, number>> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  E: 5,
  F: 6,
  G: 7,
  H: 8,
  J: 1,
  K: 2,
  L: 3,
  M: 4,
  N: 5,
  P: 7,
  R: 9,
  S: 2,
  T: 3,
  U: 4,
  V: 5,
  W: 6,
  X: 7,
  Y: 8,
  Z: 9,
  '0': 0,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
};

function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) {
    throw new Error(`Missing ${name}`);
  }
  return value;
}

export type VINValidationFailure =
  | { readonly code: 'VIN.LENGTH'; readonly message: string }
  | { readonly code: 'VIN.CHARSET'; readonly message: string }
  | { readonly code: 'VIN.CHECK_DIGIT'; readonly message: string };

/**
 * A validated Vehicle Identification Number. Construction goes through
 * `VIN.create`, which runs structural + check-digit validation and returns a
 * `Result` because a VIN usually arrives as untrusted user input.
 */
export class VIN {
  private constructor(readonly value: string) {}

  static create(raw: string): Result<VIN, VINValidationFailure> {
    const value = raw.trim().toUpperCase();
    if (value.length !== VIN_LENGTH) {
      return fail({
        code: 'VIN.LENGTH',
        message: `VIN must be exactly ${VIN_LENGTH} characters (got ${value.length})`,
      });
    }
    if (!VALID_CHARS.test(value)) {
      return fail({
        code: 'VIN.CHARSET',
        message: 'VIN contains invalid characters; I, O and Q are not allowed',
      });
    }
    const expected = computeCheckDigit(value);
    if (value[8] !== expected) {
      return fail({
        code: 'VIN.CHECK_DIGIT',
        message: `VIN check digit mismatch: position 9 must be "${expected}"`,
      });
    }
    return ok(new VIN(value));
  }

  /** Convenience variant for trusted values; throws on invalid input. */
  static parse(raw: string): VIN {
    const result = VIN.create(raw);
    if (result.ok) return result.value;
    throw new Error(`VIN.parse: ${result.error.code} — ${result.error.message}`);
  }

  equals(other: VIN): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return this.value;
  }
}

/** Computes the position-9 check character for a 17-character VIN string. */
export function computeCheckDigit(vin: string): string {
  let sum = 0;
  for (let i = 0; i < VIN_LENGTH; i++) {
    const character = vin.charAt(i);
    const value = TRANSLITERATION[character];
    const weight = required(WEIGHTS.at(i), `VIN weight at index ${i}`);

    // `charAt` returns an empty string when out of bounds. `computeCheckDigit`
    // is called with validated VINs, so this fallback is defensive only.
    sum += weight * (value ?? 0);
  }
  const mod = sum % 11;
  return mod === 10 ? 'X' : String(mod);
}
