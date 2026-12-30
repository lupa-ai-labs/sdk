import { abortedError, LupaError } from './errors.js'
import { sleep } from './timing.js'

const BACKOFF_BASE_MS = 500
const BACKOFF_CAP_MS = 8_000
/** Waiting longer than this is the caller's decision, not a silent pause. */
const RETRY_AFTER_CAP_MS = 60_000

interface RetryOptions {
  maxRetries: number
  signal: AbortSignal | undefined
}

/** Runs `attempt` again after a 429, a 5xx or a network failure. */
export async function withRetries<T>({ maxRetries, signal }: RetryOptions, attempt: () => Promise<T>): Promise<T> {
  for (let retries = 0; ; retries++) {
    if (signal?.aborted) throw abortedError(signal)
    try {
      return await attempt()
    } catch (error) {
      if (retries >= maxRetries || !isRetryable(error)) throw error
      await sleep(error.retryAfterMs ?? backoff(retries), signal)
    }
  }
}

function isRetryable(error: unknown): error is LupaError {
  if (!(error instanceof LupaError)) return false
  if (error.code === 'connection_error') return true
  // Final: the job was created, failed and refunded. The same Idempotency-Key only returns it again.
  if (error.code === 'provider_error') return false
  if ((error.retryAfterMs ?? 0) > RETRY_AFTER_CAP_MS) return false
  return error.status !== null && (error.status === 429 || error.status >= 500)
}

/** Exponential, with jitter so that many clients don't retry at the same moment. */
function backoff(retries: number): number {
  const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** retries)
  return ceiling / 2 + (Math.random() * ceiling) / 2
}
