import type { ModelKind } from './catalog.js'

export interface LupaConfig {
  /** Defaults to the `LUPA_API_KEY` environment variable, read on each request. */
  apiKey?: string | undefined
  /** Defaults to the `LUPA_BASE_URL` environment variable, then to `https://api.lupa.art`. */
  baseUrl?: string | undefined
  /** Retries after a 429, a 5xx or a network failure. Defaults to 3. */
  maxRetries?: number | undefined
  /** Milliseconds before one HTTP request is given up (and retried). Defaults to 60000. */
  requestTimeout?: number | undefined
  /** Custom fetch. Defaults to the global one. */
  fetch?: typeof fetch | undefined
}

export interface RequestOptions {
  signal?: AbortSignal | undefined
}

export interface ModelOptions extends RequestOptions {
  /** Skips the endpoint lookup for a model id. */
  kind?: ModelKind | undefined
}

export interface SubmitOptions extends ModelOptions {
  /** 8 to 128 characters. Defaults to a new UUID per call. */
  idempotencyKey?: string | undefined
}

export interface WaitOptions extends RequestOptions {
  /** Milliseconds to wait for the jobs. Defaults to 1200000 (20 minutes). */
  timeout?: number | undefined
  /** Milliseconds between polls. Defaults to 3000; the API's minimum is 2000. */
  pollInterval?: number | undefined
}

export interface GenerateOptions extends SubmitOptions, WaitOptions {}
