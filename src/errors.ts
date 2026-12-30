import type { TextResponse } from './http.js'
import type { Job } from './types/index.js'

/** The API's error names, plus the SDK's own. */
export type LupaErrorCode =
  // From the API
  | 'validation_error'
  | 'invalid_url'
  | 'missing_api_key'
  | 'invalid_api_key'
  | 'insufficient_balance'
  | 'account_suspended'
  | 'not_found'
  | 'idempotency_conflict'
  | 'source_pending'
  | 'source_failed'
  | 'rate_limit_exceeded'
  | 'concurrency_limit_exceeded'
  | 'application_error'
  | 'provider_error'
  | 'service_unavailable'
  // From the SDK
  | 'http_error'
  | 'connection_error'
  | 'invalid_response'
  | 'unknown_model'
  | 'job_failed'
  | 'timeout'
  | 'aborted'
  | (string & {})

interface LupaErrorInit {
  status?: number
  details?: Record<string, unknown> | null
  requestId?: string | null
  retryAfterMs?: number | null
  jobs?: Job[]
  cause?: unknown
}

/** Every error the SDK throws. Branch on `code`, not on `message`. */
export class LupaError extends Error {
  override readonly name = 'LupaError'
  readonly code: LupaErrorCode
  /** HTTP status, or null when the error isn't an HTTP response. */
  readonly status: number | null
  readonly details: Record<string, unknown> | null
  /** Include it when you contact support. */
  readonly requestId: string | null
  /** How long the API asked to wait before trying again. */
  readonly retryAfterMs: number | null
  /** The jobs already submitted when it failed, as last seen. They may still finish. */
  readonly jobs: readonly Job[]
  /** The key of the submit that failed: pass it again to retry without a second charge. */
  readonly idempotencyKey: string | null = null

  constructor(code: LupaErrorCode, message: string, init: LupaErrorInit = {}) {
    super(message, 'cause' in init ? { cause: init.cause } : undefined)
    this.code = code
    this.status = init.status ?? null
    this.details = init.details ?? null
    this.requestId = init.requestId ?? null
    this.retryAfterMs = init.retryAfterMs ?? null
    this.jobs = init.jobs ?? []
  }
}

/** Adds what only the caller of a failed step knows, keeping the error and its stack. */
export function addContext(error: unknown, context: Partial<Pick<LupaError, 'jobs' | 'idempotencyKey'>>): unknown {
  return error instanceof LupaError ? Object.assign(error, context) : error
}

export function abortedError(signal?: AbortSignal): LupaError {
  return new LupaError('aborted', 'The request was aborted.', { cause: signal?.reason })
}

/** Reads the API's `{ name, message, details, request_id }`, or whatever a proxy answered. */
export function errorFromResponse({ status, headers, text }: TextResponse): LupaError {
  const body = parseObject(text)
  const code = nonEmptyString(body.name) ?? 'http_error'
  const message = nonEmptyString(body.message) ?? `The server answered ${status}.`
  return new LupaError(code, message, {
    status,
    details: isObject(body.details) ? body.details : null,
    requestId: nonEmptyString(body.request_id) ?? headers.get('x-request-id'),
    retryAfterMs: parseRetryAfter(headers.get('retry-after')),
  })
}

function parseObject(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text)
    return isObject(value) ? value : {}
  } catch {
    return {}
  }
}

/** Retry-After is either seconds or a date. */
function parseRetryAfter(value: string | null): number | null {
  if (!value) return null
  const seconds = Number(value)
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(ms) ? Math.max(0, ms) : null
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}
