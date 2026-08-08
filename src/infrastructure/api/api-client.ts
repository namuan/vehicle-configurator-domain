/**
 * Minimal HTTP read contract used by API adapters. Kept deliberately small
 * so adapters stay testable and the transport can be swapped.
 */
export interface ApiClient {
  get(path: string): Promise<unknown>;
}

/** Raised by API adapters when the upstream endpoint fails. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
  ) {
    super(`API GET ${path} failed with status ${status}`);
    this.name = 'ApiError';
  }
}

/** Distinguishes "not found" from transport failures so adapters can map 404 → undefined. */
export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export interface HttpApiClientOptions {
  readonly baseUrl: string;
  /** Injectable fetch; defaults to the platform fetch. */
  readonly fetch?: typeof globalThis.fetch;
}

/** HTTP adapter over the ApiClient port — the only place that touches fetch. */
export class HttpApiClient implements ApiClient {
  private readonly fetchFn: typeof globalThis.fetch;

  constructor(private readonly options: HttpApiClientOptions) {
    this.fetchFn = options.fetch ?? globalThis.fetch;
  }

  async get(path: string): Promise<unknown> {
    const response = await this.fetchFn(`${this.options.baseUrl}${path}`);
    if (!response.ok) throw new ApiError(response.status, path);
    return (await response.json()) as unknown;
  }
}
