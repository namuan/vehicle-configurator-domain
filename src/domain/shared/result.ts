import { DomainError } from './errors';

/**
 * A discriminated result type. Business-rule failures are returned as
 * `{ ok: false }` instead of thrown, so the domain never uses exceptions to
 * express expected business outcomes (only programming errors throw).
 */
export type Result<T, E = DomainError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });

export const fail = <E>(error: E): Result<never, E> => ({ ok: false, error });

export const isOk = <T, E>(
  r: Result<T, E>,
): r is Extract<Result<T, E>, { ok: true }> => r.ok;

/** Unwraps a result, throwing only if the caller ignored a business failure. */
export function unwrap<T>(r: Result<T>): T {
  if (r.ok) return r.value;
  throw new Error(`unwrap() failed: ${r.error.toString()}`);
}

export function mapOk<T, U, E>(
  r: Result<T, E>,
  fn: (value: T) => U,
): Result<U, E> {
  return r.ok ? ok(fn(r.value)) : r;
}
