/**
 * A domain-level failure. Carries a stable machine-readable `code`, a human
 * `message`, and optional structured `details` so callers can branch on
 * specific business-rule violations without coupling to exception types.
 *
 * This is a plain data class (not `Error`) so it stays serialization-friendly
 * and never crosses I/O boundaries as a thrown exception.
 */
export class DomainError {
  constructor(
    readonly code: string,
    readonly message: string,
    readonly details: Readonly<Record<string, unknown>> = {},
  ) {}

  static of(
    code: string,
    message: string,
    details: Readonly<Record<string, unknown>> = {},
  ): DomainError {
    return new DomainError(code, message, details);
  }

  toString(): string {
    const summary = `${this.code}: ${this.message}`;
    return Object.keys(this.details).length === 0
      ? summary
      : `${summary}\nDetails: ${JSON.stringify(this.details)}`;
  }
}
